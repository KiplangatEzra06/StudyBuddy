-- Preserve the previous native-JavaScript schema before creating account-scoped tables.
-- Legacy records remain readable in the legacy_* tables, and core flashcard data is
-- converted into the new account-scoped tables.
DO $$
BEGIN
  IF to_regclass('public.cards') IS NOT NULL AND to_regclass('public.legacy_cards') IS NULL THEN
    ALTER TABLE cards RENAME TO legacy_cards;
  END IF;
  IF to_regclass('public.decks') IS NOT NULL AND to_regclass('public.legacy_decks') IS NULL THEN
    ALTER TABLE decks RENAME TO legacy_decks;
  END IF;
  IF to_regclass('public.reviews') IS NOT NULL AND to_regclass('public.legacy_reviews') IS NULL THEN
    ALTER TABLE reviews RENAME TO legacy_reviews;
  END IF;
  IF to_regclass('public.tutor_messages') IS NOT NULL AND to_regclass('public.legacy_tutor_messages') IS NULL THEN
    ALTER TABLE tutor_messages RENAME TO legacy_tutor_messages;
  END IF;
END
$$;

-- Initial schema for the PostgreSQL deployment of StudyBuddy.
-- Timestamps are integer milliseconds since the epoch (BIGINT).

CREATE TABLE accounts (
  sub TEXT PRIMARY KEY,
  username TEXT NOT NULL,
  email TEXT,
  name TEXT,
  picture TEXT,
  password_hash TEXT,
  role TEXT NOT NULL DEFAULT 'student',
  status TEXT NOT NULL DEFAULT 'pending',
  approved_at BIGINT,
  approved_by TEXT,
  suspended_at BIGINT,
  last_seen_at BIGINT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX accounts_username ON accounts (username);
CREATE INDEX accounts_status ON accounts (status, created_at);

CREATE TABLE sessions (
  token TEXT PRIMARY KEY,
  sub TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  expires_at BIGINT NOT NULL
);
CREATE INDEX sessions_sub ON sessions (sub);
CREATE INDEX sessions_expires ON sessions (expires_at);

CREATE TABLE platform_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at BIGINT NOT NULL
);

