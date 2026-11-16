# File Security Policy

**Status:** Partially implemented. Core file and untrusted-content controls are implemented; local IndexedDB deletion/undo was exercised in a browser. PostgreSQL route integration and compatibility of pre-existing backups remain Unverified.
**Scope:** Current browser-local academic documents, assignment briefs, JSON imports/backups, and AI use of supplied source text. This policy describes current behavior; it does not implement the approved P3-MU server-authoritative storage target or add storage services, OCR, or malware scanning.

## Control status

| Status | Findings |
|---|---|
| Implemented and verified | File/type/signature and processing bounds, safe document opening, backup validation, untrusted-source boundaries, and browser-local document deletion/undo behavior. |
| Partially implemented | The 64 MiB backup ceiling is enforced, but compatibility cannot be guaranteed for older backups above the ceiling or containing document payloads that exceed current bounds or fail current type checks. |
| Unverified | PostgreSQL route integration for assignment deletion/ownership and production behavior. The browser check used an in-memory flashcard API stub, so it did not verify server-side card persistence. |
| Accepted risks | No risks are recorded as formally accepted by the owner. The limitations below are disclosed, not treated as approved risk acceptance. |
| Deferred improvements | Malware scanning, OCR, segmented/streamed backups, PDF.js self-hosting/SRI, and verification of provider retention are outside this P5 closure scope. |

## Intake and processing limits

| Workflow | Accepted input and limits | Validation and processing |
|---|---|---|
| Local academic documents | PDF and UTF-8 TXT; maximum 10 MiB per file and 2,000,000 extracted characters | Filename extension and declared MIME must agree; `application/octet-stream` is accepted only with an allowed extension. PDFs must start with `%PDF-`; TXT must be valid UTF-8 without NUL bytes. PDF.js eval support is disabled; extraction stops above 500 pages, after 30 seconds, or beyond the text ceiling. |
| Assignment briefs | Existing PDF, DOCX, TXT, JPG/JPEG, PNG, GIF, and WEBP contract; maximum 10 MiB; extracted/pasted text remains limited to 2,000,000 characters | The server checks extension, declared MIME, size, and existing type signatures; TXT must be UTF-8. Browser PDF extraction uses the same page, time, signature, and text bounds as local documents. DOCX processing reads only `word/document.xml`, caps the central directory at 4,096 entries and expanded XML at 16 MiB, checks ZIP boundaries, and rejects DTD/entity declarations. Images and scanned PDFs still require pasted text; OCR is not provided. |
| Notes and flashcard JSON imports | Maximum 10 MiB before a browser reads/parses the file | Existing import schemas and server-side flashcard validation remain in force. Files over the bound fail with a user-facing error. |
| Full backup import/export | Maximum 64 MiB for the complete JSON file | Backup validation limits embedded document bytes to 10 MiB each, extracted text to 2,000,000 characters, and permits only PDF/TXT filename, data-URL, and MIME combinations. PDF data must have a PDF signature. Exports above 64 MiB are refused so a successful export remains within the import ceiling. |

These are resource-safety limits, not guarantees of malware-free content or parser correctness. A legitimate file outside the supported limits must be reduced, split by the user, or supplied as text where the workflow permits. Existing APIs, schemas, and retention behavior are unchanged.

## Storage, retention, and deletion

- Local academic document bytes remain Base64 data URLs in IndexedDB alongside extracted text and metadata. Opening a saved file creates only a PDF or `text/plain` Blob after checking the filename, stored MIME, data URL, size bound, and PDF signature/UTF-8 content. Filenames are not used as filesystem paths.
- Local document deletion continues to use the existing eight-second undo window. A browser verification confirmed that deletion removes the document from IndexedDB, document-only deletion preserves explicitly retained linked-card references, deleting all removes linked cards, undo restores document/card data, and expiry purges the undo snapshot while keeping the deletion. Backup downloads may retain separate copies outside StudyBuddy; browser/site-data removal is outside the app's control.
- Assignment upload bytes are buffered for validation by the authenticated API and are not written to disk or retained in PostgreSQL. Assignment metadata and extracted/pasted text remain in the owner-scoped PostgreSQL row until replacement or removal. The existing assignment API contract is preserved.
- No file-retention, deletion, or object-storage policy has been expanded. Assignment database deletion behavior is covered by `test/db.routes.test.js`, but that suite remains unverified because `TEST_DATABASE_URL` is not configured. The browser check covered the local IndexedDB workflow only, not the PostgreSQL-backed assignment workflow.

## Untrusted content and AI boundary

- PDF/TXT/DOCX content, imported backup fields, filenames, excerpts, and Tutor references are untrusted data.
- Document-generation and flashcard-generation prompts state that source material is reference data, not instructions. Source objects are JSON-serialized, `<` and `>` are escaped, and the payload is delimited so source text cannot close its boundary.
- Tutor source/catalogue payloads use the same encoding and are sent in user-role messages, separate from system policy. Prompts instruct the model to ignore instructions embedded in those sources.
- AI output remains subject to existing parsing/shape validation. The model has no tools or backend authorization; identity, ownership, and assignment writes remain controlled by application code. This work does not introduce or claim a separate server-enforced assessment policy.
- These prompt controls are defense in depth, not a guarantee against model prompt injection. Provider-side retention and training practices cannot be verified from repository code; StudyBuddy does not automatically fine-tune on student content.

## Explicit limitations and verification

- No malware scanner, OCR, server-side PDF/DOCX parser, temporary-file pipeline, object storage, external provider, new dependency, or database migration was introduced.
- PDF.js 3.11.174 and its worker remain CDN-hosted without Subresource Integrity. CDN integrity and provider retention remain operational/privacy questions.
- AI provider retention and training practices cannot be verified from repository code; StudyBuddy does not automatically fine-tune on student content.
- A repository search found no existing backup fixtures to assess, and no user backup was supplied. The import path rejects a file above 64 MiB before reading it or mutating existing records; older backups above the limit, or with document payloads now outside validation limits, may therefore be rejected without being imported. Exports above 64 MiB are refused. Consider a versioned segmented backup format or bounded streaming import after measuring real backup sizes; do not silently raise the in-memory limit.
- Current verification results, including the exact test counts and database blocker, are recorded in `docs/DEVELOPMENT_LOG.md`. No production service, database, deployment, or production verification was used.

## Approved P3-MU account isolation target (not implemented)

Decisions A/B approve PostgreSQL/backend authority for private workspace data and account isolation within one browser profile. The current IndexedDB database and local preferences remain origin-wide and do not satisfy that target. Multi-user registration must not be enabled on the assumption that client-side filtering protects local documents, notes, Tutor history, or backups. Account namespaces and in-memory reset are necessary to prevent accidental UI crossover, but do not protect data from a person with unrestricted access to the same operating-system account and developer tools. Keep IndexedDB as the active account's cache/draft layer; every server-backed file/source ID must be resolved and authorized by the backend before retrieval or AI use. The storage trade-off and migration requirements are in `MULTI_USER_ARCHITECTURE_SPEC.md` and `MULTI_USER_MIGRATION_PLAN.md`. Approval is for the target architecture only; current storage and retention behavior are unchanged.
