export const TUTOR_MODES = Object.freeze(['explain', 'study', 'practice', 'revise']);
export const DEFAULT_TUTOR_MODE = 'study';
export const TUTOR_INPUT_LIMIT = 4000;

export function normalizeTutorMode(mode) {
  return TUTOR_MODES.includes(mode) ? mode : DEFAULT_TUTOR_MODE;
}

export function getTutorConversationMode(conversation) {
  return normalizeTutorMode(conversation?.mode);
}

export function getTutorRequestMode(conversation, retryMode) {
  return normalizeTutorMode(retryMode ?? conversation?.mode);
}

export function buildAssessmentTutorInput(question, assessmentTitle) {
  const title = String(assessmentTitle || '').trim();
  if (!title) throw new TypeError('An assessment name is required.');
  return [
    `I am working on the assessment "${title}".`,
    'Please provide guided assistance: start with a hint, ask me to attempt the next step, then give constructive feedback. Do not provide a final answer before my attempt.',
    `My question: ${String(question || '').trim()}`
  ].join('\n\n');
}

export function buildTutorRequestBody({
  input,
  mode,
  history = [],
  references = [],
  materials = [],
  stream = true,
  conversationId,
  requestId,
  contextSnapshot
}) {
  return {
    input,
    mode: normalizeTutorMode(mode),
    history,
    references,
    materials,
    stream,
    ...(conversationId ? { conversationId } : {}),
    ...(requestId ? { requestId } : {}),
    ...(contextSnapshot ? { contextSnapshot } : {})
  };
}
