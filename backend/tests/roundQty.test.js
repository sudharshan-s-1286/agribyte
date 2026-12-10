/** `roundQty` — maximum 3 decimals; float-noise removal; locked (AGENTS / C5). */
import { expect, test } from 'vitest';
import { roundQty } from '../src/common/utils/roundQty.js';

test('rounds to maximum three decimal places', () => {
  expect(roundQty(1.3200000000000003)).toBe(1.32); // Part 3 correction C5
  expect(roundQty(0.012 * 100 * 1.1)).toBe(1.32);
  expect(roundQty(2.34567)).toBe(2.346);
  expect(roundQty(31.5)).toBe(31.5);
  expect(roundQty(78.75)).toBe(78.75);
  expect(roundQty(5.25)).toBe(5.25);
  expect(roundQty(1)).toBe(1);
  expect(roundQty(0.0004)).toBe(0);
  expect(roundQty(0.0005)).toBe(0.001);
  expect(roundQty(-0.0004)).toBe(0); // no negative zero
  expect(roundQty(-2.34567)).toBe(-2.346);
});

test('respects explicit maxDp when given; validation', () => {
  expect(roundQty(1.005, 2)).toBe(1.01);
  expect(roundQty(1.4, 0)).toBe(1);
  expect(() => roundQty(Number.NaN)).toThrow(TypeError);
  expect(() => roundQty(Infinity)).toThrow(TypeError);
  expect(() => roundQty('1')).toThrow(TypeError);
  expect(() => roundQty(1, 4)).not.toThrow(); // maxDp up to 10; 4 allowed
  expect(() => roundQty(1, -1)).toThrow(RangeError);
  expect(() => roundQty(1, 11)).toThrow(RangeError);
  expect(() => roundQty(1, 1.5)).toThrow(RangeError);
});
