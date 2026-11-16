import {
  MAX_DOCUMENT_TEXT_LENGTH,
  MAX_LOCAL_DOCUMENT_FILE_BYTES
} from './document-processing.js';

export const BACKUP_FORMAT = 'studybuddy-data';
export const BACKUP_VERSION = 1;
export const MAX_BACKUP_IMPORT_BYTES = 64 * 1024 * 1024;
export const BACKUP_COLLECTIONS = ['documents', 'cards', 'notes', 'quizResults', 'timerSessions', 'classes', 'assignments', 'tutorConversations'];
export const REQUIRED_BACKUP_COLLECTIONS = ['documents', 'cards', 'notes', 'quizResults', 'timerSessions'];
export const BACKUP_LOCAL_SETTINGS = [
  'studybuddy-theme',
  'studybuddy-tutor-material',
  'studybuddy-assignment-reminders',
  'studybuddy-timer-sound',
  'studybuddy-timer-notification'
];

const DOCUMENT_DATA_URL_PREFIX = /^data:(application\/pdf|text\/plain|application\/octet-stream);base64,/;
const BASE64_PATTERN = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;

export function validateBackupImportFile(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 0) {
    throw new Error('Choose a valid backup file.');
  }
  if (file.size > MAX_BACKUP_IMPORT_BYTES) {
    throw new Error('Backup files must be 64 MB or smaller.');
  }
}

function validateBackupDocument(record) {
  if ((record.originalExtractedText !== undefined
    && (typeof record.originalExtractedText !== 'string'
      || record.originalExtractedText.length > MAX_DOCUMENT_TEXT_LENGTH))
    || record.extractedText.length > MAX_DOCUMENT_TEXT_LENGTH) {
    return false;
  }
  if (record.fileData === undefined) return true;
  if (typeof record.fileData !== 'string'
    || record.fileData.length > Math.ceil(MAX_LOCAL_DOCUMENT_FILE_BYTES / 3) * 4 + 64) return false;

  const prefix = DOCUMENT_DATA_URL_PREFIX.exec(record.fileData);
  if (!prefix) return false;
  const [, dataType] = prefix;
  const expectedType = String(record.fileName || '').toLowerCase().endsWith('.pdf')
    ? 'application/pdf'
    : String(record.fileName || '').toLowerCase().endsWith('.txt')
      ? 'text/plain'
      : null;
  const declaredType = record.fileType || dataType;
  if (!expectedType || (declaredType !== expectedType && declaredType !== 'application/octet-stream')
    || (dataType !== expectedType && dataType !== 'application/octet-stream')) return false;

  const payload = record.fileData.slice(prefix[0].length);
  if (!payload || !BASE64_PATTERN.test(payload)) return false;
  const padding = payload.endsWith('==') ? 2 : payload.endsWith('=') ? 1 : 0;
  const byteLength = (payload.length / 4) * 3 - padding;
  return byteLength > 0 && byteLength <= MAX_LOCAL_DOCUMENT_FILE_BYTES
    && (expectedType !== 'application/pdf' || payload.startsWith('JVBERi0'))
    && (record.fileSize === undefined || record.fileSize === byteLength);
}

export function validateBackup(backup) {
  if (!backup || typeof backup !== 'object' || Array.isArray(backup)
    || backup.format !== BACKUP_FORMAT || backup.version !== BACKUP_VERSION
    || !backup.data || typeof backup.data !== 'object' || Array.isArray(backup.data)) {
    throw new Error('This is not a supported StudyBuddy backup.');
  }

  const requiredFields = {
    documents: { title: 'string', extractedText: 'string' },
    cards: { front: 'string', back: 'string' },
    notes: { title: 'string', body: 'string' },
    quizResults: { score: 'number', correct: 'number', total: 'number', takenAt: 'number' },
    timerSessions: { seconds: 'number', completedAt: 'number' },
    classes: { name: 'string' },
    assignments: { title: 'string', dueAt: 'number' },
    tutorConversations: { title: 'string', createdAt: 'number', updatedAt: 'number' }
  };

  for (const collection of BACKUP_COLLECTIONS) {
    const records = backup.data[collection];
    if (records === undefined && !REQUIRED_BACKUP_COLLECTIONS.includes(collection)) {
      backup.data[collection] = [];
      continue;
    }
    if (!Array.isArray(records)) throw new Error(`The backup is missing valid ${collection} data.`);
    records.forEach((record, index) => {
      if (!record || typeof record !== 'object' || Array.isArray(record)
        || typeof record.id !== 'string' || !/^[\w-]{1,100}$/.test(record.id)
        || Object.entries(requiredFields[collection]).some(([field, type]) => typeof record[field] !== type)
        || (collection === 'documents' && !validateBackupDocument(record))
        || (collection === 'tutorConversations' && !Array.isArray(record.messages))
        || (collection === 'assignments' && (!Number.isFinite(record.dueAt)
          || !Number.isFinite(new Date(record.dueAt).getTime())
          || (record.reminderAt != null && (!Number.isFinite(record.reminderAt)
            || !Number.isFinite(new Date(record.reminderAt).getTime())))))) {
        throw new Error(`The backup contains an invalid ${collection} record at item ${index + 1}.`);
      }
    });
  }
  const localSettings = backup.localSettings || {};
  if (!localSettings || typeof localSettings !== 'object' || Array.isArray(localSettings)
    || Object.entries(localSettings).some(([key, value]) =>
      !BACKUP_LOCAL_SETTINGS.includes(key) || typeof value !== 'string' || value.length > 100)) {
    throw new Error('The backup contains invalid local settings.');
  }
  return {
    ...Object.fromEntries(BACKUP_COLLECTIONS.map(collection => [collection, backup.data[collection] || []])),
    localSettings
  };
}

export function mergeRecords(existing, imported) {
  const ids = new Set(existing.map(record => record.id));
  const merged = [...existing];
  imported.forEach(record => {
    if (!ids.has(record.id)) {
      ids.add(record.id);
      merged.push(record);
    }
  });
  return merged;
}
