import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { validate, computeCheckDigit, normalize, CATEGORIES } from '../src/index.js';

describe('computeCheckDigit', () => {
  test('CSQU305438 -> 3', () => {
    assert.equal(computeCheckDigit('CSQU305438'), 3);
  });

  test('accepts a full 11-character number and ignores the 11th character', () => {
    assert.equal(computeCheckDigit('CSQU3054389'), 3);
  });

  test('normalizes its input', () => {
    assert.equal(computeCheckDigit(' csq-u 305438 '), 3);
  });

  test('remainder 10 maps to check digit 0', () => {
    // C=13, S=30, Q=28, U=32; 13 + 60 + 112 + 256 + 16 + 0 + 0 + 384 + 768 + 1536 = 3145
    const body = 'CSQU100333';
    const weights = [13, 30, 28, 32, 1, 0, 0, 3, 3, 3];
    const sum = weights.reduce((acc, v, i) => acc + v * 2 ** i, 0);
    assert.equal(sum, 3145);
    assert.equal(sum % 11, 10);
    assert.equal(computeCheckDigit(body), 0);
  });

  test('letter values skip multiples of 11', () => {
    // Bodies differing only in the first letter: weight 1, so the value shows directly.
    const base = computeCheckDigit('AAAU000000'); // sum of the fixed part
    const sum = (first) => {
      const values = { A: 10, B: 12, K: 21, L: 23, U: 32, V: 34, Z: 38 };
      return (values[first] + 10 * 2 + 10 * 4 + 32 * 8) % 11 % 10;
    };
    assert.equal(base, sum('A'));
    for (const letter of ['B', 'K', 'L', 'U', 'V', 'Z']) {
      assert.equal(computeCheckDigit(`${letter}AAU000000`), sum(letter), letter);
    }
  });

  test('throws on malformed bodies', () => {
    assert.throws(() => computeCheckDigit(''), TypeError);
    assert.throws(() => computeCheckDigit('CSQU30543'), TypeError);
    assert.throws(() => computeCheckDigit('CSQ1305438'), TypeError);
    assert.throws(() => computeCheckDigit('CSQU30543A'), TypeError);
    assert.throws(() => computeCheckDigit('CSQU30543838'), TypeError);
  });
});

describe('normalize', () => {
  test('strips spaces, dashes and uppercases', () => {
    assert.equal(normalize('  csq-u-305438-3  '), 'CSQU3054383');
  });

  test('removes dots, slashes, underscores and tabs', () => {
    assert.equal(normalize('CSQU.305438/3'), 'CSQU3054383');
    assert.equal(normalize('csqu_305438\t3'), 'CSQU3054383');
  });

  test('returns the cleaned string when incomplete', () => {
    assert.equal(normalize('csq u'), 'CSQU');
  });

  test('keeps junk characters so validate can report them', () => {
    assert.equal(normalize('CSQU30543#83'), 'CSQU30543#83');
  });

  test('empty and missing input give ""', () => {
    assert.equal(normalize(''), '');
    assert.equal(normalize('   '), '');
    assert.equal(normalize(null), '');
    assert.equal(normalize(undefined), '');
  });
});

