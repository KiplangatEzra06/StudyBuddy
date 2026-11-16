const { query, transaction } = require('../../db/pool');
const {
  CARD_SELECT,
  findOrCreateDeck,
  normalizeCardText,
  normalizeDeckName,
  validateCardInput
} = require('../services/cards');
const { databaseFailure } = require('../services/database-errors');
const cardsRepository = require('../repositories/cards');
const decksRepository = require('../repositories/decks');
const { isDatabaseId } = require('../middleware/request-validation');

function isValidDeckName(value) {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= 120;
}

async function listDecks(req, res) {
  try {
    const decks = await decksRepository.listDecks(query);
    res.json({ decks });
  } catch (error) {
    databaseFailure(res, 'load decks', error);
  }
}

async function createDeck(req, res) {
  if (!isValidDeckName(req.body.name)) return res.status(400).json({ error: 'Enter a name for the deck.' });
  const name = normalizeDeckName(req.body.name);
  try {
    const deck = await decksRepository.createDeck(query, name);
    res.status(201).json({ deck });
  } catch (error) {
    databaseFailure(res, 'create the deck', error);
  }
}

async function renameDeck(req, res) {
  if (!isDatabaseId(req.params.id)) return res.status(400).json({ error: 'A valid deck ID is required.' });
  if (!isValidDeckName(req.body.name)) return res.status(400).json({ error: 'Enter a name for the deck.' });
  const name = normalizeDeckName(req.body.name);
  try {
    const updated = await decksRepository.renameDeck(transaction, req.params.id, name);
    if (!updated) return res.status(404).json({ error: 'This deck no longer exists.' });
    res.json({ deck: updated });
  } catch (error) {
    if (error.code === '23505') return res.status(409).json({ error: 'A deck with that name already exists.' });
    databaseFailure(res, 'rename the deck', error);
  }
}

async function deleteDeck(req, res) {
  if (!isDatabaseId(req.params.id)) return res.status(400).json({ error: 'A valid deck ID is required.' });
  try {
    const deleted = await decksRepository.deleteDeck(query, req.params.id);
    if (!deleted.rowCount) return res.status(404).json({ error: 'This deck no longer exists.' });
    res.status(204).end();
  } catch (error) {
    databaseFailure(res, 'delete the deck', error);
  }
}

async function listCards(req, res) {
  try {
    const cards = await cardsRepository.listCards(query, CARD_SELECT);
    res.json({ cards });
  } catch (error) {
    databaseFailure(res, 'load flashcards', error);
  }
}

async function createCard(req, res) {
  const card = validateCardInput(req.body, { allowDeckFields: true });
  if (card.error) return res.status(400).json({ error: card.error });
  if (req.body.deck_name !== undefined
    && (typeof req.body.deck_name !== 'string' || req.body.deck_name.length > 120)) {
    return res.status(400).json({ error: 'Enter a name for the deck.' });
  }
  if (req.body.deck_id !== undefined && !isDatabaseId(req.body.deck_id)) {
    return res.status(400).json({ error: 'A valid deck ID is required.' });
  }
  const deckId = req.body.deck_id === undefined ? '' : String(req.body.deck_id);
  const deckName = normalizeDeckName(req.body.deck_name || req.body.subject) || 'General';
  try {
    const saved = await cardsRepository.createCard(transaction, CARD_SELECT, findOrCreateDeck, {
      deckId,
      deckName,
      card
    });
    res.status(201).json({ card: saved });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    databaseFailure(res, 'save the flashcard', error);
  }
}

async function updateCard(req, res) {
  if (!isDatabaseId(req.params.id)) return res.status(400).json({ error: 'A valid card ID is required.' });
  const card = validateCardInput(req.body, { allowDeckFields: true });
  if (card.error) return res.status(400).json({ error: card.error });
  if (!isDatabaseId(req.body.deck_id)) return res.status(400).json({ error: 'A valid deck ID is required.' });
  const deckId = String(req.body.deck_id);
  try {
    const updated = await cardsRepository.updateCard(transaction, CARD_SELECT, {
      id: req.params.id,
      deckId,
      card
    });
    if (!updated) return res.status(404).json({ error: 'This flashcard no longer exists.' });
    res.json({ card: updated });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    databaseFailure(res, 'update the flashcard', error);
  }
}

async function deleteCard(req, res) {
  if (!isDatabaseId(req.params.id)) return res.status(400).json({ error: 'A valid card ID is required.' });
  if (req.query.purge !== undefined && !['true', 'false'].includes(req.query.purge)) {
    return res.status(400).json({ error: 'The purge query parameter must be true or false.' });
  }
  try {
    const result = req.query.purge === 'true'
      ? await cardsRepository.purgeCard(query, req.params.id)
      : await cardsRepository.softDeleteCard(query, req.params.id);
    if (!result.rowCount) return res.status(404).json({ error: 'This flashcard no longer exists.' });
    res.status(204).end();
  } catch (error) {
    databaseFailure(res, req.query.purge === 'true' ? 'permanently delete the flashcard' : 'delete the flashcard', error);
  }
}

