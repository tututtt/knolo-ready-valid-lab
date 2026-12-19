import test from 'node:test';
import assert from 'node:assert/strict';
import { parseVCD } from '../scripts/vcd.mjs';
import { diagnose } from '../scripts/monitor.mjs';

const declarations = [
  '$date', '   Thursday', '$end',
  '$scope module bench $end',
  '$var wire 1 ! ov $end',
  '$scope module uut $end',
  '$var reg 1 a clk $end', '$var reg 1 b rst $end',
  '$var wire 1 c iv $end', '$var wire 1 d ir $end',
  '$var wire 8 # din [7:0] $end', '$var wire 1 ! ov $end',
  '$var wire 1 e ready $end', '$var reg 8 % dout [7:0] $end',
  '$upscope $end', '$upscope $end', '$enddefinitions $end'
];
const reset = ['#0', '$dumpvars', '0a', '1b', 'xc', 'xd', 'bx #', 'x!', 'xe', 'bz %', '$end',
  '#5', '1a', '0!'];
const write = ['#10', '0a', '0b', '1c', '1d', 'b1011 #', '1e'];
const release = ['#20', '0a', '0c', 'bx #', '#25', '1a', '0!'];
const parse = (...parts) => parseVCD([...declarations, ...parts.flat()], 'bench.uut');

test('outputs before and after a clock line at the same timestamp yield identical samples', async () => {
  const a = await parse(reset, write, '#15', '1!', 'b1011 %', '1a', release);
  const b = await parse(reset, write, '#15', '1a', '#15', '1!', 'b1011 %', release);
  assert.deepEqual(a, b);
  assert.deepEqual(a.ticks, ['5', '15', '25']);
  assert.deepEqual(a.rows, [
    [1,0,0,0,0,0,0], [0,1,1,11,0,1,0], [0,0,1,0,1,1,11]
  ]);
  assert.equal(diagnose(a.rows).code, 'clean');
});

test('a payload update at a rising edge cannot repair setup in an earlier sample', async () => {
  await assert.rejects(parse(reset, write, 'bx #', '#15', 'b1011 #', '1a'), /Unknown din/);
  await assert.rejects(parse(reset, write, '#15', '1a', '1!', release), /Unknown dout/);
});

test('reject a change of value type instead of silently reusing old data', async () => {
  const start = [...reset, ...write, '#15', '1a', '1!', 'b1011 %'];
  for (const bad of ['r4.0 %', 'sunknown %', 'r4.0 e']) {
    await assert.rejects(parse(start, bad, release), /Expected logic data/);
  }
  await assert.rejects(parse(start, '1%', release), /Expected vector data/);
  const valid = await parse(start, 'r4.0 unselected', 'svalue elsewhere', release);
  assert.equal(diagnose(valid.rows).code, 'clean');
});

test('retain exact tick labels beyond Number precision, including adjacent ticks', async () => {
  const result = await parse(reset, write, '#9007199254740992', 'b11111111 #', '#9007199254740993', '1a');
  assert.equal(result.ticks[1], '9007199254740993');
  assert.equal(result.rows[1][3], 255);
});

test('reject gaps, multiple transitions, reverse time and invalid clock values', async () => {
  await assert.rejects(parse(reset, '$dumpoff'), /Unsupported/);
  await assert.rejects(parse(reset, '0a'), /Multiple/);
  await assert.rejects(parse(reset, '#4'), /backwards/);
  await assert.rejects(parse(reset, '#8', 'za'), /Unknown clock/);
  await assert.rejects(parse(reset, '$dumpvars'), /Incomplete/);
});

test('require the exact scope, pin widths and a reset sampled from a known low clock', async () => {
  await assert.rejects(parseVCD([...declarations, ...reset], 'bench'), /Missing signal/);
  const wide = declarations.map(line => line.replace('8 # din', '9 # din'));
  await assert.rejects(parseVCD([...wide, ...reset], 'bench.uut'), /8 bits/);
  await assert.rejects(parse('#0', '1a'), /settled low/);
  await assert.rejects(parse(write, '#15', '1a', '0!'), /Unknown ov/);
  await assert.rejects(parse(write, '0!', '#15', '1a'), /reset edge/);
});
