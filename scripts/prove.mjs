import { mkdtempSync, rmSync, mkdirSync, readFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import assert from 'node:assert/strict';
import { pack, withServer, json, save, receipt } from './knolo.mjs';
import { names, example, classify, checkWitness, selectSource } from './cases.mjs';
import { display, parseCSV } from './monitor.mjs';
import { readVCD } from './vcd.mjs';

const [action = 'verify', target = 'alias'] = process.argv.slice(2);
assert(['verify', 'build', 'demo'].includes(action));
const staging = action === 'build';
const publicDir = 'evidence';
const image = join(publicDir, 'slice.v5');
const report = join(publicDir, 'transcript.json');
const temp = mkdtempSync(join(tmpdir(), 'knolo-rv-'));

function validate(bundleFile, packPath, pin) {
  const verify = receipt('verify', bundleFile, '--pack', packPath);
  const cite = receipt('cite', bundleFile, '--pack', packPath);
  assert(verify.ok && verify.redactedCaller);
  assert.equal(verify.decision, 'allow');
  assert.equal(verify.integrity, 'record-and-replay');
  assert.equal(verify.byteSha256, pin.sha256);
  assert.equal(verify.stateRoot, pin.stateRoot);
  assert.equal(cite.version, 'knolo-verified-answer-v1');
  assert.deepEqual(cite.pack, { byteSha256: pin.sha256, stateRoot: pin.stateRoot });
  return { verify, cite };
}

async function run() {
  const { path, cfg, pin } = await pack(temp);
  const stored = staging ? undefined : json(report);
  if (!staging) {
    assert.deepEqual(stored.pin, pin);
    assert(readFileSync(path).equals(readFileSync(image)), 'Rebuilt pack differs from evidence');
  }
  const transcript = { pin, cases: {} };
  await withServer(cfg, async call => {
    for (const name of action === 'demo' ? [target] : names) {
      const own = !names.includes(name);
      const vcd = own && /\.vcd$/i.test(name) ? await readVCD(name, process.argv[4]) : null;
      const item = own ? classify(vcd?.rows ?? parseCSV(readFileSync(name, 'utf8'))) : example(name);
      const { rows, outcome, query, page } = item;
      if (!own) checkWitness(name, item);
      if (action === 'demo') {
        console.log(display(rows, outcome));
        if (vcd) console.log('Sample just before VCD tick #' + vcd.ticks[outcome.cycle]);
        console.log(outcome);
        if (name === 'alias') {
          console.log('Same pins for control and replay with 11 repeated. Now use distinct bytes:');
          for (const other of ['reference', 'stale']) {
            const data = example(other);
            console.log(other + '\n' + display(data.rows.slice(0, 4), data.outcome));
          }
        }
      }
      if (!query) {
        console.log('No matching case in this pack. The monitor reports the observation only.');
        continue;
      }
      const { hits } = await call('knolo_search', { query, imageIds: ['files'], limit: 3 });
      const selected = selectSource(hits, page, pin.stateRoot);
      const { imageId, objectId, stateRoot, receiptId } = selected;
      const doc = await call('knolo_get', { imageId, objectId, stateRoot });
      assert.equal(doc.objectId, objectId);
      assert.equal(doc.stateRoot, pin.stateRoot);
      const source = 'knowledge/' + page + '.md';
      const body = readFileSync(source, 'utf8').trim();
      assert.equal(doc.content.split('\n\n').slice(1).join('\n\n').trim(), body);
      const rank = 1 + hits.indexOf(selected);
      const shortlist = hits.map(h => h.objectId);
      const decision = { outcome, query, source, objectId, rank, shortlist };
      const file = join(temp, 'sample.json');
      if (action === 'verify') {
        const expected = stored.cases[name];
        assert.deepEqual(decision, expected.decision);
        const bundleFile = join(publicDir, name + '.json');
        const bundle = json(bundleFile);
        assert.equal(bundle.receipt.query, query);
        assert.deepEqual(bundle.receipt.returned.map(h => h.objectId), shortlist);
        assert.deepEqual(validate(bundleFile, image, pin), expected.outputs);
      }
      const out = receipt('export', receiptId, '--config', cfg, '--out', file, '--redact');
      assert(out.ok && out.redactedCaller);
      const bundle = json(file);
      assert.equal(bundle.receipt.query, query);
      assert.deepEqual(bundle.receipt.returned.map(h => h.objectId), shortlist);
      assert.equal(bundle.receipt.queryResult.resultRoot, selected.resultRoot);
      assert.equal(bundle.receipt.queryResult.planRoot, selected.planRoot);
      if (action === 'verify') {
        const archived = json(join(publicDir, name + '.json'));
        assert.deepEqual(bundle.receipt.queryResult, archived.receipt.queryResult);
      }
      const outputs = validate(file, path, pin);
      assert.equal(outputs.verify.receiptId, receiptId);
      console.log(name + ' -> ' + source + ' (hit ' + rank + '/' + hits.length + ')');
      if (staging) {
        transcript.cases[name] = { decision, outputs };
        copyFileSync(file, join(temp, name + '.json'));
      }
      if (action === 'demo') {
        console.log(body);
        console.log('Query receipt and citation for the retrieved set. The monitor chose the page.');
        console.log(JSON.stringify(outputs, null, 2));
      }
    }
  });
  if (staging) {
    mkdirSync(publicDir, { recursive: true });
    copyFileSync(path, image);
    for (const name of names) copyFileSync(join(temp, name + '.json'), join(publicDir, name + '.json'));
    save(report, transcript);
  }
  console.log('Pack', pin);
}

try { await run(); } finally { rmSync(temp, { recursive: true, force: true }); }
