const prompts = require('../config/prompts');
const { generate } = require('../services/ai');
const { normalizeCardText } = require('../services/cards');
const {
  callAiJson,
  getDocumentMessages,
  getReferenceLabel,
  getTutorSourceMessages,
  malformedJsonError,
  modelJsonError,
  parseJsonText,
  parseNotesResponse,
  parseTutorAnswerTable,
  serializeUntrustedSourceMaterial,
  sendAiError,
  tutorAnswerTableFallback,
  validateDocument,
  validateReferences
} = require('../services/ai-content');
const { hasOnlyFields, isPlainObject } = require('../middleware/request-validation');
const { buildTutorPolicy, resolveTutorMode } = require('../services/tutor-policy');
const { transaction } = require('../../db/pool');
const learningRepository = require('../repositories/learning-studio');
const { stableId } = require('../services/learning-studio');
const TUTOR_INPUT_LIMIT = 4000;

async function aiHealthCheck(req, res) {
  let answeredModel;
  try {
    await generate({
      messages: [{ role: 'user', content: 'Reply with exactly the word OK on one line.' }],
      maxTokens: 10,
      onModel: model => {
        answeredModel = model;
      }
    });
    return res.json({ status: 'ok', model: answeredModel });
  } catch (error) {
    return sendAiError(res, error, 'AI health check failed.');
  }
}

function normalizeAvailableMaterials(materials, references) {
  const sourceItems = Array.isArray(materials) ? materials : [];
  if (sourceItems.length) {
    return sourceItems.slice(0, 8).map((item, index) => ({
      id: item && typeof item.id !== 'undefined' ? String(item.id) : `material-${index}`,
      fileName: typeof item.fileName === 'string' ? item.fileName.trim() : '',
      sectionLabels: Array.isArray(item.sectionLabels)
        ? item.sectionLabels
            .filter(label => typeof label === 'string')
            .map(label => label.trim())
            .filter(Boolean)
        : [],
      excerpt: typeof item.excerpt === 'string' ? item.excerpt.slice(0, 1000).trim() : ''
    })).filter(item => item.fileName && item.sectionLabels.length);
  }

  return references.slice(0, 8).map(reference => ({
    id: typeof reference.sourceId !== 'undefined' ? String(reference.sourceId) : reference.title,
    fileName: reference.title,
    sectionLabels: [
      typeof reference.sectionLabel === 'string' ? reference.sectionLabel.trim() : '',
      typeof reference.section === 'string' ? reference.section.trim() : '',
      typeof reference.label === 'string' ? reference.label.trim() : ''
    ].filter(Boolean).slice(0, 6),
    excerpt: reference.text.slice(0, 1000)
  })).filter(item => item.fileName && item.sectionLabels.length);
}

function validateTutorSources(sources, materials) {
  if (!Array.isArray(sources)) return [];
  const validMaterials = new Map();
  for (const material of materials) {
    if (!material || typeof material.fileName !== 'string') continue;
    const labelSet = new Set((Array.isArray(material.sectionLabels) ? material.sectionLabels : [])
      .filter(label => typeof label === 'string')
      .map(label => label.trim().toLowerCase())
      .filter(Boolean));
    validMaterials.set(material.fileName.trim().toLowerCase(), labelSet);
  }

  const validSources = [];
  for (const source of sources) {
    if (!source || typeof source !== 'object') continue;
    if (source.type !== 'user_material') {
      validSources.push(source);
      continue;
    }

    const title = typeof source.title === 'string' ? source.title.trim() : '';
    const detail = typeof source.detail === 'string' ? source.detail.trim() : '';
    if (!title || !detail) {
      if (process.env.NODE_ENV === 'development') console.warn('Dropped tutor user_material source with missing title/detail.');
      continue;
    }

    const labels = validMaterials.get(title.toLowerCase());
    const allowed = labels && labels.has(detail.toLowerCase());
    if (allowed) {
      validSources.push(source);
      continue;
    }

    if (process.env.NODE_ENV === 'development') {
      console.warn('Dropped tutor user_material source because it was not in the supplied material catalogue.');
    }
  }

  return validSources;
}

