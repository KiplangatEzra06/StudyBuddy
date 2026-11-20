# Phase 1 Documentation Conflict and Resolution Report

**Status:** Documentation reconciliation  
**Last updated:** 19 November 2026

## 1. Authoritative source availability

The following required source documents were not located in the repository or available workspace during this reconciliation:

| Missing source | Status |
|---|---|
| StudyBuddy Consolidated Product and Architecture Specification (Draft v2.0), 14 November 2026 | Not located |
| StudyBuddy Product Experience & UX Design Specification v1.2, 14 November 2026 | Not located |
| Blueprint 03 - Learning Studio (Finalized) | Not located |
| Blueprint 11 - Security, Privacy and Responsible AI Governance | Not located |
| Blueprint 12 - Implementation Architecture and Development Roadmap | Not located |

This report does not fabricate or claim to have reviewed the missing documents. The supplied Phase 1A task text is used only for explicit requirements stated there. Existing repository documents are used for implementation evidence and approved decisions already recorded.

## 2. Resolved repository conflicts

| Area | Conflict | Resolution |
|---|---|---|
| Tutor mode count | Older gap-analysis wording mentions six or multiple modes; current feature specification and implementation use four | Four modes are authoritative: Explain, Study, Practice and Revise |
| Activity-specific behaviours | Assignment walkthrough, check-attempt, quiz guidance and flashcard guidance could be mistaken for new modes | Represent as activity behaviours under the four approved modes |
| Assessment restrictions | Older prompt text globally prohibited completing answers | Preserve ordinary direct explanations and worked examples; retain assessed-work integrity guidance separately |
| Explicit Assessment mode | Some repository text discussed test/assessment restrictions without the finalized task-specific state | Document learner-enabled Assessment mode as hint-first, attempt-aware, feedback-oriented, visible and logged |
| Context priority | UI text was slightly different about "selected material" versus course/topic hierarchy | Standardized to passage, open document, active study set, active topic, active course, general knowledge |
| Storage | Legacy audit notes can imply browser and server are equal authorities | PostgreSQL/Neon is authoritative; IndexedDB is cache or limited offline outbox |
| Learning events | UX and consolidated event references use overlapping names | Preserve explicitly named events and define a common minimum structure; leave taxonomy/payload subtypes unresolved |
| Material status | Existing documents mention processing/security but do not define a complete Ready lifecycle | Add Uploaded, Processing, Indexed, Ready, Failed, Reprocessing and Archived as documented status states |
| Blueprint source authority | Several technical decisions depend on source files not present | Existing documents remain evidence; missing blueprints are unresolved source gaps, not inferred approvals |

## 3. Known implementation/documentation drift

- The current implementation stores Tutor history in browser IndexedDB, while the target architecture requires persistent server-owned conversations.
- Material indexing is currently browser-side lexical retrieval and has no server embedding, chunk or verified-anchor model.
- Assessment mode is not established as a persisted server-enforced state.
- Learning events do not yet have a repository-wide append-only implementation.
- The repository has no complete server material-version lifecycle.

These are implementation gaps, not changes to approved product decisions.

## 4. Documents reconciled

- `docs/UI_UX_BLUEPRINT.md`
- `docs/FEATURE_SPECIFICATIONS.md`
- `docs/TECHNICAL_ROADMAP.md`
- `docs/PHASE_1_REQUIREMENTS_TRACEABILITY.md`
- `docs/PHASE_1_DOCUMENTATION_CONFLICTS.md`
- `docs/PHASE_1_UNRESOLVED_DECISIONS.md`

## 5. Authority order

1. Missing finalized originals, once supplied and verified, take authority.
2. The supplied November 2026 reconciliation requirements preserve the explicit decisions listed in it.
3. Existing repository specifications and approved decision logs preserve completed or recorded decisions.
4. Repository code describes current implementation, not approval.
