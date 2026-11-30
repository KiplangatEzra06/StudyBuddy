export interface Env {
  NODE_ENV: string
  PORT: number
  APP_ORIGIN: string | null
  SESSION_SECRET: string
  FILES_DIR: string
  AI_BASE_URL?: string
  AI_API_KEY?: string
  AI_MODEL?: string
  AI_PROVIDER?: string
  ADMIN_EMAILS?: string
  ALLOW_FIRST_ACCOUNT_ADMIN?: string
  BACKUP_TOKEN?: string
  // Attached at boot so the services keep their existing shape.
  FILES?: import('./files').FileStore
}

export type AuthUser = {
  sub: string
  name: string | null
  email: string | null
  picture: string | null
  email_verified?: boolean
}

export type Account = {
  sub: string
  username: string
  email: string | null
  name: string | null
  picture: string | null
  role: 'student' | 'admin'
  status: 'pending' | 'active' | 'suspended'
  approved_at: number | null
  approved_by: string | null
  last_seen_at: number
  created_at: number
}