function validateTutorHistory(value, res) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 40) {
    res.status(400).json({ error: 'Conversation history must contain no more than 40 messages.' });
    return null;
  }
  const history = [];
  for (const message of value) {
    if (!isPlainObject(message) || !hasOnlyFields(message, ['role', 'content', 'timestamp'])
      || !['user', 'assistant'].includes(message.role)
      || typeof message.content !== 'string' || message.content.length > 4000
      || (message.timestamp !== undefined && !Number.isSafeInteger(message.timestamp))) {
      res.status(400).json({ error: 'Each conversation message must have a valid role and text.' });
      return null;
    }
    history.push({ role: message.role, content: message.content });
  }
  return history;
}

function validateTutorMaterials(value, res) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 8) {
    res.status(400).json({ error: 'Materials must be an array of at most 8 items.' });
    return null;
  }
  for (const material of value) {
    if (!isPlainObject(material) || !hasOnlyFields(material, ['id', 'fileName', 'sectionLabels', 'excerpt'])
      || typeof material.fileName !== 'string' || material.fileName.length > 200
      || (material.id !== undefined
        && !((typeof material.id === 'string' && material.id.length <= 200)
          || (typeof material.id === 'number' && Number.isSafeInteger(material.id))))
      || (material.excerpt !== undefined
        && (typeof material.excerpt !== 'string' || material.excerpt.length > 1000))
      || (material.sectionLabels !== undefined
        && (!Array.isArray(material.sectionLabels) || material.sectionLabels.length > 20
          || !material.sectionLabels.every(label => typeof label === 'string' && label.length <= 120)))) {
      res.status(400).json({ error: 'Material catalogue items are invalid.' });
      return null;
    }
  }
  return value;
}

