// Private file storage on the local filesystem. It exposes the same small
// surface the services used from object storage (put/get/delete/list), so the
// document, export and backup code is unchanged. The directory must live
// outside the web root and is never served directly: downloads go through an
// owner-checked route.

import { mkdir, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'

type PutBody = Uint8Array | ArrayBuffer | string | ReadableStream<Uint8Array> | Blob

export interface StoredObject {
  arrayBuffer(): Promise<ArrayBuffer>
  body: ReadableStream<Uint8Array>
  size: number
}

export class FileStore {
  private readonly root: string

  constructor(directory: string) {
    this.root = path.resolve(directory)
  }

  private absolute(key: string): string {
    const target = path.resolve(this.root, key)
    if (target !== this.root && !target.startsWith(this.root + path.sep)) {
      throw new Error('Refusing to touch a path outside the storage directory.')
    }
    return target
  }

  async init(): Promise<void> {
    await mkdir(this.root, { recursive: true })
  }

  async put(key: string, body: PutBody, _options?: { httpMetadata?: { contentType?: string }; customMetadata?: Record<string, string> }): Promise<void> {
    const target = this.absolute(key)
    await mkdir(path.dirname(target), { recursive: true })
    if (typeof body === 'string') {
      await writeFile(target, body, 'utf8')
      return
    }
    if (body instanceof Blob) {
      await writeFile(target, new Uint8Array(await body.arrayBuffer()))
      return
    }
    if (body instanceof Uint8Array) {
      await writeFile(target, body)
      return
    }
    if (body instanceof ArrayBuffer) {
      await writeFile(target, new Uint8Array(body))
      return
    }
    const bytes = new Uint8Array(await new Response(body).arrayBuffer())
    await writeFile(target, bytes)
  }

  async get(key: string): Promise<StoredObject | null> {
    const target = this.absolute(key)
    try {
      const info = await stat(target)
      if (!info.isFile()) return null
      const bytes = await readFile(target)
      return {
        size: info.size,
        arrayBuffer: async () => bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer,
        body: new Blob([new Uint8Array(bytes)]).stream() as ReadableStream<Uint8Array>,
      }
    } catch {
      return null
    }
  }

  async bytes(key: string): Promise<Uint8Array | null> {
    try {
      return await readFile(this.absolute(key))
    } catch {
      return null
    }
  }

  filename(key: string): string {
    return this.absolute(key)
  }

  async delete(keys: string | string[]): Promise<void> {
    for (const key of Array.isArray(keys) ? keys : [keys]) {
      await rm(this.absolute(key), { force: true })
    }
  }

  /** Cursor-based listing, mirroring the object-store contract used upstream. */
  async list(options: { prefix?: string; cursor?: string } = {}): Promise<{ objects: { key: string }[]; truncated: boolean; cursor?: string }> {
    const prefix = options.prefix ?? ''
    const pageSize = 500
    const start = options.cursor ? Number(options.cursor) : 0
    const keys: string[] = []
    const walk = async (relative: string): Promise<void> => {
      const entries = await readdir(path.join(this.root, relative), { withFileTypes: true }).catch(() => [])
      for (const entry of entries) {
        const child = path.join(relative, entry.name)
        if (entry.isDirectory()) await walk(child)
        else keys.push(child.split(path.sep).join('/'))
      }
    }
    await walk('')
    const matched = keys.filter((key) => key.startsWith(prefix)).sort()
    const slice = matched.slice(start, start + pageSize)
    return {
      objects: slice.map((key) => ({ key })),
      truncated: start + pageSize < matched.length,
      cursor: start + pageSize < matched.length ? String(start + pageSize) : undefined,
    }
  }
}
