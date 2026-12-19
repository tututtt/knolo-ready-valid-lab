import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { diagnose, parseCSV, header } from '../scripts/monitor.mjs';
import { classify, example, names, checkWitness, selectSource } from '../scripts/cases.mjs';

const load = path => JSON.parse(readFileSync(path, 'utf8'));
const { samples, count, runs } = load('runs.json');
const { pin, cases } = load('evidence/transcript.json');
const R = [1, 0, 0, 0, 0, 0, 0];
const P = [0, 1, 1, 0, 0, 1, 0];
const S = [0, 0, 0, 0, 1, 0, 0];
const D = [0, 0, 1, 0, 1, 1, 0];
const verdict = (...rows) => diagnose(rows).code;

for (const name of names) {
  test(name + ': first observation agrees with the archived report', () => {
    const sample = example(name);
    checkWitness(name, sample);
    const { decision, outputs } = cases[name];
    assert.deepEqual(sample.outcome, decision.outcome);
    assert.equal(sample.query, decision.query);
    assert.equal(decision.source, 'knowledge/' + sample.page + '.md');
    assert.equal(decision.shortlist[decision.rank - 1], decision.objectId);
    assert.equal(outputs.verify.stateRoot, pin.stateRoot);
    assert.equal(outputs.cite.pack.byteSha256, pin.sha256);
  });
}

test('same query and ranked objects, different observable valid bit and diagnosis', () => {
  const a = cases.stale.decision;
  const b = cases.drop.decision;
  assert.equal(a.query, b.query);
  assert.deepEqual(a.shortlist, b.shortlist);
  assert.equal(a.rank, 1);
  assert.equal(b.rank, 2);
  const rows = example('stale').rows.slice(0, 4);
  assert.equal(classify(rows).page, 'stale');
  rows[3][4] = 0; // Keep the byte unchanged. With valid low it no longer counts.
  assert.equal(classify(rows).page, 'drop');
});

test('same pins under equal traffic cannot identify a replay mutant', () => {
  assert.equal(samples['reference-equal'].csv, samples['stale-equal'].csv);
  assert.notEqual(samples.reference.csv, samples.stale.csv);
  assert.equal(count['stale-equal'].flagged, 0);
  assert.equal(count['stale-distinct'].flagged, 128);
  assert.equal(runs, 1536);
  assert.equal(Object.values(count).reduce((n, x) => n + x.clean + x.flagged, 0), runs);
});

test('hold through release, include byte zero, ignore data on invalid lanes', () => {
  assert.equal(verdict(R, [0,1,1,0,0,1,255], S, S, D), 'clean');
  assert.equal(verdict(R, P, S, [0,0,1,0,1,1,255]), 'hold');
  assert.equal(verdict(R, P, S, [0,0,1,0,0,1,0]), 'missing');
});

test('reset may cancel both a pending payload and an upstream obligation', () => {
  const r = diagnose([R, P, [0,1,0,77,1,0,0], [1,1,1,5,1,1,255], P, D]);
  assert.equal(r.code, 'clean');
  assert.equal(r.accepted, 2);
  assert.equal(r.retired, 1);
  assert.equal(r.flushed, 1);
});

test('unknown patterns return an observation without a guessed article', () => {
  assert.equal(classify([R, P, [0,0,1,0,1,1,23]]).outcome.code, 'data');
  assert.equal(classify([R, P, [0,0,1,0,1,1,23]]).page, undefined);
  assert.equal(verdict(R, P, D, D), 'extra');
  assert.equal(verdict(R, P, [0,1,0,33,1,0,0], D), 'source');
});

