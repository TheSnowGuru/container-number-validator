import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseList, validate, normalize } from '../src/index.js';

describe('parseList', () => {
  for (const written of ['CSQU 305438-3', 'CSQU-305438-3', 'CSQU 305438 3', 'csqu-305438-3', '  csq-u-305438-3  ']) {
    test(`"${written}" is one valid entry`, () => {
      const list = parseList(written);
      assert.deepEqual(list, [written.trim()]);
      const result = validate(list[0]);
      assert.equal(result.valid, true);
      assert.equal(result.normalized, 'CSQU3054383');
    });
  }

  test('keeps a grouped number whole inside a multi-line blob', () => {
    assert.deepEqual(parseList('CSQU 305438-3\nCSQU-305438-3\r\nCSQU 305438 3\n'), [
      'CSQU 305438-3',
      'CSQU-305438-3',
      'CSQU 305438 3',
    ]);
  });

  test('comma-separated numbers on one line split into two', () => {
    assert.deepEqual(parseList('CSQU3054383, CSQJ3054386'), ['CSQU3054383', 'CSQJ3054386']);
  });

  test('semicolons and tabs separate entries', () => {
    assert.deepEqual(parseList('CSQU3054383;CSQJ3054386\tCSQZ3054387'), [
      'CSQU3054383',
      'CSQJ3054386',
      'CSQZ3054387',
    ]);
  });

  test('two space-separated 11-character numbers on one line split into two', () => {
    const list = parseList('CSQU3054383 CSQJ3054386');
    assert.deepEqual(list, ['CSQU3054383', 'CSQJ3054386']);
    assert.ok(list.every((n) => validate(n).valid));
  });

  test('two grouped numbers separated by a comma stay whole', () => {
    assert.deepEqual(parseList('CSQU 305438-3, CSQJ 305438 6'), ['CSQU 305438-3', 'CSQJ 305438 6']);
  });

  test('a short invalid piece is kept as one entry so it can be reported', () => {
    assert.deepEqual(parseList('ABC 12'), ['ABC 12']);
  });

  test('drops empty and separator-only pieces', () => {
    assert.deepEqual(parseList('\n , ;\t - \n'), []);
    assert.deepEqual(parseList(''), []);
    assert.deepEqual(parseList(null), []);
    assert.deepEqual(parseList(undefined), []);
  });

  test('normalize still handles a messy single string', () => {
    assert.equal(normalize('  csq-u-305438-3  '), 'CSQU3054383');
  });
});

test('demo page uses the shared parser instead of a local one', () => {
  const html = readFileSync(new URL('../docs/index.html', import.meta.url), 'utf8');
  assert.match(html, /import \{[^}]*\bparseList\b[^}]*\} from '\.\/validator\.js'/);
  assert.doesNotMatch(html, /function parseInput/);
  assert.match(html, /<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/);
});
