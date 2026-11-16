const express = require('express');
const {
  validateBriefUpload,
  listBriefs,
  saveBrief,
  removeBrief
} = require('../controllers/assignment-briefs');
const { validateRequestShape } = require('../middleware/request-validation');

function createAssignmentBriefRouter() {
  const router = express.Router();
  router.put('/:assignmentId/brief/validate', validateRequestShape({ query: [] }), validateBriefUpload);
  router.get('/briefs', validateRequestShape({
    body: [],
    optionalBody: true,
    query: []
  }), listBriefs);
  router.put('/:assignmentId/brief', validateRequestShape({
    body: ['assignment', 'documentId', 'extractedText', 'sourceType', 'fileName', 'fileType', 'fileSize'],
    query: []
  }), saveBrief);
  router.delete('/:assignmentId/brief', validateRequestShape({ body: [], query: [] }), removeBrief);
  return router;
}

module.exports = createAssignmentBriefRouter;