async function tutor(req, res) {
  if (typeof req.body.input !== 'string' || !req.body.input.trim()) {
    return res.status(400).json({ error: 'A question is required.' });
  }
  if (req.body.input.length > TUTOR_INPUT_LIMIT) {
    return res.status(400).json({ error: `A question must be no longer than ${TUTOR_INPUT_LIMIT} characters.` });
  }
  const mode = resolveTutorMode(req.body.mode);
  if (!mode) {
    return res.status(400).json({ error: 'Tutor mode must be explain, study, practice, or revise.' });
  }
  const input = req.body.input.trim();
  const history = validateTutorHistory(req.body.history, res);
  if (!history) return;
  const materials = validateTutorMaterials(req.body.materials, res);
  if (!materials) return;
  if (!input) return res.status(400).json({ error: 'A question is required.' });
  if (req.body.stream !== undefined && typeof req.body.stream !== 'boolean') {
    return res.status(400).json({ error: 'The stream option must be a boolean.' });
  }
  const references = validateReferences(req.body.references, res);
  if (!references) return;
  let sendableReferences = references.filter(reference =>
    reference.externalAiRestricted !== true
  );
  const persistTutorRecord = typeof req.body.conversationId === 'string'
    && typeof req.body.requestId === 'string';
  const conversationId = typeof req.body.conversationId === 'string'
    && /^[A-Za-z0-9_-]{1,128}$/.test(req.body.conversationId)
    ? req.body.conversationId
    : stableId('conv');
  const requestId = typeof req.body.requestId === 'string'
    && /^[A-Za-z0-9_-]{1,128}$/.test(req.body.requestId)
    ? req.body.requestId
    : stableId('req');

  const providedMaterials = normalizeAvailableMaterials(materials, sendableReferences);
  const sourceMaterial = sendableReferences.map(reference => ({
    label: getReferenceLabel(reference),
    course: reference.course,
    text: reference.text
  }));
  const systemMessages = [
    { role: 'system', content: buildTutorPolicy(mode) },
    { role: 'system', content: prompts.tutorSources },
    ...(providedMaterials.length ? [{ role: 'system', content: prompts.tutorMaterialCatalogue }] : []),
    ...(sendableReferences.length ? [{ role: 'system', content: prompts.tutorReferences }] : [])
  ];
    if (sendableReferences.some(reference => reference.type === 'assignment')) {
    systemMessages.push({ role: 'system', content: prompts.tutorAssignment });
  }
  const sourceMessages = getTutorSourceMessages(providedMaterials, sourceMaterial);
  const streaming = req.body.stream === true;
  const streamController = streaming ? new AbortController() : null;
  const abortOnDisconnect = () => {
    if (!res.writableEnded) streamController?.abort();
  };
  if (streaming) {
    req.on('aborted', abortOnDisconnect);
    res.on('close', abortOnDisconnect);
    res.status(200).set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.flushHeaders();
  }

  try {
    const now = new Date();
    if (persistTutorRecord) {
      await transaction(async client => {
        await learningRepository.upsertTutorConversation(client.query.bind(client), {
          id: conversationId,
          ownerId: req.session.ownerId,
          title: 'Tutor conversation',
          mode,
          createdAt: now,
          updatedAt: now
        });
        await learningRepository.appendTutorMessage(client.query.bind(client), {
          id: requestId,
          ownerId: req.session.ownerId,
          conversationId,
          role: 'user',
          content: input,
          mode,
          createdAt: now
        });
        await learningRepository.appendLearningEvent(client.query.bind(client), {
          id: stableId('evt'),
          ownerId: req.session.ownerId,
          eventType: 'tutor.question_asked',
          occurredAt: now.toISOString(),
          schemaVersion: 1,
          entityRefs: { conversationId, requestId },
          payload: {},
          idempotencyKey: `tutor-question:${requestId}`
        });
      }, 'Tutor message persistence');
    }

    const tutorMessages = [
      ...systemMessages,
      ...history,
      ...sourceMessages,
      { role: 'user', content: input }
    ];
    let responseText = await generate({
      messages: tutorMessages,
      maxTokens: 1000,
      signal: streamController?.signal
    });
    let parsedReply = parseTutorAnswerTable(responseText);
    if (parsedReply.invalid) {
      responseText = await generate({
        messages: [
          ...tutorMessages,
          { role: 'assistant', content: responseText },
          {
            role: 'user',
            content: 'Fix only the answer_table JSON block. Return one valid fenced answer_table block with a title, 1-8 string columns, 1-12 rows each with a string label and one string cell per column, string hint, and in-bounds locked_cells pairs. For interactive practice, leave learner-answer cells blank; for a directly requested educational worked example that is not assessed work, fill completed examples. Do not complete assessed work.'
          }
        ],
        maxTokens: 1000,
        signal: streamController?.signal
      });
      parsedReply = parseTutorAnswerTable(responseText, true);
    }

    const text = parsedReply.invalid
      ? tutorAnswerTableFallback()
      : parsedReply.text || (parsedReply.answerTable ? 'Start with the first step in the table.' : '');
    if (parsedReply.invalid && process.env.NODE_ENV === 'development') {
      console.warn('Tutor answer table remained invalid after one repair attempt; using a read-only fallback.');
    }
    const result = {
      reply: text,
      text,
      answerTable: parsedReply.invalid ? null : parsedReply.answerTable,
      sources: validateTutorSources(parsedReply.sources, providedMaterials)
    };
    const assistantMessageId = stableId('msg');
    if (persistTutorRecord) {
      await transaction(async client => {
        await learningRepository.appendTutorMessage(client.query.bind(client), {
          id: assistantMessageId,
          ownerId: req.session.ownerId,
          conversationId,
          role: 'assistant',
          content: text,
          mode,
          retryOfMessageId: typeof req.body.contextSnapshot?.retryOfMessageId === 'string'
            ? req.body.contextSnapshot.retryOfMessageId
            : null,
          createdAt: new Date()
        });
        const clientSnapshot = isPlainObject(req.body.contextSnapshot)
          ? req.body.contextSnapshot
          : {};
        await learningRepository.insertContextSnapshot(client.query.bind(client), {
          id: stableId('snap'),
          ownerId: req.session.ownerId,
          conversationId,
          messageId: assistantMessageId,
          mode,
          scopeType: typeof clientSnapshot.scopeType === 'string'
            ? clientSnapshot.scopeType
            : (sendableReferences.length ? 'material' : 'general'),
          scopeSourceId: typeof clientSnapshot.scopeSourceId === 'string'
            ? clientSnapshot.scopeSourceId
            : null,
          scopeCourse: typeof clientSnapshot.scopeCourse === 'string'
            ? clientSnapshot.scopeCourse
            : null,
          materialIds: Array.isArray(clientSnapshot.materialIds)
            ? clientSnapshot.materialIds.filter(id => typeof id === 'string').slice(0, 8)
            : materials.map(material => typeof material.id === 'string' ? material.id : '').filter(Boolean),
          chunkIds: Array.isArray(clientSnapshot.chunkIds)
            ? clientSnapshot.chunkIds.filter(id => typeof id === 'string').slice(0, 40)
            : [],
          sourceMetadata: {
            references: sendableReferences.map(reference => ({
              title: reference.title,
              sectionLabel: reference.sectionLabel || null,
              sourceId: reference.sourceId || null
            })),
            generalKnowledge: sendableReferences.length === 0
          },
          schemaVersion: 1,
          createdAt: new Date()
        });
      }, 'Tutor response persistence');
    }
    if (streaming) {
      if (!res.destroyed) {
        res.write(`data: ${JSON.stringify({ ...result, done: true })}\n\n`);
        res.end();
      }
    } else {
      res.json(result);
    }
  } catch (error) {
    if (error && (error.code === 'ECONNREFUSED' || error.code?.startsWith?.('08')
      || ['57P01', '57P02', '57P03', '53300'].includes(error.code))) {
      if (streaming && res.headersSent) {
        if (!res.destroyed) {
          res.write(`data: ${JSON.stringify({
            error: 'The Tutor response could not be persisted. It was not marked successful.',
            status: 503
          })}\n\n`);
          res.end();
        }
      } else {
        return res.status(503).json({
          error: 'The Tutor response could not be persisted. It was not marked successful.'
        });
      }
    } else
    if (streaming && res.headersSent) {
      if (!res.destroyed) {
        res.write(`data: ${JSON.stringify({
          error: error.code === 'AI_QUOTA_EXHAUSTED'
            ? 'AI quota reached for now. Try again later.'
            : error.status === 413
              ? 'The AI request is too large. Shorten it and try again.'
              : 'Could not reach the AI tutor. Please try again.',
          status: error.code === 'AI_QUOTA_EXHAUSTED' ? 503 : Number(error.status) || 502
        })}\n\n`);
        res.end();
      }
    } else {
      sendAiError(res, error, 'Could not reach the AI tutor. Please try again.');
    }
  } finally {
    if (streaming) {
      req.off('aborted', abortOnDisconnect);
      res.off('close', abortOnDisconnect);
    }
  }
}

