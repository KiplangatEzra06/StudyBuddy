const express = require('express');
const { getNextReview, gradeReview, getTopicStats } = require('../controllers/review');
const { validateRequestShape } = require('../middleware/request-validation');

function createReviewRouter() {
  const router = express.Router();
  router.get('/api/review/next', validateRequestShape({
    body: [],
    optionalBody: true,
    query: ['limit', 'deck_id']
  }), getNextReview);
  router.post('/api/review/grade', validateRequestShape({
    body: ['card_id', 'user_answer', 'response_ms'],
    query: []
  }), gradeReview);
  router.get('/api/stats/topics', validateRequestShape({
    body: [],
    optionalBody: true,
    query: []
  }), getTopicStats);
  return router;
}

module.exports = createReviewRouter;
