import { emit } from '../shared/bus.js';
import { bindMarkdownCodeButtons, normalizeTutorReply, renderMathInElementSafe } from '../shared/markdown.js';
import { state } from '../shared/state.js';
import {
  buildTutorRequestBody,
  buildAssessmentTutorInput,
  DEFAULT_TUTOR_MODE,
  getTutorConversationMode,
  getTutorRequestMode,
  normalizeTutorMode,
  TUTOR_INPUT_LIMIT
} from '../shared/tutor-mode.js';

const TUTOR_MATERIAL_KEY = 'studybuddy-tutor-material';
const MODE_LABELS = Object.freeze({
  explain: 'Explain',
  study: 'Study',
  practice: 'Practice',
  revise: 'Revise'
});
let dependencies;
const $ = id => document.getElementById(id);

function mapTutorSources(sources, references) {
  if (!Array.isArray(sources)) return [];
  return sources.map(source => {
    if (!source || source.type !== 'user_material') return source;
    const reference = references.find(item =>
      item.title.trim().toLocaleLowerCase() === String(source.title || '').trim().toLocaleLowerCase()
      && String(item.sectionLabel || '').trim().toLocaleLowerCase()
        === String(source.detail || '').trim().toLocaleLowerCase()
      && item.sourceId !== undefined
    );
    return reference
      ? {
        ...source,
        type: reference.type,
        sourceId: String(reference.sourceId),
        location: reference.sectionLabel,
        available: true
      }
      : { ...source, available: false };
  });
}

export function renderTutorChatPage() {
  const log = $('chat-log');
  const previousScrollTop = log.scrollTop;
  log.replaceChildren();
  state.tutorChatStreamingMessageElement = null;
  const latestAssistantIndex = state.tutorChatHistory.reduce((latest, message, index) =>
    message.role === 'assistant' && !message.retry ? index : latest, -1);
  let previousContext = null;
  state.tutorChatHistory.forEach((message, index) => {
    const contextLabel = typeof message.contextLabel === 'string'
      ? message.contextLabel
      : 'Context not recorded for this message.';
    if (message.role === 'user' && previousContext && previousContext !== contextLabel) {
      const divider = document.createElement('div');
      divider.className = 'context-change-divider';
      divider.setAttribute('role', 'separator');
      divider.textContent = 'Study context changed';
      log.appendChild(divider);
    }
    if (message.role === 'assistant') {
      dependencies.addAssistantMsg(message.content, message.sources || [], log, {
        ...message,
        onAnswerTableChange: persistTutorConversations,
        isLatest: index === latestAssistantIndex
      });
    } else {
      const userMessage = dependencies.addMsg('user', message.content, log, message);
      const context = document.createElement('span');
      context.className = 'message-context-label';
      context.dataset.grounding = message.grounding || (message.grounded === false ? 'general' : 'material');
      context.textContent = contextLabel;
      const mode = document.createElement('span');
      mode.className = 'message-mode-label';
      mode.textContent = MODE_LABELS[message.mode] || 'Study';
      context.appendChild(mode);
      if (message.assessmentTitle) {
        const assessment = document.createElement('span');
        assessment.className = 'message-assessment-label';
        assessment.textContent = ` · Assessment: ${message.assessmentTitle}`;
        context.appendChild(assessment);
      }
      userMessage.prepend(context);
      previousContext = contextLabel;
    }
  });
  if (!state.tutorChatHistory.length) {
    const empty = document.createElement('div');
    empty.className = 'chat-empty';
    empty.id = 'chat-empty';
    empty.innerHTML = `<h2>What would you like to work on?</h2>
      <p>Ask a question, explore your study material, or plan your next study session.</p>
      <div class="chat-suggestions">
        <button type="button" class="quick-prompt" data-prompt="Explain a concept from my document simply.">Explain a concept from my document simply</button>
        <button type="button" class="quick-prompt" data-prompt="Quiz me on my latest notes.">Quiz me on my latest notes</button>
        <button type="button" class="quick-prompt" data-prompt="Help me plan this week's study.">Help me plan this week's study</button>
        <button type="button" class="quick-prompt" data-prompt="Summarise my document in 5 points.">Summarise my document in 5 points</button>
      </div>
      <p class="chat-material-note"></p>`;
    log.appendChild(empty);
  }
  if (state.tutorChatPending && state.tutorChatHistory.at(-1)?.role === 'user') {
    const loading = dependencies.addMsg('assistant', state.tutorChatStreamingReply, log);
    state.tutorChatStreamingMessageElement = loading;
    if (!state.tutorChatStreamingReply) loading.classList.add('loading');
    if (!state.tutorChatStreamingReply) {
      const indicator = document.createElement('div');
      indicator.className = 'assistant-content loading-content';
      indicator.innerHTML = '<span class="typing-indicator" aria-label="Tutor is thinking"><i></i><i></i><i></i></span>';
      loading.insertBefore(indicator, loading.querySelector('.msg-time'));
    }
    if (state.tutorChatWakeMessage) {
      const wakeMessage = document.createElement('span');
      wakeMessage.className = 'chat-wake-message';
      wakeMessage.textContent = state.tutorChatWakeMessage;
      const content = loading.querySelector('.assistant-content');
      if (content) content.appendChild(wakeMessage);
      else loading.insertBefore(wakeMessage, loading.querySelector('.msg-time'));
    }
  }
  const title = state.tutorConversations.find(item => item.id === state.activeTutorConversationId)?.title || 'New chat';
  $('tutor-conversation-title').value = title;
  const activeConversation = state.tutorConversations.find(item => item.id === state.activeTutorConversationId);
  const modeSelect = $('tutor-mode-select');
  if (modeSelect) {
    modeSelect.value = getTutorConversationMode(activeConversation);
    modeSelect.disabled = state.tutorChatPending;
    dependencies.syncCustomSelect(modeSelect);
  }
  const latestContext = [...state.tutorChatHistory].reverse()
    .find(message => message.role === 'user' && typeof message.contextLabel === 'string');
  const activeMode = getTutorConversationMode(activeConversation);
  const nextContext = $('tutor-use-material').checked
    ? dependencies.resolveTutorContext($('chat-input').value)
    : { label: 'General academic knowledge; not grounded in your materials.' };
  $('tutor-context-status').textContent = `Next question · ${MODE_LABELS[activeMode]} · ${
    state.tutorChatPending && latestContext ? latestContext.contextLabel : nextContext.label
  }`;
  renderAssessmentMode();
  const note = $('chat-log').querySelector('.chat-material-note');
  if (note) note.textContent = $('tutor-use-material').checked
    ? 'Study material is on. Relevant local excerpts may be sent with your question; server indexing and external-AI restriction controls are unavailable.'
    : 'Study material is off. Your questions are sent without local excerpts.';
  updateTutorConnectionStatus();
  $('chat-jump-latest').classList.toggle('hidden', state.tutorChatAtLatest || state.tutorChatHistory.length === 0);
  requestAnimationFrame(() => {
    if (state.tutorChatAtLatest) log.scrollTop = log.scrollHeight;
    else log.scrollTop = previousScrollTop;
  });
}

