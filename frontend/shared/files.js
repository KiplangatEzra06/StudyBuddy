export const MAX_JSON_IMPORT_BYTES = 10 * 1024 * 1024;

export function validateJSONImportFile(file) {
  if (!file || !Number.isSafeInteger(file.size) || file.size < 0) {
    return 'Choose a valid JSON file.';
  }
  if (file.size > MAX_JSON_IMPORT_BYTES) return 'JSON files must be 10 MB or smaller.';
  return null;
}

export function downloadJSON(data, filename, maxBytes) {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  if (Number.isSafeInteger(maxBytes) && maxBytes > 0 && blob.size > maxBytes) {
    throw new Error(`JSON exports must be ${Math.ceil(maxBytes / (1024 * 1024))} MB or smaller.`);
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function readJSONFile(file, cb) {
  if (!file) return;
  const validationError = validateJSONImportFile(file);
  if (validationError) {
    alert(validationError);
    return;
  }
  const reader = new FileReader();
  reader.onload = () => {
    try { cb(JSON.parse(reader.result)); }
    catch (e) { alert('Could not read that file. Make sure it is valid JSON.'); }
  };
  reader.readAsText(file);
}

export function downloadText(content, name, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement('a');
  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
}
