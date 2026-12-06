import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { parseDue } from './due.js';

const now = new Date(2026, 11, 9, 14, 30); // Wednesday, in the server's time zone.

test('parses the four requested due-date forms', () => {
  assert.equal(parseDue('tomorrow 3pm', now), new Date(2026, 11, 10, 15).toISOString());
  assert.equal(parseDue('next Friday 10am', now), new Date(2026, 11, 11, 10).toISOString());
  assert.equal(parseDue('in 2 hours', now), new Date(now.getTime() + 7200000).toISOString());
  assert.equal(parseDue('2026-12-10 15:00', now), new Date(2026, 11, 10, 15).toISOString());
});

test('handles midnight, noon and the same named weekday', () => {
  const friday = new Date(2026, 11, 11, 9);
  assert.equal(parseDue('today 12am', now), new Date(2026, 11, 9, 0).toISOString());
  assert.equal(parseDue('TODAY 12pm', now), new Date(2026, 11, 9, 12).toISOString());
  assert.equal(parseDue('next Friday 10am', friday), new Date(2026, 11, 18, 10).toISOString());
});

test('preserves explicit timezone offsets', () => {
  assert.equal(parseDue('2026-12-10T15:00:00+09:00', now), '2026-12-10T06:00:00.000Z');
});

test('leaves invalid or empty due dates unset', () => {
  for (const input of [undefined, ' ', 'not a date', 'tomorrow 13pm', 'today 12:61',
    'next Blursday 3pm', '2026-02-30 15:00', '2026-12-10 24:00']) {
    assert.equal(parseDue(input, now), undefined, input);
  }
});
