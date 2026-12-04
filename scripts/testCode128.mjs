import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CODE128_PATTERNS,
  QUIET_ZONE,
  code128BBars,
  code128BModules,
  code128BValues,
} from '../src/apps/preview-gold/code128.js';

const sum = (pattern) => [...pattern].reduce((total, width) => total + Number(width), 0);

test('the table has 107 distinct symbols of the right width', () => {
  assert.equal(CODE128_PATTERNS.length, 107);
  assert.equal(new Set(CODE128_PATTERNS).size, 107);
  CODE128_PATTERNS.slice(0, 106).forEach((pattern, index) => {
    assert.equal(pattern.length, 6, `symbol ${index}`);
    assert.equal(sum(pattern), 11, `symbol ${index}`);
    // Code 128 parity: the bars of a data symbol add up to an even width.
    assert.equal((Number(pattern[0]) + Number(pattern[2]) + Number(pattern[4])) % 2, 0, `symbol ${index}`);
  });
  assert.equal(CODE128_PATTERNS[106], '2331112');
  assert.equal(sum(CODE128_PATTERNS[106]), 13);
});

test('the customer code encodes with start B, its checksum and stop', () => {
  // T V - 0 0 0 1 M - K 3 P X, value = ASCII - 32.
  // Checksum: (104 + 52*1 + 54*2 + 13*3 + 16*4 + 16*5 + 16*6 + 17*7 + 45*8
  //           + 13*9 + 43*10 + 19*11 + 48*12 + 56*13) mod 103 = 3082 mod 103 = 95.
  assert.deepEqual(code128BValues('TV-0001M-K3PX'), [104, 52, 54, 13, 16, 16, 16, 17, 45, 13, 43, 19, 48, 56, 95, 106]);
});

test('modules decode back to the same text', () => {
  const text = 'TV-0001M-K3PX';
  const modules = code128BModules(text);
  assert.equal(modules.length, (text.length + 2) * 11 + 13);
  const runs = modules.match(/1+|0+/g).map((run) => run.length);
  const symbols = [];
  for (let index = 0; index + 6 <= runs.length - 7; index += 6) {
    symbols.push(CODE128_PATTERNS.indexOf(runs.slice(index, index + 6).join('')));
  }
  assert.equal(runs.slice(-7).join(''), CODE128_PATTERNS[106]);
  assert.equal(symbols[0], 104);
  const data = symbols.slice(1, -1);
  const checksum = symbols.at(-1);
  assert.equal(String.fromCharCode(...data.map((value) => value + 32)), text);
  assert.equal(checksum, data.reduce((total, value, index) => total + value * (index + 1), 104) % 103);
});

test('bars keep a 10-module quiet zone on each side', () => {
  const { bars, width } = code128BBars('TV-0001M-K3PX');
  assert.equal(bars[0][0], QUIET_ZONE);
  const [lastX, lastWidth] = bars.at(-1);
  assert.equal(width - (lastX + lastWidth), QUIET_ZONE);
});

test('characters outside subset B are refused', () => {
  assert.throws(() => code128BValues('ñ'));
  assert.throws(() => code128BValues(''));
});
