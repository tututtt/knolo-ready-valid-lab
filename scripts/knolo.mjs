import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { join, resolve } from 'node:path';
import { readFileSync, writeFileSync } from 'node:fs';
import { buildBox, exportBox } from '@knolo/box';
import assert from 'node:assert/strict';

const tool = (pkg, name) => resolve('node_modules/@knolo', pkg, 'bin', name + '.mjs');
export const json = path => JSON.parse(readFileSync(path, 'utf8'));
export const save = (path, data) => writeFileSync(path, JSON.stringify(data, null, 2) + '\n');

export async function pack(tmp) {
  const output = join(tmp, 'box');
  const config = {
    output, grokHome: resolve('.'), agents: ['box'], agentId: 'box', autoRebuild: false,
    scopes: {
      files: { roots: [resolve('knowledge')] },
      skills: { roots: [] }, memory: { roots: [] }, transcripts: { roots: [] }
    }
  };
  const pins = await buildBox(config);
  assert.deepEqual(Object.keys(pins.scopes), ['files']);
  assert.deepEqual(pins.skipped, []);
  const exported = await exportBox({
    config, out: join(tmp, 'public'), license: 'Apache-2.0', scopes: ['files']
  });
  assert.equal(exported.ok, true);
  assert.deepEqual(exported.findings, []);
  assert.deepEqual(exported.overrides, []);
  const { sha256, stateRoot, bytes, chunks } = exported.images[0];
  const path = join(tmp, 'public', 'files.v5');
  const cfg = join(tmp, 'mcp.json');
  save(cfg, {
    agentId: 'box', auditDir: join(output, 'audit'),
    mounts: [{
      id: 'files', path, sha256, stateRoot,
      agents: ['box'], principal: 'box:reader', policyPath: join(output, 'policy.json')
    }]
  });
  return { cfg, path, pin: { sha256, stateRoot, bytes, chunks } };
}

export function receipt(...args) {
  return JSON.parse(execFileSync(process.execPath,
    [tool('cli', 'knolo'), 'receipt', ...args], { encoding: 'utf8', timeout: 20000 }));
}

// Request/response JSON-RPC over stdio. This runs the published server, not a stub.
export async function withServer(cfg, work) {
  const child = spawn(process.execPath, [tool('mcp', 'knolo-mcp'), '--config', cfg],
    { stdio: ['pipe', 'pipe', 'inherit'], windowsHide: true });
  const closed = once(child, 'close');
  const lines = createInterface({ input: child.stdout })[Symbol.asyncIterator]();
  let seq = 0;
  function send(message) {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...message }) + '\n');
  }
  async function request(method, params) {
    const id = ++seq;
    const timeout = setTimeout(() => child.kill(), 15000);
    try {
      send({ id, method, params });
      while (true) {
        const next = await lines.next();
        if (next.done) throw new Error('MCP closed before answering ' + method);
        const msg = JSON.parse(next.value);
        if (msg.id !== id) continue;
        if (msg.error) throw new Error(msg.error.message);
        return msg.result;
      }
    } finally {
      clearTimeout(timeout);
    }
  }
  try {
    await request('initialize', {
      protocolVersion: '2025-11-25', capabilities: {},
      clientInfo: { name: 'rv-lab', version: '1.0.0' }
    });
    send({ method: 'notifications/initialized' });
    const call = async (name, input) => {
      const result = await request('tools/call', { name, arguments: input });
      if (result.isError) throw new Error(result.content[0].text);
      return result.structuredContent;
    };
    return await work(call);
  } finally {
    child.stdin.end();
    const timeout = setTimeout(() => child.kill(), 3000);
    try { await closed; } finally { clearTimeout(timeout); }
  }
}
