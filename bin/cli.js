#!/usr/bin/env node
/**
 * Command-line report for ISO 6346 container numbers.
 * MIT License - Copyright (c) 2026 SeaGuard
 */
import fs from 'node:fs';
import path from 'node:path';
import process from 'node:process';
import { validate, findDuplicates, normalize, parseList } from '../src/index.js';

const HELP = `Usage: container-number-validator [options] [file]

Check ISO 6346 container numbers and report duplicates.

Input is a CSV file, a text file with one number per line, or stdin when
no file (or "-") is given. CSV is detected automatically; the column is
picked by header name (container, container_number, number, code, iso,
box, ...) or by which values look like container numbers.

Options:
  --json       Print a JSON report instead of text
  -h, --help   Show this help

Exit codes: 0 report printed (even if some numbers are invalid),
            1 input could not be read, 2 usage error.

Examples:
  container-number-validator boxes.csv
  cat numbers.txt | container-number-validator --json
`;

const HEADER_NAMES = [
  'container_number',
  'container_no',
  'container_nr',
  'container_id',
  'container',
  'cntr',
  'cntr_no',
  'number',
  'code',
  'iso',
  'iso6346',
  'box',
  'box_number',
  'unit',
  'unit_number',
  'equipment',
  'equipment_number',
];

/** @param {string} msg */
function usageError(msg) {
  process.stderr.write(`Error: ${msg}\n\nRun with --help for usage.\n`);
  process.exit(2);
}

/** @param {string[]} argv */
function parseArgs(argv) {
  const opts = { json: false, help: false, file: /** @type {string|null} */ (null) };
  for (const arg of argv) {
    if (arg === '--json') opts.json = true;
    else if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg !== '-' && arg.startsWith('-')) usageError(`Unknown option "${arg}".`);
    else if (opts.file !== null) usageError('Only one input file can be given.');
    else opts.file = arg;
  }
  return opts;
}

/** @returns {Promise<string>} */
function readStdin() {
  return new Promise((resolve, reject) => {
    let data = '';
    process.stdin.setEncoding('utf8');
    process.stdin.on('data', (chunk) => (data += chunk));
    process.stdin.on('end', () => resolve(data));
    process.stdin.on('error', reject);
  });
}

/**
 * Split one CSV line into cells. Handles double-quoted cells with "" escapes.
 * Quoted cells spanning several lines are not supported.
 * @param {string} line
 * @param {string} delimiter
 */
