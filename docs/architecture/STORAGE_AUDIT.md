# Storage Audit

## Executive summary

The approved target is PostgreSQL/backend authority for all private workspace records, including domains currently stored only in IndexedDB. IndexedDB/localStorage may provide account-scoped caches, drafts, and explicitly designed offline queues, but are never authoritative for private workspace data. The current implementation remains a transitional hybrid and does not yet satisfy the approved multi-user target; migration requires a separately authorized plan.

## Current PostgreSQL implementation

`db/pool.js` creates a `pg.Pool` using `DATABASE_URL`; startup requires the URL. No ORM was identified. The frozen application baseline defines:

| Table | Current contents / relationship |
|---|---|
| `session` | `connect-pg-simple` session store |
| `decks` | Deck names; no user ownership column |
| `cards` | Card content, schedule/review fields and metadata; `deck_id` references `decks` with cascade delete |
| `reviews` | Review events referencing cards with cascade delete |
| `assignment_workspaces` | Composite key `(owner_id, assignment_id)`; JSON assignment snapshot, brief metadata, extracted text/status |

Newly tracked databases also have `studybuddy_schema_migrations`, maintained by the explicit migration runner. Existing databases do not receive this ledger until their baseline is verified and explicitly adopted.

Other observed database facts:

- Indexes cover due dates, topic/deck, soft deletion, review card/time, session expiry, and assignment owner/update time.
- Assignment brief requests validate file bytes, but original bytes are not retained in PostgreSQL or identified external object storage.
- AI output is not generally persisted by generation endpoints; cards are persisted when explicitly saved/imported.
- Cards/decks/reviews are not multi-user scoped; assignment workspaces use an owner key derived from the configured username.

## Migration and recovery

- The original `db/schema.sql` is now a compatibility pointer. The authoritative frozen baseline is `db/migrations/0001_initial_schema.sql`; future changes belong in sequential SQL migration files.
- `db/migration-runner.js` tracks applied versions and SHA-256 checksums in PostgreSQL, uses an advisory lock, applies migrations transactionally where supported, and exposes explicit `status`, `up`, and controlled `adopt` commands. `npm start` does not run migrations.
- Adoption verifies expected baseline tables, columns/types/nullability, constraints, and indexes before recording the baseline; it does not execute baseline SQL or modify application records.
- Migration integration coverage is separate from unit tests and requires `TEST_MIGRATION_DATABASE_URL` to reference a dedicated non-production database through a direct (non-pooled) endpoint. It creates and drops only a uniquely named isolated schema; provider-default database names are permitted, but the database must be verified as test-only before execution.
- The user directed using the available Neon Free-plan six-hour history window for Phase 1. A manual snapshot restored to a separate branch in about 108 seconds, but the restored test database had no application records; application-data recovery and end-to-end RTO remain Unverified. No paid recovery service or schedule was enabled.
- Production migrations, baseline adoption, restore, deployment, and production database changes remain unauthorized without separate explicit approval.

Risks: migration-ledger adoption must be verified against each existing schema; transactional rollback does not cover every PostgreSQL operation; recovery capability is unknown until provider plan verification and an isolated restore drill.

## Current IndexedDB and localStorage implementation

`frontend/services/storage.js` uses the browser-native IndexedDB API (there is no `idb` package dependency). It opens one database, `margin-db`, with one object store, `kv`, and stores whole values by string key. Keys include:

- `documents`, `notes`, `classes`, `assignments`
- `quizResults`, `timerSessions`, `tutorConversations`
- `deletedRecords`, note/notebook metadata
- `flashcards-local-backup` and migration-related values

UI preferences use `localStorage`. This is not a normalized domain schema and no general offline operation queue/sync protocol was found. Approved future use of IndexedDB includes local caches and queued operations; queues, replay, conflict handling and idempotency are not established in the current code.

Storage helper behavior is significant: `idbSet`/`idbSetMany` catch failures, log a warning and return `false`; `idbGet` returns `undefined` on failure as well as for a missing key. Callers must inspect save outcomes and, where needed, distinguish unavailable storage from a missing record.

