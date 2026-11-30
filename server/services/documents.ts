// Document ingestion: store privately, extract text, chunk for retrieval.
//
// OCR is intentionally out of scope for v1. A PDF that carries no text layer is
// recorded as `unsupported` with an explicit message; we never report text that
// was not actually extracted. The pipeline is split into
//   detect -> store -> extract -> chunk -> index
// so an OCR stage can be inserted after `extract` without changing storage,
// retrieval or the Tutor.

import { unzipSync } from 'fflate'

import { colorFor, id, now, parseJson } from '../db'
import type { DocumentDetail, DocumentKind, DocumentStatus, DocumentSummary } from '../../src/shared/types'

const MAX_BYTES = 25 * 1024 * 1024
const MAX_EXTRACT_CHARS = 400_000

export const SUPPORTED = [
  { mime: 'application/pdf', kind: 'pdf' as const, label: 'PDF' },
  { mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', kind: 'docx' as const, label: 'Word document' },
  { mime: 'application/vnd.openxmlformats-officedocument.presentationml.presentation', kind: 'pptx' as const, label: 'PowerPoint' },
  { mime: 'text/plain', kind: 'txt' as const, label: 'Text' },
  { mime: 'text/markdown', kind: 'md' as const, label: 'Markdown' },
  { mime: 'text/csv', kind: 'csv' as const, label: 'CSV' },
]

export function kindFor(name: string, mime: string): DocumentKind {
  const ext = name.toLowerCase().split('.').pop() ?? ''
  if (ext === 'pdf' || mime === 'application/pdf') return 'pdf'
  if (ext === 'docx') return 'docx'
  if (ext === 'pptx') return 'pptx'
  if (ext === 'txt') return 'txt'
  if (ext === 'md' || ext === 'markdown') return 'md'
  if (ext === 'csv') return 'csv'
  return 'other'
}

export function validateUpload(name: string, mime: string, size: number): { kind: DocumentKind; ok: boolean; reason?: string } {
  const kind = kindFor(name, mime)
  if (size <= 0) return { kind, ok: false, reason: 'The file is empty.' }
  if (size > MAX_BYTES) return { kind, ok: false, reason: 'Files are limited to 25 MB in v1.' }
  if (kind === 'other') return { kind, ok: false, reason: 'Supported formats are PDF, DOCX, PPTX, TXT, Markdown and CSV.' }
  return { kind, ok: true }
}

// --- extraction ------------------------------------------------------------

function normaliseText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/\u0000/g, '')
    .replace(/\u00a0/g, ' ')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{4,}/g, '\n\n\n')
    .trim()
    .slice(0, MAX_EXTRACT_CHARS)
}

/** Word and PowerPoint are zipped XML; a small, dependency-light text pull. */
function textFromOfficeXml(files: Record<string, Uint8Array>, path: string): string {
  const bytes = files[path]
  if (!bytes) return ''
  const xml = new TextDecoder().decode(bytes)
  return xml
    .replace(/<w:p[^>]*>/g, '\n')
    .replace(/<a:p>/g, '\n')
    .replace(/<\/w:p>/g, '\n')
    .replace(/<\/a:p>/g, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/[ \t]{2,}/g, ' ')
}

async function extractPdf(bytes: ArrayBuffer): Promise<{ text: string; pages: number }> {
  const { extractText, getDocumentProxy } = await import('unpdf')
  const doc = await getDocumentProxy(new Uint8Array(bytes))
  const result = await extractText(doc, { mergePages: true })
  const text = Array.isArray(result.text) ? result.text.join('\n\n') : result.text
  return { text: normaliseText(text), pages: result.totalPages ?? doc.numPages ?? 1 }
}