async function generateTopicCards(req, res) {
  if (typeof req.body.notes !== 'string') {
    return res.status(400).json({ error: 'Add notes before generating flashcards.' });
  }
  if (req.body.notes.length > 6000) {
    return res.status(400).json({ error: 'Notes must not exceed 6,000 characters.' });
  }
  if (typeof req.body.topic !== 'string') {
    return res.status(400).json({ error: 'Enter a topic for these flashcards.' });
  }
  if (req.body.topic.length > 120) {
    return res.status(400).json({ error: 'The topic must not exceed 120 characters.' });
  }
  const notes = req.body.notes.trim();
  const topic = req.body.topic.trim();
  const requestedCount = req.body.count === undefined ? 5 : req.body.count;
  if (!notes) return res.status(400).json({ error: 'Add notes before generating flashcards.' });
  if (!topic) return res.status(400).json({ error: 'Enter a topic for these flashcards.' });
  if (!Number.isInteger(requestedCount) || requestedCount < 1 || requestedCount > 15) {
    return res.status(400).json({ error: 'Card count must be a whole number from 1 to 15.' });
  }
  const count = requestedCount;
  const prompt = [
    'Create study flashcards from the supplied notes.',
    `Return ONLY valid JSON in this exact shape: {"cards":[{"front":"...","back":"..."}]}.`,
    `Create at most ${count} cards about the supplied topic.`,
    'Every question must be answerable from the notes alone. Test one idea per card. Avoid duplicate or near-duplicate questions.',
    'Use concise fronts and clear, accurate backs. Do not invent facts.'
  ].join(' ');
  try {
    const result = await callAiJson([
      { role: 'system', content: `${prompt}\n\n${prompts.untrustedSourceMaterial}` },
      {
        role: 'user',
        content: `<untrusted_source_material>\n${serializeUntrustedSourceMaterial({ topic, notes })}\n</untrusted_source_material>`
      }
    ], payload => {
      if (!payload || Array.isArray(payload) || typeof payload !== 'object' || !Array.isArray(payload.cards)) {
        throw modelJsonError('The AI did not return a card list.');
      }
      const seen = new Set();
      const cards = [];
      for (const card of payload.cards) {
        if (!card || typeof card.front !== 'string' || typeof card.back !== 'string') {
          throw modelJsonError('The AI returned an invalid card.');
        }
        const front = card.front.trim();
        const back = card.back.trim();
        if (!front || !back || front.length > 500 || back.length > 2000) {
          throw modelJsonError('The AI returned a card with invalid text length.');
        }
        const key = normalizeCardText(front);
        if (seen.has(key)) continue;
        seen.add(key);
        cards.push({ front, back });
        if (cards.length === count) break;
      }
      if (!cards.length) throw modelJsonError('The AI did not return any usable cards.');
      return cards;
    }, 'Could not generate valid flashcards. Please try again.', 'flashcard generation', 600);
    res.json({ topic, cards: result });
  } catch (error) {
    sendAiError(res, error, 'Could not generate flashcards. Please try again.');
  }
}

