// Examination prediction engine — deliberately isolated from extraction,
// classification and reporting so it can be improved (or replaced) without
// touching the ingestion pipeline.
//
// Hard rule: predictions are produced only from at least three VERIFIED papers.
// Below that threshold this module returns an empty list and an explanation.

import type { TopicPrediction } from '../../src/shared/types'

export interface PredictedTopicStat {
  topic: string
  questions: number
  marks: number
  papersAppearing: number
  years: number[]
  lastSeenAt: number
}

export interface PredictionPaper {
  id: string
  title: string
  year: number | null
  verified: boolean
  createdAt: number
  topics: PredictedTopicStat[]
}

export interface PredictionResult {
  enabled: boolean
  required: number
  verifiedPapers: number
  predictions: TopicPrediction[]
  notes: string[]
}

export const REQUIRED_VERIFIED_PAPERS = 3

export function buildPredictions(papers: PredictionPaper[], required = REQUIRED_VERIFIED_PAPERS): PredictionResult {
  const verified = papers.filter((paper) => paper.verified)
  const notes: string[] = []
  if (verified.length < required) {
    notes.push(
      `Prediction is disabled: ${verified.length} of the ${required} required verified papers are available. The analysis below is descriptive only — it reports what the available papers contain and does not forecast future papers.`,
    )
    if (verified.length > 0) {
      notes.push('Verify genuine past papers in the Examination analysis panel. Verification is your attestation that the paper is a real past paper for this course.')
    }
    return { enabled: false, required, verifiedPapers: verified.length, predictions: [], notes }
  }

  const totalPapers = verified.length
  const sorted = [...verified].sort((a, b) => (a.year ?? new Date(a.createdAt).getUTCFullYear()) - (b.year ?? new Date(b.createdAt).getUTCFullYear()))
  const topicMap = new Map<string, PredictedTopicStat & { paperIds: Set<string> }>()
  let totalQuestions = 0
  for (const paper of sorted) {
    for (const stat of paper.topics) {
      if (!stat.topic || stat.topic === 'Unclassified') continue
      totalQuestions += stat.questions
      const entry = topicMap.get(stat.topic) ?? {
        topic: stat.topic,
        questions: 0,
        marks: 0,
        papersAppearing: 0,
        years: [],
        lastSeenAt: 0,
        paperIds: new Set<string>(),
      }
      entry.questions += stat.questions
      entry.marks += stat.marks
      if (!entry.paperIds.has(paper.id)) {
        entry.paperIds.add(paper.id)
        entry.papersAppearing += 1
      }
      const year = paper.year ?? new Date(paper.createdAt).getUTCFullYear()
      if (!entry.years.includes(year)) entry.years.push(year)
      entry.lastSeenAt = Math.max(entry.lastSeenAt, paper.createdAt)
      topicMap.set(stat.topic, entry)
    }
  }

  const stats = [...topicMap.values()]
  if (stats.length === 0 || totalQuestions === 0) {
    notes.push('The verified papers contain no classified questions, so no topic-level evidence is available. Add topics to the course and re-analyse the papers.')
    return { enabled: false, required, verifiedPapers: verified.length, predictions: [], notes }
  }

  const newest = Math.max(...sorted.map((paper) => paper.year ?? new Date(paper.createdAt).getUTCFullYear()))
  const oldest = Math.min(...sorted.map((paper) => paper.year ?? new Date(paper.createdAt).getUTCFullYear()))
  const predictions: TopicPrediction[] = stats
    .map((entry) => {
      const paperRatio = entry.papersAppearing / totalPapers
      const share = entry.questions / totalQuestions
      const recency = entry.years.includes(newest) ? 1 : Math.max(0, 1 - (newest - Math.max(...entry.years)) / Math.max(1, newest - oldest))
      const score = Math.round((paperRatio * 0.55 + Math.min(1, share * 3) * 0.3 + recency * 0.15) * 100)
      const confidence: TopicPrediction['confidence'] = paperRatio >= 0.8 && share >= 0.1 ? 'high' : paperRatio >= 0.5 ? 'medium' : 'low'
      const years = [...entry.years].sort().join(', ')
      return {
        topic: entry.topic,
        confidence,
        score,
        evidence: [
          `Appeared in ${entry.papersAppearing} of ${totalPapers} verified papers (${years}).`,
          `${entry.questions} question${entry.questions === 1 ? '' : 's'} in total, worth ${entry.marks} mark${entry.marks === 1 ? '' : 's'}.`,
          `Most recent appearance: ${Math.max(...entry.years)}.`,
        ],
        rationale:
          confidence === 'high'
            ? 'Consistently examined across almost every verified paper, so it is a strong revision priority.'
            : confidence === 'medium'
              ? 'Examined regularly but not in every paper; worth solid revision.'
              : 'Examined occasionally. Revise it after the higher-priority topics.',
      }
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, 12)

  notes.push(`Based on ${totalPapers} verified papers (${oldest}–${newest}). Scores combine how often a topic appears, how many questions it carries, and how recently it was examined.`)
  notes.push('These are evidence-weighted probabilities, not examination questions. Topics not listed may still appear, and papers change between years.')
  notes.push('Small samples are unstable: with only three or four papers a single unusual paper can move a topic a long way.')
  return { enabled: true, required, verifiedPapers: verified.length, predictions, notes }
}
