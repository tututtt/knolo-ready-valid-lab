import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import assert from 'node:assert/strict';
import { header, parseCSV, diagnose } from './monitor.mjs';
import { readVCD } from './vcd.mjs';

const modes = ['reference', 'drop', 'stale', 'hold', 'flush', 'ready'];
const count = {};
const samples = {};
const tmp = mkdtempSync(join(tmpdir(), 'rv-sim-'));
const captures = new Map();
let output;
try {
  const exe = join(tmp, 'lab.vvp');
  execFileSync('iverilog', ['-g2012', '-s', 'tb', '-o', exe, 'rtl/slice.sv']);
  output = execFileSync('vvp', [exe], { encoding: 'utf8', maxBuffer: 2 ** 23 })
    .replaceAll('\r\n', '\n').trim() + '\n';
  const cap = join(tmp, 'capture.vvp');
  execFileSync('iverilog', ['-g2012', '-s', 'capture', '-o', cap, 'rtl/slice.sv', 'rtl/capture.sv']);
  for (const mode of [0, 1, 2]) {
    execFileSync('vvp', [cap, '+mode=' + mode], { cwd: tmp });
    const path = join(tmp, 'trace.vcd');
    const dut = await readVCD(path, 'capture.dut');
    assert.deepEqual(dut, await readVCD(path, 'capture'));
    assert.deepEqual(dut.ticks, ['5000', '15000', '25000', '35000', '45000', '55000']);
    captures.set(modes[mode], dut.rows);
  }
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
for (const [name, rows] of captures) {
  assert.deepEqual(rows, parseCSV(samples[name].csv).slice(0, 6));
  assert.equal(diagnose(rows).code, name === 'reference' ? 'clean' : name);
}
console.log('Three independent VCD captures match the six pre-edge samples in both scopes.');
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
