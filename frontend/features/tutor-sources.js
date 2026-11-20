import { emit } from '../shared/bus.js';
import { bindMarkdownCodeButtons, renderMathInElementSafe } from '../shared/markdown.js';
import { state } from '../shared/state.js';

const $ = id => document.getElementById(id);
let dependencies;
export function init(deps) { dependencies = deps; }

export function renderTutorScopeOptions() {
  const select = $('tutor-study-scope');
  if (!select) return;
  const current = select.value || 'current';
  const options = [
    '<option value="current">Current context (priority)</option>',
    '<option value="topic">Topic / general knowledge</option>'
  ];
  const courses = [...new Set([
    ...dependencies.getDocuments().map(item => item.course),
    ...dependencies.getNotes().map(item => item.tag),
    ...dependencies.getCards().map(item => item.subject),
    ...dependencies.getClasses().map(item => item.name)
  ].filter(Boolean))].sort((a, b) => a.localeCompare(b));
  courses.forEach(course => options.push(`<option value="course:${dependencies.escapeHtml(course)}">Course: ${dependencies.escapeHtml(course)}</option>`));
  dependencies.getDocuments().forEach(item => options.push(`<option value="document:${dependencies.escapeHtml(item.id)}">Document: ${dependencies.escapeHtml(item.title)}</option>`));
  dependencies.getAssignments().filter(item => item.briefDocumentId).forEach(item => {
    options.push(`<option value="assignment:${dependencies.escapeHtml(item.id)}">Assignment: ${dependencies.escapeHtml(item.title || 'Untitled assignment')}</option>`);
  });
  select.innerHTML = options.join('');
  select.value = [...select.options].some(option => option.value === current) ? current : 'current';
  document.querySelectorAll('select').forEach(dependencies.syncCustomSelect);
}

function splitStudyText(text, chunkSize = 650) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ').filter(Boolean);
  const chunks = [];
  let chunk = '';
  words.forEach(word => {
    if (chunk && chunk.length + word.length + 1 > chunkSize) {
      chunks.push(chunk);
      chunk = '';
    }
    chunk += `${chunk ? ' ' : ''}${word}`;
  });
  if (chunk) chunks.push(chunk);
  return chunks;
}

function indexStudyMaterial(type, records) {
  const activeIds = new Set();
  records.forEach(record => {
    const key = `${type}:${record.id}`;
    activeIds.add(key);
    const signature = JSON.stringify([
      record.updatedAt || record.createdAt || record.takenAt || record.completedAt || '',
      record.title || record.name || record.front || '',
      record.body || record.extractedText || record.back || record.text || '',
      record.score ?? '',
      record.dueAt || '',
      record.briefExtractedText || '',
      record.briefStatus || '',
      record.briefFileName || ''
    ]);
    if (state.studyMaterialIndex.get(key)?.signature === signature) return;
    const text = record.body || record.extractedText || record.text
      || (type === 'card' ? `${record.front || ''}\n${record.back || ''}` : '');
    const chunks = ['document', 'note', 'assignment'].includes(type)
      ? splitStudyText(text)
      : [String(text || '')];
    state.studyMaterialIndex.set(key, {
      signature,
      chunks: chunks.map((excerpt, index) => ({
        type,
        title: record.title || record.name || (type === 'card' ? 'Flashcard' : type === 'quiz' ? 'Quiz result' : type),
        course: record.course || record.tag || record.subject || '',
        sourceId: record.id,
        text: type === 'quiz'
          ? `Quiz score ${record.score}% (${record.correct}/${record.total}) in ${record.course || 'General'} ${Array.isArray(record.mistakes) && record.mistakes.length
            ? `Mistakes: ${record.mistakes.map(mistake => `${mistake.question} Your answer: ${mistake.answer || 'blank'}; correct answer: ${mistake.correctAnswer || 'not recorded'}`).join('; ')}`
            : ''}`
          : excerpt,
        chunkIndex: index
      })).filter(chunk => chunk.text.trim())
    });
  });
  [...state.studyMaterialIndex.keys()].forEach(key => {
    if (key.startsWith(`${type}:`) && !activeIds.has(key)) state.studyMaterialIndex.delete(key);
  });
}

