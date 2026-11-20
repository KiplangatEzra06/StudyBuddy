# StudyBuddy UI/UX Blueprint

**Version:** 1.2 reconciliation update  
**Planning baseline:** 14 November 2026  
**Last reconciled:** 19 November 2026  
**Target transformation:** December 2026  
**Direction:** Reimagine the complete experience

## 1. Design objective

Create a coherent learning environment that feels like one product rather than a collection of disconnected tools. The redesign should improve navigation, task flow, clarity, and responsiveness—not merely change colors or add animation.

## 2. Experience model: hybrid

### Personal workspace
The home experience should answer:
- What should I focus on now?
- What is coming up?
- Where did I leave off?
- What learning activity needs attention?

Potential modules:
- Today's overview
- Upcoming assignments
- Continue learning
- Recent notes and documents
- Study activity
- Suggested next action

Use real user data. Avoid filling the dashboard with decorative metrics that do not help the learner act.

### Dedicated workspaces
Each major feature should have a focused environment:
- Notes
- Documents
- Courses and assignments
- Flashcards
- Quiz
- AI Tutor
- Calendar
- Focus and progress

A workspace should make its primary task obvious and keep secondary actions discoverable.

### Contextual assistance
AI assistance should appear where it is useful:
- selected note or document;
- current course;
- quiz review;
- flashcard creation;
- assignment planning.

Avoid persistent AI panels that consume space when they are not relevant.

## 3. Information architecture

Start with a clear hierarchy:

1. **Home** — overview and next actions.
2. **Learn** — courses, notes, documents, tutor.
3. **Practice** — flashcards and quizzes.
4. **Plan** — assignments and calendar.
5. **Progress** — study history and learning summaries.
6. **Settings** — account and preferences.

This is a proposed grouping, not a requirement to rename every existing route. Validate it against actual usage and implementation constraints before committing.

## 4. Key user journeys

### Journey A: Resume studying
Home → Continue learning → Course or material → Tutor/practice → Save progress.

### Journey B: Prepare for an assignment
Home → Upcoming assignment → Course context → Notes/documents → Study plan → Calendar.

### Journey C: Turn material into practice
Document or note → Select material → Generate draft flashcards or quiz → Review/edit → Save → Practise.

### Journey D: Review performance
Progress → Identify topic needing attention → Open related material → Revise or practise.

## 5. December design process

### Phase 1: discovery
- Capture current application screens and navigation.
- Identify duplicated, hidden, or confusing actions.
- Test critical workflows.
- Record mobile and desktop constraints.
- Separate UX problems from backend/data problems.

**Deliverable:** UX audit and prioritized problem list.

### Phase 2: user journeys and information architecture
- Define primary navigation.
- Map the journeys above.
- Identify shared patterns and feature-specific needs.
- Define empty, loading, error, and success states.

**Deliverable:** sitemap, user-flow diagrams, and screen inventory.

### Phase 3: wireframes
- Dashboard/home.
- Main navigation and responsive menu.
- Feature workspace templates.
- AI tutor conversation and context selection.
- Forms, dialogs, search, filters, and empty states.

**Deliverable:** low-fidelity wireframes.

### Phase 4: visual system
Define:
- color tokens and semantic states;
- typography scale;
- spacing and layout rules;
- border, radius, and elevation;
- buttons, inputs, cards, navigation, dialogs, tables, and notifications;
- icon usage and motion principles.

**Deliverable:** design system and high-fidelity prototype.

### Phase 5: implementation
- Build shared shell and reusable components first.
- Implement responsive behavior.
- Migrate feature screens incrementally.
- Preserve routes and existing functionality unless a change is explicitly approved.
- Connect every interactive control to real behavior.

**Deliverable:** implemented redesign in reviewable increments.

### Phase 6: validation
- Test desktop, tablet, and mobile layouts.
- Test keyboard navigation and focus visibility.
- Verify contrast and readable text sizes.
- Test empty, loading, error, and success states.
- Run regression checks on existing workflows.

**Deliverable:** UX acceptance report and release checklist.

## 6. Visual and interaction principles