test('only the byte just retired is a replay candidate after a swap', () => {
  for (const old of [0, 11, 255]) {
    const replacement = (old + 1) % 256;
    for (let output = 0; output < 256; output++) {
      const trace = [R, [0,1,1,old,0,1,0], [0,1,1,replacement,1,1,old], [0,0,1,0,1,1,output]];
      const { page, outcome } = classify(trace);
      if (output === old) assert.equal(page, 'stale');
      else if (output === replacement) assert.equal(outcome.code, 'clean');
      else {
        assert.equal(outcome.code, 'data');
        assert.equal(page, undefined);
      }
    }
  }
});

test('ready bubble citations only apply to a full slot that can drain', () => {
  for (const ov of [0, 1]) for (const ready of [0, 1]) {
    const invalid = Number(ov && !ready);
    const { page, query, outcome } = classify([R, ...(ov ? [P] : []), [0,1,invalid,22,ov,ready,0]]);
    assert.equal(outcome.code, 'ready');
    assert.equal(outcome.expected, 1 - invalid);
    if (ov && ready) assert.equal(page, 'ready');
    else assert.equal(query, undefined);
  }
});

test('replay observability depends on turnovers, not all input bytes', () => {
  const put = byte => [0,1,1,byte,0,1,0];
  const take = byte => [0,0,1,0,1,1,byte];
  const swap = (a, b) => [0,1,1,b,1,1,a];
  const first = [R, put(11), take(11)];
  assert.equal(classify([...first, put(22), swap(22, 22), take(22)]).page, 'alias');
  assert.equal(classify([...first, put(22), swap(22, 33), take(33)]).page, 'boundary');
  assert.equal(classify([...first, put(22), swap(22, 22), R]).page, 'boundary');
  assert.equal(classify([R, put(22), swap(22, 33), R, put(44), swap(44, 44), take(44)]).page, 'alias');
  assert.equal(classify([R, put(22), swap(22, 22)]).page, 'boundary');
});

test('refuse ambiguous, partial, off-root and wrong-source hits', () => {
  const ok = { imageId: 'files', stateRoot: pin.stateRoot, match: 'all',
    excerpt: 'source: knowledge/drop.md\nlocator: lines 1-3' };
  const wrong = { ...ok, excerpt: 'source: knowledge/drop.md.bak\n' };
  assert.equal(selectSource([wrong, ok], 'drop', pin.stateRoot), ok);
  for (const bad of [[], [wrong], [ok, ok], [{ ...ok, match: 'partial' }],
    [{ ...ok, stateRoot: 'other' }], [{ ...ok, imageId: 'other' }]]) {
    assert.throws(() => selectSource(bad, 'drop', pin.stateRoot), /exactly one/);
  }
});

test('refuse truncated fields, unknown logic, oversized values and missing initial reset', () => {
  for (const line of ['0,0', '0,x,0,0,0,1,1', '0,0,1,0,0,1,256', '0,1,1,-1,0,1,0']) {
    assert.throws(() => parseCSV(header + '\n' + line));
  }
  assert.throws(() => diagnose([P, D]), /reset/);
  assert.throws(() => diagnose([]), /reset/);
  assert.deepEqual(parseCSV(header + '\r\n' + R + '\r\n'), [R]);
});

test('every six-edge pair of source requests and sink readiness masks', () => {
  // Generate legal pin histories with a queue, independently of the RTL run.
  for (let a = 0; a < 64; a++) for (let b = 0; b < 64; b++) {
    const q = [], rows = [R];
    let offer = null, sent = 0;
    for (let cycle = 0; cycle < 8; cycle++) {
      if (offer === null && (a >> cycle & 1)) offer = sent;
      const ready = cycle >= 6 ? 1 : b >> cycle & 1;
      const ir = q.length ? ready : 1;
      rows.push([0, Number(offer !== null), ir, offer ?? 0, q.length, ready, q[0] ?? 0]);
      if (ready && q.length) q.shift();
      if (ir && offer !== null) { q.push(offer); sent++; offer = null; }
    }
    const result = diagnose(rows);
    assert.equal(result.code, 'clean');
    assert.equal(result.retired, sent);
  }
});
