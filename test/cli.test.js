import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const cli = fileURLToPath(new URL('../bin/cli.js', import.meta.url));
const fixture = (name) => fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url));
const run = (args, input) =>
  spawnSync(process.execPath, [cli, ...args], { input, encoding: 'utf8' });

test('CSV with header: picks the container column and reports JSON', () => {
  const res = run(['--json', fixture('sample.csv')]);
  assert.equal(res.status, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.format, 'csv');
  assert.equal(report.column, 'Container Number');
  assert.equal(report.total, 6);
  assert.equal(report.valid, 4);
  assert.equal(report.invalid, 2);
  assert.equal(report.results[0].line, 2);
  assert.equal(report.duplicates.exact.length, 1);
  assert.equal(report.duplicates.normalized.length, 1);
  assert.equal(report.duplicates.near.length, 1);
  assert.equal(report.duplicates.near[0].suggested, 'CSQU3054383');
});

test('text file: one number per line, blank lines skipped', () => {
  const res = run([fixture('sample.txt')]);
  assert.equal(res.status, 0, res.stderr);
  assert.match(res.stdout, /Total:\s+4/);
  assert.match(res.stdout, /Valid:\s+3/);
  assert.match(res.stdout, /line 5: "ABC"/);
  assert.match(res.stdout, /invalid_length/);
});

test('stdin, CSV without header: finds the container-looking column', () => {
  const res = run(['--json'], '1,CSQU3054383\n2,CSQU3054384\n');
  assert.equal(res.status, 0, res.stderr);
  const report = JSON.parse(res.stdout);
  assert.equal(report.source, 'stdin');
  assert.equal(report.column, '#2');
  assert.equal(report.total, 2);
  assert.equal(report.valid, 1);
});

test('help exits 0', () => {
  const res = run(['--help']);
  assert.equal(res.status, 0);
  assert.match(res.stdout, /Usage:/);
});

test('unknown option exits 2', () => {
  const res = run(['--nope']);
  assert.equal(res.status, 2);
});

test('missing file exits 1', () => {
  const res = run([fixture('does-not-exist.csv')]);
  assert.equal(res.status, 1);
  assert.match(res.stderr, /cannot read/);
});
