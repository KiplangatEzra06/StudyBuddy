// Tutor configuration shared by the Worker and the app, so the client renders
// exactly the modes the server knows how to run and every mode carries a
// defined learning objective rather than a bare prompt name.

import type { MemoryDomain, TutorMode } from './types'

export interface TutorModeSpec {
  id: TutorMode
  name: string
  objective: string
  description: string
  starters: string[]
  /** Whether the mode works on a narrow (one material) or broad context. */
  context: 'focused' | 'broad'
}

export const TUTOR_MODES: TutorModeSpec[] = [
  {
    id: 'explain',
    name: 'Explain',
    objective: 'Build an accurate mental model of one concept, grounded in the student’s own materials.',
    description: 'Clear explanations at your level, with worked examples and cited passages.',
    starters: ['Explain the hardest idea in this material', 'Break this concept into steps I can remember', 'Give me an example and a counter-example'],
    context: 'focused',
  },
  {
    id: 'socratic',
    name: 'Socratic',
    objective: 'Surface and repair misconceptions by questioning rather than telling.',
    description: 'Guided questions that make you reason it out, one step at a time.',
    starters: ['Question me about this topic', 'Help me find the gap in my reasoning', 'Challenge my explanation of this concept'],
    context: 'focused',
  },
  {
    id: 'quiz_me',
    name: 'Quiz me',
    objective: 'Retrieve knowledge actively and identify weak spots through practice questions.',
    description: 'Short questions from your materials, then feedback and a weak-spot summary.',
    starters: ['Quiz me on this week’s material', 'Give me five exam-style questions', 'Test the topics I keep getting wrong'],
    context: 'broad',
  },
  {
    id: 'summarise',
    name: 'Summarise',
    objective: 'Compress a body of material into a faithful, structured revision resource.',
    description: 'Key points, definitions and a compact revision sheet with sources.',
    starters: ['Summarise this document', 'Make a one-page revision sheet', 'List the key definitions I must know'],
    context: 'broad',
  },
  {
    id: 'problem_solving',
    name: 'Problem solving',
    objective: 'Learn a transferable method for solving problems, not just the answer.',
    description: 'Worked method, then guided practice with the reasoning made explicit.',
    starters: ['Walk me through a worked example', 'Where do I start with this problem?', 'Check my method, not just my answer'],
    context: 'focused',
  },
  {
    id: 'exam_prep',
    name: 'Exam prep',
    objective: 'Turn observed paper patterns and performance data into a prioritised revision plan.',
    description: 'Evidence-based priorities, practice questions and a study plan for the paper.',
    starters: ['What should I revise first?', 'Build me a two-week revision plan', 'What patterns do my past papers show?'],
    context: 'broad',
  },
]

export const TUTOR_MODE_BY_ID = new Map(TUTOR_MODES.map((mode) => [mode.id, mode]))

export interface MemoryDomainSpec {
  id: MemoryDomain
  name: string
  purpose: string
  /** Domains the server may write automatically from observed activity. */
  automatic: boolean
}

export const MEMORY_DOMAINS: MemoryDomainSpec[] = [
  { id: 'learner_profile', name: 'Learner profile', purpose: 'Level, programme, and how the student describes their own goals.', automatic: false },
  { id: 'course_context', name: 'Course context', purpose: 'The courses, materials and topics the student is currently working in.', automatic: true },
  { id: 'concept_mastery', name: 'Concept mastery', purpose: 'Concepts the student has demonstrated, and concepts that keep causing difficulty.', automatic: true },
  { id: 'study_preferences', name: 'Study preferences', purpose: 'Preferred explanation style, pace and session length.', automatic: true },
  { id: 'session_context', name: 'Session context', purpose: 'What the current thread is trying to achieve, carried between turns only.', automatic: true },
]

export const GROUNDING_LABEL: Record<string, string> = {
  materials: 'From your materials',
  general: 'General academic knowledge',
  mixed: 'Your materials + general knowledge',
  insufficient: 'Not enough evidence in your materials',
}
