export const MAX_LOCAL_DOCUMENT_FILE_BYTES = 10 * 1024 * 1024;
export const MAX_DOCUMENT_TEXT_LENGTH = 2_000_000;
export const MAX_PDF_PAGES = 500;
export const PDF_PROCESSING_TIMEOUT_MS = 30_000;

const MAX_DOCX_DIRECTORY_ENTRIES = 4096;
const MAX_DOCX_XML_BYTES = 16 * 1024 * 1024;
const DOCX_ENTRY_NAME = 'word/document.xml';
const MAX_DOCUMENT_DATA_URL_LENGTH = Math.ceil(MAX_LOCAL_DOCUMENT_FILE_BYTES / 3) * 4 + 64;

export function validateLocalDocumentFile(file) {
  if (!file) return { error: 'Choose a PDF or TXT file first.' };
  if (!file.size) return { error: 'Choose a non-empty document file.' };
  if (!Number.isSafeInteger(file.size) || file.size < 0) {
    return { error: 'The selected file has an invalid size.' };
  }
  if (file.size > MAX_LOCAL_DOCUMENT_FILE_BYTES) {
    return { error: 'Document files must be 10 MB or smaller.' };
  }
  const name = String(file.name || '').toLowerCase();
  const mimeType = name.endsWith('.pdf') ? 'application/pdf'
    : name.endsWith('.txt') ? 'text/plain'
      : null;
  if (!mimeType) return { error: 'Only PDF and TXT files are supported.' };
  const declaredType = String(file.type || '').toLowerCase();
  if (declaredType && declaredType !== 'application/octet-stream' && declaredType !== mimeType) {
    return { error: 'The file type does not match its filename.' };
  }
  return { mimeType };
}

export function safeDocumentMimeType(fileName, fileType) {
  const name = String(fileName || '').toLowerCase();
  const expectedType = name.endsWith('.pdf') ? 'application/pdf'
    : name.endsWith('.txt') ? 'text/plain'
      : null;
  const declaredType = String(fileType || '').toLowerCase();
  if (!expectedType || (declaredType && declaredType !== 'application/octet-stream'
    && declaredType !== expectedType)) return null;
  return expectedType;
}

export function dataUrlToDocumentBlob(dataUrl, expectedMimeType) {
  const base64Pattern = /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
  const match = typeof dataUrl === 'string'
    ? /^data:(application\/pdf|text\/plain|application\/octet-stream);base64,([A-Za-z0-9+/]*={0,2})$/.exec(dataUrl)
    : null;
  if (!['application/pdf', 'text/plain'].includes(expectedMimeType)
    || !match || (match[1] !== expectedMimeType && match[1] !== 'application/octet-stream')
    || match[2].length > MAX_DOCUMENT_DATA_URL_LENGTH
    || !base64Pattern.test(match[2])) {
    throw new Error('The saved document file is not safe to open.');
  }
  const binary = atob(match[2]);
  const bytes = Uint8Array.from(binary, character => character.charCodeAt(0));
  if (expectedMimeType === 'application/pdf') {
    if (!isPdfFileSignature(bytes)) {
      throw new Error('The saved document file is not safe to open.');
    }
  } else {
    decodeUtf8Text(bytes);
  }
  return new Blob([bytes], { type: expectedMimeType });
}

export function normalizeExtractedText(text) {
  return String(text || '')
    .replace(/\r\n?/g, '\n')
    .replace(/[\uF0B7\u2022\u25AA\u25CF\u25E6]/g, '•')
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uE000-\uF8FF\uFFFD]/g, '')
    .split('\n')
    .map(line => line.replace(/[ \t]+/g, ' ').trim())
    .join('\n')
    .replace(/\n[ \t]*\n(?:[ \t]*\n)+/g, '\n\n')
    .trim();
}

export function isPdfFileSignature(bytes) {
  return bytes.length >= 5 && new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
}

export function decodeUtf8Text(bytes) {
  if (bytes.includes(0)) throw new Error('Text files must not contain binary data.');
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Text files must use UTF-8 encoding.');
  }
}

export function extractPdfPageText(items) {
  const lines = [];
  items.filter(item => typeof item.str === 'string' && item.str.trim()).forEach(item => {
    const transform = item.transform || [];
    const x = Number(transform[4]) || 0;
    const y = Number(transform[5]) || 0;
    const fontSize = Math.abs(Number(transform[3])) || 10;
    let line = lines.find(candidate => Math.abs(candidate.y - y) <= Math.max(2, fontSize * 0.22));
    if (!line) {
      line = { y, fontSize, items: [] };
      lines.push(line);
    }
    line.items.push({ x, width: Number(item.width) || 0, text: item.str });
  });

  lines.sort((a, b) => b.y - a.y);
  return lines.map((line, index) => {
    line.items.sort((a, b) => a.x - b.x);
    let text = '';
    let previousEnd = null;
    line.items.forEach(item => {
      const gap = previousEnd === null ? 0 : item.x - previousEnd;
      if (text && gap > 1.25) text += ' ';
      text += item.text;
      previousEnd = item.x + item.width;
    });
    const next = lines[index + 1];
    const blankLine = next && line.y - next.y > Math.max(line.fontSize, next.fontSize) * 1.65;
    return `${text.trim()}${blankLine ? '\n' : ''}`;
  }).join('\n');
}

