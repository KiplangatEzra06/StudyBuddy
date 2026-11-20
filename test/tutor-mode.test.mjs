import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import {
  buildAssessmentTutorInput,
  buildTutorRequestBody,
  DEFAULT_TUTOR_MODE,
  getTutorConversationMode,
  getTutorRequestMode,
  normalizeTutorMode,
  TUTOR_INPUT_LIMIT,
  TUTOR_MODES
} from '../frontend/shared/tutor-mode.js';
import {
  chooseTutorContext,
  filterTutorContextChunks
} from '../frontend/features/tutor-sources.js';

const require = createRequire(import.meta.url);
const {
  buildTutorPolicy,
  resolveTutorMode,
  TUTOR_MODES: BACKEND_TUTOR_MODES
} = require('../backend/services/tutor-policy.js');

test('all approved modes build distinct policies and legacy requests default to Study', () => {
  const labels = {
    explain: 'Explain',
    study: 'Study',
    practice: 'Practice',
    revise: 'Revise'
  };
  assert.equal(TUTOR_INPUT_LIMIT, 4000);
  assert.deepEqual(TUTOR_MODES, Object.keys(labels));
  assert.deepEqual(BACKEND_TUTOR_MODES, TUTOR_MODES);
  assert.equal(DEFAULT_TUTOR_MODE, 'study');
  assert.equal(resolveTutorMode(undefined), DEFAULT_TUTOR_MODE);
  assert.equal(normalizeTutorMode(undefined), DEFAULT_TUTOR_MODE);
  assert.equal(getTutorConversationMode({ messages: [] }), DEFAULT_TUTOR_MODE);
  assert.equal(getTutorConversationMode({ mode: 'practice', messages: [] }), 'practice');
  assert.equal(getTutorRequestMode({ mode: 'revise' }), 'revise');
  assert.equal(getTutorRequestMode({ mode: 'revise' }, 'practice'), 'practice');
  assert.equal(resolveTutorMode('unexpected'), null);
  assert.equal(normalizeTutorMode('unexpected'), DEFAULT_TUTOR_MODE);

  for (const [mode, label] of Object.entries(labels)) {
    assert.equal(resolveTutorMode(mode), mode);
    assert.match(buildTutorPolicy(mode), new RegExp(`Selected learning mode: ${label}`));
  }
  assert.throws(() => buildTutorPolicy('unexpected'), /valid Tutor mode/);
});

test('adaptive policies answer direct explanations, guide practice, and support recall', () => {
  const explain = buildTutorPolicy('explain');
  assert.match(explain, /complete worked examples when educationally appropriate/);
  assert.match(explain, /do not assume the learner always wants hints/i);
  assert.match(explain, /Do not produce submit-ready work for an assessment/i);

  const practice = buildTutorPolicy('practice');
  assert.match(practice, /do not reveal its answer before the learner tries unless they explicitly ask/i);
  assert.match(practice, /clear worked explanation/i);

  const revise = buildTutorPolicy('revise');
  assert.match(revise, /recall prompts/i);
  assert.match(revise, /respond directly when the learner asks for an explanation or answer/i);
});

test('Tutor request construction propagates mode and preserves history and citations', () => {
  const history = [{ role: 'user', content: 'Earlier question' }];
  const references = [{ type: 'document', title: 'Lecture.pdf', text: 'A supplied excerpt.' }];
  const materials = [{ fileName: 'Lecture.pdf', sectionLabels: ['Retrieved excerpt'] }];
  assert.deepEqual(buildTutorRequestBody({
    input: 'Explain this.',
    mode: 'explain',
    history,
    references,
    materials,
    stream: true
  }), {
    input: 'Explain this.',
    mode: 'explain',
    history,
    references,
    materials,
    stream: true
  });
  assert.equal(buildTutorRequestBody({ input: 'Legacy' }).mode, DEFAULT_TUTOR_MODE);
});

