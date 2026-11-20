const express = require('express');
const { query } = require('../../db/pool');
const learningRepository = require('../repositories/learning-studio');
const { validateLearningEvent, stableId } = require('../services/learning-studio');
const { databaseFailure } = require('../services/database-errors');
const { isPlainObject, hasOnlyFields } = require('../middleware/request-validation');

function createLearningStudioRouter() {
  const router = express.Router();

  router.post('/api/learning-events', async (req, res) => {
    if (!isPlainObject(req.body) || !hasOnlyFields(req.body, [
      'eventType', 'occurredAt', 'entityRefs', 'payload', 'idempotencyKey', 'id'
    ])) {
      return res.status(400).json({ error: 'The learning event has an invalid shape.' });
    }
    const event = validateLearningEvent(req.body);
    if (!event) return res.status(400).json({ error: 'The learning event payload is invalid.' });
    try {
      const result = await learningRepository.appendLearningEvent(query, {
        ...event,
        ownerId: req.session.ownerId
      });
      return res.status(result.rows.length ? 201 : 200).json({
        eventId: result.rows[0]?.id || event.id,
        appended: result.rows.length > 0
      });
    } catch (error) {
      return databaseFailure(res, 'record the learning event', error);
    }
  });

  router.get('/api/tutor/conversations', async (req, res) => {
    try {
      const result = await learningRepository.listTutorConversations(query, req.session.ownerId);
      return res.json({ conversations: result.rows.map(row => ({
        id: row.id,
        title: row.title,
        mode: row.mode,
        createdAt: row.created_at instanceof Date ? row.created_at.getTime() : row.created_at,
        updatedAt: row.updated_at instanceof Date ? row.updated_at.getTime() : row.updated_at,
        messages: row.messages
      })) });
    } catch (error) {
      return databaseFailure(res, 'load Tutor conversations', error);
    }
  });

  router.put('/api/study-materials/:materialId', async (req, res) => {
    const materialId = req.params.materialId;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(materialId)
      || !isPlainObject(req.body)
      || !hasOnlyFields(req.body, [
        'contentHash', 'version', 'status', 'title', 'mimeType', 'fileSize',
        'extractedText', 'failureReason', 'externalAiRestricted',
        'embeddingModel', 'embeddingModelVersion', 'embeddingDimension'
      ])) {
      return res.status(400).json({ error: 'The study material payload is invalid.' });
    }
    const statuses = ['uploaded', 'processing', 'indexed', 'ready', 'failed', 'reprocessing', 'archived'];
    const status = req.body.status;
    if (!statuses.includes(status)
      || (req.body.contentHash !== undefined
        && (typeof req.body.contentHash !== 'string' || !/^[a-f0-9]{64}$/i.test(req.body.contentHash)))
      || (req.body.version !== undefined && (!Number.isSafeInteger(req.body.version) || req.body.version < 1))
      || (req.body.externalAiRestricted !== undefined && typeof req.body.externalAiRestricted !== 'boolean')) {
      return res.status(400).json({ error: 'The study material payload is invalid.' });
    }
    if (status === 'ready') {
      if (typeof req.body.extractedText !== 'string' || !req.body.extractedText.trim()
        || typeof req.body.embeddingModel !== 'string' || !req.body.embeddingModel
        || typeof req.body.embeddingModelVersion !== 'string' || !req.body.embeddingModelVersion
        || !Number.isSafeInteger(req.body.embeddingDimension) || req.body.embeddingDimension < 1) {
        return res.status(409).json({ error: 'A Ready material requires extracted text and verified embedding metadata.' });
      }
    }

    try {
      const ownerId = req.session.ownerId;
      if (req.body.contentHash) {
        const duplicate = await learningRepository.findStudyMaterialByHash(
          query, ownerId, req.body.contentHash.toLowerCase()
        );
        if (duplicate.rows.length && duplicate.rows[0].id !== materialId) {
          return res.status(409).json({
            error: 'A study material with this content already exists.',
            duplicateMaterialId: duplicate.rows[0].id
          });
        }
      }
      const result = await learningRepository.upsertStudyMaterial(query, {
        id: materialId,
        ownerId,
        contentHash: typeof req.body.contentHash === 'string'
          ? req.body.contentHash.toLowerCase()
          : null,
        version: req.body.version || 1,
        status,
        title: typeof req.body.title === 'string' ? req.body.title.slice(0, 255) : null,
        mimeType: typeof req.body.mimeType === 'string' ? req.body.mimeType.slice(0, 128) : null,
        fileSize: Number.isSafeInteger(req.body.fileSize) ? req.body.fileSize : null,
        extractedText: typeof req.body.extractedText === 'string'
          ? req.body.extractedText.slice(0, 2_000_000)
          : null,
        failureReason: typeof req.body.failureReason === 'string'
          ? req.body.failureReason.slice(0, 2000)
          : null,
        externalAiRestricted: req.body.externalAiRestricted === true,
        embeddingModel: typeof req.body.embeddingModel === 'string' ? req.body.embeddingModel.slice(0, 200) : null,
        embeddingModelVersion: typeof req.body.embeddingModelVersion === 'string'
          ? req.body.embeddingModelVersion.slice(0, 100)
          : null,
        embeddingDimension: Number.isSafeInteger(req.body.embeddingDimension)
          ? req.body.embeddingDimension
          : null
      });
      return res.json({ material: result.rows[0] });
    } catch (error) {
      return databaseFailure(res, 'save the study material', error);
    }
  });

  router.post('/api/study-materials/:materialId/chunks', async (req, res) => {
    const materialId = req.params.materialId;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(materialId)
      || !isPlainObject(req.body)
      || !hasOnlyFields(req.body, [
        'chunkId', 'materialVersion', 'chunkIndex', 'text',
        'startCharacter', 'endCharacter', 'pageNumber', 'verified'
      ])) {
      return res.status(400).json({ error: 'The study material chunk payload is invalid.' });
    }
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(req.body.chunkId)
      || !Number.isSafeInteger(req.body.materialVersion) || req.body.materialVersion < 1
      || !Number.isSafeInteger(req.body.chunkIndex) || req.body.chunkIndex < 0
      || typeof req.body.text !== 'string' || !req.body.text.trim() || req.body.text.length > 20_000
      || req.body.verified !== true) {
      return res.status(400).json({ error: 'The study material chunk payload is invalid.' });
    }
    try {
      const result = await learningRepository.insertStudyMaterialChunk(query, {
        id: req.body.chunkId,
        ownerId: req.session.ownerId,
        materialId,
        materialVersion: req.body.materialVersion,
        chunkIndex: req.body.chunkIndex,
        text: req.body.text,
        startCharacter: Number.isSafeInteger(req.body.startCharacter) ? req.body.startCharacter : null,
        endCharacter: Number.isSafeInteger(req.body.endCharacter) ? req.body.endCharacter : null,
        pageNumber: Number.isSafeInteger(req.body.pageNumber) ? req.body.pageNumber : null,
        verified: true
      });
      if (!result.rows.length) return res.status(200).json({ chunkId: req.body.chunkId, appended: false });
      return res.status(201).json({ chunkId: req.body.chunkId, appended: true });
    } catch (error) {
      if (error.code === '23503') {
        return res.status(404).json({ error: 'The study material was not found.' });
      }
      return databaseFailure(res, 'save the study material chunk', error);
    }
  });

  router.put('/api/tutor/conversations/:conversationId', async (req, res) => {
    const conversationId = req.params.conversationId;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(conversationId)
      || !isPlainObject(req.body)
      || !hasOnlyFields(req.body, ['title', 'mode', 'messages'])) {
      return res.status(400).json({ error: 'The Tutor conversation payload is invalid.' });
    }
    if (typeof req.body.title !== 'string' || req.body.title.length > 80
      || !['explain', 'study', 'practice', 'revise'].includes(req.body.mode)
      || !Array.isArray(req.body.messages) || req.body.messages.length > 40) {
      return res.status(400).json({ error: 'The Tutor conversation payload is invalid.' });
    }

    try {
      const now = new Date();
      const conversationResult = await learningRepository.upsertTutorConversation(query, {
        id: conversationId,
        ownerId: req.session.ownerId,
        title: req.body.title,
        mode: req.body.mode,
        createdAt: now,
        updatedAt: now
      });
      if (!conversationResult.rows.length) {
        return res.status(404).json({ error: 'Tutor conversation not found.' });
      }

      for (const message of req.body.messages) {
        if (!isPlainObject(message)
          || !['user', 'assistant'].includes(message.role)
          || typeof message.content !== 'string'
          || message.content.length > 4000
          || (message.mode !== undefined && !['explain', 'study', 'practice', 'revise'].includes(message.mode))) {
          return res.status(400).json({ error: 'A Tutor message is invalid.' });
        }
        const messageId = typeof message.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(message.id)
          ? message.id
          : stableId('msg');
        await learningRepository.appendTutorMessage(query, {
          id: messageId,
          ownerId: req.session.ownerId,
          conversationId,
          role: message.role,
          content: message.content,
          mode: message.mode || req.body.mode,
          retryOfMessageId: typeof message.retryOfMessageId === 'string' ? message.retryOfMessageId : null,
          createdAt: Number.isSafeInteger(message.createdAt)
            ? new Date(message.createdAt)
            : now
        });
      }
      return res.json({ conversationId });
    } catch (error) {
      return databaseFailure(res, 'save the Tutor conversation', error);
    }
  });

  return router;
}

module.exports = createLearningStudioRouter;
