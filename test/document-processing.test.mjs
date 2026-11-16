import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateRawSync } from 'node:zlib';
import {
  dataUrlToDocumentBlob,
  decodeUtf8Text,
  extractDocxText,
  extractPdfText,
  MAX_DOCUMENT_TEXT_LENGTH,
  MAX_LOCAL_DOCUMENT_FILE_BYTES,
  MAX_PDF_PAGES,
  validateLocalDocumentFile
} from '../frontend/shared/document-processing.js';

function makeZipEntry(name, text, { compression = 8, declaredSize } = {}) {
  const nameBytes = Buffer.from(name);
  const contents = Buffer.from(text);
  const payload = compression === 8 ? deflateRawSync(contents) : contents;
  const size = declaredSize === undefined ? contents.length : declaredSize;
  const localHeader = Buffer.alloc(30 + nameBytes.length + payload.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(compression, 8);
  localHeader.writeUInt32LE(payload.length, 18);
  localHeader.writeUInt32LE(size, 22);
  localHeader.writeUInt16LE(nameBytes.length, 26);
  nameBytes.copy(localHeader, 30);
  payload.copy(localHeader, 30 + nameBytes.length);

  const central = Buffer.alloc(46 + nameBytes.length);
  central.writeUInt32LE(0x02014b50, 0);
  central.writeUInt16LE(20, 4);
  central.writeUInt16LE(20, 6);
  central.writeUInt16LE(compression, 10);
  central.writeUInt32LE(payload.length, 20);
  central.writeUInt32LE(size, 24);
  central.writeUInt16LE(nameBytes.length, 28);
  nameBytes.copy(central, 46);

  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(1, 8);
  end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length, 12);
  end.writeUInt32LE(localHeader.length, 16);
  return Buffer.concat([localHeader, central, end]);
}

function installPdfParser(pdf) {
  const previous = globalThis.pdfjsLib;
  let destroyed = false;
  let options;
  globalThis.pdfjsLib = {
    getDocument(value) {
      options = value;
      return {
        promise: pdf.promise || Promise.resolve(pdf),
        destroy() {
          destroyed = true;
          return Promise.resolve();
        }
      };
    }
  };
  return {
    options: () => options,
    destroyed: () => destroyed,
    restore() {
      if (previous === undefined) delete globalThis.pdfjsLib;
      else globalThis.pdfjsLib = previous;
    }
  };
}

test('local document validation enforces supported types, MIME agreement, and file size', () => {
  assert.deepEqual(validateLocalDocumentFile({
    name: 'lecture.pdf',
    type: 'application/octet-stream',
    size: 12
  }), { mimeType: 'application/pdf' });
  assert.match(validateLocalDocumentFile({ name: 'lecture.pdf', type: 'text/plain', size: 12 }).error, /does not match/);
  assert.match(validateLocalDocumentFile({ name: 'lecture.exe', type: '', size: 12 }).error, /Only PDF and TXT/);
  assert.match(validateLocalDocumentFile({ name: 'lecture.txt', type: '', size: MAX_LOCAL_DOCUMENT_FILE_BYTES + 1 }).error, /10 MB or smaller/);
  assert.throws(() => decodeUtf8Text(new Uint8Array([0x61, 0x00, 0x62])), /binary data/);
  assert.throws(() => decodeUtf8Text(new Uint8Array([0xc3, 0x28])), /UTF-8 encoding/);
});

test('PDF extraction checks the signature, disables eval support, and extracts bounded text', async () => {
  const parser = installPdfParser({
    numPages: 1,
    async getPage() {
      return {
        async getTextContent() {
          return { items: [{ str: 'Course material', width: 80, transform: [0, 0, 0, 10, 0, 100] }] };
        }
      };
    }
  });
  try {
    assert.equal(await extractPdfText(Buffer.from('%PDF-1.7')), 'Course material');
    assert.equal(parser.options().isEvalSupported, false);
    assert.equal(parser.destroyed(), true);
  } finally {
    parser.restore();
  }
});

test('PDF extraction rejects excessive page and text counts and stops on timeout', async () => {
  const tooManyPages = installPdfParser({ numPages: MAX_PDF_PAGES + 1 });
  try {
    await assert.rejects(extractPdfText(Buffer.from('%PDF-1.7')), /pages or fewer/);
    assert.equal(tooManyPages.destroyed(), true);
  } finally {
    tooManyPages.restore();
  }

  const tooMuchText = installPdfParser({
    numPages: 1,
    async getPage() {
      return { async getTextContent() { return { items: [{ str: 'x'.repeat(MAX_DOCUMENT_TEXT_LENGTH + 1) }] }; } };
    }
  });
  try {
    await assert.rejects(extractPdfText(Buffer.from('%PDF-1.7')), /must not exceed/);
  } finally {
    tooMuchText.restore();
  }

  const hangingParser = installPdfParser({ promise: new Promise(() => {}) });
  const originalSetTimeout = globalThis.setTimeout;
  globalThis.setTimeout = (callback, delay, ...args) => originalSetTimeout(callback, 1, ...args);
  try {
    await assert.rejects(extractPdfText(Buffer.from('%PDF-1.7')), /processing exceeded the time limit/);
    assert.equal(hangingParser.destroyed(), true);
  } finally {
    globalThis.setTimeout = originalSetTimeout;
    hangingParser.restore();
  }
});

test('DOCX extraction handles valid stored and compressed entries', async () => {
  const xml = '<w:document><w:p><w:r><w:t>Chapter 1 &amp; practice</w:t></w:r></w:p></w:document>';
  assert.equal(await extractDocxText(makeZipEntry('word/document.xml', xml, { compression: 0 })), 'Chapter 1 & practice');
  assert.equal(await extractDocxText(makeZipEntry('word/document.xml', xml)), 'Chapter 1 & practice');
});

test('DOCX extraction rejects malformed paths and bounded decompression overflow', async () => {
  await assert.rejects(
    extractDocxText(makeZipEntry('../word/document.xml', '<w:t>not selected</w:t>')),
    /Could not safely read/
  );
  const expanded = '<w:t>' + 'x'.repeat(16 * 1024 * 1024) + '</w:t>';
  await assert.rejects(
    extractDocxText(makeZipEntry('word/document.xml', expanded, { declaredSize: 1 })),
    /expand beyond/
  );
});

test('saved document blobs use allowlisted inert MIME types and validate PDF signatures', () => {
  assert.throws(() => dataUrlToDocumentBlob('data:text/html;base64,PHNjcmlwdD4=', 'text/plain'), /not safe to open/);
  assert.throws(() => dataUrlToDocumentBlob('data:application/pdf;base64,SGVsbG8=', 'application/pdf'), /not safe to open/);
  const blob = dataUrlToDocumentBlob('data:application/pdf;base64,JVBERi0xLjQ=', 'application/pdf');
  assert.equal(blob.type, 'application/pdf');
});
