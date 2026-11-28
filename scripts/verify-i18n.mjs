import fs from 'node:fs';
import path from 'node:path';

const enPath = path.resolve('src/locales/en.json');
const myPath = path.resolve('src/locales/my.json');

const en = JSON.parse(fs.readFileSync(enPath, 'utf8'));
const my = JSON.parse(fs.readFileSync(myPath, 'utf8'));

function flatten(obj, prefix = '') {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    const fullKey = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      Object.assign(out, flatten(v, fullKey));
    } else {
      out[fullKey] = String(v ?? '');
    }
  }
  return out;
}

function isKeyLike(str) {
  return /^[a-zA-Z0-9_]+(\.[a-zA-Z0-9_]+)+$/.test(str.trim());
}

const flatEn = flatten(en);
const flatMy = flatten(my);

const enKeys = Object.keys(flatEn);
const myKeys = Object.keys(flatMy);

const errors = [];

for (const k of enKeys) {
  if (!(k in flatMy)) {
    errors.push(`Key "${k}" is in en.json but missing in my.json`);
  }
  if (!flatEn[k] || !flatEn[k].trim()) {
    errors.push(`Key "${k}" has an empty value in en.json`);
  } else if (isKeyLike(flatEn[k])) {
    errors.push(`Key "${k}" in en.json has a raw key-like value: "${flatEn[k]}"`);
  }
}

for (const k of myKeys) {
  if (!(k in flatEn)) {
    errors.push(`Key "${k}" is in my.json but missing in en.json`);
  }
  if (!flatMy[k] || !flatMy[k].trim()) {
    errors.push(`Key "${k}" has an empty value in my.json`);
  } else if (isKeyLike(flatMy[k])) {
    errors.push(`Key "${k}" in my.json has a raw key-like value: "${flatMy[k]}"`);
  }
}

function walk(dir) {
  let files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files = files.concat(walk(fullPath));
    } else if (/\.(tsx|ts)$/.test(entry.name)) {
      files.push(fullPath);
    }
  }
  return files;
}

for (const file of walk(path.resolve('src'))) {
  const content = fs.readFileSync(file, 'utf8');
  const regex = /\bt\(\s*['"]([a-zA-Z0-9_]+\.[a-zA-Z0-9_.]+)['"]/g;
  let match;
  while ((match = regex.exec(content)) !== null) {
    const usedKey = match[1];
    if (!(usedKey in flatEn)) {
      errors.push(`Used key "${usedKey}" in ${path.relative(process.cwd(), file)} is missing from en.json`);
    }
    if (!(usedKey in flatMy)) {
      errors.push(`Used key "${usedKey}" in ${path.relative(process.cwd(), file)} is missing from my.json`);
    }
  }
}

if (errors.length > 0) {
  console.error('❌ i18n verification failed:');
  for (const err of errors) {
    console.error('  -', err);
  }
  process.exit(1);
}

console.log(`✅ i18n verification passed: ${enKeys.length} keys matched across en.json and my.json with 0 missing or empty values.`);