## Current ownership matrix

| Data | Current store | Current implementation authority / concern |
|---|---|---|
| Login sessions | PostgreSQL | Server authoritative |
| Decks, cards, review scheduling/history | PostgreSQL | Server authoritative for current app flow; records not multi-user scoped |
| Classes and ordinary assignments | IndexedDB | Browser-local only; no general server CRUD |
| Assignment brief workspace | PostgreSQL snapshot plus local assignment record | Dual representation; explicit source-of-truth/update/delete behavior must be retained |
| Documents and notes | IndexedDB | Browser-local; AI generation may consume selected content but does not generally persist generated output server-side |
| Quiz history, timer sessions, Tutor conversations | IndexedDB | Browser-local, not server-synced |
| UI preferences | localStorage | Browser-specific |
| Original assignment brief file bytes | Not retained by server | Only validated in request; decide whether durable file retrieval is required |
| Embeddings/vector index | Not present | No vector database or embedding schema identified |

## Documents, retrieval, OCR and files

- Document UI/data handling is in `frontend/features/documents.js` and `frontend/services/storage.js`.
- Tutor material chunking, indexing and retrieval currently occur in `frontend/features/tutor-sources.js` in the browser. Selected references are included with the Tutor request; this is not server-managed retrieval or a vector database.
- Assignment brief upload validation is a server request; `assignment_workspaces` stores metadata and extracted/pasted text, not original bytes.
- OCR is not implemented and is explicitly deferred beyond v1. Keep document processing extensible for OCR later; do not introduce it as Phase 1 work without approval.
- Ownership links between original files, extracted text, metadata, chunks and future embeddings are not yet represented as a server-side model.

## Migration and offline-sync risks

1. Migrating local notes/documents/classes/assignments/quizzes/timer/Tutor data requires inventorying actual record shapes and IDs, export/backup, idempotent import, validation, count/content verification, and rollback.
2. Do not clear IndexedDB until cloud data has been verified and a rollback decision approved.
3. Ordinary assignment records are local while assignment briefs can save a PostgreSQL snapshot; update/delete conflict rules need definition before either representation changes.
4. Flashcard legacy migration needs to preserve backup and retry behavior; the completion marker must not be written before successful import.
5. Any future queued operations need stable IDs, idempotency, retry bounds, conflict policy, deletion/tombstone semantics, and user-visible failure/recovery.
6. If multi-user access is introduced, add ownership to all relevant records and enforce it on every read/write before exposing cross-account access.
7. File retention/deletion must propagate to extracted text, chunks, indexes, caches and backups if those stores are later added.

## Recommendations and unresolved choices

- Preserve the approved P3-MU requirement: PostgreSQL is authoritative for all private workspace records; IndexedDB provides only account-scoped cache/draft/queue behavior.
- Do not describe current local-only features as the target architecture. Migrate each private domain through a separately approved, tested implementation plan.
- Create an explicit ownership/lifecycle contract for every feature, including cache namespace, session verification, account-switch cleanup, pending-request handling, offline queue ownership, and conflict behavior.
- Decide on versioned migrations and backup/recovery verification before adding production schema expansion.
- Resolve whether uploaded assignment files must be retrievable, then choose retention/storage accordingly.
- Define offline queue and conflict behavior only when a specific synchronization feature is approved.

## Approved P3-MU architecture; not implemented

The P3-MU audit confirms that current IndexedDB keys and local preferences are origin-wide. Decisions A/B approve server-authoritative private data and account isolation within one browser profile; per-account key prefixes/logout reset alone are not authorization or protection from local inspection. Implement owner-scoped server resources with IndexedDB as cache. The consolidated target, acceptance plan, security review, source audit, and migration sequence are in `MULTI_USER_ARCHITECTURE_SPEC.md`, `MULTI_USER_TEST_PLAN.md`, `MULTI_USER_SECURITY_REVIEW.md`, `MULTI_USER_EXPANSION_SPEC.md`, and `MULTI_USER_MIGRATION_PLAN.md`. The decisions are approved architecture, not implemented behavior; no schema or storage behavior is changed by this note.
