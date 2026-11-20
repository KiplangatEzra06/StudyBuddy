const crypto = require('crypto');

const EVENT_TYPES = Object.freeze([
  'material.opened',
  'material.finished',
  'tutor.question_asked',
  'flashcard.reviewed',
  'quiz.attempted',
  'assignment.step_completed',
  'study_session.started',
  'study_session.ended',
  'note.created',
  'question.answered',
  'focus_session.finished',
  'task.completed',
  'assessment_mode.disabled'
]);

function stableId(prefix) {
  return `${prefix}-${crypto.randomUUID()}`;
}

function validateLearningEvent(value) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  if (typeof value.eventType !== 'string' || !EVENT_TYPES.includes(value.eventType)) return null;
  if (!Number.isSafeInteger(value.occurredAt)
    || !Number.isFinite(new Date(value.occurredAt).getTime())) return null;
  if (value.entityRefs !== undefined
    && (value.entityRefs === null || typeof value.entityRefs !== 'object' || Array.isArray(value.entityRefs))) return null;
  if (value.payload !== undefined
    && (value.payload === null || typeof value.payload !== 'object' || Array.isArray(value.payload))) return null;
  if (value.idempotencyKey !== undefined
    && (typeof value.idempotencyKey !== 'string' || value.idempotencyKey.length > 200)) return null;
  return {
    id: typeof value.id === 'string' && value.id.length <= 200 ? value.id : stableId('evt'),
    eventType: value.eventType,
    occurredAt: new Date(value.occurredAt).toISOString(),
    schemaVersion: 1,
    entityRefs: value.entityRefs || {},
    payload: value.payload || {},
    idempotencyKey: value.idempotencyKey || null
  };
}

module.exports = {
  EVENT_TYPES,
  stableId,
  validateLearningEvent
};