export async function extractDocument(
  kind: DocumentKind,
  name: string,
  bytes: ArrayBuffer,
): Promise<{ text: string; pages: number | null; status: DocumentStatus; message: string | null }> {
  try {
    if (kind === 'txt' || kind === 'md' || kind === 'csv') {
      const text = normaliseText(new TextDecoder().decode(bytes))
      return text
        ? { text, pages: null, status: 'ready', message: null }
        : { text: '', pages: null, status: 'unsupported', message: 'The file contains no readable text.' }
    }
    if (kind === 'docx' || kind === 'pptx') {
      const files = unzipSync(new Uint8Array(bytes))
      if (kind === 'docx') {
        const text = normaliseText(textFromOfficeXml(files, 'word/document.xml'))
        return text
          ? { text, pages: null, status: 'ready', message: null }
          : { text: '', pages: null, status: 'unsupported', message: 'No text could be read from this document.' }
      }
      const slides = Object.keys(files)
        .filter((path) => /^ppt\/slides\/slide\d+\.xml$/.test(path))
        .sort((a, b) => Number(a.match(/\d+/)?.[0]) - Number(b.match(/\d+/)?.[0]))
      const text = normaliseText(slides.map((path) => textFromOfficeXml(files, path)).join('\n\n'))
      return text
        ? { text, pages: slides.length || null, status: 'ready', message: null }
        : { text: '', pages: null, status: 'unsupported', message: 'No text could be read from these slides.' }
    }
    if (kind === 'pdf') {
      const { text, pages } = await extractPdf(bytes)
      if (!text) {
        return {
          text: '',
          pages,
          status: 'unsupported',
          message: 'This PDF has no text layer (likely a scan). OCR is not part of v1, so it cannot be searched or used by the Tutor yet.',
        }
      }
      return { text, pages, status: 'ready', message: null }
    }
    return { text: '', pages: null, status: 'unsupported', message: `Unsupported file type: ${name}` }
  } catch (error) {
    return {
      text: '',
      pages: null,
      status: 'failed',
      message: error instanceof Error ? `Extraction failed: ${error.message.slice(0, 180)}` : 'Extraction failed.',
    }
  }
}

// --- chunking --------------------------------------------------------------

export interface Chunk {
  ordinal: number
  content: string
}

/**
 * Splits extracted text on paragraph boundaries into ~900 character passages
 * with a small overlap, so a retrieved passage can be quoted meaningfully.
 */
export function chunkText(text: string, target = 900, overlap = 120): Chunk[] {
  const paragraphs = text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
  const chunks: Chunk[] = []
  let buffer = ''
  const flush = () => {
    const content = buffer.trim()
    if (content.length > 40) chunks.push({ ordinal: chunks.length, content })
    buffer = content.length > overlap ? content.slice(-overlap) : ''
  }
  for (const paragraph of paragraphs) {
    if (paragraph.length > target * 1.6) {
      if (buffer.trim()) flush()
      for (let i = 0; i < paragraph.length; i += target - overlap) {
        const piece = paragraph.slice(i, i + target).trim()
        if (piece.length > 40) chunks.push({ ordinal: chunks.length, content: piece })
      }
      continue
    }
    if (buffer.length + paragraph.length + 2 > target && buffer.trim()) flush()
    buffer += (buffer ? '\n\n' : '') + paragraph
  }
  const tail = buffer.trim()
  if (tail.length > 40) chunks.push({ ordinal: chunks.length, content: tail })
  return chunks.slice(0, 2000)
}

// --- persistence -----------------------------------------------------------

type Row = Record<string, unknown>

const DOC_SELECT = `
  SELECT d.*, c.title AS course_title, c.color AS course_color,
    (SELECT COUNT(*) FROM document_chunks ch WHERE ch.document_id = d.id) AS chunk_count,
    (SELECT e.id FROM exam_papers e WHERE e.document_id = d.id LIMIT 1) AS exam_id
  FROM documents d LEFT JOIN courses c ON c.id = d.course_id`