export function updateStudyMaterialIndex() {
  indexStudyMaterial('document', dependencies.getDocuments().map(item => ({
    ...item, title: item.title, course: item.course, extractedText: item.extractedText
  })));
  indexStudyMaterial('note', dependencies.getNotes().map(item => ({
    ...item, title: item.title || 'Untitled note', course: item.tag, body: item.body
  })));
  indexStudyMaterial('card', dependencies.getCards());
  indexStudyMaterial('quiz', dependencies.getQuizResults());
  indexStudyMaterial('assignment', dependencies.getAssignments().map(item => ({
    ...item, title: item.title, course: dependencies.classForAssignment(item)?.name || 'General',
    text: `${item.title || 'Assignment'} due ${new Date(Number(item.dueAt)).toLocaleString()} ${item.completed ? 'completed' : 'open'} ${item.details || ''}`
      + (item.briefStatus === 'needs_text'
        ? '\nBrief file attached but no readable text was extracted; ask the student to paste the text.'
        : item.briefExtractedText
          ? `\nAssignment brief (${item.briefFileName || 'pasted'}): ${item.briefExtractedText}`
          : '')
  })));
  indexStudyMaterial('class', dependencies.getClasses().map(item => ({
    ...item, course: item.name, text: `${item.name} ${item.instructor || ''} ${item.location || ''} ${dependencies.formatMeetingDays(item.meetingDays)} ${item.startTime || ''} ${item.endTime || ''}`
  })));
  indexStudyMaterial('session', dependencies.getTimerSessions().map(item => ({
    ...item, title: `${item.course || 'General'} study session`,
    text: `${Math.round((Number(item.seconds) || 0) / 60)} minutes ${item.unit || ''} ${new Date(Number(item.completedAt)).toLocaleString()}`
  })));
  indexStudyMaterial('progress', [{
    id: 'aggregate',
    title: 'Study progress',
    text: `${dependencies.getDocuments().filter(item => (item.readingProgress || 0) >= 100).length} documents completed. `
      + `${dependencies.getCards().filter(item => item.mastered).length} of ${dependencies.getCards().length} flashcards mastered. `
      + `${dependencies.getQuizResults().length ? Math.round(dependencies.getQuizResults().reduce((total, item) => total + item.score, 0) / dependencies.getQuizResults().length) : 0}% average quiz accuracy. `
      + `${Math.round(dependencies.getTimerSessions().reduce((total, item) => total + (Number(item.seconds) || 0), 0) / 60)} minutes total focus time.`
  }]);
}

export function chooseTutorContext({ selectedPassage, openDocument, studySet, scope }) {
  const selectedScope = typeof scope === 'string' ? scope : 'current';
  if (selectedPassage) return { type: 'selected_passage', ...selectedPassage };
  if (openDocument) return { type: 'open_document', ...openDocument };
  if (studySet) return { type: 'study_set', ...studySet };
  if (selectedScope === 'topic') return { type: 'topic' };
  if (selectedScope.startsWith('document:')) {
    return { type: 'document', sourceId: selectedScope.slice('document:'.length) };
  }
  if (selectedScope.startsWith('assignment:')) {
    return { type: 'assignment', sourceId: selectedScope.slice('assignment:'.length) };
  }
  if (selectedScope.startsWith('course:')) {
    return { type: 'course', course: selectedScope.slice('course:'.length) };
  }
  return { type: 'topic' };
}

export function filterTutorContextChunks(context, chunks) {
  return chunks.filter(chunk => {
    if (context.type === 'open_document') {
      return chunk.type === 'document' && String(chunk.sourceId) === String(context.sourceId);
    }
    if (context.type === 'study_set') {
      return chunk.type === 'card' && context.sourceIds.includes(String(chunk.sourceId));
    }
    if (context.type === 'document') {
      return chunk.type === 'document' && String(chunk.sourceId) === context.sourceId;
    }
    if (context.type === 'assignment') {
      return chunk.type === 'assignment' && String(chunk.sourceId) === context.sourceId;
    }
    if (context.type === 'course') return chunk.course === context.course;
    return false;
  });
}

function tokenizeStudyText(text) {
  return String(text || '').toLocaleLowerCase().match(/[\p{L}\p{N}]{2,}/gu) || [];
}

