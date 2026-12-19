import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { header, parseCSV, diagnose } from './monitor.mjs';

const modes = ['reference', 'drop', 'stale', 'hold', 'flush', 'ready'];
const count = {};
const samples = {};
const tmp = mkdtempSync(join(tmpdir(), 'rv-sim-'));
let output;
try {
  const exe = join(tmp, 'lab.vvp');
  execFileSync('iverilog', ['-g2012', '-s', 'tb', '-o', exe, 'rtl/slice.sv']);
  output = execFileSync('vvp', [exe], { encoding: 'utf8', maxBuffer: 2 ** 23 })
    .replaceAll('\r\n', '\n').trim() + '\n';
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

const seen = new Set();
for (const group of output.trim().split(/^@ /m).slice(1)) {
  const [id, ...events] = group.trim().split('\n');
  const [m, equal, reset, mask] = id.split(' ').map(Number);
  assert.match(id, /^[0-5] [01] [01] (?:[0-9]|[1-5][0-9]|6[0-3])$/);
  assert(!seen.has(id));
  seen.add(id);
  const csv = [header, ...events].join('\n') + '\n';
  const rows = parseCSV(csv);
  assert.equal(rows.length, 17);
  const { code } = diagnose(rows);
  const kind = modes[m];
  assert(['clean', kind].includes(code), id + ' unexpectedly returned ' + code);
  const key = kind + (equal ? '-equal' : '-distinct');
  count[key] ??= { clean: 0, flagged: 0 };
  count[key][code === 'clean' ? 'clean' : 'flagged']++;

  if (!equal && mask === (m === 3 ? 61 : 63) && reset === Number(m === 4)) {
    samples[kind] = { id, csv };
  }
  if (equal && !reset && mask === 63 && (m === 0 || m === 2)) {
    samples[kind + '-equal'] = { id, csv };
  }
}
assert.equal(seen.size, 6 * 2 * 2 * 64);
assert.equal(Object.keys(samples).length, 8);
assert.equal(samples['reference-equal'].csv, samples['stale-equal'].csv);
const report = {
  runs: seen.size,
  streamSha256: createHash('sha256').update(output).digest('hex'), count, samples
};
console.table(count);
if (process.argv[2] === '--record') {
  writeFileSync('runs.json', JSON.stringify(report, null, 2) + '\n');
} else {
  assert.deepEqual(report, JSON.parse(readFileSync('runs.json', 'utf8')));
  console.log('All ' + seen.size + ' Icarus traces match the recorded stream and summary.');
}
