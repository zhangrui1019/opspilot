import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import Parser from 'rss-parser';
import { AppError } from '../errors.js';

const parser = new Parser();
const MAX_BYTES = 1_000_000;

export interface FeedItem {
  guid: string;
  title: string;
  url: string;
  summary: string;
  publishedAt: string | null;
  hash: string;
}

/** Reject non-http(s), localhost, and private IP literals before any fetch. */
export function assertSafeHttpUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError('Invalid source URL', 400, 'invalid_source_url');
  }
  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new AppError('Source must use http or https', 400, 'invalid_source_url');
  }
  if (url.username || url.password) {
    throw new AppError('Source URL must not contain credentials', 400, 'invalid_source_url');
  }
  if (url.hostname === 'localhost' || url.hostname.endsWith('.localhost')) {
    throw new AppError('Localhost sources are not allowed', 400, 'unsafe_source_url');
  }
  if (net.isIP(url.hostname) && isPrivateAddress(url.hostname)) {
    throw new AppError('Private network sources are not allowed', 400, 'unsafe_source_url');
  }
  return url;
}

/** Resolve the hostname and reject private addresses (basic SSRF defense). */
export async function assertPublicHost(url: URL): Promise<void> {
  if (net.isIP(url.hostname)) return;
  let addresses: Array<{ address: string }>;
  try {
    addresses = await dns.lookup(url.hostname, { all: true });
  } catch {
    throw new AppError('Cannot resolve source host', 400, 'source_dns_failed');
  }
  if (addresses.some((entry) => isPrivateAddress(entry.address))) {
    throw new AppError('Source resolves to a private network', 400, 'unsafe_source_url');
  }
}

export function isPrivateAddress(address: string): boolean {
  if (net.isIPv4(address)) {
    const parts = address.split('.').map(Number);
    const [a, b] = parts;
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224
    );
  }
  const lower = address.toLowerCase();
  return (
    lower === '::1' ||
    lower === '::' ||
    lower.startsWith('fc') ||
    lower.startsWith('fd') ||
    lower.startsWith('fe8') ||
    lower.startsWith('fe9') ||
    lower.startsWith('fea') ||
    lower.startsWith('feb')
  );
}

export function stripHtml(input: string): string {
  return input
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Fetch and normalize an RSS/Atom feed. Redirects are disabled to keep the
 * SSRF check meaningful; a redirected feed should be added by its final URL.
 */
/** Fetch a public URL with SSRF checks and one retry. Shared by RSS and pages. */
export async function fetchText(rawUrl: string, label = 'Feed'): Promise<string> {
  const url = assertSafeHttpUrl(rawUrl);
  await assertPublicHost(url);
  let response: Response | null = null;
  let lastError: unknown;
  // Feed hosts are occasionally slow; retry one transient failure before
  // giving up. A successful source still produces a brief if another fails.
  for (let attempt = 0; attempt < 2 && !response; attempt++) {
    try {
      const candidate = await fetch(url, {
        redirect: 'manual',
        signal: AbortSignal.timeout(15_000),
        headers: { 'User-Agent': 'OpsPilot/0.1 (+https://github.com/zhangrui1019/opspilot)' }
      });
      if (candidate.status >= 500 && attempt === 0) {
        lastError = new Error(`HTTP ${candidate.status}`);
        await new Promise((resolve) => setTimeout(resolve, 500));
        continue;
      }
      response = candidate;
    } catch (error) {
      lastError = error;
      if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
    }
  }
  if (!response) {
    const cause = lastError instanceof Error ? lastError.message : 'network error';
    throw new AppError(`${label} fetch failed: ${cause}`, 400, 'feed_fetch_failed');
  }
  if (response.status >= 300 && response.status < 400) {
    throw new AppError(`${label} redirects; add the final URL instead`, 400, 'feed_redirected');
  }
  if (!response.ok) throw new AppError(`${label} returned HTTP ${response.status}`, 400, 'feed_fetch_failed');
  const length = Number(response.headers.get('content-length') || 0);
  if (length > MAX_BYTES) throw new AppError(`${label} is too large`, 400, 'feed_too_large');
  const xml = await response.text();
  if (xml.length > MAX_BYTES) throw new AppError(`${label} is too large`, 400, 'feed_too_large');
  return xml;
}

export async function fetchFeed(source: { id: number; url: string; keywords?: string }): Promise<FeedItem[]> {
  const xml = await fetchText(source.url);

  let feed: Awaited<ReturnType<typeof parser.parseString>>;
  try {
    feed = await parser.parseString(xml);
  } catch {
    throw new AppError('Could not parse feed', 400, 'feed_parse_failed');
  }

  const keywords = (source.keywords || '')
    .split(/[,\s，]+/)
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);

  return (feed.items || [])
    .map((item) => {
      const title = stripHtml(String(item.title || '')).slice(0, 300);
      const link = String(item.link || '').trim();
      const summary = stripHtml(String(item.contentSnippet || item.content || '')).slice(0, 500);
      if (!title || !link) return null;
      try {
        assertSafeHttpUrl(link);
      } catch {
        return null;
      }
      const haystack = `${title} ${summary}`.toLowerCase();
      if (keywords.length && !keywords.some((word) => haystack.includes(word))) return null;
      const dateValue = item.isoDate || item.pubDate;
      const parsedDate = dateValue ? new Date(String(dateValue)) : null;
      const published = parsedDate && !Number.isNaN(parsedDate.getTime()) ? parsedDate.toISOString() : null;
      const guid = String(item.guid || item.id || link || title);
      const hash = crypto.createHash('sha256').update(`${source.id}:${guid}:${title}`).digest('hex');
      return { guid, title, url: link, summary, publishedAt: published, hash };
    })
    .filter((item): item is FeedItem => item !== null);
}
