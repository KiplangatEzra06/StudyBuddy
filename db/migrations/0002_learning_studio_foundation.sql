-- STUDYBUDDY-DESTRUCTIVE-CHANGE-REVIEWED

CREATE TABLE IF NOT EXISTS learning_events (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  event_type TEXT NOT NULL,
  occurred_at TIMESTAMPTZ NOT NULL,
  schema_version INTEGER NOT NULL DEFAULT 1,
  entity_refs JSONB NOT NULL DEFAULT '{}'::jsonb,
  payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, idempotency_key)
);

CREATE INDEX IF NOT EXISTS learning_events_owner_occurred_idx
  ON learning_events (owner_id, occurred_at DESC);
CREATE INDEX IF NOT EXISTS learning_events_owner_type_idx
  ON learning_events (owner_id, event_type);

CREATE OR REPLACE FUNCTION prevent_learning_event_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Learning events are append-only';
END;
$$;

DROP TRIGGER IF EXISTS learning_events_append_only_update ON learning_events;
CREATE TRIGGER learning_events_append_only_update
BEFORE UPDATE ON learning_events
FOR EACH ROW EXECUTE FUNCTION prevent_learning_event_mutation();

DROP TRIGGER IF EXISTS learning_events_append_only_delete ON learning_events;
CREATE TRIGGER learning_events_append_only_delete
BEFORE DELETE ON learning_events
FOR EACH ROW EXECUTE FUNCTION prevent_learning_event_mutation();

CREATE TABLE IF NOT EXISTS tutor_conversations (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  title TEXT NOT NULL DEFAULT 'New chat',
  mode TEXT NOT NULL DEFAULT 'study'
    CHECK (mode IN ('explain', 'study', 'practice', 'revise')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id)
);

CREATE INDEX IF NOT EXISTS tutor_conversations_owner_updated_idx
  ON tutor_conversations (owner_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS tutor_messages (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  role TEXT NOT NULL CHECK (role IN ('user', 'assistant')),
  content TEXT NOT NULL,
  mode TEXT CHECK (mode IN ('explain', 'study', 'practice', 'revise')),
  retry_of_message_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (id, owner_id),
  FOREIGN KEY (conversation_id, owner_id)
    REFERENCES tutor_conversations(id, owner_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS tutor_messages_conversation_created_idx
  ON tutor_messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS tutor_context_snapshots (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  conversation_id TEXT NOT NULL,
  message_id TEXT NOT NULL,
  mode TEXT NOT NULL CHECK (mode IN ('explain', 'study', 'practice', 'revise')),
  scope_type TEXT NOT NULL,
  scope_source_id TEXT,
  scope_course TEXT,
  material_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  chunk_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  source_metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  schema_version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (message_id, owner_id),
  FOREIGN KEY (conversation_id, owner_id)
    REFERENCES tutor_conversations(id, owner_id) ON DELETE CASCADE,
  FOREIGN KEY (message_id, owner_id)
    REFERENCES tutor_messages(id, owner_id) ON DELETE CASCADE
);

CREATE OR REPLACE FUNCTION prevent_context_snapshot_mutation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Tutor context snapshots are immutable';
END;
$$;

DROP TRIGGER IF EXISTS tutor_context_snapshots_append_only_update ON tutor_context_snapshots;
CREATE TRIGGER tutor_context_snapshots_append_only_update
BEFORE UPDATE ON tutor_context_snapshots
FOR EACH ROW EXECUTE FUNCTION prevent_context_snapshot_mutation();

DROP TRIGGER IF EXISTS tutor_context_snapshots_append_only_delete ON tutor_context_snapshots;
CREATE TRIGGER tutor_context_snapshots_append_only_delete
BEFORE DELETE ON tutor_context_snapshots
FOR EACH ROW EXECUTE FUNCTION prevent_context_snapshot_mutation();

CREATE TABLE IF NOT EXISTS study_materials (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  content_hash TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  status TEXT NOT NULL DEFAULT 'uploaded'
    CHECK (status IN ('uploaded', 'processing', 'indexed', 'ready', 'failed', 'reprocessing', 'archived')),
  title TEXT,
  mime_type TEXT,
  file_size BIGINT,
  extracted_text TEXT,
  failure_reason TEXT,
  external_ai_restricted BOOLEAN NOT NULL DEFAULT false,
  embedding_model TEXT,
  embedding_model_version TEXT,
  embedding_dimension INTEGER,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (owner_id, id)
);

CREATE UNIQUE INDEX IF NOT EXISTS study_materials_owner_hash_idx
  ON study_materials (owner_id, content_hash)
  WHERE content_hash IS NOT NULL;
CREATE INDEX IF NOT EXISTS study_materials_owner_status_idx
  ON study_materials (owner_id, status);

CREATE TABLE IF NOT EXISTS study_material_chunks (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL,
  material_id TEXT NOT NULL,
  material_version INTEGER NOT NULL,
  chunk_index INTEGER NOT NULL,
  text TEXT NOT NULL,
  start_character INTEGER,
  end_character INTEGER,
  page_number INTEGER,
  verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (material_id, owner_id)
    REFERENCES study_materials(id, owner_id) ON DELETE CASCADE,
  UNIQUE (material_id, material_version, chunk_index)
);