export function mapDocument(r: Row, excerpt = ''): DocumentDetail {
  return {
    id: r.id as string,
    courseId: (r.course_id as string | null) ?? null,
    courseTitle: (r.course_title as string | null) ?? null,
    courseColor: (r.course_color as string | null) ?? null,
    title: r.title as string,
    kind: r.kind as DocumentKind,
    mime: r.mime as string,
    bytes: Number(r.bytes ?? 0),
    status: r.status as DocumentStatus,
    statusMessage: (r.status_message as string | null) ?? null,
    aiProcessingAllowed: r.ai_processing_allowed === 1,
    pageCount: r.page_count === null || r.page_count === undefined ? null : Number(r.page_count),
    extractedChars: Number(r.extracted_chars ?? 0),
    chunkCount: Number(r.chunk_count ?? 0),
    tags: parseJson<string[]>(r.tags_json, []),
    excerpt,
    extractable: r.status === 'ready',
    examPaperId: (r.exam_id as string | null) ?? null,
    createdAt: Number(r.created_at),
    updatedAt: Number(r.updated_at),
  }
}

export function toSummary(doc: DocumentDetail): DocumentSummary {
  const { excerpt: _excerpt, extractable: _extractable, examPaperId: _examPaperId, ...rest } = doc
  void _excerpt
  void _extractable
  void _examPaperId
  return rest
}

export async function listDocuments(db: D1Database, owner: string, filters: { courseId?: string | null; query?: string; status?: string } = {}): Promise<DocumentSummary[]> {
  const where = ['d.owner_sub = ?']
  const params: unknown[] = [owner]
  if (filters.courseId) {
    where.push('d.course_id = ?')
    params.push(filters.courseId)
  }
  if (filters.status) {
    where.push('d.status = ?')
    params.push(filters.status)
  }
  if (filters.query) {
    where.push('(LOWER(d.title) LIKE ? OR LOWER(COALESCE(d.text, \'\')) LIKE ?)')
    const like = `%${filters.query.toLowerCase()}%`
    params.push(like, like)
  }
  const rows = await db
    .prepare(`${DOC_SELECT} WHERE ${where.join(' AND ')} ORDER BY d.created_at DESC LIMIT 200`)
    .bind(...params)
    .all<Row>()
  return rows.results.map((r) => toSummary(mapDocument(r)))
}

export async function getDocument(db: D1Database, owner: string, documentId: string): Promise<DocumentDetail | null> {
  const row = await db.prepare(`${DOC_SELECT} WHERE d.owner_sub = ? AND d.id = ?`).bind(owner, documentId).first<Row>()
  if (!row) return null
  const excerpt = String(row.text ?? '').slice(0, 1400)
  return mapDocument(row, excerpt)
}

