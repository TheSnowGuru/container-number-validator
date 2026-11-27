import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { findDuplicates, validate, computeCheckDigit } from '../src/index.js';

describe('findDuplicates', () => {
  test('no duplicates gives empty groups', () => {
    assert.deepEqual(findDuplicates(['CSQU3054383', 'CSQJ3054386', 'CSQZ3054387']), {
      exact: [],
      normalized: [],
      near: [],
    });
    assert.deepEqual(findDuplicates([]), { exact: [], normalized: [], near: [] });
  });

  test('exact duplicates', () => {
    const r = findDuplicates(['CSQU3054383', 'CSQJ3054386', 'CSQU3054383']);
    assert.deepEqual(r.exact, [
      { numbers: ['CSQU3054383', 'CSQU3054383'], normalized: 'CSQU3054383', count: 2 },
    ]);
    assert.deepEqual(r.normalized, []);
    assert.deepEqual(r.near, []);
  });

  test('duplicates that only match after normalize', () => {
    const r = findDuplicates(['CSQU3054383', 'csqu 305438-3', 'CSQJ3054386']);
    assert.deepEqual(r.exact, []);
    assert.deepEqual(r.normalized, [
      { numbers: ['CSQU3054383', 'csqu 305438-3'], normalized: 'CSQU3054383', count: 2 },
    ]);
  });

  test('normalized group includes exact repeats too', () => {
    const r = findDuplicates(['CSQU3054383', 'CSQU 3054383', 'CSQU3054383']);
    assert.equal(r.exact.length, 1);
    assert.equal(r.normalized.length, 1);
    assert.equal(r.normalized[0].count, 3);
  });

  test('near duplicate: O/0 misread, only one reading valid', () => {
    const r = findDuplicates(['CSQU3054383', 'CSQU3O54383']);
    assert.deepEqual(r.exact, []);
    assert.deepEqual(r.normalized, []);
    assert.equal(r.near.length, 1);
    const g = r.near[0];
    assert.deepEqual(g.readings, [
      { normalized: 'CSQU3054383', numbers: ['CSQU3054383'], valid: true },
      { normalized: 'CSQU3O54383', numbers: ['CSQU3O54383'], valid: false },
    ]);
    assert.deepEqual(g.validReadings, ['CSQU3054383']);
    assert.equal(g.suggested, 'CSQU3054383');
    assert.equal(g.count, 2);
  });

  test('near duplicate: S/5 misread in the owner code', () => {
    const r = findDuplicates(['c5qu 305438 3', 'CSQU3054383']);
    assert.equal(r.near.length, 1);
    assert.equal(r.near[0].suggested, 'CSQU3054383');
    assert.deepEqual(r.near[0].readings[0].numbers, ['c5qu 305438 3']);
  });

  test('near duplicate: I/1 and B/8 misreads', () => {
    // Build valid numbers with 1 and 8 in the serial using the real algorithm.
    const valid = 'CSQU1003330';
    assert.equal(validate(valid).valid, true);
    const r1 = findDuplicates([valid, 'CSQUI003330']);
    assert.equal(r1.near[0].suggested, valid);
    const withEight = `MSKU800000${computeCheckDigit('MSKU800000')}`;
    assert.equal(validate(withEight).valid, true);
    const r8 = findDuplicates([withEight.replace('8', 'B'), withEight]);
    assert.equal(r8.near.length, 1);
    assert.equal(r8.near[0].suggested, withEight);
  });

  test('other confusions are not near duplicates', () => {
    // 3 vs 8, and two-character differences, are out of scope.
    assert.deepEqual(findDuplicates(['CSQU3054383', 'CSQU8054383']).near, []);
    assert.deepEqual(findDuplicates(['CSQU3054383', 'CSQU3O5438S']).near, []);
  });

  test('no suggestion when no reading is valid', () => {
    // Every confusable pair is one letter and one digit, and each position
    // requires exactly one of those, so two readings can never both be valid.
    const r = findDuplicates(['CSQU3O54384', 'CSQU3054384']);
    assert.equal(r.near.length, 1);
    assert.deepEqual(r.near[0].validReadings, []);
    assert.equal(r.near[0].suggested, null);
  });

  test('near groups link readings transitively', () => {
    const r = findDuplicates(['CSQU3054383', 'CSQU3O54383', 'CSQU3OS4383']);
    assert.equal(r.near.length, 1);
    assert.equal(r.near[0].readings.length, 3);
    assert.equal(r.near[0].suggested, 'CSQU3054383');
  });

  test('ignores empty entries and non-strings', () => {
    const r = findDuplicates(['', '  ', null, undefined, 'CSQU3054383']);
    assert.deepEqual(r, { exact: [], normalized: [], near: [] });
  });

  test('rejects non-array input', () => {
    assert.throws(() => findDuplicates('CSQU3054383'), TypeError);
  });
});

test('docs/validator.js is an identical copy of src/index.js', () => {
  const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  const docs = readFileSync(new URL('../docs/validator.js', import.meta.url), 'utf8');
  assert.equal(docs, src, 'run "npm run sync:docs" to update docs/validator.js');
});