export function updateTutorStreamingReply(text) {
  state.tutorChatStreamingReply = text;
  if (!state.tutorChatStreamingMessageElement?.isConnected) {
    renderTutorChatPage();
    return;
  }

  const message = state.tutorChatStreamingMessageElement;
  const content = message.querySelector('.assistant-content');
  if (text) {
    message.classList.remove('loading');
    const renderedContent = content || document.createElement('div');
    renderedContent.className = 'assistant-content';
    renderedContent.innerHTML = dependencies.renderTutorMarkdown(text);
    if (!content) message.insertBefore(renderedContent, message.querySelector('.msg-time'));
    bindMarkdownCodeButtons(renderedContent, { truncateLongCode: false });
    renderMathInElementSafe(renderedContent);
    if (state.tutorChatWakeMessage) {
      const wakeMessage = document.createElement('span');
      wakeMessage.className = 'chat-wake-message';
      wakeMessage.textContent = state.tutorChatWakeMessage;
      renderedContent.append(wakeMessage);
    }
  }
  requestAnimationFrame(() => {
    if (state.tutorChatAtLatest) $('chat-log').scrollTop = $('chat-log').scrollHeight;
  });
}

export function renderTutorHistory() {
  const content = $('tutor-history-content');
  const query = $('tutor-history-search').value.trim().toLocaleLowerCase();
  const filtered = state.tutorConversations.filter(conversation =>
    `${conversation.title || ''} ${conversation.messages.map(message => message.content || '').join(' ')}`
      .toLocaleLowerCase().includes(query));
  const pageSize = 6;
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  state.tutorHistoryPageIndex = Math.max(0, Math.min(state.tutorHistoryPageIndex, pageCount - 1));
  content.replaceChildren();
  const pageConversations = filtered
    .slice()
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(state.tutorHistoryPageIndex * pageSize, (state.tutorHistoryPageIndex + 1) * pageSize);
  pageConversations.forEach(conversation => {
    const item = document.createElement('article');
    item.className = 'conversation-item';
    const title = document.createElement('strong');
    title.textContent = conversation.title || 'New chat';
    const count = document.createElement('span');
    count.textContent = `${conversation.messages.length} messages`;
    const open = document.createElement('button');
    open.type = 'button';
    open.className = 'btn btn-sm';
    open.dataset.openConversation = conversation.id;
    open.textContent = 'Open';
    const rename = document.createElement('button');
    rename.type = 'button';
    rename.className = 'btn btn-sm';
    rename.dataset.renameConversation = conversation.id;
    rename.textContent = 'Rename';
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'btn btn-sm btn-danger';
    remove.dataset.deleteConversation = conversation.id;
    remove.textContent = 'Delete';
    item.append(title, count, open, rename, remove);
    content.append(item);
  });
  const controls = $('tutor-history-controls');
  controls.innerHTML = `<button type="button" class="btn btn-sm" data-history-prev ${state.tutorHistoryPageIndex === 0 ? 'disabled' : ''}>Previous</button><span aria-live="polite">Page ${state.tutorHistoryPageIndex + 1} of ${pageCount}</span><button type="button" class="btn btn-sm" data-history-next ${state.tutorHistoryPageIndex >= pageCount - 1 ? 'disabled' : ''}>Next</button>`;
  controls.querySelector('[data-history-prev]').addEventListener('click', () => { state.tutorHistoryPageIndex--; renderTutorHistory(); });
  controls.querySelector('[data-history-next]').addEventListener('click', () => { state.tutorHistoryPageIndex++; renderTutorHistory(); });
  if (!filtered.length) {
    content.innerHTML = `<p class="hint">${state.tutorConversations.length ? 'No conversations match your search.' : 'No conversations yet. Start a new chat to begin.'}</p>`;
    controls.classList.add('hidden');
  } else {
    controls.classList.remove('hidden');
  }
}

export function createTutorConversation() {
  if (state.tutorAssessmentMode) {
    void turnOffAssessmentMode();
    $('tutor-assessment-title').value = '';
  }
  const conversation = {
    id: dependencies.uid(),
    title: 'New chat',
    mode: DEFAULT_TUTOR_MODE,
    messages: [],
    createdAt: Date.now(),
    updatedAt: Date.now()
  };
  state.tutorConversations.push(conversation);
  state.activeTutorConversationId = conversation.id;
  state.tutorChatHistory = conversation.messages;
  localStorage.setItem('studybuddy-active-conversation', state.activeTutorConversationId);
  persistTutorConversations();
  state.tutorChatAtLatest = true;
  renderTutorChatPage();
  renderTutorOverview();
}

export function renameTutorConversation(conversation) {
  if (!conversation) return;
  const title = prompt('Rename conversation', conversation.title || 'New chat');
  if (!title?.trim()) return;
  conversation.title = title.trim().slice(0, 80);
  persistTutorConversations().then(() => {
    $('tutor-conversation-title').value = conversation.title;
    renderTutorHistory();
  });
}

