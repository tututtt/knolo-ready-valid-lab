// No DUT mode or hidden state is used by this monitor.
export const header = 'rst,iv,ir,din,ov,ready,dout';

export function parseCSV(csv) {
  const lines = csv.trim().split(/\r?\n/);
  if (lines.shift() !== header) throw new Error('Expected ' + header);
  return lines.map((line, i) => {
    if (!/^([01],){3}[0-9]{1,3},[01],[01],[0-9]{1,3}$/.test(line)) {
      throw new Error('Invalid pins at cycle ' + i);
    }
    const row = line.split(',').map(Number);
    if (row[3] > 255 || row[6] > 255) throw new Error('Expected bytes at cycle ' + i);
    return row;
  });
}

export function diagnose(rows) {
  if (!rows.length || !rows[0][0]) throw new Error('Capture a reset edge first');
  let pending = null, held = null, last = 'reset';
  let accepted = 0, retired = 0, flushed = 0, turns = 0, stalls = 0;
  for (const [cycle, row] of rows.entries()) {
    const [rst, iv, ir, din, ov, ready, dout] = row;
    const result = (code, expected, observed) =>
      ({ code, cycle, expected, observed, accepted, retired, flushed, turns, stalls });
    if (rst) {
      if (pending !== null) flushed++;
      pending = null;
      held = null;
      last = 'reset';
      continue;
    }
    if (held !== null && (!iv || din !== held)) {
      return result('source', held, iv ? din : null);
    }
    if (pending === null && ov) {
      return result(last === 'reset' ? 'flush' : 'extra', null, dout);
    }
    if (pending !== null && !ov) {
      return result(last === 'swap' ? 'drop' : 'missing', pending, null);
    }
    if (ov && pending !== dout) {
      // A mismatch after turnover is evidence of replay only when it exactly
      // repeats the previous output. Other byte corruptions are unclassified.
      const replay = last === 'swap' && dout === rows[cycle - 1][6];
      return result(last === 'stall' ? 'hold' : replay ? 'stale' : 'data', pending, dout);
    }
    // A throughput check specific to this design, separate from data integrity.
    const expectedIR = Number(!ov || ready);
    if (ir !== expectedIR) return result('ready', expectedIR, ir);

    held = iv && !ir ? din : null;
    const push = iv && ir, pop = ov && ready;
    if (pop) { retired++; pending = null; }
    if (push) { accepted++; pending = din; }
    last = push && pop ? 'swap' : ov && !ready ? 'stall' : 'other';
    if (last === 'swap') turns++;
    if (last === 'stall') stalls++;
  }
  return { code: pending === null ? 'clean' : 'pending', cycle: rows.length - 1,
    expected: pending, observed: null, accepted, retired, flushed, turns, stalls };
}

export function display(rows, result) {
  const lines = ['edge   rst    in: V R  byte    out: V R  byte     event'];
  for (const [cycle, [rst, iv, ir, din, ov, ready, dout]] of rows.entries()) {
    const byte = (v, d) => String(v && !rst ? d : '-').padStart(3);
    const push = iv && ir, pop = ov && ready;
    let label = rst ? 'reset' : push && pop ? 'pop + push' : pop ? 'pop' :
      push ? 'push' : ov ? 'stall' : '';
    if (cycle === result.cycle) label += '  <-- ' + result.code;
    lines.push(String(cycle).padStart(4) + '    ' + rst + '        ' + iv + ' ' + ir +
      '   ' + byte(iv, din) + '         ' + ov + ' ' + ready + '   ' + byte(ov, dout) + '     ' + label);
    if (cycle === result.cycle) break;
  }
  return lines.join('\n');
}
