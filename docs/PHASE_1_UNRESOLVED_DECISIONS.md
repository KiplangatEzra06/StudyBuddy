# Phase 1 Unresolved Decisions Register

**Status:** Register only; no unresolved item is approved  
**Last updated:** 19 November 2026

| ID | Unresolved decision | Why unresolved | Required evidence or approval | Current safe interpretation |
|---|---|---|---|---|
| UR-01 | Final consolidated v2.0 and UX v1.2 source wording | Source files were not located | Supply and review both documents | Use explicit decisions in the reconciliation task only |
| UR-02 | Final Blueprint 03/11/12 wording | Individual blueprints were not located | Supply and review each blueprint | Do not infer final sections or override repository records |
| UR-03 | Learning-event type names and payload fields beyond the explicit minimum | Specifications leave the taxonomy open | Owner-approved event taxonomy and schema version | Preserve explicit events and common minimum fields; no detailed subtype taxonomy |
| UR-04 | Final overlap between "question answered", "quiz attempted" and "Tutor question asked" | Reconciliation asks to preserve overlaps | Source-specific taxonomy decision | Record as distinct or linked events only when payload/entity evidence supports it |
| UR-05 | Material chunk size, overlap and retrieval algorithm | Not defined in available documents | Product/privacy/quality decision | No implementation assumption; preserve citation accuracy |
| UR-06 | Embedding provider, model and dimension | Not defined in available documents | Provider/architecture approval | Record selected model and version; no provider behavior claimed |
| UR-07 | External-AI restriction inheritance for derived chunks, conversations and cached copies | Final file policy details are unavailable | Governance and storage approval | Never send a source marked restricted; resolve derived-copy behavior before implementation |
| UR-08 | Offline outbox scope and conflict policy | Not finalized in available docs | Offline workflow examples and conflict acceptance | IndexedDB remains cache/outbox only; no generic sync assumption |
| UR-09 | Assessment-mode state persistence and retention | UI requirements specify logging; storage details are unresolved | Privacy/retention/product approval | Visible state is task-specific; do not silently extend it |
| UR-10 | Assessment-disable event payload and retention | Task requires logging only | Schema and privacy decision | Append owner/type/timestamp/entity refs/schema version at minimum |
| UR-11 | Mastery/profile derivation from learning events | Activity must not establish mastery | Approved learning model and evaluation | Events support history only; no mastery claim |
| UR-12 | Exact context-snapshot content and redaction fields | Immutable snapshots are required, but payload details are open | Privacy and storage schema approval | Snapshot scope and source references are mandatory; payload minimization remains required |
| UR-13 | Material duplicate policy for content hashes | Duplicate detection is required; merge/replace behavior is unresolved | Product approval and migration review | Detect and display duplicates; do not silently merge versions |
| UR-14 | Reprocessing, archive and deletion lifecycle | States are named but transitions are not finalized | Storage/lifecycle approval | No automatic deletion or widening retrieval |
| UR-15 | Long-term backup and provider retention for materials/conversations | No approved detailed retention policy in repository evidence | P6/privacy decision | Preserve existing behavior; do not add automatic training or reuse |
