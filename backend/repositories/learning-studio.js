async function appendLearningEvent(query, event) {
  return query(
    `INSERT INTO learning_events (
       id, owner_id, event_type, occurred_at, schema_version,
       entity_refs, payload, idempotency_key
     ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb, $8)
     ON CONFLICT (owner_id, idempotency_key)
     DO NOTHING
     RETURNING id`,
    [
      event.id,
      event.ownerId,
      event.eventType,
      event.occurredAt,
      event.schemaVersion,
      JSON.stringify(event.entityRefs || {}),
      JSON.stringify(event.payload || {}),
      event.idempotencyKey || null
    ],
    'learning event append'
  );
}

async function upsertTutorConversation(query, conversation) {
  return query(
    `INSERT INTO tutor_conversations (
       id, owner_id, title, mode, created_at, updated_at
     ) VALUES ($1, $2, $3, $4, $5, $6)
     ON CONFLICT (id) DO UPDATE SET
       title = CASE WHEN tutor_conversations.owner_id = EXCLUDED.owner_id
                    THEN EXCLUDED.title ELSE tutor_conversations.title END,
       mode = CASE WHEN tutor_conversations.owner_id = EXCLUDED.owner_id
                   THEN EXCLUDED.mode ELSE tutor_conversations.mode END,
       updated_at = CASE WHEN tutor_conversations.owner_id = EXCLUDED.owner_id
                         THEN EXCLUDED.updated_at ELSE tutor_conversations.updated_at END
     RETURNING id, owner_id, title, mode, created_at, updated_at`,
    [
      conversation.id,
      conversation.ownerId,
      conversation.title,
      conversation.mode,
      conversation.createdAt,
      conversation.updatedAt
    ],
    'Tutor conversation upsert'
  );
}

async function appendTutorMessage(query, message) {
  return query(
    `INSERT INTO tutor_messages (
       id, owner_id, conversation_id, role, content, mode, retry_of_message_id, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
     ON CONFLICT (id) DO UPDATE SET
       content = CASE WHEN tutor_messages.owner_id = EXCLUDED.owner_id
                      THEN tutor_messages.content ELSE tutor_messages.content END
     RETURNING id`,
    [
      message.id,
      message.ownerId,
      message.conversationId,
      message.role,
      message.content,
      message.mode || null,
      message.retryOfMessageId || null,
      message.createdAt
    ],
    'Tutor message append'
  );
}

async function insertContextSnapshot(query, snapshot) {
  return query(
    `INSERT INTO tutor_context_snapshots (
       id, owner_id, conversation_id, message_id, mode, scope_type,
       scope_source_id, scope_course, material_ids, chunk_ids,
       source_metadata, schema_version, created_at
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10::jsonb, $11::jsonb, $12, $13)
     ON CONFLICT (message_id, owner_id) DO NOTHING
     RETURNING id`,
    [
      snapshot.id,
      snapshot.ownerId,
      snapshot.conversationId,
      snapshot.messageId,
      snapshot.mode,
      snapshot.scopeType,
      snapshot.scopeSourceId || null,
      snapshot.scopeCourse || null,
      JSON.stringify(snapshot.materialIds || []),
      JSON.stringify(snapshot.chunkIds || []),
      JSON.stringify(snapshot.sourceMetadata || {}),
      snapshot.schemaVersion,
      snapshot.createdAt
    ],
    'Tutor context snapshot insert'
  );
}

async function listTutorConversations(query, ownerId) {
  return query(
    `SELECT c.id, c.title, c.mode, c.created_at, c.updated_at,
            COALESCE(
              json_agg(
                json_build_object(
                  'id', m.id,
                  'role', m.role,
                  'content', m.content,
                  'mode', m.mode,
                  'retryOfMessageId', m.retry_of_message_id,
                  'createdAt', m.created_at
                ) ORDER BY m.created_at
              ) FILTER (WHERE m.id IS NOT NULL),
              '[]'::json
            ) AS messages
       FROM tutor_conversations c
       LEFT JOIN tutor_messages m
         ON m.conversation_id = c.id AND m.owner_id = c.owner_id
       WHERE c.owner_id = $1
       GROUP BY c.id
       ORDER BY c.updated_at DESC`,
    [ownerId],
    'Tutor conversation list'
  );
}

