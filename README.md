# container-number-validator

Validate shipping container numbers against **ISO 6346** and find duplicates in a list, including numbers that differ only because an OCR engine read `O` as `0`, `I` as `1`, `B` as `8` or `S` as `5`.

- Zero runtime dependencies. Plain ESM JavaScript with JSDoc types, no build step.
- Works in Node.js 18+ and in the browser (the same file powers the demo page).
- Comes with a small CLI that reads CSV, plain text or stdin and prints a report.

**Live demo:** https://thesnowguru.github.io/container-number-validator/

## How a container number is built

An ISO 6346 number has 11 characters, for example `CSQU3054383`:

| Part | Characters | Example | Rule |
| --- | --- | --- | --- |
| Owner code | 1-3 | `CSQ` | three letters A-Z |
| Category | 4 | `U` | `U` freight container, `J` detachable equipment, `Z` trailer or chassis |
| Serial number | 5-10 | `305438` | six digits |
| Check digit | 11 | `3` | computed from characters 1-10 |

The check digit is calculated like this: each letter gets a value starting at A = 10 and skipping multiples of 11 (so B = 12, K = 21, L = 23, U = 32, V = 34, Z = 38). Digits keep their own value. Each of the first 10 values is multiplied by 2 to the power of its position (0 to 9). Take the sum modulo 11. If that leaves 10, the check digit is 0.

## Quick start

The package is not on the npm registry. Install it from GitHub or from a local copy:

```sh
npm install github:TheSnowGuru/container-number-validator
# or, from a checkout
npm install /path/to/container-number-validator
```

```js
import { validate, findDuplicates } from 'container-number-validator';

validate('CSQU 305438 3').valid; // true

findDuplicates(['CSQU3054383', 'CSQU3O54383']).near[0].suggested; // 'CSQU3054383'
```

Run the CLI:

```sh
npx container-number-validator boxes.csv
```

## API

All functions are exported from the package root.

### `validate(code)`

Normalizes the input and checks every part of the number. All problems found are reported, not only the first.

```js
validate('CSQU3054384');
// {
//   input: 'CSQU3054384',
//   normalized: 'CSQU3054384',
//   valid: false,
//   checkDigit: 4,
//   expectedCheckDigit: 3,
//   ownerCode: 'CSQ',
//   category: 'U',
//   categoryName: 'freight container',
//   serialNumber: '305438',
//   errors: ['invalid_check_digit'],
//   messages: ['Check digit is 4 but should be 3.']
// }
```

| Field | Meaning |
| --- | --- |
| `input` | The original input. |
| `normalized` | Compact 11-character form, or `null` when the cleaned input is empty, has the wrong length or contains junk characters. |
| `valid` | `true` when there are no errors. |
| `checkDigit` | Digit found in position 11, or `null`. |
| `expectedCheckDigit` | Digit computed from characters 1-10 when they are 4 letters + 6 digits, otherwise `null`. |
| `ownerCode`, `category`, `categoryName`, `serialNumber` | Parsed parts, each `null` when that part is invalid. |
| `errors` | Error codes (see below). Empty when valid. |
| `messages` | One short English sentence per error code, in the same order. |

Error codes:

| Code | When |
| --- | --- |
| `empty` | Nothing left after removing whitespace and separators. |
| `invalid_characters` | Contains something other than letters, digits and separators (for example `#` or `*`). |
| `invalid_length` | Not 11 characters after normalizing. |
| `invalid_owner_code` | Characters 1-3 are not all letters. |
| `invalid_category` | Character 4 is not `U`, `J` or `Z`. |
| `invalid_serial` | Characters 5-10 are not all digits. |
| `invalid_check_digit` | Character 11 is not a digit, or does not match the computed check digit. |

### `computeCheckDigit(code)`

Returns the check digit (0-9) for a 10-character body. A full 11-character number is also accepted; its last character is ignored. Input is normalized first. Throws a `TypeError` if the first 10 characters are not 4 letters followed by 6 digits.

```js
computeCheckDigit('CSQU305438'); // 3
computeCheckDigit('CSQU100333'); // 0  (sum % 11 is 10)
```

### `normalize(code)`

Uppercases and removes whitespace and common separators: dashes, dots, underscores, slashes, commas, semicolons, colons, pipes, quotes and brackets. Any other character is kept so that `validate` can flag it.

The result is the compact 11-character form when the input contains a complete number. Otherwise the cleaned string is returned as-is, even if it is too short or too long. Empty, `null` or `undefined` input returns `''`.

```js
normalize('  csq-u-305438-3  '); // 'CSQU3054383'
normalize('csq u');              // 'CSQU'
```

### `parseList(text)`

Splits pasted text into a list of entries, ready for `validate` and `findDuplicates`. New lines, commas, semicolons and tabs always separate entries. A piece between them stays whole when its `normalize` form is at most 11 characters, so a number written in groups is not torn apart; only a longer piece is split further on whitespace. Entries are trimmed but keep their original spelling.