describe('validate', () => {
  test('CSQU3054383 is valid', () => {
    const r = validate('CSQU3054383');
    assert.deepEqual(r, {
      input: 'CSQU3054383',
      normalized: 'CSQU3054383',
      valid: true,
      checkDigit: 3,
      expectedCheckDigit: 3,
      ownerCode: 'CSQ',
      category: 'U',
      categoryName: 'freight container',
      serialNumber: '305438',
      errors: [],
      messages: [],
    });
  });

  test('messy input is normalized and keeps the original', () => {
    const r = validate('  csq-u-305438-3  ');
    assert.equal(r.valid, true);
    assert.equal(r.input, '  csq-u-305438-3  ');
    assert.equal(r.normalized, 'CSQU3054383');
  });

  test('remainder-10 number with check digit 0 is accepted', () => {
    const r = validate('CSQU1003330');
    assert.equal(r.valid, true);
    assert.equal(r.checkDigit, 0);
    assert.equal(r.expectedCheckDigit, 0);
  });

  test('category J is accepted', () => {
    const digit = computeCheckDigit('CSQJ305438');
    assert.equal(digit, 6);
    const r = validate(`CSQJ305438${digit}`);
    assert.equal(r.valid, true);
    assert.equal(r.category, 'J');
    assert.equal(r.categoryName, CATEGORIES.J);
    assert.equal(r.categoryName, 'detachable equipment');
  });

  test('category Z is accepted', () => {
    const digit = computeCheckDigit('CSQZ305438');
    assert.equal(digit, 7);
    const r = validate(`CSQZ305438${digit}`);
    assert.equal(r.valid, true);
    assert.equal(r.category, 'Z');
    assert.equal(r.categoryName, 'trailer or chassis');
  });

  test('J and Z remainder-10 cases', () => {
    assert.equal(validate('CSQJ1000740').valid, true);
    assert.equal(validate('CSQZ1000000').valid, true);
  });

  test('empty input', () => {
    for (const value of ['', '   ', null, undefined]) {
      const r = validate(value);
      assert.equal(r.valid, false);
      assert.deepEqual(r.errors, ['empty']);
      assert.equal(r.normalized, null);
      assert.equal(r.messages.length, 1);
    }
  });

  test('too short and too long', () => {
    const short = validate('CSQU305438');
    assert.deepEqual(short.errors, ['invalid_length']);
    assert.equal(short.normalized, null);
    assert.match(short.messages[0], /10 characters/);
    assert.deepEqual(validate('CSQU30543831').errors, ['invalid_length']);
  });

  test('bad category letter', () => {
    const r = validate('CSQA3054383');
    assert.equal(r.valid, false);
    assert.deepEqual(r.errors, ['invalid_category']);
    assert.equal(r.category, null);
    assert.equal(r.ownerCode, 'CSQ');
    assert.equal(r.normalized, 'CSQA3054383');
  });

  test('digits in owner code', () => {
    const r = validate('C5QU3054383');
    assert.equal(r.valid, false);
    assert.ok(r.errors.includes('invalid_owner_code'));
    assert.equal(r.ownerCode, null);
    assert.equal(r.expectedCheckDigit, null);
    assert.equal(r.category, 'U');
  });

  test('wrong check digit', () => {
    const r = validate('CSQU3054384');
    assert.equal(r.valid, false);
    assert.deepEqual(r.errors, ['invalid_check_digit']);
    assert.equal(r.checkDigit, 4);
    assert.equal(r.expectedCheckDigit, 3);
    assert.match(r.messages[0], /is 4 but should be 3/);
  });

  test('letter in serial', () => {
    const r = validate('CSQU3O54383');
    assert.equal(r.valid, false);
    assert.deepEqual(r.errors, ['invalid_serial']);
    assert.equal(r.serialNumber, null);
    assert.equal(r.expectedCheckDigit, null);
    assert.equal(r.checkDigit, 3);
  });

  test('letter as check digit', () => {
    const r = validate('CSQU305438X');
    assert.deepEqual(r.errors, ['invalid_check_digit']);
    assert.equal(r.checkDigit, null);
    assert.equal(r.expectedCheckDigit, 3);
  });

  test('junk characters', () => {
    for (const value of ['CSQU30543#83', 'CSQU305438*3', 'ÇSQU3054383', '!!!']) {
      const r = validate(value);
      assert.equal(r.valid, false, value);
      assert.deepEqual(r.errors, ['invalid_characters'], value);
    }
  });

  test('several problems are all reported', () => {
    const r = validate('1234ABCDEFG');
    assert.deepEqual(r.errors, [
      'invalid_owner_code',
      'invalid_category',
      'invalid_serial',
      'invalid_check_digit',
    ]);
    assert.equal(r.messages.length, 4);
  });

  test('non-string input is converted', () => {
    assert.deepEqual(validate(12345).errors, ['invalid_length']);
  });
});