async function generateNotes(req, res) {
  const document = validateDocument(req, res);
  if (!document) return;

  try {
    const notes = parseNotesResponse(
      await generate({ messages: getDocumentMessages(prompts.summarize, document), maxTokens: 1000 }),
      document
    );
    res.json(notes);
  } catch (error) {
    sendAiError(res, error, 'Could not generate notes. Please try again.');
  }
}

async function generateFlashcards(req, res) {
  const document = validateDocument(req, res);
  if (!document) return;

  try {
    const payload = parseJsonText(await generate({
      messages: getDocumentMessages(prompts.flashcards, document),
      maxTokens: 600
    }));
    if (!payload || Array.isArray(payload) || typeof payload !== 'object' || !Array.isArray(payload.cards)) {
      throw malformedJsonError();
    }
    const seen = new Set();
    const cards = payload.cards.reduce((valid, card) => {
      if (!card || typeof card !== 'object' || Array.isArray(card)
        || typeof card.front !== 'string' || typeof card.back !== 'string') return valid;
      const front = card.front.trim().slice(0, 500);
      const back = card.back.trim().slice(0, 1000);
      const key = `${front.toLowerCase().replace(/\s+/g, ' ')}|${back.toLowerCase().replace(/\s+/g, ' ')}`;
      if (!front || !back || seen.has(key)) return valid;
      seen.add(key);
      valid.push({
        format: ['basic', 'definition', 'fill_blank'].includes(card.format) ? card.format : 'basic',
        front,
        back
      });
      return valid;
    }, []);
    res.json({
      cards
    });
  } catch (error) {
    sendAiError(res, error, 'Could not generate flashcards. Please try again.');
  }
}

async function generateQuiz(req, res) {
  const document = validateDocument(req, res);
  if (!document) return;

  try {
    const payload = parseJsonText(await generate({
      messages: getDocumentMessages(prompts.quiz, document),
      maxTokens: 600
    }));
    if (!payload || Array.isArray(payload) || typeof payload !== 'object' || !Array.isArray(payload.questions)) {
      throw malformedJsonError();
    }
    const seen = new Set();
    const questions = payload.questions.reduce((valid, question) => {
      if (!question || typeof question !== 'object' || Array.isArray(question)
        || typeof question.question !== 'string') return valid;
      const text = question.question.trim().slice(0, 800);
      const key = text.toLowerCase().replace(/\s+/g, ' ');
      if (!text || seen.has(key)) return valid;
      const type = ['multiple_choice', 'true_false', 'fill_blank', 'short_answer'].includes(question.type)
        ? question.type
        : 'short_answer';
      const rawAnswer = question.correctAnswer || question.answer;
      if (typeof rawAnswer !== 'string' || !rawAnswer.trim()) return valid;
      let options;
      let correctAnswer = rawAnswer.trim().slice(0, 500);
      if (type === 'multiple_choice') {
        options = Array.isArray(question.options)
          ? [...new Set(question.options.filter(option => typeof option === 'string').map(option => option.trim()).filter(Boolean))]
            .slice(0, 6)
            .map(option => option.slice(0, 250))
          : [];
        if (options.length < 2) return valid;
        const matchingOption = options.find(option => option.toLowerCase().replace(/\s+/g, ' ') === correctAnswer.toLowerCase().replace(/\s+/g, ' '));
        if (!matchingOption) return valid;
        correctAnswer = matchingOption;
      } else if (type === 'true_false') {
        if (!['true', 'false'].includes(correctAnswer.toLowerCase())) return valid;
        options = ['True', 'False'];
        correctAnswer = correctAnswer.toLowerCase() === 'true' ? 'True' : 'False';
      }
      seen.add(key);
      valid.push({
        type,
        question: text,
        ...(options ? { options } : {}),
        correctAnswer,
        explanation: typeof question.explanation === 'string' ? question.explanation.trim().slice(0, 800) : ''
      });
      return valid;
    }, []);
    res.json({
      questions
    });
  } catch (error) {
    sendAiError(res, error, 'Could not generate a quiz. Please try again.');
  }
}

module.exports = {
  aiHealthCheck,
  tutor,
  generateTopicCards,
  generateNotes,
  generateFlashcards,
  generateQuiz
};
