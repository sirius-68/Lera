import assert from 'node:assert/strict';
import { test } from 'node:test';
import { empty, Field, fromText, hasGap, insert, Kind, move, template, toText } from './mathrow';

/** Press keys: '#frac' is a template key, '>' the right arrow, anything else types itself. */
const press = (...keys: string[]): Field =>
  keys.reduce((f, k) => (k[0] === '#' ? template(f, k.slice(1) as Kind, 'x') : k === '>' && f.cur.path.length ? move(f, 1) : insert(f, k)), empty());

test('the fraction key takes the whole term before it as the top', () => {
  const cases: [string[], string][] = [
    [['3', '#frac', '4'], '(3)/(4)'],
    [['x', '#pow', '2', '>', '#frac', '3'], '(x^2)/(3)'],
    [['(', 'x', '+', '1', ')', '#frac', '3'], '((x+1))/(3)'],
    [['sin(', 'x', ')', '#frac', '2'], '(sin(x))/(2)'],
    [['2', 'pi', '#frac', '3'], '(2pi)/(3)'],
    [['2', '(', 'x', '+', '1', ')', '#pow', '3', '>', '#frac', '6'], '(2(x+1)^3)/(6)'],
  ];
  for (const [keys, want] of cases) {
    const f = press(...keys);
    assert.equal(toText(f.row), want);
    assert.equal(hasGap(f.row), false, `${want} has no empty box`);
  }
});

test('the fraction key stops at a sign, an equals and an open bracket', () => {
  assert.equal(toText(press('2', '+', 'x', '#frac', '3').row), '2+(x)/(3)');
  assert.equal(toText(press('y', '=', 'x', '#frac', '3').row), 'y=(x)/(3)');
  assert.equal(toText(press('(', 'x', '#frac', '3').row), '((x)/(3)');
  assert.equal(toText(press('x', '-', '#frac', '3').row), 'x-(3)/()');
});

test('a line pulled back for editing keeps its boxes', () => {
  const lines = ['(3)/(4)', 'x^(12)', 'x^2+3x', 'sqrt(x+1)', 'abs(x-2)', '((x+1))/(2)', '((x^2)/(2))/(3)', '∫ (3x^2) dx', '∫[0, (pi)/(2)] (sin(x)) dx', 'd/dx(sin(x)^2)', 'lim x→2 ((x+1)/(2))', '3∫ (x) dx+C'];
  for (const line of lines) {
    const f = fromText(line);
    assert.equal(toText(f.row), line);
    assert.ok(f.row.some((i) => typeof i === 'object'), `${line} is drawn with boxes`);
    assert.equal(hasGap(f.row), false);
  }
});

test('a line that is not written in boxes comes back exactly as it was', () => {
  for (const line of ['2x+3=7', '2(x+3)=14', 'no solution', 'x<=4', 'x=1 or x=2', '(x+1', 'x^', '∫ x dx', 'so x is 5', 'sqrt(x']) assert.equal(toText(fromText(line).row), line);
});