export function exportTutorConversation() {
  const conversation = state.tutorConversations.find(item => item.id === state.activeTutorConversationId);
  if (!conversation) return;
  const lines = [`# ${conversation.title || 'Tutor conversation'}`, ''];
  conversation.messages.forEach(message => {
    lines.push(message.role === 'user' ? '## You' : '## Tutor', '', normalizeTutorReply(message.content), '');
  });
  const blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${(conversation.title || 'tutor-chat').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-').slice(0, 80)}.md`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function setTutorOverviewOpen(open) {
  if (window.matchMedia('(min-width: 769px)').matches) return;
  const aside = $('tutor-aside');
  aside.classList.toggle('open', open);
  $('tutor-aside-backdrop').classList.toggle('hidden', !open);
  $('tutor-overview-open').setAttribute('aria-expanded', String(open));
  if (open) {
    aside.setAttribute('role', 'dialog');
    aside.setAttribute('aria-modal', 'true');
    $('tutor-aside-close').focus();
  } else {
    aside.removeAttribute('role');
    aside.removeAttribute('aria-modal');
    $('tutor-overview-open').focus();
  }
}

export async function persistTutorConversations() {
  const active = state.tutorConversations.find(item => item.id === state.activeTutorConversationId);
  if (active) {
    active.messages = state.tutorChatHistory;
    active.updatedAt = Date.now();
    const firstQuestion = state.tutorChatHistory.find(message => message.role === 'user')?.content;
    if (active.title === 'New chat' && firstQuestion) {
      active.title = firstQuestion.trim().replace(/\s+/g, ' ').slice(0, 48) || 'New chat';
    }
  }
  const savedLocally = await dependencies.idbSet('tutorConversations', state.tutorConversations);
  setTutorPersistenceStatus(
    savedLocally ? 'Saved on this device. Confirming with the server…' : 'Local save failed. Server confirmation is still pending.',
    'pending'
  );
  if (active) {
    try {
      const response = await dependencies.apiFetch(`/api/tutor/conversations/${encodeURIComponent(active.id)}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          title: active.title,
          mode: getTutorConversationMode(active),
          messages: active.messages.map((message, index) => ({
            id: message.id || `${active.id}-${index + 1}`,
            role: message.role,
            content: message.content,
            mode: message.mode,
            retryOfMessageId: message.retryOfMessageId,
            createdAt: Number.isSafeInteger(message.timestamp) ? message.timestamp : message.createdAt
          }))
        })
      });
      if (!response.ok) {
        setTutorPersistenceStatus(
          savedLocally
            ? `Saved on this device; not confirmed by the server. ${await dependencies.apiErrorMessage(response, 'Server save failed.')}`
            : 'Could not save locally or confirm the server save.',
          'error',
          savedLocally
        );
      } else {
        setTutorPersistenceStatus(
          savedLocally
            ? 'Saved on this device and confirmed by the server.'
            : 'Server save confirmed; local browser storage failed.',
          'synced'
        );
      }
    } catch {
      setTutorPersistenceStatus(
        savedLocally
          ? 'Saved on this device; not confirmed by the server. Reconnect and retry.'
          : 'Could not save locally or reach the server.',
        'error',
        savedLocally
      );
    }
  } else {
    setTutorPersistenceStatus(
      savedLocally ? 'Saved on this device; server save is unavailable.' : 'Could not save this conversation.',
      'error',
      false
    );
  }
}

function openReplyDialog(text) {
  const content = $('reply-dialog-content');
  const pageLength = Math.max(500, Math.min(1400, Math.floor(($('reply-dialog').clientWidth || 700) * ($('reply-dialog').clientHeight || 500) / 26)));
  state.tutorReplyPages = [];
  for (let index = 0; index < text.length; index += pageLength) state.tutorReplyPages.push(text.slice(index, index + pageLength));
  state.tutorReplyPageIndex = 0;
  content.textContent = state.tutorReplyPages[0] || '';
  renderReplyControls();
  $('reply-dialog').showModal();
}

function renderReplyControls() {
  const controls = $('reply-dialog-controls');
  controls.innerHTML = `<button type="button" class="btn btn-sm" data-reply-prev ${state.tutorReplyPageIndex === 0 ? 'disabled' : ''}>Previous</button><span aria-live="polite">Part ${state.tutorReplyPageIndex + 1} of ${state.tutorReplyPages.length}</span><button type="button" class="btn btn-sm" data-reply-next ${state.tutorReplyPageIndex >= state.tutorReplyPages.length - 1 ? 'disabled' : ''}>Next</button>`;
  controls.querySelector('[data-reply-prev]').addEventListener('click', () => { state.tutorReplyPageIndex--; renderReplyPage(); });
  controls.querySelector('[data-reply-next]').addEventListener('click', () => { state.tutorReplyPageIndex++; renderReplyPage(); });
}

function renderReplyPage() {
  $('reply-dialog-content').textContent = state.tutorReplyPages[state.tutorReplyPageIndex] || '';
  renderReplyControls();
}

export function openStudySource(type, id) {
  if (!id && type !== 'progress') return;
  if (type === 'document') {
    dependencies.activatePage('documents');
    dependencies.previewDocument(id);
  } else if (type === 'note') {
    dependencies.activatePage('notes');
    dependencies.selectNote(id);
  } else if (type === 'card') {
    dependencies.activatePage('cards');
    $('card-course-filter').value = 'all';
    $('card-unit-filter').value = 'all';
    $('card-mastery-filter').value = 'all';
    $('card-search').value = '';
    dependencies.renderCardList();
    dependencies.showFitItem($('card-list'), `[data-card-id="${CSS.escape(id)}"]`);
  } else if (type === 'assignment' || type === 'class') {
    dependencies.activatePage('classes');
    dependencies.setClassesView(type === 'assignment' ? 'assignments' : 'classes');
    dependencies.renderClasses();
    dependencies.showFitItem($(type === 'assignment' ? 'classes-assignment-list' : 'class-list'), `[data-edit-${type}="${CSS.escape(id)}"]`);
  } else if (type === 'quiz' || type === 'session' || type === 'progress') {
    dependencies.activatePage('progress');
  }
}

export function setChatRequestStatus(message = '') {
  $('chat-request-message').textContent = message;
}

function setTutorPersistenceStatus(message, status = 'pending', retryable = false) {
  state.tutorPersistenceStatus = status;
  $('tutor-persistence-status').dataset.state = status;
  $('tutor-persistence-message').textContent = message;
  $('tutor-persistence-retry').classList.toggle('hidden', !retryable);
}

function renderAssessmentMode() {
  const active = state.tutorAssessmentMode
    && state.tutorAssessmentMode.conversationId === state.activeTutorConversationId;
  if (active && state.tutorAssessmentMode.scopeSignature !== currentTutorScopeSignature()) {
    void turnOffAssessmentMode();
    $('tutor-assessment-title').value = '';
    setChatRequestStatus('Assessment mode was turned off because the study context changed.');
    return;
  }
  $('tutor-assessment-toggle').checked = Boolean(active);
  $('tutor-assessment-title').disabled = Boolean(active);
  $('tutor-assessment-banner').classList.toggle('hidden', !active);
  if (active) {
    $('tutor-assessment-description').textContent = `For "${state.tutorAssessmentMode.title}", guidance starts with hints and asks for your attempt before feedback. This supports you; it does not enforce assessment rules.`;
  }
}

function currentTutorScopeSignature() {
  const passage = state.tutorSelectedPassage;
  return JSON.stringify({
    materialEnabled: $('tutor-use-material').checked,
    scope: $('tutor-study-scope').value,
    documentId: state.currentPreviewDocId || null,
    passage: passage
      ? { sourceId: passage.sourceId || passage.documentId || null, page: passage.page || null }
      : null,
    studySet: state.studyDeck?.map(card => String(card.id)) || []
  });
}

async function turnOffAssessmentMode() {
  const session = state.tutorAssessmentMode;
  state.tutorAssessmentMode = null;
  renderAssessmentMode();
  if (!session) return;
  try {
    const response = await dependencies.apiFetch('/api/learning-events', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        eventType: 'assessment_mode.disabled',
        occurredAt: Date.now(),
        entityRefs: {
          conversationId: session.conversationId,
          assessmentSessionId: session.id
        },
        payload: { assessmentTitle: session.title },
        idempotencyKey: `assessment-mode-disabled:${session.id}`
      })
    });
    if (!response.ok) {
      throw new Error(await dependencies.apiErrorMessage(response, 'The switch-off event could not be recorded.'));
    }
    setChatRequestStatus('Assessment mode is off. The switch-off was recorded.');
  } catch (error) {
    setChatRequestStatus(`Assessment mode is off, but the switch-off could not be recorded. ${error.message || 'Reconnect and try again.'}`);
  }
}

export async function endTutorAssessmentIfActive(nextConversationId) {
  if (state.tutorAssessmentMode
    && state.tutorAssessmentMode.conversationId !== nextConversationId) {
    await turnOffAssessmentMode();
    $('tutor-assessment-title').value = '';
  }
}

export async function readTutorStream(response, onUpdate) {
  let reply = '';
  let text;
  let answerTable = null;
  let sources = [];
  let finished = false;
  const dispatch = block => {
    const data = block.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim())
      .join('\n');
    if (!data || data === '[DONE]') return;
    let event;
    try {
      event = JSON.parse(data);
    } catch {
      throw new Error('The tutor returned an invalid streaming response.');
    }
    if (event.error) {
      const error = new Error(event.error);
      error.status = Number(event.status) || 502;
      throw error;
    }
    if (typeof event.token === 'string') {
      reply += event.token;
      onUpdate(reply);
    }
    if (typeof event.reply === 'string') reply = event.reply;
    if (typeof event.text === 'string') text = event.text;
    if (event.answerTable && typeof event.answerTable === 'object') answerTable = event.answerTable;
    if (Array.isArray(event.sources)) sources = event.sources;
    if (event.done === true) finished = true;
  };

  if (!response.body?.getReader) {
    const text = await response.text();
    text.split(/\r?\n\r?\n/).forEach(dispatch);
  } else {
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let pending = '';
    try {
      while (true) {
        const { value, done } = await reader.read();
        pending += decoder.decode(value || new Uint8Array(), { stream: !done });
        const blocks = pending.split(/\r?\n\r?\n/);
        pending = blocks.pop() || '';
        blocks.forEach(dispatch);
        if (done) break;
      }
      if (pending.trim()) dispatch(pending);
    } finally {
      reader.releaseLock();
    }
  }
  if (!reply.trim()) throw new Error('The tutor did not return a response. Please try again.');
  if (!finished) throw new Error('The tutor response was interrupted. Please try again.');
  return { reply, text: text ?? reply, answerTable, sources };
}

export async function sendChat(retryQuestion = '', retryTimestamp = 0, options = {}) {
  const tableSubmission = options.tableSubmission || null;
  const q = tableSubmission
    ? `Check my answers for "${tableSubmission.title}".`
    : (retryQuestion || $('chat-input').value).trim();
  if (!q || state.tutorChatPending) return;
  if (!tableSubmission && q.length > TUTOR_INPUT_LIMIT) {
    setChatRequestStatus(`A question must be no longer than ${TUTOR_INPUT_LIMIT} characters.`);
    return;
  }
  if (retryTimestamp) {
    const failedIndex = state.tutorChatHistory.findIndex(message => message.timestamp === retryTimestamp && message.retry);
    if (failedIndex >= 0) {
      const start = state.tutorChatHistory[failedIndex - 1]?.role === 'user' ? failedIndex - 1 : failedIndex;
      state.tutorChatHistory.splice(start);
      await persistTutorConversations();
    }
  }
  if (!state.tutorConversations.some(item => item.id === state.activeTutorConversationId)) createTutorConversation();
  const activeConversation = state.tutorConversations.find(item => item.id === state.activeTutorConversationId);
  const mode = getTutorRequestMode(activeConversation, options.mode);
  activeConversation.mode = mode;
  if (state.tutorAssessmentMode?.conversationId === activeConversation.id
    && state.tutorAssessmentMode.scopeSignature !== currentTutorScopeSignature()) {
    await turnOffAssessmentMode();
    $('tutor-assessment-title').value = '';
    setChatRequestStatus('Assessment mode was turned off because the study context changed. Review the current scope before continuing.');
    return;
  }
  const assessment = state.tutorAssessmentMode?.conversationId === activeConversation.id
    ? state.tutorAssessmentMode
    : null;
  const selectedContext = !tableSubmission && $('tutor-use-material').checked
    ? dependencies.resolveTutorContext(q)
    : null;
  const references = selectedContext?.references || [];
  const resolvedContextLabel = tableSubmission
    ? 'Using the submitted answer table as the active practice context.'
    : selectedContext?.label || 'Using general knowledge; study material is off.';
  const contextLabel = !references.length && !tableSubmission
    ? `General academic knowledge; not grounded in your materials. ${resolvedContextLabel}`
    : resolvedContextLabel;
  const materials = references.map((reference, index) => ({
    id: typeof reference.sourceId !== 'undefined' ? String(reference.sourceId) : `material-${index}`,
    fileName: reference.title,
    sectionLabels: [reference.sectionLabel || 'Supplied excerpt'],
    excerpt: reference.text.slice(0, 1000)
  }));
  state.tutorChatPending = true;
  state.lastTutorQuestion = q;
  state.tutorChatWakeMessage = '';
  state.tutorChatStreamingReply = '';
  state.tutorChatAbortController = new AbortController();
  if (!tableSubmission) {
    $('chat-input').value = '';
    $('chat-input').style.height = 'auto';
  }
  $('chat-send').disabled = true;
  $('chat-send').classList.add('hidden');
  $('chat-stop-btn').classList.remove('hidden');
  setChatRequestStatus('');
  clearTimeout(state.tutorChatWakeTimer);
  state.tutorChatWakeTimer = setTimeout(() => {
    if (state.tutorChatPending) {
      state.tutorChatWakeMessage = 'Waking up the server, this can take up to a minute...';
      renderTutorChatPage();
    }
  }, 5000);
  state.tutorChatHistory.push({
    id: dependencies.uid(),
    conversationId: activeConversation.id,
    role: 'user',
    content: q,
    mode,
    contextLabel,
    grounded: Boolean(references.length || tableSubmission),
    grounding: tableSubmission ? 'learner_context' : references.length ? 'material' : 'general',
    references,
    assessmentTitle: assessment?.title || null,
    timestamp: Date.now()
  });
  state.tutorChatAtLatest = true;
  await persistTutorConversations();
  renderTutorChatPage();
  renderTutorOverview();
  $('chat-input').focus();
  try {
    const requestInput = tableSubmission
      ? JSON.stringify({
        title: tableSubmission.title,
        columns: tableSubmission.columns,
        answers: tableSubmission.answers
      })
      : q;
    const tutorInput = assessment
      ? buildAssessmentTutorInput(requestInput, assessment.title)
      : requestInput;
    const history = tableSubmission ? [] : state.tutorChatHistory
      .slice(0, -1)
      .filter(message => message
        && ['user', 'assistant'].includes(message.role)
        && typeof message.content === 'string')
      .map(({ role, content, timestamp }) => ({
        role,
        content: content.slice(0, 4000),
        ...(Number.isSafeInteger(timestamp) ? { timestamp } : {})
      }));
    const res = await dependencies.apiFetch('/api/ai', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(buildTutorRequestBody({
        input: tutorInput,
        mode,
        history,
        references,
        materials,
        stream: true,
        conversationId: activeConversation.id,
        requestId: dependencies.uid ? dependencies.uid() : `request-${Date.now()}`,
        contextSnapshot: {
          scopeType: tableSubmission
            ? 'assessment'
            : selectedContext?.type || 'general',
          scopeSourceId: selectedContext?.sourceId || null,
          scopeCourse: selectedContext?.course || null,
          materialIds: materials.map(material => material.id),
          chunkIds: references.map(reference => typeof reference.sourceId !== 'undefined'
            ? String(reference.sourceId)
            : '').filter(Boolean),
          retryOfMessageId: retryTimestamp ? String(retryTimestamp) : null,
          assessmentTitle: assessment?.title || null
        }
      })),
      signal: state.tutorChatAbortController.signal
    });
    if (!res.ok) {
      const error = new Error(await dependencies.apiErrorMessage(res, 'The AI request failed'));
      error.status = res.status;
      throw error;
    }
    let data;
    if (res.headers.get('content-type')?.includes('text/event-stream')) {
      data = await readTutorStream(res, partial => {
        updateTutorStreamingReply(partial);
      });
    } else {
      try {
        data = await res.json();
      } catch {
        throw new Error('The server returned an invalid response. Please try again.');
      }
    }
    if (data?.error) throw new Error(data.error);
    const responseText = typeof data?.text === 'string' ? data.text : data?.reply;
    if ((typeof responseText !== 'string' || !responseText.trim())
      && !data?.answerTable) {
      throw new Error('The AI did not return a response. Please try again.');
    }
    const textBlock = normalizeTutorReply(responseText || 'Start with the first step in the table.');
    state.tutorChatHistory.push({
      id: dependencies.uid(),
      conversationId: activeConversation.id,
      role: 'assistant',
      content: textBlock,
      answerTable: data.answerTable || null,
      sources: mapTutorSources(data.sources, references),
      question: q,
      mode,
      contextLabel,
      assessmentTitle: assessment?.title || null,
      grounded: Boolean(references.length || tableSubmission),
      grounding: tableSubmission ? 'learner_context' : references.length ? 'material' : 'general',
      contextSnapshot: {
        conversationId: activeConversation.id,
        scopeType: selectedContext?.type || 'general',
        scopeLabel: contextLabel,
        materialIds: materials.map(material => material.id),
        references,
        assessmentTitle: assessment?.title || null
      },
      timestamp: Date.now()
    });
    if (state.tutorChatHistory.length > 40) state.tutorChatHistory = state.tutorChatHistory.slice(-40);
    await persistTutorConversations();
    updateTutorConnectionStatus('connected');
    renderTutorChatPage();
    renderTutorOverview();
  } catch (err) {
    const stopped = state.tutorChatAbortController?.signal.aborted;
    if (stopped) {
      if (state.tutorChatStreamingReply.trim()) {
        state.tutorChatHistory.push({
          id: dependencies.uid(),
          role: 'assistant',
          content: state.tutorChatStreamingReply,
          question: q,
          mode,
          contextLabel,
          grounded: Boolean(references.length || tableSubmission),
          grounding: tableSubmission ? 'learner_context' : references.length ? 'material' : 'general',
          timestamp: Date.now()
        });
        await persistTutorConversations();
      }
      state.tutorChatStreamingReply = '';
      state.tutorChatPending = false;
      setChatRequestStatus('Request stopped.');
      renderTutorChatPage();
      renderTutorOverview();
    } else {
      const status = Number(err.status) || 0;
      const message = status === 401
        ? 'Session expired, please sign in again'
        : status === 403
          ? 'The request could not be verified. Reload the page and try again.'
        : status === 429
          ? 'Too many requests, wait a moment.'
          : status >= 500 || !status
            ? 'The tutor server is unavailable.'
            : err.message || 'The tutor could not answer. Please try again.';
      state.tutorChatHistory.push({
        id: dependencies.uid(),
        role: 'assistant',
        content: message,
        retry: q,
        question: q,
        mode,
        contextLabel,
        grounded: Boolean(references.length || tableSubmission),
        grounding: tableSubmission ? 'learner_context' : references.length ? 'material' : 'general',
        timestamp: Date.now()
      });
      await persistTutorConversations();
      renderTutorChatPage();
      setChatRequestStatus(message);
    }
  } finally {
    clearTimeout(state.tutorChatWakeTimer);
    state.tutorChatWakeMessage = '';
    state.tutorChatStreamingReply = '';
    state.tutorChatPending = false;
    state.tutorChatAbortController = null;
    $('tutor-mode-select').disabled = false;
    dependencies.syncCustomSelect($('tutor-mode-select'));
    $('chat-send').classList.remove('hidden');
    $('chat-stop-btn').classList.add('hidden');
    $('chat-send').disabled = !$('chat-input').value.trim();
    $('chat-input').focus();
  }
}



export function renderTutorOverview() {
  $('tutor-doc-count').textContent = dependencies.getDocuments().length;
  $('tutor-card-count').textContent = dependencies.getCards().length;
  $('tutor-note-count').textContent = dependencies.getNotes().length;
  const recentQuestions = state.tutorChatHistory.filter(message => message.role === 'user').slice(-3).reverse();
  const list = $('tutor-recent-topics');
  list.replaceChildren();
  if (!recentQuestions.length) {
    const empty = document.createElement('span');
    empty.className = 'hint';
    empty.textContent = 'Your recent questions will appear here.';
    list.appendChild(empty);
    return;
  }
  recentQuestions.forEach(message => {
    const topic = document.createElement('p');
    topic.textContent = message.content;
    list.appendChild(topic);
  });
}

export function updateTutorConnectionStatus() {
  const online = navigator.onLine;
  $('tutor-connection-chip').textContent = online ? 'Online' : 'Offline';
  $('tutor-connection-chip').dataset.state = online ? 'online' : 'offline';
  $('tutor-connection-chip').title = online
    ? 'Browser is online; server save status is shown separately.'
    : 'Browser is offline; Tutor requests cannot be sent.';
}
export async function loadTutorConversations() {
  state.tutorConversations = await dependencies.idbGet('tutorConversations') || [];
  let migratedTutorMetadata = false;
  state.tutorConversations.forEach(conversation => {
    if (!Array.isArray(conversation.messages)) {
      conversation.messages = [];
      migratedTutorMetadata = true;
    }
    const mode = getTutorConversationMode(conversation);
    if (conversation.mode !== mode) {
      conversation.mode = mode;
      migratedTutorMetadata = true;
    }
    const messages = conversation.messages;
    messages.forEach((message, index) => {
      if (typeof message.id !== 'string') {
        message.id = dependencies.uid();
        migratedTutorMetadata = true;
      }
      if (message.timestamp != null && Number.isFinite(Number(message.timestamp))) return;
      message.timestamp = Math.max(0, Number(conversation.updatedAt) - (messages.length - index) * 60000) || Date.now();
      migratedTutorMetadata = true;
    });
  });
  if (migratedTutorMetadata) await dependencies.idbSet('tutorConversations', state.tutorConversations);
  const savedConversationId = localStorage.getItem('studybuddy-active-conversation');
  state.activeTutorConversationId = state.tutorConversations.some(item => item.id === savedConversationId)
    ? savedConversationId
    : state.tutorConversations.at(-1)?.id || null;
  state.tutorChatHistory = state.tutorConversations.find(item => item.id === state.activeTutorConversationId)?.messages || [];
  if (!state.activeTutorConversationId) {
    const conversation = { id: dependencies.uid(), title: 'New chat', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    state.tutorConversations.push(conversation);
    state.activeTutorConversationId = conversation.id;
    state.tutorChatHistory = conversation.messages;
    localStorage.setItem('studybuddy-active-conversation', state.activeTutorConversationId);
    await persistTutorConversations();
  } else {
    setTutorPersistenceStatus(
      'Conversation history is available on this device; server state has not been checked.',
      'pending',
      true
    );
  }
}


export function init(deps) {
  dependencies = deps;
  deps.initTutorSources({
    getDocuments: deps.getDocuments, getNotes: deps.getNotes, getCards: deps.getCards,
    getQuizResults: deps.getQuizResults, getAssignments: deps.getAssignments,
    getClasses: deps.getClasses, getTimerSessions: deps.getTimerSessions,
    classForAssignment: deps.classForAssignment, formatMeetingDays: deps.formatMeetingDays,
    escapeHtml: deps.escapeHtml, syncCustomSelect: deps.syncCustomSelect,
    renderTutorMarkdown: deps.renderTutorMarkdown, sendChat,
    setChatRequestStatus,
    persistTutorConversations,
    renderTutorChatPage
  });
  updateTutorConnectionStatus();
$('tutor-use-material').checked = localStorage.getItem(TUTOR_MATERIAL_KEY) !== 'false';
$('settings-tutor-material').checked = $('tutor-use-material').checked;
$('tutor-use-material').addEventListener('change', event => {
  localStorage.setItem(TUTOR_MATERIAL_KEY, String(event.target.checked));
  $('settings-tutor-material').checked = event.target.checked;
  renderTutorChatPage();
});
$('settings-tutor-material').addEventListener('change', event => {
  localStorage.setItem(TUTOR_MATERIAL_KEY, String(event.target.checked));
  $('tutor-use-material').checked = event.target.checked;
  renderTutorChatPage();
});
$('tutor-mode-select').addEventListener('change', async event => {
  const conversation = state.tutorConversations.find(item => item.id === state.activeTutorConversationId);
  if (!conversation) return;
  conversation.mode = normalizeTutorMode(event.target.value);
  await persistTutorConversations();
  renderTutorChatPage();
});
window.addEventListener('online', updateTutorConnectionStatus);
window.addEventListener('offline', updateTutorConnectionStatus);
$('tutor-assessment-toggle').addEventListener('change', event => {
  if (!event.target.checked) {
    void turnOffAssessmentMode();
    return;
  }
  const title = $('tutor-assessment-title').value.trim();
  if (!title) {
    event.target.checked = false;
    setChatRequestStatus('Enter the assessment name before turning on Assessment mode.');
    $('tutor-assessment-title').focus();
    return;
  }
  state.tutorAssessmentMode = {
    id: dependencies.uid(),
    conversationId: state.activeTutorConversationId,
    title: title.slice(0, 160),
    scopeSignature: currentTutorScopeSignature()
  };
  setChatRequestStatus('Assessment mode is on for this conversation only.');
  renderAssessmentMode();
});
$('tutor-assessment-turn-off').addEventListener('click', () => { void turnOffAssessmentMode(); });
$('tutor-persistence-retry').addEventListener('click', () => { void persistTutorConversations(); });
$('doc-preview').addEventListener('mouseup', () => {
  requestAnimationFrame(() => {
    if (!window.getSelection()?.toString().trim()) state.tutorSelectedPassage = null;
  });
});
document.addEventListener('selectionchange', () => {
  const selection = window.getSelection();
  const preview = $('doc-preview');
  const documentId = state.currentPreviewDocId;
  if (!selection || selection.isCollapsed || !preview || !documentId) return;
  const range = selection.getRangeAt(0);
  if (!preview.contains(range.commonAncestorContainer)) return;
  const text = selection.toString().trim();
  const source = state.documents.find(item => item.id === documentId);
  if (!text || !source) return;
  state.tutorSelectedPassage = {
    sourceType: 'document',
    documentId,
    sourceId: documentId,
    title: source.title,
    course: source.course || '',
    page: state.documentPageIndex + 1,
    text: text.slice(0, 6000)
  };
  if (state.tutorAssessmentMode) {
    void turnOffAssessmentMode();
    $('tutor-assessment-title').value = '';
    setChatRequestStatus('Assessment mode was turned off because the selected passage changed.');
  }
  $('tutor-context-status').textContent = `Selected passage from "${source.title}" (page ${state.documentPageIndex + 1}) will be used first.`;
});
$('doc-preview').addEventListener('keydown', event => {
  if (event.key === 'Escape') state.tutorSelectedPassage = null;
});
$('chat-send').addEventListener('click', () => sendChat());
$('chat-input').addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); sendChat(); } });
$('chat-input').addEventListener('input', event => {
  const input = event.currentTarget;
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 144)}px`;
  $('chat-send').disabled = state.tutorChatPending || !input.value.trim();
});
$('chat-input').addEventListener('paste', event => {
  const input = event.currentTarget;
  const pasted = event.clipboardData?.getData('text/plain') || '';
  const start = input.selectionStart;
  const end = input.selectionEnd;
  const allowedLength = input.maxLength - (input.value.length - (end - start));
  if (allowedLength <= 0) {
    event.preventDefault();
    return;
  }
  event.preventDefault();
  const text = pasted.slice(0, allowedLength);
  input.setRangeText(text, start, end, 'end');
  input.dispatchEvent(new Event('input', { bubbles: true }));
});
$('chat-log').addEventListener('scroll', () => {
  const log = $('chat-log');
  state.tutorChatAtLatest = log.scrollHeight - log.clientHeight - log.scrollTop <= 48;
  $('chat-jump-latest').classList.toggle('hidden', state.tutorChatAtLatest || state.tutorChatHistory.length === 0);
});
$('chat-jump-latest').addEventListener('click', () => {
  state.tutorChatAtLatest = true;
  $('chat-log').scrollTo({
    top: $('chat-log').scrollHeight,
    behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'
  });
  $('chat-jump-latest').classList.add('hidden');
});
$('tutor-history-open').addEventListener('click', () => {
  state.tutorHistoryPageIndex = 0;
  $('tutor-history-search').value = '';
  renderTutorHistory();
  $('tutor-history-dialog').showModal();
  $('tutor-history-search').focus();
});
$('tutor-history-search').addEventListener('input', () => {
  state.tutorHistoryPageIndex = 0;
  renderTutorHistory();
});
$('new-chat-btn').addEventListener('click', () => {
  $('tutor-menu').open = false;
  createTutorConversation();
  $('chat-input').focus();
});
$('rename-chat-btn').addEventListener('click', () => {
  $('tutor-menu').open = false;
  renameTutorConversation(state.tutorConversations.find(item => item.id === state.activeTutorConversationId));
});
$('export-chat-btn').addEventListener('click', () => {
  $('tutor-menu').open = false;
  exportTutorConversation();
});
$('tutor-conversation-title').addEventListener('change', async event => {
  const conversation = state.tutorConversations.find(item => item.id === state.activeTutorConversationId);
  if (!conversation) return;
  conversation.title = event.target.value.trim().slice(0, 80) || 'New chat';
  await persistTutorConversations();
  event.target.value = conversation.title;
});
$('tutor-conversation-title').addEventListener('keydown', event => {
  if (event.key === 'Enter') {
    event.preventDefault();
    event.currentTarget.blur();
  } else if (event.key === 'Escape') {
    event.currentTarget.value = state.tutorConversations.find(item => item.id === state.activeTutorConversationId)?.title || 'New chat';
    event.currentTarget.blur();
  }
});
$('tutor-history-close').addEventListener('click', () => $('tutor-history-dialog').close());
$('tutor-overview-open').addEventListener('click', () => setTutorOverviewOpen(true));
$('tutor-aside-close').addEventListener('click', () => setTutorOverviewOpen(false));
$('tutor-aside-backdrop').addEventListener('click', () => setTutorOverviewOpen(false));
$('tutor-menu').addEventListener('keydown', event => {
  const items = [...$('tutor-menu').querySelectorAll('[role="menuitem"]')];
  const activeIndex = items.indexOf(document.activeElement);
  if (event.key === 'Escape') {
    event.preventDefault();
    $('tutor-menu').open = false;
    $('tutor-menu').querySelector('summary').focus();
    return;
  }
  if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
    event.preventDefault();
    if (!$('tutor-menu').open) $('tutor-menu').open = true;
    const direction = event.key === 'ArrowDown' ? 1 : -1;
    const nextIndex = (activeIndex + direction + items.length) % items.length;
    items[nextIndex]?.focus();
  } else if (event.key === 'Home' || event.key === 'End') {
    event.preventDefault();
    items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
  }
});
$('tutor-aside').addEventListener('keydown', event => {
  if (event.key === 'Escape') {
    event.preventDefault();
    setTutorOverviewOpen(false);
    return;
  }
  if (event.key === 'Tab' && $('tutor-aside').classList.contains('open')) {
    const focusable = [...$('tutor-aside').querySelectorAll('button:not(:disabled)')];
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && document.activeElement === last) {
      event.preventDefault();
      first.focus();
    }
  }
});
$('clear-chat-btn').addEventListener('click', async () => {
  $('tutor-menu').open = false;
  const confirmed = await dependencies.confirmBulkDeletion('Clear all Tutor conversations and messages? This does not delete notes or flashcards made from replies.');
  if (!confirmed) return;
  state.tutorConversations = [];
  state.tutorChatHistory = [];
  state.activeTutorConversationId = null;
  await dependencies.idbSet('tutorConversations', state.tutorConversations);
  createTutorConversation();
  renderTutorHistory();
});
$('tutor-history-dialog').addEventListener('click', async event => {
  const openButton = event.target.closest('[data-open-conversation]');
  const renameButton = event.target.closest('[data-rename-conversation]');
  const deleteButton = event.target.closest('[data-delete-conversation]');
  if (openButton) {
    const conversation = state.tutorConversations.find(item => item.id === openButton.dataset.openConversation);
    if (!conversation) return;
    await endTutorAssessmentIfActive(conversation.id);
    await persistTutorConversations();
    state.activeTutorConversationId = conversation.id;
    state.tutorChatHistory = conversation.messages;
    localStorage.setItem('studybuddy-active-conversation', state.activeTutorConversationId);
    state.tutorChatAtLatest = true;
    renderTutorChatPage();
    renderTutorOverview();
    $('tutor-history-dialog').close();
    return;
  }
  if (renameButton) {
    const conversation = state.tutorConversations.find(item => item.id === renameButton.dataset.renameConversation);
    if (!conversation) return;
    renameTutorConversation(conversation);
    return;
  }
  if (deleteButton) {
    const conversation = state.tutorConversations.find(item => item.id === deleteButton.dataset.deleteConversation);
    if (!conversation) return;
    const confirmed = await dependencies.confirmDeletion({
      title: `Delete conversation "${conversation.title || 'New chat'}"?`,
      description: `This removes the conversation and its ${conversation.messages.length} messages from this browser.`,
      affected: 'Saved notes and flashcards created from replies are not changed.'
    });
    if (!confirmed) return;
    if (state.activeTutorConversationId === conversation.id) {
      state.activeTutorConversationId = state.tutorConversations.find(item => item.id !== conversation.id)?.id || null;
      state.tutorChatHistory = state.tutorConversations.find(item => item.id === state.activeTutorConversationId)?.messages || [];
    }
    localStorage.setItem('studybuddy-active-conversation', state.activeTutorConversationId || '');
    await dependencies.softDeleteRecords([{ collection: 'tutorConversations', ids: [conversation.id] }], 'Conversation deleted.');
    if (!state.activeTutorConversationId) createTutorConversation();
    renderTutorChatPage();
    renderTutorOverview();
    renderTutorHistory();
  }
});
$('reply-dialog-close').addEventListener('click', () => $('reply-dialog').close());
$('tutor-study-scope').addEventListener('change', () => {
  $('tutor-study-scope').setAttribute('aria-label', 'Study material scope');
  state.tutorSelectedPassage = null;
  renderTutorChatPage();
});
document.querySelector('#chat-log').addEventListener('click', event => {
  const source = event.target.closest('.source-open');
  if (source) openStudySource(source.dataset.sourceType, source.dataset.sourceId);
});
document.querySelector('#tutor-history-dialog').addEventListener('click', event => {
  const source = event.target.closest('.source-open');
  if (source) openStudySource(source.dataset.sourceType, source.dataset.sourceId);
});
window.addEventListener('resize', () => {
  if (window.innerWidth <= 768 || !$('tutor-aside').classList.contains('open')) return;
  $('tutor-aside').classList.remove('open');
  $('tutor-aside').removeAttribute('role');
  $('tutor-aside').removeAttribute('aria-modal');
  $('tutor-aside-backdrop').classList.add('hidden');
  $('tutor-overview-open').setAttribute('aria-expanded', 'false');
});
$('chat-stop-btn').addEventListener('click', () => state.tutorChatAbortController?.abort());
}
