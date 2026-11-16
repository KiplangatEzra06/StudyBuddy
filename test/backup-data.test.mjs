import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BACKUP_COLLECTIONS,
  BACKUP_FORMAT,
  BACKUP_VERSION,
  mergeRecords,
  validateBackup
} from '../frontend/features/backup-data.js';
import { MAX_BACKUP_IMPORT_BYTES, validateBackupImportFile } from '../frontend/shared/backup-data.js';
import {
  downloadJSON,
  MAX_JSON_IMPORT_BYTES,
  validateJSONImportFile
} from '../frontend/shared/files.js';
import { importAllData } from '../frontend/features/settings.js';
import { state } from '../frontend/shared/state.js';

test('backup validation supplies optional collections and rejects malformed records', () => {
  const backup = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    data: {
      documents: [{ id: 'doc-1', title: 'Document', extractedText: 'Text' }],
      cards: [],
      notes: [],
      quizResults: [],
      timerSessions: []
    }
  };

  const validated = validateBackup(backup);
  assert.deepEqual(validated.documents, backup.data.documents);
  assert.deepEqual(validated.classes, []);
  assert.deepEqual(validated.assignments, []);
  assert.deepEqual(validated.tutorConversations, []);
  assert.deepEqual(Object.keys(validated).filter(key => key !== 'localSettings'), BACKUP_COLLECTIONS);

  assert.throws(() => validateBackup({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    data: { documents: [], cards: [], notes: [], quizResults: [], timerSessions: [], assignments: [{ id: 'assignment-1', title: 'Invalid date', dueAt: Number.NaN }] }
  }), /invalid assignments record/);
});

test('backup validation restricts imported local settings', () => {
  assert.throws(() => validateBackup({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    data: { documents: [], cards: [], notes: [], quizResults: [], timerSessions: [] },
    localSettings: { 'unexpected-key': 'value' }
  }), /invalid local settings/);
});

test('JSON and backup imports enforce documented input size ceilings', () => {
  assert.equal(validateJSONImportFile({ size: MAX_JSON_IMPORT_BYTES }), null);
  assert.match(validateJSONImportFile({ size: MAX_JSON_IMPORT_BYTES + 1 }), /10 MB or smaller/);
  assert.match(validateJSONImportFile({ size: Number.NaN }), /valid JSON file/);
  assert.throws(() => downloadJSON({ text: 'larger than the selected limit' }, 'backup.json', 1), /1 MB or smaller/);
  assert.doesNotThrow(() => validateBackupImportFile({ size: MAX_BACKUP_IMPORT_BYTES }));
  assert.throws(() => validateBackupImportFile({ size: MAX_BACKUP_IMPORT_BYTES + 1 }), /64 MB or smaller/);
});

test('oversized backups are rejected before reading or mutating existing records', async () => {
  const existingDocuments = state.documents;
  let fileRead = false;
  const oversizedFile = {
    size: MAX_BACKUP_IMPORT_BYTES + 1,
    async text() {
      fileRead = true;
      return '{}';
    }
  };

  await assert.rejects(importAllData(oversizedFile), /64 MB or smaller/);
  assert.equal(fileRead, false);
  assert.strictEqual(state.documents, existingDocuments);
});

test('backup validation accepts only bounded document data with safe MIME and filename pairs', () => {
  const document = {
    id: 'doc-1',
    title: 'Document',
    extractedText: 'Text',
    fileName: 'notes.pdf',
    fileType: 'application/pdf',
    fileSize: 8,
    fileData: 'data:application/pdf;base64,JVBERi0xLjQ='
  };
  const createBackup = record => ({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    data: {
      documents: [record],
      cards: [],
      notes: [],
      quizResults: [],
      timerSessions: []
    }
  });

  assert.equal(validateBackup(createBackup(document)).documents[0].fileData, document.fileData);
  assert.throws(() => validateBackup(createBackup({
    ...document,
    fileName: 'notes.txt',
    fileType: 'text/plain',
    fileData: 'data:text/html;base64,PHNjcmlwdD4='
  })), /invalid documents record/);
  assert.throws(() => validateBackup(createBackup({
    ...document,
    fileData: 'data:application/pdf;base64,SGVsbG8='
  })), /invalid documents record/);
  assert.throws(() => validateBackup(createBackup({
    ...document,
    extractedText: 'x'.repeat(2_000_001),
    fileData: undefined
  })), /invalid documents record/);
});

test('backup merge keeps existing records when IDs collide and adds new IDs once', () => {
  const existing = [{ id: 'same', title: 'Current' }];
  const merged = mergeRecords(existing, [
    { id: 'same', title: 'Imported' },
    { id: 'new', title: 'New' },
    { id: 'new', title: 'Duplicate import' }
  ]);

  assert.deepEqual(merged, [
    { id: 'same', title: 'Current' },
    { id: 'new', title: 'New' }
  ]);
});
