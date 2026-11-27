/**
 * container-number-validator
 * ISO 6346 container number validation and duplicate detection.
 *
 * This module has no imports and no Node-specific code, so the exact same
 * file runs in Node.js (>= 18) and in the browser (see docs/validator.js).
 *
 * MIT License - Copyright (c) 2026 SeaGuard
 */

/**
 * @typedef {'empty'|'invalid_characters'|'invalid_length'|'invalid_owner_code'|'invalid_category'|'invalid_serial'|'invalid_check_digit'} ErrorCode
 */

/**
 * @typedef {Object} ValidationResult
 * @property {string} input                 The original input, unchanged (non-strings are converted with String()).
 * @property {string|null} normalized       The compact 11-character form, or null when the input cannot be read as one.
 * @property {boolean} valid                True when every check passes.
 * @property {number|null} checkDigit       The check digit found in the input, or null.
 * @property {number|null} expectedCheckDigit The check digit computed from the first 10 characters, or null when they are not 4 letters + 6 digits.
 * @property {string|null} ownerCode        Three-letter owner code, or null.
 * @property {'U'|'J'|'Z'|null} category    Equipment category identifier, or null.
 * @property {string|null} categoryName     Short English name of the category, or null.
 * @property {string|null} serialNumber     Six-digit serial number as a string, or null.
 * @property {ErrorCode[]} errors           Machine-readable error codes. Empty when valid.
 * @property {string[]} messages            Short English explanations, one per error code.
 */

/**
 * @typedef {Object} DuplicateGroup
 * @property {string[]} numbers   The original strings in the group, in input order.
 * @property {string} normalized  The shared normalized value.
 * @property {number} count       Number of entries in the group.
 */

/**
 * @typedef {Object} NearReading
 * @property {string} normalized  One normalized reading.
 * @property {string[]} numbers   The original strings that normalize to this reading.
 * @property {boolean} valid      Whether this reading passes full ISO 6346 validation.
 */

/**
 * @typedef {Object} NearGroup
 * @property {NearReading[]} readings  Distinct readings linked by single-character OCR confusions.
 * @property {string[]} validReadings  The readings that pass validation.
 * @property {string|null} suggested   The single valid reading, or null when zero or several readings are valid.
 * @property {number} count            Total number of original entries across all readings.
 */

/**
 * @typedef {Object} DuplicateReport
 * @property {DuplicateGroup[]} exact       Identical input strings that appear more than once.
 * @property {DuplicateGroup[]} normalized  Entries that are equal after normalize() but were written in more than one way.
 * @property {NearGroup[]} near             Readings that differ only by one O/0, I/1, B/8 or S/5 confusion.
 */

/** Equipment category identifiers allowed by ISO 6346. */
export const CATEGORIES = Object.freeze({
  U: 'freight container',
  J: 'detachable equipment',
  Z: 'trailer or chassis',
});

/** Short English explanation for every error code. */
const MESSAGES = {
  empty: 'No container number was given.',
  invalid_characters: 'Contains characters other than letters, digits and separators.',
  invalid_length: 'Must be 11 characters: 3-letter owner code, category letter, 6-digit serial and check digit.',
  invalid_owner_code: 'Owner code (characters 1-3) must be three letters A-Z.',
  invalid_category: 'Category (character 4) must be U, J or Z.',
  invalid_serial: 'Serial number (characters 5-10) must be six digits.',
  invalid_check_digit: 'Check digit (character 11) must be a single digit.',
};

/**
 * Letter values used by the check-digit algorithm. Counting starts at
 * A = 10 and skips every multiple of 11 (11, 22, 33).
 * @type {Record<string, number>}
 */
const LETTER_VALUES = (() => {
  /** @type {Record<string, number>} */
  const table = {};
  let value = 10;
  for (let i = 0; i < 26; i++) {
    if (value % 11 === 0) value++;
    table[String.fromCharCode(65 + i)] = value;
    value++;
  }
  return table;
})();