function splitCsvLine(line, delimiter) {
  const cells = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (quoted) {
      if (ch === '"' && line[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === delimiter) {
      cells.push(cell.trim());
      cell = '';
    } else cell += ch;
  }
  cells.push(cell.trim());
  return cells;
}

/** Loose check: could this value be a container number (possibly misread or invalid)? */
/** @param {string} value */
function looksLikeContainer(value) {
  const n = normalize(value);
  return /^[A-Z0-9]{11}$/.test(n) && /^[A-Z0-9]{3}[A-Z]/.test(n) && /[0-9]{4}/.test(n);
}

/** @param {string} name */
function headerKey(name) {
  return name.toLowerCase().trim().replace(/[\s.\-#]+/g, '_').replace(/^_+|_+$/g, '');
}

/**
 * Turn raw input into a list of { line, value } entries.
 * @param {string} text
 */
function extractEntries(text) {
  const lines = text.replace(/^﻿/, '').split(/\r?\n/);
  const rows = [];
  for (let i = 0; i < lines.length; i++) {
    if (lines[i].trim() !== '') rows.push({ line: i + 1, text: lines[i] });
  }
  if (rows.length === 0) return { format: 'text', column: null, entries: [] };

  const delimiter = [',', ';', '\t'].find((d) => rows.some((r) => r.text.includes(d)));
  if (!delimiter) {
    return {
      format: 'text',
      column: null,
      entries: rows.flatMap((r) => parseList(r.text).map((value) => ({ line: r.line, value }))),
    };
  }

  const table = rows.map((r) => ({ line: r.line, cells: splitCsvLine(r.text, delimiter) }));
  const first = table[0].cells;
  const keys = first.map(headerKey);

  let columnIndex = -1;
  for (const name of HEADER_NAMES) {
    columnIndex = keys.indexOf(name);
    if (columnIndex !== -1) break;
  }
  if (columnIndex === -1) columnIndex = keys.findIndex((k) => k.includes('container'));

  const hasHeader =
    columnIndex !== -1 ||
    (!first.some(looksLikeContainer) && table.slice(1).some((r) => r.cells.some(looksLikeContainer)));

  if (columnIndex === -1) {
    const body = hasHeader ? table.slice(1) : table;
    const width = Math.max(...table.map((r) => r.cells.length));
    let best = 0;
    columnIndex = 0;
    for (let c = 0; c < width; c++) {
      const score = body.filter((r) => looksLikeContainer(r.cells[c] || '')).length;
      if (score > best) {
        best = score;
        columnIndex = c;
      }
    }
  }

  const dataRows = hasHeader ? table.slice(1) : table;
  return {
    format: 'csv',
    column: hasHeader ? first[columnIndex] : `#${columnIndex + 1}`,
    entries: dataRows.map((r) => ({ line: r.line, value: r.cells[columnIndex] ?? '' })),
  };
}

/**
 * @param {{ line: number, value: string }[]} entries
 */
function buildReport(entries) {
  const results = entries.map((e) => ({ line: e.line, ...validate(e.value) }));
  const valid = results.filter((r) => r.valid).length;
  return {
    total: results.length,
    valid,
    invalid: results.length - valid,
    results,
    duplicates: findDuplicates(entries.map((e) => e.value)),
  };
}

/**
 * @param {ReturnType<typeof buildReport>} report
 * @param {string} source
 * @param {string|null} column
 */
function formatText(report, source, column) {
  /** @type {Map<string, number[]>} */
  const linesOf = new Map();
  for (const r of report.results) {
    if (!linesOf.has(r.input)) linesOf.set(r.input, []);
    /** @type {number[]} */ (linesOf.get(r.input)).push(r.line);
  }
  /** @param {string[]} originals */
  const describe = (originals) =>
    [...new Set(originals)]
      .map((o) => {
        const lines = /** @type {number[]} */ (linesOf.get(o));
        return `"${o}" (${lines.length > 1 ? 'lines' : 'line'} ${lines.join(', ')})`;
      })
      .join(', ');

  const out = [];
  out.push('ISO 6346 container number report');
  out.push(`Source: ${source}${column ? `, column ${column}` : ''}`);
  out.push('');
  out.push(`Total:   ${report.total}`);
  out.push(`Valid:   ${report.valid}`);
  out.push(`Invalid: ${report.invalid}`);

  const invalid = report.results.filter((r) => !r.valid);
  if (invalid.length) {
    out.push('', 'Invalid numbers');
    for (const r of invalid) {
      out.push(`  line ${r.line}: "${r.input}"`);
      r.errors.forEach((code, i) => out.push(`    ${code}: ${r.messages[i]}`));
    }
  }

  const { exact, normalized, near } = report.duplicates;
  out.push('', `Exact duplicates: ${exact.length}`);
  for (const g of exact) out.push(`  ${g.normalized} x${g.count}: ${describe(g.numbers)}`);

  out.push('', `Same number, different spelling: ${normalized.length}`);
  for (const g of normalized) out.push(`  ${g.normalized} x${g.count}: ${describe(g.numbers)}`);

  out.push('', `Possible OCR misreads (O/0, I/1, B/8, S/5): ${near.length}`);
  for (const g of near) {
    out.push(`  ${g.suggested ? `suggested ${g.suggested}` : 'no single valid reading'}`);
    for (const r of g.readings) {
      out.push(`    ${r.normalized} ${r.valid ? 'valid  ' : 'invalid'} ${describe(r.numbers)}`);
    }
  }
  return out.join('\n') + '\n';
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    process.stdout.write(HELP);
    return;
  }

  let text;
  let source;
  if (opts.file === null || opts.file === '-') {
    if (opts.file === null && process.stdin.isTTY) {
      usageError('No input. Pass a file path or pipe numbers into stdin.');
    }
    source = 'stdin';
    text = await readStdin();
  } else {
    source = path.basename(opts.file);
    try {
      text = fs.readFileSync(opts.file, 'utf8');
    } catch (err) {
      const reason = /** @type {NodeJS.ErrnoException} */ (err).code || String(err);
      process.stderr.write(`Error: cannot read "${opts.file}" (${reason}).\n`);
      process.exit(1);
    }
  }

  const { format, column, entries } = extractEntries(text);
  const report = buildReport(entries);

  if (opts.json) {
    process.stdout.write(JSON.stringify({ source, format, column, ...report }, null, 2) + '\n');
  } else {
    process.stdout.write(formatText(report, source, column));
  }
}

main().catch((err) => {
  process.stderr.write(`Error: ${err && err.message ? err.message : err}\n`);
  process.exit(1);
});
