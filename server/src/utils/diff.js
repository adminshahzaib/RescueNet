/**
 * FILE: src/utils/diff.js
 * WHAT IT DOES:
 *   Builds the before/after "changed fields only" view for the audit log, redacting secrets such as
 *   passwords and hashes and truncating oversized values.
 * USES:      (only external packages)
 * USED BY:   middleware/audit.js, services/auditService.js
 */
const { isDeepStrictEqual } = require('node:util');

// Fields that must never be written to the audit log
const SENSITIVE = new Set(['password', 'passwordHash', 'tokenHash', 'accessToken', 'refreshToken', 'token']);
// Top-level fields that change on every save and say nothing useful
const IGNORED = new Set(['__v', 'updatedAt', 'createdAt']);
const MAX_BYTES = 20000;

const isPlainObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

// Deep-copies to plain JSON (ObjectId -> string, Date -> ISO string, Mongoose doc -> object).
// The copy matters: a handler may modify the original object after we capture "before".
function normalize(value) {
  if (value === undefined || value === null) return null;
  return JSON.parse(JSON.stringify(value));
}

function redact(value) {
  if (Array.isArray(value)) return value.map(redact);
  if (isPlainObject(value)) {
    const out = {};
    for (const [k, v] of Object.entries(value)) out[k] = SENSITIVE.has(k) ? '[REDACTED]' : redact(v);
    return out;
  }
  return value;
}

function prepare(value) {
  const n = normalize(value);
  if (n === null) return null;
  const clean = redact(n);
  if (isPlainObject(clean)) for (const k of IGNORED) delete clean[k];
  return clean;
}

// Keeps one oversized payload from bloating the audit collection
function limit(value) {
  if (value === null) return null;
  const size = Buffer.byteLength(JSON.stringify(value));
  return size > MAX_BYTES ? { _truncated: true, bytes: size } : value;
}

// Returns { before, after }.
//  - create  (before null):  after = whole new object
//  - delete  (after null):   before = whole old object
//  - update:                 only the fields that changed, e.g.
//                            before { availableTraumaBays: 5 }, after { availableTraumaBays: 4 }
function diffObjects(beforeRaw, afterRaw) {
  const before = prepare(beforeRaw);
  const after = prepare(afterRaw);
  if (!isPlainObject(before) || !isPlainObject(after)) {
    return { before: limit(before), after: limit(after) };
  }
  const b = {};
  const a = {};
  for (const key of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (!isDeepStrictEqual(before[key], after[key])) {
      if (key in before) b[key] = before[key];
      if (key in after) a[key] = after[key];
    }
  }
  return { before: limit(b), after: limit(a) };
}

module.exports = { diffObjects, prepare };
