// Optional integration check. Give this a trusted, built checkout of Knolo.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readVCD } from './vcd.mjs';
import { classify } from './cases.mjs';

if (!process.argv[2]) throw new Error('Pass the path to the built integration checkout');
const repo = resolve(process.argv[2]);
const lab = fileURLToPath(new URL('../', import.meta.url));
const load = name => import(pathToFileURL(join(repo, 'packages', name, 'dist/index.js')).href);
const { codeImageBuild, codeImageQuery, codeImageStructure, codeImageExpand } = await load('code');
const { buildBox, exportBox } = await load('box');
const temp = await mkdtemp(join(tmpdir(), 'rtl replay '));
const files = join(temp, 'rtl');

async function replayRTL() {
  await mkdir(files);
  for (const name of ['slice.sv', 'capture.sv']) {
    await copyFile(join(lab, 'rtl', name), join(files, name));
  }
  const pin = await codeImageBuild(files, { rtl: true });
  assert.equal(pin.ok, true, pin.message);
  assert.equal(pin.docs, 5); // Two outlines and three modules.
  for (const [name, path] of [['slice', 'slice.sv'], ['tb', 'slice.sv'], ['capture', 'capture.sv']]) {
    const structure = await codeImageStructure(path, files);
    assert(structure.ok);
    assert(!structure.chunks[0].text.includes('always @'));
    const query = await codeImageQuery({ root: files, type: 'module', query: name, path });
    assert(query.ok && query.receipt.verified);
    const hit = query.chunks.find(c => c.name === name);
    assert(hit, name);
    const full = await codeImageExpand({ root: files, chunkId: hit.id });
    assert(full.ok && full.receipt.packDigest === pin.packDigest);
    const body = full.chunks[0].text;
    assert(body.length && (await readFile(join(files, path), 'utf8')).includes(body));
    await writeFile(join(temp, name + '.sv'), body + '\n');
    console.log(hit.id);
  }
  execFileSync('iverilog', ['-g2012', '-s', 'capture', '-o', 'capture.vvp', 'slice.sv', 'capture.sv'], { cwd: temp });
  for (const [mode, code] of ['clean', 'drop', 'stale'].entries()) {
    execFileSync('vvp', ['capture.vvp', '+mode=' + mode], { cwd: temp });
    const { rows } = await readVCD(join(temp, 'trace.vcd'), 'capture.dut');
    const { outcome } = classify(rows);
    assert.equal(outcome.code, code);
    if (mode) assert.equal(outcome.cycle, 3);
    console.log('Mode', mode, code, 'at edge', outcome.cycle);
  }
}

async function buildAndRead() {
  const output = join(temp, 'box');
  const config = {
    output, grokHome: lab, agents: ['box'], agentId: 'box', autoRebuild: false,
    scopes: { files: { roots: [join(lab, 'knowledge')] }, skills: { roots: [] },
      memory: { roots: [] }, transcripts: { roots: [] } }
  };
  const built = await buildBox(config);
  assert.deepEqual(built.skipped, []);
  const out = join(temp, 'export');
  const pack = await exportBox({ config, out, license: 'Apache-2.0', scopes: ['files'] });
  assert(pack.ok);
  const path = join(out, 'files.v5');
  assert.deepEqual(await readFile(path), await readFile(join(lab, 'evidence/slice.v5')));
  const { sha256, stateRoot } = pack.images[0];
  console.log('Identical image:', sha256);
  const cfg = join(temp, 'mcp.json');
  await writeFile(cfg, JSON.stringify({
    agentId: 'box', auditDir: join(output, 'audit'),
    mounts: [{ id: 'files', path, sha256, stateRoot, agents: ['box'],
      principal: 'box:reader', policyPath: join(output, 'policy.json') }]
  }));
  execFileSync(process.env.PYTHON || 'python', [
    join(lab, 'scripts/crosscheck.py'), repo, cfg
  ], { stdio: 'inherit' });
}

try {
  await replayRTL();
  await buildAndRead();
} finally {
  await rm(temp, { recursive: true, force: true });
}
