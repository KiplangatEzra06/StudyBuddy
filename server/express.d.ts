import type { Account, AuthUser } from './env'
import type { SqlDatabase } from './db'

declare global {
  namespace Express {
    interface Request {
      db: SqlDatabase
      user: AuthUser
      account: Account
    }
  }
}

export {}