export function resolveTutorContext(question) {
  updateStudyMaterialIndex();
  const queryTerms = [...new Set(tokenizeStudyText(question))];
  const scope = $('tutor-study-scope')?.value || 'current';
  const openDocument = dependencies.getDocuments().find(item => item.id === state.currentPreviewDocId);
  const savedPassage = state.tutorSelectedPassage;
  const hasSavedPassage = typeof savedPassage?.text === 'string' && savedPassage.text.trim();
  const selectedPassage = hasSavedPassage && (
    savedPassage.sourceType === 'note'
    || savedPassage.documentId === openDocument?.id
  ) ? savedPassage : null;
  const studySet = $('panel-cards')?.classList.contains('studying') && state.studyDeck.length
    ? { sourceIds: state.studyDeck.map(card => String(card.id)), title: state.studyDeckName || 'Current study set' }
    : null;
  const context = chooseTutorContext({
    selectedPassage,
    openDocument: openDocument ? { sourceId: openDocument.id, title: openDocument.title } : null,
    studySet,
    scope
  });
  if (context.type === 'document' && !context.title) {
    context.title = dependencies.getDocuments().find(item => String(item.id) === context.sourceId)?.title || 'Document';
  } else if (context.type === 'assignment' && !context.title) {
    context.title = dependencies.getAssignments().find(item => String(item.id) === context.sourceId)?.title || 'Assignment';
  }
  if (context.type === 'selected_passage') {
    const document = openDocument;
    return {
      type: context.type,
      label: getTutorContextLabel(context),
      references: [{
        type: context.sourceType || 'document',
        title: context.title || document?.title,
        course: context.course || document?.course || '',
        sourceId: context.sourceId || context.documentId,
        sectionLabel: context.sourceType === 'note'
          ? 'Selected note'
          : `Page ${context.page} selected passage`,
        text: context.text.slice(0, 6000)
      }]
    };
  }
  if (!queryTerms.length) {
    const hasQuestion = typeof question === 'string' && Boolean(question.trim());
    return {
      type: context.type,
      label: getTutorContextLabel(context, hasQuestion ? false : undefined),
      references: []
    };
  }

  const allChunks = [...state.studyMaterialIndex.values()].flatMap(entry => entry.chunks);
  const candidates = filterTutorContextChunks(context, allChunks);
  if (!candidates.length) {
    return { type: context.type, label: getTutorContextLabel(context, false), references: [] };
  }
  const documentFrequency = new Map();
  candidates.forEach(chunk => {
    const terms = new Set(tokenizeStudyText(`${chunk.title} ${chunk.course} ${chunk.text}`));
    terms.forEach(term => documentFrequency.set(term, (documentFrequency.get(term) || 0) + 1));
  });
  const averageLength = candidates.length
    ? candidates.reduce((sum, chunk) => sum + tokenizeStudyText(chunk.text).length, 0) / candidates.length
    : 0;
  const ranked = candidates.map(chunk => {
    const terms = tokenizeStudyText(`${chunk.title} ${chunk.course} ${chunk.text}`);
    const frequencies = new Map();
    terms.forEach(term => frequencies.set(term, (frequencies.get(term) || 0) + 1));
    const score = queryTerms.reduce((total, term) => {
      const frequency = frequencies.get(term) || 0;
      if (!frequency) return total;
      const idf = Math.log(1 + (candidates.length - (documentFrequency.get(term) || 0) + .5)
        / ((documentFrequency.get(term) || 0) + .5));
      const denominator = frequency + 1.2 * (.25 + .75 * terms.length / Math.max(1, averageLength));
      return total + idf * frequency * 2.2 / denominator;
    }, 0);
    return { chunk, score };
  }).filter(item => item.score > 0).sort((a, b) => b.score - a.score);
  const references = [];
  const seen = new Set();
  let usedCharacters = 0;
  const addReference = chunk => {
    const key = `${chunk.type}:${chunk.sourceId}`;
    const text = chunk.text.slice(0, 900);
    if (seen.has(key) || usedCharacters + text.length > 7000 || references.length >= 8) return;
    seen.add(key);
    references.push({
      type: chunk.type,
      title: chunk.title,
      course: chunk.course,
      ...(chunk.type === 'progress' ? {} : { sourceId: chunk.sourceId }),
      sectionLabel: chunk.type === 'card' ? 'Flashcard' : 'Retrieved excerpt',
      text
    });
    usedCharacters += text.length;
  };
  ranked.forEach(({ chunk }) => addReference(chunk));
  return {
    type: context.type,
    label: getTutorContextLabel(context, references.length > 0),
    references
  };
}