- Calm, focused visual hierarchy.
- Clear primary action per screen.
- Consistent spacing and typography.
- restrained use of color for meaning.
- Responsive layouts rather than scaled-down desktop pages.
- Motion should communicate state or hierarchy, not distract.
- Keep content density appropriate to the task.
- Use accessible labels, focus states, and keyboard interactions.

## 7. Component patterns to standardize

- Application shell and navigation
- Page header and breadcrumbs
- Search and filter controls
- Cards and list rows
- Forms and validation messages
- Dialogs and confirmation flows
- Toasts and inline status messages
- Empty states
- Loading skeletons
- Error and retry states
- Responsive tables or list alternatives

## 8. UX acceptance criteria

A redesigned screen is ready when:
- its primary task is immediately understandable;
- key actions are discoverable;
- all visible controls work;
- responsive behavior is intentional;
- loading, empty, error, and success states exist;
- keyboard and accessibility basics are covered;
- the screen preserves relevant existing capabilities;
- it has been checked against the real application workflow.

## 9. Design decision log

Record each significant change with date, problem, chosen direction, alternatives, impact on existing workflows, and implementation status. Do not treat a visual preference as validated user need without evidence.

## 10. November 2026 Tutor and Learning Studio reconciliation

This section reconciles the UI/UX blueprint with the approved Tutor, connected-learning, persistence and accessibility decisions for Phase 1. It does not replace the product or architecture specifications.

### 10.1 Tutor modes

The Tutor has exactly four selectable modes:

| Mode | Interaction |
|---|---|
| Explain | Clear, progressive explanations and relevant examples; complete worked examples may be shown when educationally appropriate |
| Study | Structured exploration, concept connections and continuity with the active study context |
| Practice | Relevant questions and exercises, hints, attempted-answer feedback and progressive difficulty |
| Revise | Recall prompts, summaries and reinforcement based on available material and interaction context |

Assignment walkthrough, check-my-attempt, quiz guidance and flashcard guidance are activity-specific behaviours within these modes. They are not selectable modes.

- Assignment context plus Explain or Study supports a guided walkthrough.
- Assignment context plus Practice supports hints and feedback on an attempted answer.
- Quiz context uses Practice or Revise for questions, review and recall.
- Flashcard context uses Practice or Revise for review prompts and recall support.
- The selected mode remains active across subsequent messages and retries unless the learner changes it.
- Existing conversations without mode metadata use Study.

### 10.2 Assessment integrity and Assessment mode

Ordinary tutoring is adaptive:

- Conceptual questions receive direct explanations.
- Worked-example requests receive complete examples when educationally appropriate.
- Practice questions may allow attempts before solutions are revealed.
- Learner attempts receive constructive feedback.
- The system must not complete assessed work dishonestly on the learner's behalf.

Assessment mode is a learner-enabled, task-specific guided-assistance state, not a fifth Tutor mode and not enforcement.

When enabled for a specific assessment:

1. A visible banner identifies the assessment and explains that Assessment mode is on.
2. Guidance starts with hints rather than the final answer.
3. The Tutor requests a learner attempt.
4. Feedback explains the attempt and suggests the next step.
5. Switching Assessment mode off is logged as an assessment-state event.

The UI must distinguish hints, requested attempts and feedback from ordinary direct answers. Assessment mode must not silently persist to another assessment or conversation.

### 10.3 Tutor context and citations

Determine scope before retrieval. Apply this hierarchy; the narrowest applicable scope wins:

1. Selected passage
2. Open document
3. Active study set
4. Active topic
5. Active course
6. General academic knowledge

Rules:

- Do not widen scope silently or merge unrelated materials.
- A context scope indicator is always visible above or beside the chat.
- If no student material applies, label the answer "General academic knowledge; not grounded in your materials."
- Materials marked "Do not send to external AI" are excluded before provider assembly.
- Send only the relevant retrieved content and learner question to the chat provider.
- Source labels must resolve to stored material chunks and character/page anchors.
- Never invent or imply a citation.
- A context change starts a visible divider in the conversation.

### 10.4 Tutor conversation behavior

The Tutor is a connected Learning Studio surface, not an isolated chatbot.

