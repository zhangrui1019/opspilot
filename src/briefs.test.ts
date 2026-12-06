import test from 'node:test';
import assert from 'node:assert/strict';
import { assertSafeHttpUrl, isPrivateAddress, stripHtml } from './briefs/rss.js';
import { AppError } from './errors.js';
import { dueSlot, localDateTime } from './briefs/scheduler.js';
import { formatBriefMessage } from './briefs/push.js';
import { discoverFeedUrl, extractPageItem } from './briefs/web.js';

test('blocks localhost and private feed URLs', () => {
  assert.throws(() => assertSafeHttpUrl('http://localhost/feed'), AppError);
  assert.throws(() => assertSafeHttpUrl('http://127.0.0.1/feed'), AppError);
  assert.throws(() => assertSafeHttpUrl('http://192.168.1.10/feed'), AppError);
  assert.throws(() => assertSafeHttpUrl('file:///etc/passwd'), AppError);
});

test('allows public http feed URLs', () => {
  assert.equal(assertSafeHttpUrl('https://example.com/feed.xml').hostname, 'example.com');
});

test('detects private address ranges', () => {
  assert.equal(isPrivateAddress('10.0.0.1'), true);
  assert.equal(isPrivateAddress('172.16.0.1'), true);
  assert.equal(isPrivateAddress('8.8.8.8'), false);
});

test('strips markup from feed summaries', () => {
  assert.equal(stripHtml('<p>Hello <b>world</b></p><script>x</script>'), 'Hello world');
});

test('computes local date and due slot in a timezone', () => {
  const now = new Date('2030-01-01T00:30:00.000Z');
  assert.deepEqual(localDateTime(now, 'Asia/Shanghai'), { date: '2030-01-01', time: '08:30' });
  const due = dueSlot(now, {
    frequency: 'daily',
    times: ['08:30'],
    timezone: 'Asia/Shanghai',
    maxItems: 10,
    language: 'zh',
    channels: []
  });
  assert.deepEqual(due, { slot: 'am', date: '2030-01-01' });
});

test('formats a Telegram brief with source links and escaping', () => {
  const message = formatBriefMessage({
    id: 1,
    tenantId: 't1',
    slot: 'manual',
    briefDate: '2030-01-01',
    content: {
      version: 1,
      briefDate: '2030-01-01',
      generatedAt: '2030-01-01T00:00:00.000Z',
      items: [
        {
          title: 'A & B',
          url: 'https://example.com/a?x=1&y=2',
          source: 'Example',
          summary: 'Short summary',
          publishedAt: '2030-01-01T00:00:00.000Z'
        }
      ],
      sourceErrors: []
    },
    generatedAt: '2030-01-01T00:00:00.000Z',
    pushedAt: null,
    pushError: null
  });
  assert.match(message, /2030-01-01/);
  assert.match(message, /A &amp; B/);
  assert.match(message, /https:\/\/example.com\/a\?x=1&amp;y=2/);
});

test('discovers an RSS autodiscovery link', () => {
  const html = `<html><head><link rel="alternate" type="application/rss+xml" href="/feed.xml"></head></html>`;
  assert.equal(discoverFeedUrl(html, 'https://example.com/blog'), 'https://example.com/feed.xml');
});

test('extracts a page change item with metadata', () => {
  const result = extractPageItem(
    `<html><head><title>Release notes</title><meta name="description" content="v2 is out"></head><body>Details here</body></html>`,
    'https://example.com/releases',
    1
  );
  assert.equal(result?.item.title, 'Release notes');
  assert.equal(result?.item.summary, 'v2 is out');
  assert.ok(result?.pageHash);
});
