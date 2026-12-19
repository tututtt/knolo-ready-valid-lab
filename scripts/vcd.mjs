// Focused Icarus ASCII VCD reader. Keep only the selected eight pins.
// Changes at a posedge timestamp (including NBA writes) are *all* excluded
// from that sample, even if an output appears before the clock in the file.
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';

const widths = { clk: 1, rst: 1, iv: 1, ir: 1, din: 8, ov: 1, ready: 1, dout: 8 };

function sample(pins, tick) {
  const value = name => {
    const bits = pins[name];
    if (!bits || /[xz]/i.test(bits)) throw new Error('Unknown ' + name + ' before #' + tick);
    return parseInt(bits, 2);
  };
  if (value('rst')) return [1, 0, 0, 0, 0, 0, 0];
  const iv = value('iv'), ov = value('ov');
  return [0, iv, value('ir'), iv ? value('din') : 0, ov, value('ready'), ov ? value('dout') : 0];
}

export async function parseVCD(lines, scope) {
  if (!scope) throw new Error('Specify a VCD scope, for example capture.dut');
  const stack = [], rows = [], ticks = [];
  const ids = new Map(), declared = new Set();
  const pins = {};
  let before = {}, tick = -1n, clockChanges = 0;
  let header = true, skip = false, dumping = false;
  for await (const raw of lines) {
    const line = raw.trim();
    if (!line) continue;
    if (skip) {
      if (/(?:^|\s)\$end$/.test(line)) skip = false;
      continue;
    }
    if (/^\$(date|version|timescale|comment)\b/.test(line)) {
      skip = !/\s\$end$/.test(line);
      continue;
    }
    if (header) {
      const parts = line.split(/\s+/);
      if (parts.at(-1) !== '$end') throw new Error('Expected a single-line VCD declaration');
      if (parts[0] === '$scope') stack.push(parts[2]);
      else if (parts[0] === '$upscope') {
        if (!stack.length) throw new Error('Unbalanced VCD scopes');
        stack.pop();
      } else if (parts[0] === '$var') {
        const [, type, width, id, name] = parts;
        if (stack.join('.') !== scope || !Object.hasOwn(widths, name)) continue;
        if (!['wire', 'reg', 'logic', 'bit'].includes(type) || Number(width) !== widths[name]) {
          throw new Error('Expected ' + widths[name] + ' bits for ' + name);
        }
        if (declared.has(name)) throw new Error('Duplicate declaration of ' + name);
        declared.add(name);
        if (!ids.has(id)) ids.set(id, []);
        ids.get(id).push(name);
      } else if (parts[0] === '$enddefinitions') {
        if (stack.length) throw new Error('Unbalanced VCD scopes');
        for (const name of Object.keys(widths)) {
          if (!declared.has(name)) throw new Error('Missing signal ' + scope + '.' + name);
        }
        header = false;
      } else throw new Error('Unsupported VCD declaration');
      continue;
    }
    if (/^#\d+$/.test(line)) {
      const next = BigInt(line.slice(1));
      if (next < tick) throw new Error('Time moved backwards');
      if (next !== tick) {
        before = { ...pins };
        clockChanges = 0;
        tick = next;
      }
      continue;
    }
    if (line === '$dumpvars' || line === '$dumpall') {
      if (dumping) throw new Error('Nested dump control');
      dumping = true;
      continue;
    }
    if (line === '$end' && dumping) { dumping = false; continue; }
    if (line.startsWith('$')) throw new Error('Unsupported VCD control: ' + line);
    const other = /^[rRsS]\S+\s+(\S+)$/.exec(line);
    if (other) {
      if (ids.has(other[1])) throw new Error('Expected logic data for a selected pin');
      continue;
    }
    const scalar = /^([01xXzZ])(\S+)$/.exec(line);
    const change = scalar ?? /^[bB]([01xXzZ]+)\s+(\S+)$/.exec(line);
    if (!change) throw new Error('Expected one VCD value change per line');
    const [, bits, id] = change;
    for (const name of ids.get(id) ?? []) {
      if (scalar && widths[name] > 1) throw new Error('Expected vector data for ' + name);
      if (bits.length > widths[name]) throw new Error('Value too wide for ' + name);
      if (name === 'clk' && bits !== pins.clk) {
        if (!/^[01]$/.test(bits)) throw new Error('Unknown clock');
        if (++clockChanges > 1) throw new Error('Multiple clock changes at #' + tick);
        if (bits === '1') {
          if (before.clk !== '0') throw new Error('Start with a settled low clock');
          rows.push(sample(before, tick));
          ticks.push(tick.toString());
        }
      }
      pins[name] = bits;
    }
  }
  if (header || skip || dumping) throw new Error('Incomplete VCD structure');
  if (!rows.length) throw new Error('No rising edges');
  if (!rows[0][0]) throw new Error('Capture a reset edge first');
  return { rows, ticks };
}

export async function readVCD(path, scope) {
  const stream = createReadStream(path, 'utf8');
  const lines = createInterface({ input: stream, crlfDelay: Infinity });
  try { return await parseVCD(lines, scope); }
  finally { lines.close(); stream.destroy(); }
}