async function restoreCard(req, res) {
  if (!isDatabaseId(req.params.id)) return res.status(400).json({ error: 'A valid card ID is required.' });
  try {
    const result = await cardsRepository.restoreCard(query, req.params.id);
    if (!result.rowCount) return res.status(404).json({ error: 'This flashcard can no longer be restored.' });
    res.status(204).end();
  } catch (error) {
    databaseFailure(res, 'restore the flashcard', error);
  }
}

async function importCards(req, res) {
  if (!Array.isArray(req.body.cards) || req.body.cards.length > 5000) {
    return res.status(400).json({ error: 'Import must contain no more than 5000 flashcards.' });
  }
  const imported = [];
  const seen = new Set();
  for (const input of req.body.cards) {
    const card = validateCardInput(input, { allowDeckFields: true, allowLegacyFields: true });
    if (card.error) return res.status(400).json({ error: card.error });
    for (const field of ['deck_name', 'deck', 'topic']) {
      if (input[field] !== undefined
        && (typeof input[field] !== 'string' || input[field].length > 120)) {
        return res.status(400).json({ error: 'Imported deck names must be text no longer than 120 characters.' });
      }
    }
    const deckName = normalizeDeckName(input.deck_name || input.deck || input.topic || input.subject) || 'General';
    const metadata = card.metadata;
    const key = `${deckName.toLocaleLowerCase()}|${normalizeCardText(card.front)}|${normalizeCardText(card.back)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    imported.push({
      deck_name: deckName,
      front: card.front,
      back: card.back,
      subject: metadata.subject || deckName,
      unit: metadata.unit,
      format: metadata.format,
      ai_generated: metadata.aiGenerated,
      mastered: metadata.mastered,
      source_document_id: metadata.sourceDocumentId,
      source_document_title: metadata.sourceDocumentTitle,
      source_note_id: metadata.sourceNoteId,
      source_note_title: metadata.sourceNoteTitle
    });
  }
  try {
    const count = await cardsRepository.importCards(transaction, imported);
    res.status(201).json({ imported_count: count });
  } catch (error) {
    databaseFailure(res, 'import flashcards', error);
  }
}

async function saveCards(req, res) {
  if (req.body.topic !== undefined
    && (typeof req.body.topic !== 'string' || req.body.topic.length > 120)) {
    return res.status(400).json({ error: 'The deck name must be text no longer than 120 characters.' });
  }
  if (req.body.deck_id !== undefined && !isDatabaseId(req.body.deck_id)) {
    return res.status(400).json({ error: 'A valid deck ID is required.' });
  }
  const topic = normalizeDeckName(req.body.topic);
  const requestedDeckId = req.body.deck_id === undefined ? '' : String(req.body.deck_id);
  const inputCards = Array.isArray(req.body.cards) ? req.body.cards : [];
  if (!topic && !requestedDeckId) return res.status(400).json({ error: 'Choose a deck for these flashcards.' });
  if (!inputCards.length || inputCards.length > 15) {
    return res.status(400).json({ error: 'Select between 1 and 15 cards to save.' });
  }
  const seen = new Set();
  const validatedCards = [];
  for (const input of inputCards) {
    const card = validateCardInput(input);
    if (card.error) return res.status(400).json({ error: card.error });
    const key = normalizeCardText(card.front);
    if (seen.has(key)) continue;
    seen.add(key);
    validatedCards.push({
      front: card.front,
      back: card.back,
      subject: card.metadata.subject,
      unit: card.metadata.unit,
      format: card.metadata.format,
      ai_generated: card.metadata.aiGenerated,
      mastered: card.metadata.mastered,
      source_document_id: card.metadata.sourceDocumentId,
      source_document_title: card.metadata.sourceDocumentTitle,
      source_note_id: card.metadata.sourceNoteId,
      source_note_title: card.metadata.sourceNoteTitle
    });
  }
  if (!validatedCards.length) {
    return res.status(400).json({ error: 'No unique cards were selected.' });
  }
  try {
    const saved = await cardsRepository.saveCards(transaction, CARD_SELECT, findOrCreateDeck, {
      requestedDeckId,
      topic,
      validatedCards
    });
    res.status(201).json({ cards: saved });
  } catch (error) {
    if (error.status) return res.status(error.status).json({ error: error.message });
    databaseFailure(res, 'save the cards', error);
  }
}

module.exports = {
  listDecks,
  createDeck,
  renameDeck,
  deleteDeck,
  listCards,
  createCard,
  updateCard,
  deleteCard,
  restoreCard,
  importCards,
  saveCards
};