function getTutorContextLabel(context, hasReferences) {
  if (context.type === 'selected_passage') {
    if (context.sourceType === 'note') return `Using selected note "${context.title}".`;
    return `Using selected passage from "${context.title}" (page ${context.page}).`;
  }
  const contextName = context.type === 'open_document'
    ? `open document "${context.title}"`
    : context.type === 'study_set'
      ? `study set "${context.title}"`
      : context.type === 'document'
        ? `selected document "${context.title || 'Document'}"`
        : context.type === 'assignment'
          ? `selected assignment "${context.title || 'Assignment'}"`
          : context.type === 'course'
            ? `selected course "${context.course}"`
            : '';
  if (contextName && hasReferences === undefined) {
    return `${contextName[0].toUpperCase()}${contextName.slice(1)} is the active context; relevant excerpts will be selected for each question.`;
  }
  if (contextName && hasReferences === false) {
    return `No relevant excerpt was found in the ${contextName}; answering from the question topic and general knowledge.`;
  }
  if (contextName) return `Using the ${contextName}.`;
  return 'Using the question topic and general knowledge; no study materials were selected.';
}

export function retrieveStudyReferences(question) {
  return resolveTutorContext(question).references;
}

export function addMsg(role, text, container = $('chat-log'), messageData = {}) {
  const empty = container.querySelector('.chat-empty');
  if (empty) empty.remove();
  const div = document.createElement('div');
  div.className = 'msg ' + role;
  div.tabIndex = -1;
  if (typeof messageData.id === 'string') div.dataset.messageId = messageData.id;
  if (role === 'user') {
    const content = document.createElement('div');
    content.className = 'user-content';
    content.textContent = text;
    div.appendChild(content);
  } else {
    const avatar = document.createElement('span');
    avatar.className = 'msg-avatar tutor-avatar';
    avatar.setAttribute('aria-hidden', 'true');
    const avatarImage = document.createElement('img');
    avatarImage.src = '/brand/logo-mark.png';
    avatarImage.alt = '';
    avatar.appendChild(avatarImage);
    div.appendChild(avatar);
    if (text) {
      const content = document.createElement('div');
      content.className = 'assistant-content';
      content.innerHTML = dependencies.renderTutorMarkdown(text, messageData.sources || []);
      div.appendChild(content);
      bindMarkdownCodeButtons(content, { truncateLongCode: false });
      renderMathInElementSafe(content);
    }
  }
  const timestamp = document.createElement('time');
  timestamp.className = 'msg-time';
  const sentAt = Number(messageData.timestamp) || Date.now();
  timestamp.dateTime = new Date(sentAt).toISOString();
  timestamp.textContent = new Date(sentAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  div.appendChild(timestamp);
  container.appendChild(div);
  return div;
}

function addTutorAnswerTable(answerTable, messageData, message) {
  if (!answerTable || typeof answerTable.title !== 'string'
    || !Array.isArray(answerTable.columns) || answerTable.columns.length < 1 || answerTable.columns.length > 8
    || !Array.isArray(answerTable.rows) || answerTable.rows.length < 1 || answerTable.rows.length > 12
    || !answerTable.rows.every(row => row && typeof row.label === 'string'
      && Array.isArray(row.cells) && row.cells.length === answerTable.columns.length
      && row.cells.every(cell => typeof cell === 'string'))) return;

  const lockedCells = new Set((Array.isArray(answerTable.locked_cells) ? answerTable.locked_cells : [])
    .filter(cell => Array.isArray(cell) && cell.length === 2)
    .map(([row, column]) => `${row}:${column}`));
  const section = document.createElement('section');
  section.className = 'tutor-answer-table';
  const heading = document.createElement('h3');
  heading.textContent = answerTable.title;
  section.appendChild(heading);

  const scrollRegion = document.createElement('div');
  scrollRegion.className = 'tutor-answer-table-scroll';
  scrollRegion.setAttribute('role', 'region');
  scrollRegion.setAttribute('aria-label', `${answerTable.title} answer table`);
  scrollRegion.tabIndex = 0;
  const table = document.createElement('table');
  table.className = 'tutor-answer-table-grid';
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  const labelHeader = document.createElement('th');
  labelHeader.scope = 'col';
  labelHeader.textContent = 'Step';
  headerRow.appendChild(labelHeader);
  answerTable.columns.forEach(column => {
    const header = document.createElement('th');
    header.scope = 'col';
    header.textContent = column;
    headerRow.appendChild(header);
  });
  thead.appendChild(headerRow);
  table.appendChild(thead);

  const tbody = document.createElement('tbody');
  const inputs = [];
  answerTable.rows.forEach((row, rowIndex) => {
    const tableRow = document.createElement('tr');
    const label = document.createElement('th');
    label.scope = 'row';
    label.textContent = row.label;
    tableRow.appendChild(label);
    row.cells.forEach((value, columnIndex) => {
      const cell = document.createElement('td');
      const input = document.createElement('input');
      const locked = lockedCells.has(`${rowIndex}:${columnIndex}`);
      input.type = 'text';
      input.value = value;
      input.readOnly = locked;
      input.setAttribute('aria-label', `${answerTable.title}, ${row.label}, ${answerTable.columns[columnIndex]}`);
      if (locked) input.setAttribute('aria-readonly', 'true');
      input.addEventListener('input', () => {
        row.cells[columnIndex] = input.value;
        checkButton.disabled = !inputs.some(item => !item.readOnly && item.value.trim());
        messageData.onAnswerTableChange?.();
      });
      inputs.push(input);
      cell.appendChild(input);
      tableRow.appendChild(cell);
    });
    tbody.appendChild(tableRow);
  });
  table.appendChild(tbody);
  scrollRegion.appendChild(table);
  section.appendChild(scrollRegion);

  const hint = document.createElement('p');
  hint.className = 'tutor-answer-table-hint';
  hint.textContent = answerTable.hint;
  section.appendChild(hint);

  const actions = document.createElement('div');
  actions.className = 'tutor-answer-table-actions';
  const checkButton = document.createElement('button');
  checkButton.type = 'button';
  checkButton.className = 'btn btn-primary';
  checkButton.textContent = 'Check my answers';
  checkButton.disabled = !inputs.some(input => !input.readOnly && input.value.trim());
  checkButton.addEventListener('click', () => {
    const answers = [];
    answerTable.rows.forEach((row, rowIndex) => row.cells.forEach((value, columnIndex) => {
      if (value.trim() && !lockedCells.has(`${rowIndex}:${columnIndex}`)) {
        answers.push({ row: rowIndex, column: columnIndex, value });
      }
    }));
    if (answers.length) {
      dependencies.sendChat('', 0, {
        tableSubmission: {
          title: answerTable.title,
          columns: answerTable.columns,
          answers
        }
      });
    }
  });
  actions.appendChild(checkButton);
  section.appendChild(actions);
  message.appendChild(section);
}

export function addAssistantMsg(text, sources = [], container = $('chat-log'), messageData = {}) {
  const message = addMsg('assistant', text, container, messageData);
  if (messageData.contextLabel) {
    const context = document.createElement('span');
    context.className = 'message-context-label';
    context.dataset.grounding = messageData.grounding
      || (messageData.grounded === false ? 'general' : 'material');
    context.textContent = messageData.contextLabel;
    const mode = document.createElement('span');
    mode.className = 'message-mode-label';
    mode.textContent = messageData.mode
      ? `${messageData.mode[0].toUpperCase()}${messageData.mode.slice(1)}`
      : 'Study';
    context.appendChild(mode);
    if (messageData.assessmentTitle) {
      const assessment = document.createElement('span');
      assessment.className = 'message-assessment-label';
      assessment.textContent = ` · Assessment: ${messageData.assessmentTitle}`;
      context.appendChild(assessment);
    }
    message.prepend(context);
  }
  addTutorAnswerTable(messageData.answerTable, messageData, message);
  if (sources.length) {
    const details = document.createElement('details');
    details.className = 'message-sources';
    const summary = document.createElement('summary');
    summary.textContent = `Sources used (${sources.length})`;
    const list = document.createElement('ul');
    sources.forEach(source => {
      const item = document.createElement('li');
      const label = source.type === 'document' || source.type === 'doc' ? 'Doc'
        : source.type === 'card' ? 'Card'
          : source.type.charAt(0).toUpperCase() + source.type.slice(1);
      const sourceLabel = `${label}: ${source.title || 'Untitled source'}`;
      if (source.available === true && source.sourceId) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'source-open';
        button.dataset.sourceType = source.type === 'doc' ? 'document' : source.type;
        button.dataset.sourceId = source.sourceId;
        button.textContent = sourceLabel;
        item.appendChild(button);
      } else if (source.type === 'suggested_reading') {
        const suggestion = document.createElement('span');
        suggestion.className = 'citation-suggestion';
        suggestion.textContent = `${sourceLabel} (suggestion only; no verified link)`;
        item.appendChild(suggestion);
      } else {
        const unavailable = document.createElement('span');
        unavailable.className = 'citation-unavailable';
        unavailable.textContent = `${sourceLabel} — source could not be opened`;
        item.appendChild(unavailable);
      }
      if (source.detail || source.location) {
        const location = document.createElement('span');
        location.className = 'citation-location';
        location.textContent = source.location || source.detail;
        item.appendChild(location);
      }
      list.appendChild(item);
    });
    details.append(summary, list);
    message.appendChild(details);
  }
  if (messageData.retry) {
    const retryRow = document.createElement('div');
    retryRow.className = 'tutor-error-actions';
    const retry = document.createElement('button');
    retry.type = 'button';
    retry.className = 'btn btn-secondary btn-sm';
    retry.textContent = 'Retry';
    retry.addEventListener('click', () => dependencies.sendChat(
      messageData.retry,
      messageData.timestamp,
      { mode: messageData.mode }
    ));
    retryRow.append(retry);
    message.append(retryRow);
    return message;
  }
  const actions = document.createElement('div');
  actions.className = 'msg-actions';
  [
    ['Copy reply', '⧉', async () => {
      try {
        await navigator.clipboard.writeText(text);
        dependencies.setChatRequestStatus('Reply copied.');
      } catch {
        dependencies.setChatRequestStatus('Clipboard access is unavailable in this browser.');
      }
    }],
    ['Save to notes', '?', async () => {
      emit('tutor:save-note', {
        question: messageData.question,
        text,
        provenance: {
          conversationId: messageData.conversationId || messageData.contextSnapshot?.conversationId || null,
          messageId: messageData.id || null,
          mode: messageData.mode || null,
          contextLabel: messageData.contextLabel || null,
          sources: (messageData.sources || []).map(source => ({
            type: source.type,
            title: source.title,
            sourceId: source.sourceId || null,
            location: source.location || source.detail || null,
            available: source.available === true
          }))
        }
      });
    }],
    ['Make flashcard', '?', async () => {
      emit('flashcards:save-record', {
        input: {
          front: messageData.question || 'What is the key idea?',
          back: text,
          subject: 'General',
          unit: '',
          format: 'basic',
          aiGenerated: false
        },
        onSaved: () => dependencies.setChatRequestStatus('Flashcard added.'),
        onError: error => dependencies.setChatRequestStatus(error.message || 'Could not add the flashcard.')
      });
    }],
    ['Explain simpler', '↓', () => dependencies.sendChat(`Explain this more simply, in a few clear sentences:\n\n${text}`)],
    ['Regenerate reply', '↻', () => dependencies.sendChat(messageData.question || 'Please repeat your last answer.')],
    ['Helpful', '👍', async () => {
      const saved = state.tutorChatHistory.find(item => item.timestamp === messageData.timestamp);
      if (saved) saved.feedback = saved.feedback === 'up' ? '' : 'up';
      await dependencies.persistTutorConversations();
      dependencies.renderTutorChatPage();
    }],
    ['Not helpful', '👎', async () => {
      const saved = state.tutorChatHistory.find(item => item.timestamp === messageData.timestamp);
      if (saved) saved.feedback = saved.feedback === 'down' ? '' : 'down';
      await dependencies.persistTutorConversations();
      dependencies.renderTutorChatPage();
    }]
  ].forEach(([label, icon, callback]) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'icon-btn tutor-action-btn';
    button.setAttribute('aria-label', label);
    button.title = label;
    button.textContent = icon;
    if ((label === 'Helpful' && messageData.feedback === 'up')
      || (label === 'Not helpful' && messageData.feedback === 'down')) {
      button.setAttribute('aria-pressed', 'true');
    } else if (label === 'Helpful' || label === 'Not helpful') {
      button.setAttribute('aria-pressed', 'false');
    }
    button.addEventListener('click', callback);
    actions.appendChild(button);
  });
  message.appendChild(actions);

  if (messageData.isLatest) {
    const followups = document.createElement('div');
    followups.className = 'chat-followups';
    ['Give me an example', 'Quiz me on this', 'Explain the key idea'].forEach(prompt => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'text-btn';
      button.textContent = prompt;
      button.addEventListener('click', () => dependencies.sendChat(`${prompt}: ${messageData.question || text}`));
      followups.appendChild(button);
    });
    message.appendChild(followups);
  }
  return message;
}