CREATE TABLE courses (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  title TEXT NOT NULL,
  code TEXT,
  term TEXT,
  instructor TEXT,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#6d5efc',
  topics_json TEXT NOT NULL DEFAULT '[]',
  archived INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX courses_owner ON courses (owner_sub, archived, updated_at DESC);

CREATE TABLE documents (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  course_id TEXT,
  title TEXT NOT NULL,
  kind TEXT NOT NULL,
  mime TEXT NOT NULL,
  bytes BIGINT NOT NULL DEFAULT 0,
  r2_key TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'queued',
  status_message TEXT,
  page_count INTEGER,
  extracted_chars INTEGER NOT NULL DEFAULT 0,
  text TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX documents_owner ON documents (owner_sub, created_at DESC);
CREATE INDEX documents_course ON documents (owner_sub, course_id);

CREATE TABLE document_chunks (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  document_id TEXT NOT NULL,
  course_id TEXT,
  ordinal INTEGER NOT NULL,
  content TEXT NOT NULL
);
CREATE INDEX chunks_document ON document_chunks (document_id, ordinal);
CREATE INDEX chunks_owner ON document_chunks (owner_sub, course_id);

CREATE TABLE notes (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  course_id TEXT,
  document_id TEXT,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  pinned INTEGER NOT NULL DEFAULT 0,
  tags_json TEXT NOT NULL DEFAULT '[]',
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX notes_owner ON notes (owner_sub, updated_at DESC);
CREATE INDEX notes_course ON notes (owner_sub, course_id);

CREATE TABLE decks (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  course_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  color TEXT NOT NULL DEFAULT '#6d5efc',
  last_studied_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX decks_owner ON decks (owner_sub, updated_at DESC);

CREATE TABLE cards (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  front TEXT NOT NULL,
  back TEXT NOT NULL,
  hint TEXT,
  tags_json TEXT NOT NULL DEFAULT '[]',
  position INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX cards_deck ON cards (owner_sub, deck_id, position);

CREATE TABLE card_state (
  card_id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  ease DOUBLE PRECISION NOT NULL DEFAULT 2.5,
  interval_days DOUBLE PRECISION NOT NULL DEFAULT 0,
  reps INTEGER NOT NULL DEFAULT 0,
  lapses INTEGER NOT NULL DEFAULT 0,
  due_at BIGINT,
  last_reviewed_at BIGINT,
  correct INTEGER NOT NULL DEFAULT 0,
  incorrect INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX card_state_owner ON card_state (owner_sub, deck_id);

CREATE TABLE reviews (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  card_id TEXT NOT NULL,
  deck_id TEXT NOT NULL,
  course_id TEXT,
  rating TEXT NOT NULL,
  correct INTEGER NOT NULL,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
CREATE INDEX reviews_owner ON reviews (owner_sub, created_at DESC);

CREATE TABLE quizzes (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  course_id TEXT,
  title TEXT NOT NULL,
  description TEXT,
  time_limit_sec INTEGER,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX quizzes_owner ON quizzes (owner_sub, updated_at DESC);

CREATE TABLE quiz_questions (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  prompt TEXT NOT NULL,
  options_json TEXT NOT NULL DEFAULT '[]',
  answer TEXT NOT NULL,
  explanation TEXT,
  topic TEXT,
  points INTEGER NOT NULL DEFAULT 1,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX quiz_questions_quiz ON quiz_questions (quiz_id, position);

CREATE TABLE quiz_attempts (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  quiz_id TEXT NOT NULL,
  course_id TEXT,
  started_at BIGINT NOT NULL,
  finished_at BIGINT,
  score DOUBLE PRECISION NOT NULL DEFAULT 0,
  max_score DOUBLE PRECISION NOT NULL DEFAULT 0,
  duration_ms INTEGER NOT NULL DEFAULT 0,
  timed INTEGER NOT NULL DEFAULT 0,
  needs_review INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX attempts_owner ON quiz_attempts (owner_sub, started_at DESC);

CREATE TABLE quiz_answers (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  attempt_id TEXT NOT NULL,
  question_id TEXT NOT NULL,
  topic TEXT,
  response TEXT NOT NULL DEFAULT '',
  awarded DOUBLE PRECISION,
  correct INTEGER,
  feedback TEXT,
  created_at BIGINT NOT NULL
);
CREATE INDEX answers_attempt ON quiz_answers (attempt_id);

CREATE TABLE assignments (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  course_id TEXT,
  title TEXT NOT NULL,
  details TEXT,
  due_at BIGINT,
  priority TEXT NOT NULL DEFAULT 'medium',
  status TEXT NOT NULL DEFAULT 'todo',
  completed_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX assignments_owner ON assignments (owner_sub, status, due_at);

CREATE TABLE activity (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  kind TEXT NOT NULL,
  label TEXT NOT NULL,
  course_id TEXT,
  minutes INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
CREATE INDEX activity_owner ON activity (owner_sub, created_at DESC);

CREATE TABLE tutor_threads (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  course_id TEXT,
  mode TEXT NOT NULL,
  title TEXT NOT NULL,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX threads_owner ON tutor_threads (owner_sub, updated_at DESC);

CREATE TABLE tutor_messages (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  thread_id TEXT NOT NULL,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  mode TEXT,
  grounding TEXT,
  sources_json TEXT NOT NULL DEFAULT '[]',
  provider TEXT,
  created_at BIGINT NOT NULL
);
CREATE INDEX messages_thread ON tutor_messages (thread_id, created_at);

CREATE TABLE tutor_memory (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  domain TEXT NOT NULL,
  key TEXT NOT NULL,
  value TEXT NOT NULL,
  weight DOUBLE PRECISION NOT NULL DEFAULT 0.5,
  updated_at BIGINT NOT NULL
);
CREATE UNIQUE INDEX memory_unique ON tutor_memory (owner_sub, domain, key);

CREATE TABLE tutor_usage (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  thread_id TEXT,
  provider TEXT NOT NULL,
  model TEXT NOT NULL,
  prompt_tokens INTEGER NOT NULL DEFAULT 0,
  completion_tokens INTEGER NOT NULL DEFAULT 0,
  created_at BIGINT NOT NULL
);
CREATE INDEX usage_owner ON tutor_usage (owner_sub, created_at DESC);

CREATE TABLE exam_papers (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  course_id TEXT NOT NULL,
  document_id TEXT,
  title TEXT NOT NULL,
  year INTEGER,
  verified INTEGER NOT NULL DEFAULT 0,
  verified_at BIGINT,
  created_at BIGINT NOT NULL,
  updated_at BIGINT NOT NULL
);
CREATE INDEX exams_owner ON exam_papers (owner_sub, course_id);

CREATE TABLE exam_questions (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  exam_id TEXT NOT NULL,
  course_id TEXT NOT NULL,
  ordinal INTEGER NOT NULL,
  text TEXT NOT NULL,
  topic TEXT,
  marks INTEGER,
  kind TEXT NOT NULL DEFAULT 'unknown'
);
CREATE INDEX exam_questions_exam ON exam_questions (exam_id, ordinal);
CREATE INDEX exam_questions_course ON exam_questions (owner_sub, course_id, topic);

CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'info',
  title TEXT NOT NULL,
  body TEXT,
  href TEXT,
  read_at BIGINT,
  created_at BIGINT NOT NULL
);
CREATE INDEX notifications_owner ON notifications (owner_sub, read_at, created_at DESC);

CREATE TABLE audit_log (
  id TEXT PRIMARY KEY,
  actor_sub TEXT NOT NULL,
  action TEXT NOT NULL,
  target TEXT,
  detail_json TEXT,
  created_at BIGINT NOT NULL
);
CREATE INDEX audit_created ON audit_log (created_at DESC);

CREATE TABLE exports (
  id TEXT PRIMARY KEY,
  owner_sub TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'workspace',
  bytes BIGINT NOT NULL DEFAULT 0,
  tables INTEGER NOT NULL DEFAULT 0,
  r2_key TEXT,
  created_at BIGINT NOT NULL
);
CREATE INDEX exports_owner ON exports (owner_sub, created_at DESC);

CREATE TABLE backups (
  id TEXT PRIMARY KEY,
  r2_key TEXT NOT NULL,
  bytes BIGINT NOT NULL DEFAULT 0,
  tables INTEGER NOT NULL DEFAULT 0,
  rows INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'complete',
  trigger TEXT NOT NULL DEFAULT 'manual',
  created_at BIGINT NOT NULL
);

INSERT INTO accounts (
  sub, username, role, status, last_seen_at, created_at, updated_at
)
VALUES (
  'legacy-account',
  'legacy',
  'admin',
  'active',
  (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT,
  (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT,
  (EXTRACT(EPOCH FROM clock_timestamp()) * 1000)::BIGINT
)
ON CONFLICT (sub) DO NOTHING;

INSERT INTO decks (
  id, owner_sub, title, description, color, created_at, updated_at
)
SELECT
  'legacy-deck-' || d.id::TEXT,
  'legacy-account',
  d.name,
  NULL,
  '#6d5efc',
  (EXTRACT(EPOCH FROM d.created_at) * 1000)::BIGINT,
  (EXTRACT(EPOCH FROM d.created_at) * 1000)::BIGINT
FROM legacy_decks AS d
ON CONFLICT (id) DO NOTHING;

INSERT INTO cards (
  id, owner_sub, deck_id, front, back, hint, tags_json, position, created_at, updated_at
)
SELECT
  'legacy-card-' || c.id::TEXT,
  'legacy-account',
  'legacy-deck-' || c.deck_id::TEXT,
  c.front,
  c.back,
  NULL,
  '[]',
  0,
  (EXTRACT(EPOCH FROM c.created_at) * 1000)::BIGINT,
  (EXTRACT(EPOCH FROM c.created_at) * 1000)::BIGINT
FROM legacy_cards AS c
ON CONFLICT (id) DO NOTHING;

INSERT INTO card_state (
  card_id, owner_sub, deck_id, ease, interval_days, reps, lapses,
  due_at, last_reviewed_at, correct, incorrect
)
SELECT
  'legacy-card-' || c.id::TEXT,
  'legacy-account',
  'legacy-deck-' || c.deck_id::TEXT,
  c.ease_factor::DOUBLE PRECISION,
  c.interval_days::DOUBLE PRECISION,
  c.repetitions,
  0,
  (EXTRACT(EPOCH FROM c.due_at) * 1000)::BIGINT,
  NULL,
  CASE WHEN c.mastered THEN 1 ELSE 0 END,
  0
FROM legacy_cards AS c
ON CONFLICT (card_id) DO NOTHING;

INSERT INTO reviews (
  id, owner_sub, card_id, deck_id, course_id, rating, correct, duration_ms, created_at
)
SELECT
  'legacy-review-' || r.id::TEXT,
  'legacy-account',
  'legacy-card-' || r.card_id::TEXT,
  'legacy-deck-' || c.deck_id::TEXT,
  NULL,
  CASE
    WHEN r.quality >= 5 THEN 'easy'
    WHEN r.quality >= 4 THEN 'good'
    WHEN r.quality >= 3 THEN 'hard'
    ELSE 'again'
  END,
  CASE WHEN r.score >= 1 THEN 1 ELSE 0 END,
  COALESCE(r.response_ms, 0),
  (EXTRACT(EPOCH FROM r.reviewed_at) * 1000)::BIGINT
FROM legacy_reviews AS r
JOIN legacy_cards AS c ON c.id = r.card_id
ON CONFLICT (id) DO NOTHING;