async function upsertStudyMaterial(query, material) {
  return query(
    `INSERT INTO study_materials (
       id, owner_id, content_hash, version, status, title, mime_type, file_size,
       extracted_text, failure_reason, external_ai_restricted,
       embedding_model, embedding_model_version, embedding_dimension, updated_at
     ) VALUES (
       $1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, now()
     )
     ON CONFLICT (id) DO UPDATE SET
       content_hash = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                            THEN EXCLUDED.content_hash ELSE study_materials.content_hash END,
       version = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                      THEN EXCLUDED.version ELSE study_materials.version END,
       status = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                     THEN EXCLUDED.status ELSE study_materials.status END,
       title = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                    THEN EXCLUDED.title ELSE study_materials.title END,
       mime_type = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                        THEN EXCLUDED.mime_type ELSE study_materials.mime_type END,
       file_size = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                        THEN EXCLUDED.file_size ELSE study_materials.file_size END,
       extracted_text = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                             THEN EXCLUDED.extracted_text ELSE study_materials.extracted_text END,
       failure_reason = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                             THEN EXCLUDED.failure_reason ELSE study_materials.failure_reason END,
       external_ai_restricted = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                                     THEN EXCLUDED.external_ai_restricted ELSE study_materials.external_ai_restricted END,
       embedding_model = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                              THEN EXCLUDED.embedding_model ELSE study_materials.embedding_model END,
       embedding_model_version = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                                      THEN EXCLUDED.embedding_model_version ELSE study_materials.embedding_model_version END,
       embedding_dimension = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                                  THEN EXCLUDED.embedding_dimension ELSE study_materials.embedding_dimension END,
       updated_at = CASE WHEN study_materials.owner_id = EXCLUDED.owner_id
                         THEN now() ELSE study_materials.updated_at END
     RETURNING id, owner_id, content_hash, version, status, title, mime_type, file_size,
               extracted_text, failure_reason, external_ai_restricted,
               embedding_model, embedding_model_version, embedding_dimension,
               created_at, updated_at`,
    [
      material.id,
      material.ownerId,
      material.contentHash,
      material.version,
      material.status,
      material.title,
      material.mimeType,
      material.fileSize,
      material.extractedText,
      material.failureReason,
      material.externalAiRestricted,
      material.embeddingModel,
      material.embeddingModelVersion,
      material.embeddingDimension
    ],
    'Study material upsert'
  );
}

async function findStudyMaterialByHash(query, ownerId, contentHash) {
  return query(
    `SELECT id, content_hash, version, status, title
       FROM study_materials
      WHERE owner_id = $1 AND content_hash = $2
      LIMIT 1`,
    [ownerId, contentHash],
    'Study material duplicate lookup'
  );
}

async function insertStudyMaterialChunk(query, chunk) {
  return query(
    `INSERT INTO study_material_chunks (
       id, owner_id, material_id, material_version, chunk_index, text,
       start_character, end_character, page_number, verified
     ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
     ON CONFLICT (material_id, material_version, chunk_index) DO NOTHING
     RETURNING id`,
    [
      chunk.id,
      chunk.ownerId,
      chunk.materialId,
      chunk.materialVersion,
      chunk.chunkIndex,
      chunk.text,
      chunk.startCharacter,
      chunk.endCharacter,
      chunk.pageNumber,
      chunk.verified
    ],
    'Study material chunk insert'
  );
}

module.exports = {
  appendLearningEvent,
  upsertTutorConversation,
  appendTutorMessage,
  insertContextSnapshot,
  listTutorConversations,
  upsertStudyMaterial,
  findStudyMaterialByHash,
  insertStudyMaterialChunk
};