/** Separators removed by normalize(): whitespace and common punctuation used to split a number into parts. */
const SEPARATORS = /[\s\-‐-―._/\\,;:|'"`()[\]{}]+/g;

/** Pairs of characters that OCR engines commonly confuse. */
const OCR_PAIRS = [
  ['O', '0'],
  ['I', '1'],
  ['B', '8'],
  ['S', '5'],
];

/**
 * Clean up a container number as written by a person or read by OCR.
 *
 * Uppercases the input and removes whitespace and common separators
 * (dashes, dots, underscores, slashes, commas, colons, pipes, quotes and
 * brackets). Other characters are kept, so junk such as "#" or "*" stays
 * visible and validate() can report it.
 *
 * The result is the compact 11-character form when the input holds a
 * complete number. When it does not, the cleaned string is returned as-is
 * (it may be shorter, longer, or contain unexpected characters). Empty or
 * missing input returns "".
 *
 * @param {unknown} code
 * @returns {string}
 * @example normalize('  csq-u-305438-3  ') // 'CSQU3054383'
 */
export function normalize(code) {
  if (code === null || code === undefined) return '';
  return String(code).toUpperCase().replace(SEPARATORS, '');
}

/**
 * Split pasted text into a list of container number entries.
 *
 * New lines, commas, semicolons and tabs always separate entries. Each
 * piece between them is then kept whole when its normalize() form is at
 * most 11 characters, so a number written in groups such as
 * "CSQU 305438-3", "CSQU-305438-3" or "CSQU 305438 3" stays one entry.
 * Only a longer piece is split further on whitespace, so
 * "CSQU3054383 CSQJ3054386" gives two entries.
 *
 * Entries are trimmed but otherwise returned as written, so they can be
 * passed to validate() and findDuplicates() and still show the original
 * spelling. Pieces that hold only separators or whitespace are dropped.
 *
 * @param {unknown} text
 * @returns {string[]}
 * @example parseList('CSQU 305438-3, CSQJ3054386') // ['CSQU 305438-3', 'CSQJ3054386']
 */
export function parseList(text) {
  if (text === null || text === undefined) return [];
  /** @type {string[]} */
  const out = [];
  for (const raw of String(text).split(/[\r\n,;\t]+/)) {
    const piece = raw.trim();
    const compact = normalize(piece);
    if (compact === '') continue;
    if (compact.length <= 11) {
      out.push(piece);
    } else {
      for (const token of piece.split(/\s+/)) {
        if (normalize(token) !== '') out.push(token);
      }
    }
  }
  return out;
}

/**
 * Compute the ISO 6346 check digit.
 *
 * Accepts the 10-character body (owner code, category letter and serial)
 * or a full 11-character number, in which case the 11th character is
 * ignored. Input is passed through normalize() first.
 *
 * Throws a TypeError when the first 10 characters are not 4 letters
 * followed by 6 digits.
 *
 * @param {string} code
 * @returns {number} A digit from 0 to 9.
 * @example computeCheckDigit('CSQU305438') // 3
 */
export function computeCheckDigit(code) {
  const clean = normalize(code);
  if (clean.length !== 10 && clean.length !== 11) {
    throw new TypeError(
      `Expected 10 characters (4 letters + 6 digits), got ${clean.length}: "${clean}"`,
    );
  }
  const body = clean.slice(0, 10);
  if (!/^[A-Z]{4}[0-9]{6}$/.test(body)) {
    throw new TypeError(`Expected 4 letters followed by 6 digits, got "${body}"`);
  }
  let sum = 0;
  for (let i = 0; i < 10; i++) {
    const ch = body[i];
    const value = i < 4 ? LETTER_VALUES[ch] : ch.charCodeAt(0) - 48;
    sum += value * 2 ** i;
  }
  return (sum % 11) % 10;
}

/**
 * Validate a container number against ISO 6346.
 *
 * Every structural problem is reported, not just the first one, so the
 * errors array can contain several codes.
 *
 * @param {unknown} code
 * @returns {ValidationResult}
 * @example validate('CSQU 305438 3').valid // true
 */
export function validate(code) {
  const input = code === null || code === undefined ? '' : String(code);
  const clean = normalize(input);

  /** @type {ValidationResult} */
  const result = {
    input,
    normalized: null,
    valid: false,
    checkDigit: null,
    expectedCheckDigit: null,
    ownerCode: null,
    category: null,
    categoryName: null,
    serialNumber: null,
    errors: [],
    messages: [],
  };

  /** @param {ErrorCode} errorCode @param {string} [message] */
  const fail = (errorCode, message) => {
    result.errors.push(errorCode);
    result.messages.push(message || MESSAGES[errorCode]);
  };

  if (clean === '') {
    fail('empty');
    return result;
  }
  if (/[^A-Z0-9]/.test(clean)) {
    fail('invalid_characters');
    return result;
  }
  if (clean.length !== 11) {
    fail(
      'invalid_length',
      `Has ${clean.length} characters; ${MESSAGES.invalid_length.charAt(0).toLowerCase()}${MESSAGES.invalid_length.slice(1)}`,
    );
    return result;
  }

  result.normalized = clean;
  const owner = clean.slice(0, 3);
  const category = clean[3];
  const serial = clean.slice(4, 10);
  const check = clean[10];

  if (/^[A-Z]{3}$/.test(owner)) result.ownerCode = owner;
  else fail('invalid_owner_code');

  if (category === 'U' || category === 'J' || category === 'Z') {
    result.category = category;
    result.categoryName = CATEGORIES[category];
  } else {
    fail('invalid_category');
  }

  if (/^[0-9]{6}$/.test(serial)) result.serialNumber = serial;
  else fail('invalid_serial');

  if (/^[0-9]$/.test(check)) result.checkDigit = Number(check);

  if (/^[A-Z]{4}[0-9]{6}$/.test(clean.slice(0, 10))) {
    result.expectedCheckDigit = computeCheckDigit(clean);
  }

  if (result.checkDigit === null) {
    fail('invalid_check_digit');
  } else if (
    result.expectedCheckDigit !== null &&
    result.checkDigit !== result.expectedCheckDigit
  ) {
    fail(
      'invalid_check_digit',
      `Check digit is ${result.checkDigit} but should be ${result.expectedCheckDigit}.`,
    );
  }

  result.valid = result.errors.length === 0;
  return result;
}

/**
 * True when a and b are the same length and differ in exactly one
 * position, and that position holds one of the OCR-confusable pairs.
 * @param {string} a
 * @param {string} b
 */
function isOcrNeighbour(a, b) {
  if (a.length !== b.length) return false;
  let diff = -1;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) {
      if (diff !== -1) return false;
      diff = i;
    }
  }
  if (diff === -1) return false;
  const x = a[diff];
  const y = b[diff];
  return OCR_PAIRS.some(([p, q]) => (x === p && y === q) || (x === q && y === p));
}

