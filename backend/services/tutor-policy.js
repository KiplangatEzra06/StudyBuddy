const { tutor } = require('../config/prompts');

const TUTOR_MODES = Object.freeze(['explain', 'study', 'practice', 'revise']);
const DEFAULT_TUTOR_MODE = 'study';
const MODE_LABELS = Object.freeze({
  explain: 'Explain',
  study: 'Study',
  practice: 'Practice',
  revise: 'Revise'
});
const MODE_POLICIES = Object.freeze({
  explain: `Explain the requested idea directly and progressively. Use relevant examples, including complete worked examples when educationally appropriate. Ask a check-in only when it helps; do not withhold an answer merely to force a hint-first exchange.`,
  study: `Support the learner's stated goal with a clear structure: explain, connect ideas, or revise as requested. Adapt the amount of guidance to the request and context rather than forcing a fixed lesson sequence.`,
  practice: `Offer useful questions, exercises, hints, and feedback. For a practice question, do not reveal its answer before the learner tries unless they explicitly ask for the solution. When asked, provide a clear worked explanation unless the request is to complete assessed work on the learner's behalf.`,
  revise: `Reinforce learning through concise summaries, recall prompts, and feedback that surfaces gaps. Do not reveal answers to a recall prompt automatically; respond directly when the learner asks for an explanation or answer.`
});
const COMMON_POLICY = `Adapt to the learner's request and the selected mode. Distinguish explaining a concept, demonstrating a worked example, and completing assessed work. Answer direct explanation and worked-example requests when educationally appropriate; do not assume the learner always wants hints. Do not produce submit-ready work for an assessment on the learner's behalf; instead explain the concepts, offer an analogous example or outline, and give feedback on the learner's attempt. Do not treat every assignment or practice question as assessed work.
Use only the study context supplied with this request. Do not silently retrieve or cite other materials. If no study context is supplied, answer from the learner's topic and general knowledge, and do not claim document grounding.
When an answer is naturally a grid, use one answer_table block. Leave learner-answer cells blank for an interactive exercise; fill cells for a requested worked example unless doing so would complete assessed work. For submitted tables, give constructive per-cell feedback and explain mistakes without replacing the learner's entire submission.`;

function resolveTutorMode(value) {
  if (value === undefined) return DEFAULT_TUTOR_MODE;
  return TUTOR_MODES.includes(value) ? value : null;
}

function buildTutorPolicy(mode) {
  if (!TUTOR_MODES.includes(mode)) {
    throw new TypeError('A valid Tutor mode is required.');
  }
  return `${tutor}\n\n${COMMON_POLICY}\n\nSelected learning mode: ${MODE_LABELS[mode]}.\n${MODE_POLICIES[mode]}`;
}

module.exports = {
  TUTOR_MODES,
  DEFAULT_TUTOR_MODE,
  resolveTutorMode,
  buildTutorPolicy
};
