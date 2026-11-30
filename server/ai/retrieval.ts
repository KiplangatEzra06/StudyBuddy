// Retrieval over the student's own resources. Only rows owned by the account
// are ever read: the owner id is bound into every query, and the Tutor receives
// nothing that this module did not fetch for that owner.

import { now } from '../db'
import type { TutorSource } from '../../src/shared/types'
import { searchNoteContext } from '../services/notes'

const STOPWORDS = new Set([
  'the','and','for','with','that','this','from','have','has','are','was','were','will','would','could','should','about','into','than','then','they','them','their','there','here','what','when','where','which','who','how','why','not','but','you','your','our','its','it','is','be','been','being','can','may','might','must','also','more','most','some','such','only','other','these','those','been','use','using','used','between','within','during','after','before','over','under','again','further','once','all','any','both','each','few','other','own','same','too','very','just','because','while','if','as','at','by','in','of','on','or','to','a','an','do','does','did','so','we','i','me','my','mine','us','they\'re','it\'s','don\'t','can\'t'
])

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s'-]+/g, ' ')
    .split(/\s+/)
    .map((word) => word.replace(/^['-]+|['-]+$/g, ''))
    .filter((word) => word.length > 2 && !STOPWORDS.has(word))
}

export interface RetrievedContext {
  sources: TutorSource[]
  /** 0..1; how much evidence the request found. */
  strength: number
}

interface Candidate {
  kind: TutorSource['kind']
  sourceId: string
  documentId: string
  title: string
  ordinal: number
  text: string
}

function snippet(text: string, terms: string[], max = 320): string {
  const lower = text.toLowerCase()
  let index = -1
  for (const term of terms) {
    const found = lower.indexOf(term)
    if (found >= 0 && (index < 0 || found < index)) index = found
  }
  if (index < 0) return text.slice(0, max).trim()
  const start = Math.max(0, index - 90)
  const end = Math.min(text.length, start + max)
  return `${start > 0 ? '…' : ''}${text.slice(start, end).trim()}${end < text.length ? '…' : ''}`
}

function score(candidate: Candidate, terms: string[], phrase: string): number {
  const haystack = candidate.text.toLowerCase()
  const title = candidate.title.toLowerCase()
  let total = 0
  for (const term of terms) {
    if (haystack.includes(term)) total += 1
    if (title.includes(term)) total += 0.6
  }
  if (terms.length) total = total / Math.sqrt(terms.length) / 2
  if (phrase.length > 8 && haystack.includes(phrase)) total += 0.8
  return total
}

/**
 * Builds a bounded candidate set (recent course material first), scores it with
 * an IDF-free term overlap, and returns the best passages with the source
 * document each one came from.
 */
export async function retrieve(
  db: D1Database,
  owner: string,
  query: string,
  options: { courseId?: string | null; limit?: number; includeNotes?: boolean; includeCards?: boolean; externalAiOnly?: boolean; snippetLength?: number } = {},
): Promise<RetrievedContext> {
  const limit = options.limit ?? 6
  const terms = [...new Set(tokens(query))].slice(0, 12)
  const phrase = query.trim().toLowerCase()
  if (terms.length === 0) return { sources: [], strength: 0 }

  const chunks = await db
    .prepare(
      `SELECT ch.id, ch.document_id, ch.ordinal, ch.content, d.title AS document_title
       FROM document_chunks ch JOIN documents d ON d.id = ch.document_id
       WHERE ch.owner_sub = ? ${options.courseId ? 'AND ch.course_id = ?' : ''} ${options.externalAiOnly ? "AND d.ai_processing_allowed = 1 AND d.status = 'ready'" : ''}
       ORDER BY d.created_at DESC LIMIT 600`,
    )
    .bind(...(options.courseId ? [owner, options.courseId] : [owner]))
    .all<{ id: string; document_id: string; ordinal: number; content: string; document_title: string }>()

  const candidates: Candidate[] = chunks.results.map((row) => ({
    kind: 'document',
    sourceId: row.document_id,
    documentId: row.document_id,
    title: row.document_title,
    ordinal: row.ordinal,
    text: row.content,
  }))

  if (options.includeNotes !== false) {
    const notes = await searchNoteContext(db, owner, { courseId: options.courseId, limit: 60 })
    for (const note of notes) {
      if (!note.body.trim()) continue
      candidates.push({ kind: 'note', sourceId: note.id, documentId: note.id, title: note.title, ordinal: 0, text: note.body.slice(0, 4000) })
    }
  }

  if (options.includeCards !== false) {
    const cards = await db
      .prepare(
        `SELECT c.id, c.front, c.back, c.deck_id, d.title AS deck_title
         FROM cards c JOIN decks d ON d.id = c.deck_id
         WHERE c.owner_sub = ? ${options.courseId ? 'AND d.course_id = ?' : ''} LIMIT 300`,
      )
      .bind(...(options.courseId ? [owner, options.courseId] : [owner]))
      .all<{ id: string; front: string; back: string; deck_id: string; deck_title: string }>()
    for (const card of cards.results) {
      candidates.push({
        kind: 'flashcard',
        sourceId: card.id,
        documentId: card.deck_id,
        title: `Flashcard · ${card.deck_title}`,
        ordinal: 0,
        text: `${card.front}\n${card.back}`,
      })
    }
  }

  const scored = candidates
    .map((candidate) => ({ candidate, value: score(candidate, terms, phrase) }))
    .filter((entry) => entry.value > 0.05)
    .sort((a, b) => b.value - a.value)
    .slice(0, limit)

  const top = scored[0]?.value ?? 0
  const strength = Math.min(1, top)
  return {
    strength,
    sources: scored.map((entry) => ({
      kind: entry.candidate.kind,
      sourceId: entry.candidate.sourceId,
      documentId: entry.candidate.documentId,
      documentTitle: entry.candidate.title,
      ordinal: entry.candidate.ordinal,
      snippet: snippet(entry.candidate.text, terms, options.snippetLength ?? 320),
    })),
  }
}

/** Human-readable context block handed to the model, numbered for citation. */
export function contextBlock(sources: TutorSource[]): string {
  if (sources.length === 0) return '(No passages from the student\'s materials matched this request.)'
  return sources
    .map((source, i) => `[${i + 1}] ${source.kind === 'document' ? 'Document' : source.kind === 'note' ? 'Note' : 'Flashcard'}: "${source.documentTitle}"${source.kind === 'document' ? ` (passage ${source.ordinal + 1})` : ''}\n${source.snippet}`)
    .join('\n\n')
}

/** Material freshness note for the Tutor when a course has been quiet. */
export function freshnessNote(lastUpload: number | null): string | null {
  if (!lastUpload) return null
  const days = Math.floor((now() - lastUpload) / 86_400_000)
  if (days < 14) return null
  return `The newest material in this course was added ${days} days ago.`
}
