const express = require('express');
const {
  aiHealthCheck,
  tutor,
  generateTopicCards,
  generateNotes,
  generateFlashcards,
  generateQuiz
} = require('../controllers/ai');
const { validateRequestShape } = require('../middleware/request-validation');

function createAiRouter() {
  const router = express.Router();
  router.get('/api/ai/health', validateRequestShape({
    body: [],
    optionalBody: true,
    query: []
  }), aiHealthCheck);
  router.post('/api/ai', validateRequestShape({
    body: ['input', 'history', 'references', 'materials', 'stream', 'mode',
      'conversationId', 'requestId', 'contextSnapshot'],
    query: []
  }), tutor);
  router.post('/api/cards/generate', validateRequestShape({
    body: ['notes', 'topic', 'count'],
    query: []
  }), generateTopicCards);
  router.post('/api/generate-notes', validateRequestShape({ body: ['document'], query: [] }), generateNotes);
  router.post('/api/generate-flashcards', validateRequestShape({ body: ['document'], query: [] }), generateFlashcards);
  router.post('/api/generate-quiz', validateRequestShape({ body: ['document'], query: [] }), generateQuiz);
  return router;
}

module.exports = createAiRouter;