```js
parseList('CSQU 305438-3\nCSQU-305438-3');   // ['CSQU 305438-3', 'CSQU-305438-3']
parseList('CSQU3054383, CSQJ3054386');        // ['CSQU3054383', 'CSQJ3054386']
parseList('CSQU3054383 CSQJ3054386');         // ['CSQU3054383', 'CSQJ3054386']
```

### `findDuplicates(list)`

Takes an array of strings and returns three kinds of groups. Empty entries are ignored, and groups appear in order of first occurrence.

```js
findDuplicates([
  'CSQU3054383',
  'CSQU3054383',
  'csqu 305438-3',
  'CSQU3O54383',
]);
// {
//   exact: [
//     { numbers: ['CSQU3054383', 'CSQU3054383'], normalized: 'CSQU3054383', count: 2 }
//   ],
//   normalized: [
//     { numbers: ['CSQU3054383', 'CSQU3054383', 'csqu 305438-3'], normalized: 'CSQU3054383', count: 3 }
//   ],
//   near: [
//     {
//       readings: [
//         { normalized: 'CSQU3054383', numbers: ['CSQU3054383', 'CSQU3054383', 'csqu 305438-3'], valid: true },
//         { normalized: 'CSQU3O54383', numbers: ['CSQU3O54383'], valid: false }
//       ],
//       validReadings: ['CSQU3054383'],
//       suggested: 'CSQU3054383',
//       count: 4
//     }
//   ]
// }
```

- **`exact`** – the identical string appears more than once.
- **`normalized`** – entries that are equal after `normalize()` but were written in at least two different ways. The group lists *every* entry with that normalized value, including exact repeats, so one container can show up in both `exact` and `normalized`.
- **`near`** – distinct 11-character readings that differ in exactly one position, where the two characters are one of the pairs `O`/`0`, `I`/`1`, `B`/`8` or `S`/`5`. Readings are linked transitively. Each reading says whether it passes validation, and `suggested` holds the valid reading when exactly one reading is valid (otherwise `null`). No other edit distances are considered.

### `CATEGORIES`

A frozen object mapping `U`, `J` and `Z` to their English names.

## CLI

```
container-number-validator [--json] [file]
iso6346 [--json] [file]
```

- With a file path, reads that file. With no path (or `-`), reads stdin.
- Text input: one number per line; blank lines are skipped. Each line is split with `parseList`, so `CSQU 305438-3` is one number and a line holding several space-separated numbers gives one entry per number.
- CSV input is detected when lines contain commas, semicolons or tabs. The column is chosen by header name (`container`, `container_number`, `container_no`, `number`, `code`, `iso`, `box`, and similar; any header containing "container" also matches). Without a matching header, the column whose values look most like container numbers is used, falling back to the first column. Quoted cells are supported; quoted cells spanning several lines are not.
- `--json` prints a machine-readable report with the source, chosen column, counts, per-line results and duplicate groups.
- `-h`, `--help` shows usage.

Exit codes: `0` when a report was printed (even if some numbers are invalid), `1` when the input file cannot be read, `2` for usage errors.

```sh
$ printf 'CSQU3054383\nCSQU3O54383\n' | npx container-number-validator
ISO 6346 container number report
Source: stdin

Total:   2
Valid:   1
Invalid: 1

Invalid numbers
  line 2: "CSQU3O54383"
    invalid_serial: Serial number (characters 5-10) must be six digits.

Exact duplicates: 0

Same number, different spelling: 0

Possible OCR misreads (O/0, I/1, B/8, S/5): 1
  suggested CSQU3054383
    CSQU3054383 valid   "CSQU3054383" (line 1)
    CSQU3O54383 invalid "CSQU3O54383" (line 2)
```

## Demo page

`docs/index.html` is a static page served by GitHub Pages from the `docs/` folder. It loads `docs/validator.js`, which is a byte-for-byte copy of `src/index.js` (a test enforces this; run `npm run sync:docs` after editing the library). No build step, external scripts, fonts or analytics. The favicon is an inline SVG data URI in `index.html` (so it never 404s); `docs/favicon.svg` is the same graphic as a standalone file.

Because the page uses an ES module, open it through a web server rather than straight from disk, for example `npx serve docs` or `python3 -m http.server -d docs`.

## Development

```sh
npm test
```

Tests use the built-in `node:test` runner and cover the check-digit algorithm, validation errors, normalization, duplicate detection and the CLI.

## About SeaGuard

This package grew out of SeaGuard's AI video analytics for ports and container terminals, where cameras read container numbers to document container damage, catch duplicate container records and measure crane and truck turnaround. Reliable number checking is a small but essential piece of that work, so we are sharing it. Learn more at [seaguard.insightcam.si](https://seaguard.insightcam.si).

## License

[MIT](LICENSE) © 2026 SeaGuard
