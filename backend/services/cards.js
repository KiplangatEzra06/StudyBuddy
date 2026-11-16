const decksRepository = require('../repositories/decks');
const { hasOnlyFields, isPlainObject } = require('../middleware/request-validation');

const CARD_FIELDS = [
  'front', 'back', 'subject', 'unit', 'format', 'aiGenerated', 'mastered',
  'sourceDocumentId', 'sourceDocumentTitle', 'sourceNoteId', 'sourceNoteTitle'
];
const DECK_FIELDS = ['deck_id', 'deck_name', 'deck', 'topic'];
const LEGACY_IMPORT_FIELDS = [
  'id', 'createdAt', 'created_at', 'dueAt', 'due_at', 'ease_factor',
  'interval_days', 'repetitions', 'reviewCount', 'lastReviewed'
];

function normalizeCardText(value) {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function normalizeDeckName(value) {
  return typeof value === 'string' ? value.trim().slice(0, 120) : '';
}

function cardMetadata(input) {
  return {
    subject: typeof input.subject === 'string' ? input.subject.trim() : '',
    unit: typeof input.unit === 'string' ? input.unit.trim() : '',
    format: input.format === undefined ? 'basic' : input.format,
    aiGenerated: input.aiGenerated === true,
    mastered: input.mastered === true,
    sourceDocumentId: input.sourceDocumentId ?? null,
    sourceDocumentTitle: input.sourceDocumentTitle ?? null,
    sourceNoteId: input.sourceNoteId ?? null,
    sourceNoteTitle: input.sourceNoteTitle ?? null
  };
}

async function findOrCreateDeck(client, name) {
  return decksRepository.findOrCreateDeck(client, name);
}

const CARD_SELECT = `card.id::text, card.deck_id::text, deck.name AS topic,
  COALESCE(NULLIF(card.subject, ''), deck.name) AS subject, card.unit, card.format,
  card.front, card.back, card.ai_generated AS "aiGenerated", card.mastered,
  card.source_document_id AS "sourceDocumentId",
  card.source_document_title AS "sourceDocumentTitle",
  card.source_note_id AS "sourceNoteId", card.source_note_title AS "sourceNoteTitle",
  card.ease_factor, card.interval_days, card.repetitions, card.due_at, card.created_at`;

function validateCardInput(card, { allowDeckFields = false, allowLegacyFields = false } = {}) {
  const allowedFields = [
    ...CARD_FIELDS,
    ...(allowDeckFields ? DECK_FIELDS : []),
    ...(allowLegacyFields ? LEGACY_IMPORT_FIELDS : [])
  ];
  if (!isPlainObject(card) || !hasOnlyFields(card, allowedFields)) {
    return { error: 'The card contains unsupported fields.' };
  }
  if (typeof card.front !== 'string' || typeof card.back !== 'string') {
    return { error: 'Each card needs a question and an answer.' };
  }
  if (card.front.length > 500 || card.back.length > 2000) {
    return { error: 'Card text must be non-empty and within the supported length.' };
  }
  const front = card.front.trim();
  const back = card.back.trim();
  if (!front || !back) {
    return { error: 'Card text must be non-empty and within the supported length.' };
  }
  for (const field of ['subject', 'unit']) {
    if (card[field] !== undefined
      && (typeof card[field] !== 'string' || card[field].length > 120)) {
      return { error: 'Card subject and unit must be text no longer than 120 characters.' };
    }
  }
  if (card.format !== undefined && !['basic', 'definition', 'fill_blank'].includes(card.format)) {
    return { error: 'Card format is not supported.' };
  }
  for (const field of ['aiGenerated', 'mastered']) {
    if (card[field] !== undefined && typeof card[field] !== 'boolean') {
      return { error: 'Card flags must be boolean values.' };
    }
  }
  for (const field of ['sourceDocumentId', 'sourceDocumentTitle', 'sourceNoteId', 'sourceNoteTitle']) {
    if (card[field] !== undefined && card[field] !== null
      && (typeof card[field] !== 'string' || card[field].length > 200)) {
      return { error: 'Card source details must be text no longer than 200 characters.' };
    }
  }
  return { front, back, metadata: cardMetadata(card) };
}

module.exports = {
  CARD_SELECT,
  findOrCreateDeck,
  normalizeCardText,
  normalizeDeckName,
  validateCardInput
};
