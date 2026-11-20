# Phase 1 Requirements Traceability Matrix

**Status:** Documentation reconciliation  
**Phase:** 1A  
**Last updated:** 19 November 2026

| Requirement | Source | Specification section | Phase | Acceptance test |
|---|---|---|---|---|
| Exactly Explain, Study, Practice and Revise are selectable | User reconciliation task; finalized repository Tutor specifications | `UI_UX_BLUEPRINT.md` 10.1; `FEATURE_SPECIFICATIONS.md` 10.1 | 1A | P1A-01 / UX-01 |
| Assignment, quiz and flashcard behaviours stay inside the four modes | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.1; `TECHNICAL_ROADMAP.md` 7.2 | 1A | P1A-02 / UX-02 |
| Assessment mode is opt-in, hint-first, attempt-aware and visibly labelled | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.2; `FEATURE_SPECIFICATIONS.md` 10.1 | 1A | P1A-03 / UX-07 |
| Disabling Assessment mode is logged | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.2 | 1A | P1A-03 / UX-08 |
| Context priority is passage, document, study set, topic, course, general knowledge | User reconciliation task; repository Tutor specification | `UI_UX_BLUEPRINT.md` 10.3; `FEATURE_SPECIFICATIONS.md` 10.2 | 1A | P1A-12 / UX-04 to UX-06 |
| Scope is resolved before retrieval and the narrowest scope wins | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.3 | 1A | P1A-12 / UX-05 |
| Scope never widens without learner approval | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.3 | 1A | P1A-12 / UX-05 |
| External-AI-restricted materials are excluded | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.3 | 1A | Restricted-material provider-payload test |
| Provider receives only relevant content and the learner question | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.3 | 1A | Provider-payload allowlist test |
| Citations resolve to verified source chunks | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.3; `TECHNICAL_ROADMAP.md` 7.3 | 1A | P1A-14 / UX-12 |
| Material opened/finished generates learning events | User reconciliation task and UX v1.2 requirement | `FEATURE_SPECIFICATIONS.md` 10.3 | 1A | P1A-05 |
| Flashcard reviewed generates a learning event | User reconciliation task and UX v1.2 requirement | `FEATURE_SPECIFICATIONS.md` 10.3 | 1A | P1A-06 |
| Quiz attempted generates a learning event | User reconciliation task and UX v1.2 requirement | `FEATURE_SPECIFICATIONS.md` 10.3 | 1A | P1A-06 |
| Tutor question generates a learning event | User reconciliation task and UX v1.2 requirement | `FEATURE_SPECIFICATIONS.md` 10.3 | 1A | P1A-04 |
| Assignment step completed generates a learning event | User reconciliation task and UX v1.2 requirement | `FEATURE_SPECIFICATIONS.md` 10.3 | 1A | P1A-07 |
| Study session start/end generate learning events | User reconciliation task and UX v1.2 requirement | `FEATURE_SPECIFICATIONS.md` 10.3 | 1A | P1A-04 |
| Learning events are append-only | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.4 | 1A | P1A-08 |
| Common event fields include owner, timestamp, type, entity refs and schema version | User reconciliation task | `FEATURE_SPECIFICATIONS.md` 10.3; `TECHNICAL_ROADMAP.md` 7.4 | 1A | Event schema test |
| Note-created and broader event references remain represented but unresolved | Consolidated v2.0 reconciliation request | `FEATURE_SPECIFICATIONS.md` 10.3 | 1A | Taxonomy review; no production behavior inferred |
| PostgreSQL/Neon is authoritative | Approved P3-MU and repository architecture | `TECHNICAL_ROADMAP.md` 5 and 7.5 | 1A/target migration | Persistence authority tests |
| IndexedDB is cache or limited outbox | Approved P3-MU and repository architecture | `TECHNICAL_ROADMAP.md` 5 and 7.5 | 1A/target migration | Cache/outbox authority test |
| Conversations/messages are persistent entities | Consolidated user reconciliation task | `UI_UX_BLUEPRINT.md` 10.4; `TECHNICAL_ROADMAP.md` 7.5 | 1A | P1A-15 |
| Each message has an immutable context snapshot | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.4; `TECHNICAL_ROADMAP.md` 7.5 | 1A | P1A-13 |
| Tutor panel and Learning Studio share conversation state | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.5 | 1A | P1A-15 |
| Material lifecycle is Uploaded to Processing to Indexed to Ready | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.6; `TECHNICAL_ROADMAP.md` 7.5 | 1A | P1A-09/P1A-10 |
| Failed, Reprocessing and Archived states are supported | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.6 | 1A | P1A-11 |
| Ready requires extraction, chunking, embedding and anchor verification | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.5 | 1A | P1A-10 |
| Material versions, chunks and page/character anchors exist | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.5 | 1A | Material metadata and chunk tests |
| Embedding model, version and dimension are recorded | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.5 | 1A | Embedding metadata test |
| Processing status and failure reasons support retry | User reconciliation task | `UI_UX_BLUEPRINT.md` 10.6 | 1A | P1A-11 |
| Content hashes detect duplicates | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.5 | 1A | Duplicate upload test |
| External-AI restriction is stored and enforced per material | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.3/7.5 | 1A | Restricted-material test |
| OCR is deferred beyond v1 | Repository and reconciliation constraints | `TECHNICAL_ROADMAP.md` 7.5 | Deferred | No OCR test or implementation |
| Desktop, tablet and mobile layouts are preserved | Existing UI/UX blueprint | `UI_UX_BLUEPRINT.md` 10.7 | 1A redesign constraints | UX-13 |
| WCAG 2.2 AA and managed keyboard/focus behavior | Existing UI/UX blueprint | `UI_UX_BLUEPRINT.md` 10.7 | 1A | UX-14 and accessibility audit |
| Existing Tutor functionality remains compatible | User reconciliation task | `TECHNICAL_ROADMAP.md` 7.6 | 1A | P1A-16 / full suite |