export async function extractPdfText(buffer) {
  if (!isPdfFileSignature(buffer)) throw new Error('The file contents do not match a PDF.');
  const pdfjsLib = globalThis.pdfjsLib;
  if (!pdfjsLib) throw new Error('PDF parser did not load. Check your connection and try again.');

  let loadingTask;
  try {
    loadingTask = pdfjsLib.getDocument({ data: buffer, isEvalSupported: false });
  } catch {
    throw new Error('Could not safely read that PDF file.');
  }
  if (!loadingTask?.promise || typeof loadingTask.destroy !== 'function') {
    throw new Error('Could not safely read that PDF file.');
  }

  let destroyPromise;
  const destroy = () => {
    if (!destroyPromise) {
      try {
        destroyPromise = Promise.resolve(loadingTask.destroy());
      } catch (error) {
        destroyPromise = Promise.reject(error);
      }
    }
    return destroyPromise;
  };

  let timeoutId;
  let timedOut = false;
  const parseDocument = async () => {
    const pdf = await loadingTask.promise;
    if (!Number.isSafeInteger(pdf.numPages) || pdf.numPages < 1) {
      throw new Error('The PDF does not contain readable pages.');
    }
    if (pdf.numPages > MAX_PDF_PAGES) {
      throw new Error(`PDFs must contain ${MAX_PDF_PAGES} pages or fewer.`);
    }

    const chunks = [];
    let characterCount = 0;
    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber += 1) {
      const page = await pdf.getPage(pageNumber);
      const content = await page.getTextContent();
      const items = Array.isArray(content.items) ? content.items : [];
      characterCount += items.reduce((total, item) => (
        total + (typeof item.str === 'string' ? item.str.length : 0)
      ), 0);
      if (characterCount > MAX_DOCUMENT_TEXT_LENGTH) {
        throw new Error(`Extracted text must not exceed ${MAX_DOCUMENT_TEXT_LENGTH} characters.`);
      }
      chunks.push(extractPdfPageText(items));
    }
    return chunks.join('\n\n').trim();
  };

  const timeout = new Promise((_, reject) => {
    timeoutId = setTimeout(() => {
      timedOut = true;
      reject(new Error('PDF processing exceeded the time limit. Try a smaller document.'));
      void destroy().catch(error => {
        console.warn('Could not stop PDF processing.', { name: error?.name || 'Error' });
      });
    }, PDF_PROCESSING_TIMEOUT_MS);
  });

  try {
    return await Promise.race([parseDocument(), timeout]);
  } catch (error) {
    if (timedOut
      || (error instanceof Error && (
        error.message.startsWith('PDFs must contain ')
        || error.message.startsWith('Extracted text must not exceed ')
        || error.message === 'The PDF does not contain readable pages.'
      ))) {
      throw error;
    }
    throw new Error('Could not safely read that PDF file.');
  } finally {
    clearTimeout(timeoutId);
    await destroy().catch(error => {
      console.warn('Could not stop PDF processing.', { name: error?.name || 'Error' });
    });
  }
}

function readUint16(bytes, offset) {
  return bytes[offset] | (bytes[offset + 1] << 8);
}

function readUint32(bytes, offset) {
  return (bytes[offset]
    | (bytes[offset + 1] << 8)
    | (bytes[offset + 2] << 16)
    | (bytes[offset + 3] << 24)) >>> 0;
}

function sameBytes(left, right) {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

async function inflateRaw(bytes) {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('This browser cannot unpack DOCX briefs. Paste the brief text instead.');
  }
  const reader = new Blob([bytes])
    .stream()
    .pipeThrough(new DecompressionStream('deflate-raw'))
    .getReader();
  const chunks = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_DOCX_XML_BYTES) {
        await reader.cancel();
        throw new Error(`DOCX text data must not expand beyond ${MAX_DOCX_XML_BYTES} bytes.`);
      }
      chunks.push(value);
    }
  } catch (error) {
    await reader.cancel().catch(() => {});
    if (error.message?.startsWith('DOCX text data must not expand beyond ')) throw error;
    throw new Error('Could not safely read that DOCX file.');
  }

  const output = new Uint8Array(size);
  let offset = 0;
  chunks.forEach(chunk => {
    output.set(chunk, offset);
    offset += chunk.byteLength;
  });
  return output;
}