- The contextual Tutor panel and Learning Studio share one conversation store.
- Conversations and messages persist across navigation and supported sessions.
- Every message stores an immutable context snapshot.
- A stored conversation may be continued with the current context or by restoring the context captured for that conversation.
- Opening an older conversation does not silently replace the active scope.
- Panel collapse preserves state and reopening returns to the selected conversation.
- Changing conversation or context must not lose a pending message, draft or retry.

Required states:

| State | Requirement |
|---|---|
| Empty | Explain a useful starting action and sample prompts |
| Loading | Show provider progress and preserve the draft |
| Streaming | Preserve partial output and a visible Stop action |
| Error | Preserve the prompt and offer retry; identify safe provider/service failure |
| Offline | Explain that the request is queued or unavailable and preserve unsent content |
| Processing material | Show extraction/indexing status and disable unsupported grounding |
| No relevant context | Use general knowledge only and label the response as ungrounded |

### 10.5 Learning Studio integration

The desktop layout retains three regions: navigation, primary workspace and contextual assistance. Tablet uses a drawer/overlay. Mobile uses one workspace at a time.

- Material, course and study-set relationships remain explicit.
- Answers may create notes, but any created note retains source provenance.
- Tutor interactions append learning events rather than silently establishing mastery.
- A context snapshot and source list remain reviewable with the message.
- Notes created from Tutor answers must retain the source conversation, message, material and chunk references where available.

### 10.6 Material lifecycle and status

The documented lifecycle is:

`Uploaded -> Processing -> Indexed -> Ready`

Also support `Failed`, `Reprocessing` and `Archived`.

Ready requires:

- text extraction completed;
- chunking completed;
- embedding completed;
- citation anchors verified.

The UI must expose processing progress or a bounded status, meaningful failure reason and Retry for Failed/Reprocessing states. Archived materials are not available for new retrieval and may remain viewable for history.

### 10.7 Responsive and accessible requirements

Preserve the purple/lavender visual identity and calm focused hierarchy. Target WCAG 2.2 AA:

- visible keyboard focus;
- semantic labels for mode, context, Assessment state and source controls;
- keyboard access to all actions;
- managed dialog/focus behavior;
- reduced motion support;
- no status communicated only by color;
- readable mobile input and action targets;
- consistent loading, empty, processing, error and offline patterns.

## 11. Phase 1 UX acceptance criteria

| ID | Demonstrable criterion | Test |
|---|---|---|
| UX-01 | Exactly Explain, Study, Practice and Revise are selectable | DOM/configuration test plus backend rejection test |
| UX-02 | Mode remains active across messages and retries | Browser state test and mock API request test |
| UX-03 | Legacy conversations default to Study | Conversation migration/unit test |
| UX-04 | Context scope indicator follows the approved hierarchy | Browser context-resolution test |
| UX-05 | Narrowest scope wins and scope does not widen without approval | Retrieval policy test with multi-source fixtures |
| UX-06 | General knowledge is visibly labelled when material grounding is absent | UI response rendering test |
| UX-07 | Assessment banner appears and hints are presented first | Browser interaction test |
| UX-08 | Switching Assessment mode off is visible and logged | State plus append-only event test |
| UX-09 | Context-change divider appears between snapshots | Conversation rendering test |
| UX-10 | Panel collapse/reopen preserves conversation and draft | Browser state test |
| UX-11 | Older conversations offer current-context and restored-context choices | Navigation test |
| UX-12 | Source links resolve to verified stored chunks | Retrieval and citation integration test |
| UX-13 | Desktop, tablet and mobile layouts preserve critical workflows | Responsive browser tests |
| UX-14 | Loading, empty, error, offline and processing states are accessible | Component/UI test |
| UX-15 | Notes created from answers preserve source provenance | Note creation integration test |

## 12. Change history

| Date | Change | Rationale |
|---|---|---|
| 19 Nov 2026 | Reconciled UI/UX blueprint with four Tutor modes, Assessment mode, context hierarchy, shared conversations, learning events, material lifecycle and responsive/accessibility requirements | Finalized November 2026 decisions and implementation traceability |