test('Tutor request construction can carry server persistence identity and context snapshot', () => {
  const body = buildTutorRequestBody({
    input: 'Explain this.',
    mode: 'practice',
    conversationId: 'conversation-1',
    requestId: 'request-1',
    contextSnapshot: {
      scopeType: 'open_document',
      scopeSourceId: 'document-1',
      materialIds: ['document-1'],
      chunkIds: ['chunk-1']
    }
  });

  test('Assessment assistance requests hints and a learner attempt without adding a Tutor mode', () => {
    const prompt = buildAssessmentTutorInput('How do I start?', 'Biology midterm');
    assert.match(prompt, /assessment "Biology midterm"/);
    assert.match(prompt, /start with a hint/i);
    assert.match(prompt, /ask me to attempt/i);
    assert.match(prompt, /Do not provide a final answer before my attempt/i);
    assert.throws(() => buildAssessmentTutorInput('Question', '  '), /assessment name is required/);
    assert.deepEqual(TUTOR_MODES, ['explain', 'study', 'practice', 'revise']);
  });
  assert.equal(body.conversationId, 'conversation-1');
  assert.equal(body.requestId, 'request-1');
  assert.deepEqual(body.contextSnapshot, {
    scopeType: 'open_document',
    scopeSourceId: 'document-1',
    materialIds: ['document-1'],
    chunkIds: ['chunk-1']
  });
});

test('learning event validation uses the resolved taxonomy and enforces a schema version', async () => {
  const require = (await import('node:module')).createRequire(import.meta.url);
  const { validateLearningEvent, EVENT_TYPES } = require('../backend/services/learning-studio.js');
  assert.ok(EVENT_TYPES.includes('tutor.question_asked'));
  assert.equal(validateLearningEvent({
    eventType: 'unknown.event',
    occurredAt: Date.now()
  }), null);
  const event = validateLearningEvent({
    eventType: 'tutor.question_asked',
    occurredAt: Date.now(),
    entityRefs: { conversationId: 'conversation-1' },
    payload: { sourceCount: 1 }
  });
  assert.equal(event.schemaVersion, 1);
  assert.equal(event.entityRefs.conversationId, 'conversation-1');
  assert.equal(event.payload.sourceCount, 1);
});

test('Tutor context uses one source in approved priority order', () => {
  const passage = { title: 'Open.pdf', page: 2, text: 'Selected text' };
  const document = { sourceId: 'doc-1', title: 'Open.pdf' };
  const studySet = { sourceIds: ['card-1'], title: 'Biology set' };
  assert.equal(chooseTutorContext({
    selectedPassage: passage,
    openDocument: document,
    studySet,
    scope: 'course:Biology'
  }).type, 'selected_passage');
  assert.equal(chooseTutorContext({
    openDocument: document,
    studySet,
    scope: 'course:Biology'
  }).type, 'open_document');
  assert.equal(chooseTutorContext({
    studySet,
    scope: 'course:Biology'
  }).type, 'study_set');
  assert.equal(chooseTutorContext({ scope: 'topic' }).type, 'topic');
  assert.deepEqual(chooseTutorContext({ scope: 'course:Biology' }), {
    type: 'course',
    course: 'Biology'
  });
  assert.equal(chooseTutorContext({ scope: 'current' }).type, 'topic');
});

test('context filtering excludes unrelated sources and preserves exact source metadata', () => {
  const chunks = [
    { type: 'document', sourceId: 'open', title: 'Open.pdf', course: 'Biology' },
    { type: 'document', sourceId: 'other', title: 'Other.pdf', course: 'Biology' },
    { type: 'card', sourceId: 'card-1', title: 'Flashcard', course: 'Biology' },
    { type: 'card', sourceId: 'card-2', title: 'Flashcard', course: 'Chemistry' },
    { type: 'note', sourceId: 'note-1', title: 'Notes', course: 'Biology' }
  ];
  assert.deepEqual(filterTutorContextChunks({
    type: 'open_document',
    sourceId: 'open'
  }, chunks), [chunks[0]]);
  assert.deepEqual(filterTutorContextChunks({
    type: 'study_set',
    sourceIds: ['card-2']
  }, chunks), [chunks[3]]);
  assert.deepEqual(filterTutorContextChunks({
    type: 'course',
    course: 'Biology'
  }, chunks), [chunks[0], chunks[1], chunks[2], chunks[4]]);
});
