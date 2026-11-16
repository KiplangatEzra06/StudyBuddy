const express = require('express');
const {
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
} = require('../controllers/cards');
const { validateRequestShape } = require('../middleware/request-validation');

function createCardsRouter() {
  const router = express.Router();
  router.get('/api/decks', validateRequestShape({ body: [], optionalBody: true, query: [] }), listDecks);
  router.post('/api/decks', validateRequestShape({ body: ['name'], query: [] }), createDeck);
  router.patch('/api/decks/:id', validateRequestShape({ body: ['name'], query: [] }), renameDeck);
  router.delete('/api/decks/:id', validateRequestShape({ body: [], query: [] }), deleteDeck);
  router.get('/api/cards', validateRequestShape({ body: [], optionalBody: true, query: [] }), listCards);
  router.post('/api/cards', validateRequestShape({
    body: [
      'front', 'back', 'deck_id', 'deck_name', 'subject', 'unit', 'format', 'aiGenerated',
      'mastered', 'sourceDocumentId', 'sourceDocumentTitle', 'sourceNoteId', 'sourceNoteTitle'
    ],
    query: []
  }), createCard);
  router.patch('/api/cards/:id', validateRequestShape({
    body: [
      'front', 'back', 'deck_id', 'subject', 'unit', 'format', 'aiGenerated', 'mastered',
      'sourceDocumentId', 'sourceDocumentTitle', 'sourceNoteId', 'sourceNoteTitle'
    ],
    query: []
  }), updateCard);
  router.delete('/api/cards/:id', validateRequestShape({ body: [], query: ['purge'] }), deleteCard);
  router.post('/api/cards/:id/restore', validateRequestShape({ body: [], query: [] }), restoreCard);
  router.post('/api/cards/import', validateRequestShape({ body: ['cards'], query: [] }), importCards);
  router.post('/api/cards/save', validateRequestShape({ body: ['deck_id', 'topic', 'cards'], query: [] }), saveCards);
  return router;
}

module.exports = createCardsRouter;
