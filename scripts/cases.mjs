import { readFileSync } from 'node:fs';
import { parseCSV, diagnose } from './monitor.mjs';
import assert from 'node:assert/strict';

const runs = JSON.parse(readFileSync('runs.json', 'utf8'));
const trace = name => parseCSV(runs.samples[name].csv);
export const names = ['alias', 'stale', 'drop', 'hold', 'flush', 'ready', 'pending', 'source', 'reference'];

// A missing and a stale replacement deliberately use the SAME search. The top
// result cannot distinguish them. The next valid bit can.
const queries = {
  alias: 'identical payloads replay',
  drop: 'old byte simultaneous replacement',
  stale: 'old byte simultaneous replacement',
  hold: 'output changes stall backpressure',
  flush: 'reset old visible output',
  ready: 'ready bubble full slot',
  pending: 'trace ends outstanding byte',
  source: 'source changes blocked byte',
  clean: 'reference run simultaneous transfers'
};

export function classify(rows) {
  const outcome = diagnose(rows);
  const values = new Set(rows.filter(([rst, iv, ir]) => !rst && iv && ir).map(r => r[3]));
  const aliasRisk = outcome.code === 'clean' && outcome.turns > 0 && values.size === 1;
  const key = aliasRisk ? 'alias' : outcome.code;
  const page = ['pending', 'source', 'clean'].includes(key) ? 'boundary' : key;
  if (!Object.hasOwn(queries, key)) return { rows, outcome };
  return { rows, outcome, query: queries[key], page };
}

export function example(name) {
  assert(names.includes(name), 'Unknown example: ' + name);
  if (name === 'alias') {
    assert.equal(runs.samples['reference-equal'].csv, runs.samples['stale-equal'].csv);
    const control = trace('reference-equal');
    assert.equal(diagnose(control).code, 'clean');
    assert.equal(diagnose(trace('reference')).code, 'clean');
    assert.equal(diagnose(trace('stale')).code, 'stale');
    return classify(control);
  }
  if (name === 'pending') return classify(trace('reference').slice(0, 2));
  if (name === 'source') {
    // Deliberate capture mutation to test the monitor, not simulator output.
    const rows = trace('hold').slice(0, 4);
    rows[3][3] = 33;
    return classify(rows);
  }
  return classify(trace(name));
}

export function checkWitness(name, { outcome: r, page }) {
  const checks = {
    alias: ['clean', 16, null, null], reference: ['clean', 16, null, null],
    stale: ['stale', 3, 22, 11], drop: ['drop', 3, 22, null],
    hold: ['hold', 3, 11, 22], flush: ['flush', 4, null, 22],
    ready: ['ready', 2, 1, 0], pending: ['pending', 1, 11, null],
    source: ['source', 3, 22, 33]
  };
  assert.deepEqual([r.code, r.cycle, r.expected, r.observed], checks[name]);
  if (name === 'alias' || name === 'reference') {
    assert.equal(r.accepted, 4);
    assert.equal(r.retired, 4);
    assert.equal(r.turns, 3);
    assert.equal(r.flushed, 0);
  }
  assert.equal(page, ['source', 'pending', 'reference'].includes(name) ? 'boundary' : name);
}

export function selectSource(hits, page, root) {
  const wanted = 'knowledge/' + page + '.md';
  const matches = hits.filter(h => h.imageId === 'files' && h.stateRoot === root &&
    h.match === 'all' && h.excerpt.startsWith('source: ' + wanted + '\n'));
  assert.equal(matches.length, 1, 'Need exactly one complete match for ' + wanted);
  return matches[0];
}