/**
 * Find duplicate container numbers in a list.
 *
 * - exact: the same input string appears more than once.
 * - normalized: entries that are equal after normalize() but were written
 *   in at least two different ways (for example "CSQU3054383" and
 *   "csqu 305438-3"). Every entry sharing that normalized value is listed,
 *   including any exact repeats. Values that only ever appear in one
 *   spelling are reported under exact, not here.
 * - near: distinct 11-character readings that differ by exactly one
 *   character, where that character is one of the OCR-confusable pairs
 *   O/0, I/1, B/8 or S/5. Readings are linked transitively. Each group
 *   lists which readings pass ISO 6346 validation; suggested is set only
 *   when exactly one reading is valid.
 *
 * Empty entries (after normalize) are ignored. Groups are ordered by
 * first appearance in the list.
 *
 * @param {unknown[]} list
 * @returns {DuplicateReport}
 */
export function findDuplicates(list) {
  if (!Array.isArray(list)) throw new TypeError('findDuplicates expects an array');

  /** @type {Map<string, string[]>} raw string -> occurrences */
  const byRaw = new Map();
  /** @type {Map<string, string[]>} normalized -> originals */
  const byNorm = new Map();

  for (const item of list) {
    const raw = item === null || item === undefined ? '' : String(item);
    const norm = normalize(raw);
    if (norm === '') continue;
    if (!byRaw.has(raw)) byRaw.set(raw, []);
    /** @type {string[]} */ (byRaw.get(raw)).push(raw);
    if (!byNorm.has(norm)) byNorm.set(norm, []);
    /** @type {string[]} */ (byNorm.get(norm)).push(raw);
  }

  /** @type {DuplicateGroup[]} */
  const exact = [];
  for (const [raw, items] of byRaw) {
    if (items.length > 1) {
      exact.push({ numbers: items, normalized: normalize(raw), count: items.length });
    }
  }

  /** @type {DuplicateGroup[]} */
  const normalized = [];
  for (const [norm, items] of byNorm) {
    if (new Set(items).size > 1) {
      normalized.push({ numbers: items, normalized: norm, count: items.length });
    }
  }

  // Near duplicates: connected components of 11-character readings linked
  // by a single OCR confusion.
  const readings = [...byNorm.keys()].filter((k) => k.length === 11);
  const parent = readings.map((_, i) => i);
  /** @param {number} i @returns {number} */
  const find = (i) => {
    while (parent[i] !== i) {
      parent[i] = parent[parent[i]];
      i = parent[i];
    }
    return i;
  };
  for (let i = 0; i < readings.length; i++) {
    for (let j = i + 1; j < readings.length; j++) {
      if (isOcrNeighbour(readings[i], readings[j])) {
        const a = find(i);
        const b = find(j);
        if (a !== b) parent[Math.max(a, b)] = Math.min(a, b);
      }
    }
  }
  /** @type {Map<number, string[]>} */
  const components = new Map();
  readings.forEach((r, i) => {
    const root = find(i);
    if (!components.has(root)) components.set(root, []);
    /** @type {string[]} */ (components.get(root)).push(r);
  });

  /** @type {NearGroup[]} */
  const near = [];
  for (const members of components.values()) {
    if (members.length < 2) continue;
    const groupReadings = members.map((m) => ({
      normalized: m,
      numbers: /** @type {string[]} */ (byNorm.get(m)),
      valid: validate(m).valid,
    }));
    const validReadings = groupReadings.filter((r) => r.valid).map((r) => r.normalized);
    near.push({
      readings: groupReadings,
      validReadings,
      suggested: validReadings.length === 1 ? validReadings[0] : null,
      count: groupReadings.reduce((n, r) => n + r.numbers.length, 0),
    });
  }

  return { exact, normalized, near };
}
