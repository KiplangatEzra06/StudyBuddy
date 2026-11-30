// The services were written against the D1/R2 bindings. These aliases keep that
// code source-compatible while the implementation is PostgreSQL and disk.

import type { SqlDatabase, SqlStatement } from './db'
import type { FileStore } from './files'

declare global {
  type D1Database = SqlDatabase
  type D1PreparedStatement = SqlStatement
  type R2Bucket = FileStore
}

export {}