export async function storeDocument(
  env: { FILES?: R2Bucket },
  db: D1Database,
  owner: string,
  input: { file: File; title: string; courseId: string | null; tags: string[] },
): Promise<DocumentDetail> {
  if (!env.FILES) {
    throw Object.assign(new Error('No file storage is attached yet. Add R2 storage named FILES and redeploy.'), { status: 503 })
  }
  const docId = id()
  const t = now()
  const kind = kindFor(input.file.name, input.file.type)
  const key = `${owner}/documents/${docId}/${sanitiseName(input.file.name)}`
  await env.FILES.put(key, input.file.stream(), {
    httpMetadata: { contentType: input.file.type || 'application/octet-stream' },
    customMetadata: { owner, documentId: docId },
  })
  await db
    .prepare(
      `INSERT INTO documents (id, owner_sub, course_id, title, kind, mime, bytes, r2_key, status, status_message, page_count, extracted_chars, text, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'processing', NULL, NULL, 0, NULL, ?, ?, ?)`,
    )
    .bind(
      docId,
      owner,
      input.courseId,
      input.title,
      kind,
      input.file.type || kind,
      input.file.size,
      key,
      JSON.stringify(input.tags),
      t,
      t,
    )
    .run()

  const bytes = await input.file.arrayBuffer()
  const extracted = await extractDocument(kind, input.file.name, bytes)
  const chunks = extracted.status === 'ready' ? chunkText(extracted.text) : []
  const statements = [
    db
      .prepare(
        `UPDATE documents SET status = ?, status_message = ?, page_count = ?, extracted_chars = ?, text = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`,
      )
      .bind(extracted.status, extracted.message, extracted.pages, extracted.text.length, extracted.text, now(), owner, docId),
    ...chunks.map((chunk) =>
      db
        .prepare(`INSERT INTO document_chunks (id, owner_sub, document_id, course_id, ordinal, content) VALUES (?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, docId, input.courseId, chunk.ordinal, chunk.content),
    ),
  ]
  for (let i = 0; i < statements.length; i += 40) await db.batch(statements.slice(i, i + 40))
  const doc = await getDocument(db, owner, docId)
  return doc as DocumentDetail
}

function sanitiseName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '-').slice(0, 80) || 'file'
}

export async function deleteDocument(env: { FILES?: R2Bucket }, db: D1Database, owner: string, documentId: string): Promise<boolean> {
  const row = await db.prepare(`SELECT r2_key FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, documentId).first<{ r2_key: string }>()
  if (!row) return false
  await db.batch([
    db.prepare(`DELETE FROM document_chunks WHERE owner_sub = ? AND document_id = ?`).bind(owner, documentId),
    db.prepare(`DELETE FROM exam_questions WHERE owner_sub = ? AND exam_id IN (SELECT id FROM exam_papers WHERE document_id = ?)`).bind(owner, documentId),
    db.prepare(`DELETE FROM exam_papers WHERE owner_sub = ? AND document_id = ?`).bind(owner, documentId),
    db.prepare(`DELETE FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, documentId),
  ])
  if (env.FILES) await env.FILES.delete(row.r2_key)
  return true
}

/** Re-extracts a stored document (useful after a processing failure). */
export async function reprocessDocument(env: { FILES?: R2Bucket }, db: D1Database, owner: string, documentId: string): Promise<DocumentDetail | null> {
  const row = await db.prepare(`SELECT * FROM documents WHERE owner_sub = ? AND id = ?`).bind(owner, documentId).first<Row>()
  if (!row || !env.FILES) return null
  const object = await env.FILES.get(row.r2_key as string)
  if (!object) return null
  const bytes = await object.arrayBuffer()
  const kind = row.kind as DocumentKind
  await db.prepare(`UPDATE documents SET status = 'processing', status_message = NULL WHERE owner_sub = ? AND id = ?`).bind(owner, documentId).run()
  const extracted = await extractDocument(kind, row.title as string, bytes)
  const chunks = extracted.status === 'ready' ? chunkText(extracted.text) : []
  await db.batch([
    db.prepare(`DELETE FROM document_chunks WHERE owner_sub = ? AND document_id = ?`).bind(owner, documentId),
    db.prepare(`UPDATE documents SET status = ?, status_message = ?, page_count = ?, extracted_chars = ?, text = ?, updated_at = ? WHERE owner_sub = ? AND id = ?`).bind(
      extracted.status,
      extracted.message,
      extracted.pages,
      extracted.text.length,
      extracted.text,
      now(),
      owner,
      documentId,
    ),
  ])
  for (let i = 0; i < chunks.length; i += 40) {
    await db.batch(
      chunks.slice(i, i + 40).map((chunk) =>
        db
          .prepare(`INSERT INTO document_chunks (id, owner_sub, document_id, course_id, ordinal, content) VALUES (?, ?, ?, ?, ?, ?)`)
          .bind(id(), owner, documentId, (row.course_id as string | null) ?? null, chunk.ordinal, chunk.content),
      ),
    )
  }
  return getDocument(db, owner, documentId)
}

export function documentColor(title: string): string {
  return colorFor(title)
}