export async function extractDocxText(arrayBuffer) {
  const bytes = arrayBuffer instanceof Uint8Array ? arrayBuffer : new Uint8Array(arrayBuffer);
  const minimumEndOffset = Math.max(0, bytes.length - 22 - 0xffff);
  let endOffset = -1;
  for (let index = bytes.length - 22; index >= minimumEndOffset; index -= 1) {
    if (bytes[index] === 0x50 && bytes[index + 1] === 0x4b
      && bytes[index + 2] === 0x05 && bytes[index + 3] === 0x06) {
      endOffset = index;
      break;
    }
  }
  if (endOffset < 0 || endOffset + 22 > bytes.length) {
    throw new Error('Could not safely read that DOCX file.');
  }

  const diskNumber = readUint16(bytes, endOffset + 4);
  const centralDisk = readUint16(bytes, endOffset + 6);
  const diskEntryCount = readUint16(bytes, endOffset + 8);
  const entryCount = readUint16(bytes, endOffset + 10);
  const directorySize = readUint32(bytes, endOffset + 12);
  const directoryOffset = readUint32(bytes, endOffset + 16);
  const commentLength = readUint16(bytes, endOffset + 20);
  if (diskNumber !== 0 || centralDisk !== 0 || diskEntryCount !== entryCount
    || entryCount === 0xffff || directorySize === 0xffffffff || directoryOffset === 0xffffffff
    || entryCount > MAX_DOCX_DIRECTORY_ENTRIES
    || endOffset + 22 + commentLength !== bytes.length
    || directoryOffset + directorySize > endOffset) {
    throw new Error('Could not safely read that DOCX file.');
  }

  let offset = directoryOffset;
  let documentEntry = null;
  for (let index = 0; index < entryCount; index += 1) {
    if (offset + 46 > directoryOffset + directorySize
      || bytes[offset] !== 0x50 || bytes[offset + 1] !== 0x4b
      || bytes[offset + 2] !== 0x01 || bytes[offset + 3] !== 0x02) {
      throw new Error('Could not safely read that DOCX file.');
    }
    const flags = readUint16(bytes, offset + 8);
    const compression = readUint16(bytes, offset + 10);
    const compressedSize = readUint32(bytes, offset + 20);
    const uncompressedSize = readUint32(bytes, offset + 24);
    const nameLength = readUint16(bytes, offset + 28);
    const extraLength = readUint16(bytes, offset + 30);
    const entryCommentLength = readUint16(bytes, offset + 32);
    const localHeaderOffset = readUint32(bytes, offset + 42);
    const entryEnd = offset + 46 + nameLength + extraLength + entryCommentLength;
    if (entryEnd > directoryOffset + directorySize) {
      throw new Error('Could not safely read that DOCX file.');
    }
    const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLength);
    const name = nameBytes.some(byte => byte > 0x7f)
      ? ''
      : new TextDecoder().decode(nameBytes);

    if (name === DOCX_ENTRY_NAME) {
      if (documentEntry || (flags & 1) !== 0 || ![0, 8].includes(compression)
        || uncompressedSize > MAX_DOCX_XML_BYTES) {
        throw new Error('Could not safely read that DOCX file.');
      }
      documentEntry = { flags, compression, compressedSize, uncompressedSize, localHeaderOffset, nameBytes };
    }
    offset = entryEnd;
  }
  if (offset !== directoryOffset + directorySize || !documentEntry) {
    throw new Error('Could not safely read that DOCX file.');
  }

  const local = documentEntry.localHeaderOffset;
  if (local + 30 > directoryOffset
    || bytes[local] !== 0x50 || bytes[local + 1] !== 0x4b
    || bytes[local + 2] !== 0x03 || bytes[local + 3] !== 0x04
    || readUint16(bytes, local + 6) !== documentEntry.flags
    || readUint16(bytes, local + 8) !== documentEntry.compression) {
    throw new Error('Could not safely read that DOCX file.');
  }
  const localNameLength = readUint16(bytes, local + 26);
  const localExtraLength = readUint16(bytes, local + 28);
  const localNameStart = local + 30;
  const dataStart = localNameStart + localNameLength + localExtraLength;
  const localName = bytes.subarray(localNameStart, localNameStart + localNameLength);
  const dataEnd = dataStart + documentEntry.compressedSize;
  if (!sameBytes(localName, documentEntry.nameBytes) || dataStart > directoryOffset
    || dataEnd > directoryOffset || dataEnd > bytes.length
    || (documentEntry.compression === 0
      && documentEntry.compressedSize !== documentEntry.uncompressedSize)) {
    throw new Error('Could not safely read that DOCX file.');
  }

  const payload = bytes.subarray(dataStart, dataEnd);
  const xmlBytes = documentEntry.compression === 0 ? payload : await inflateRaw(payload);
  if (xmlBytes.length !== documentEntry.uncompressedSize) {
    throw new Error('Could not safely read that DOCX file.');
  }
  const xml = new TextDecoder('utf-8', { fatal: false }).decode(xmlBytes);
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error('DOCX files containing XML declarations are not supported.');
  }

  const text = normalizeExtractedText(
    xml
      .replace(/<w:tab\b[^/]*\/>/g, '\t')
      .replace(/<w:br\b[^/]*\/>/g, '\n')
      .replace(/<\/w:p>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&amp;/g, '&')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
  );
  if (text.length > MAX_DOCUMENT_TEXT_LENGTH) {
    throw new Error(`Extracted text must not exceed ${MAX_DOCUMENT_TEXT_LENGTH} characters.`);
  }
  return text;
}
