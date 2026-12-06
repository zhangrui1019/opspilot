import crypto from 'node:crypto';
import { fetchFeed, fetchText, stripHtml, type FeedItem } from './rss.js';

/** Find an RSS/Atom autodiscovery link in an HTML page. */
export function discoverFeedUrl(html: string, baseUrl: string): string | null {
  const linkTags = html.match(/<link\b[^>]*>/gi) || [];
  for (const tag of linkTags) {
    const attrs = new Map<string, string>();
    for (const match of tag.matchAll(/([a-zA-Z:-]+)\s*=\s*["']([^"']*)["']/g)) {
      attrs.set(match[1].toLowerCase(), match[2]);
    }
    const rel = (attrs.get('rel') || '').toLowerCase();
    const type = (attrs.get('type') || '').toLowerCase();
    const href = attrs.get('href');
    if (!href || !rel.split(/\s+/).includes('alternate')) continue;
    if (!type.includes('rss') && !type.includes('atom')) continue;
    try {
      return new URL(href, baseUrl).toString();
    } catch {
      continue;
    }
  }
  return null;
}

export interface PageResult {
  items: FeedItem[];
  pageHash: string | null;
}

function metaContent(html: string, name: string): string {
  const patterns = [
    new RegExp(`<meta[^>]+(?:name|property)=["']${name}["'][^>]*content=["']([^"']*)["']`, 'i'),
    new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]*(?:name|property)=["']${name}["']`, 'i')
  ];
  for (const pattern of patterns) {
    const match = html.match(pattern);
    if (match) return stripHtml(match[1]);
  }
  return '';
}

/** Extract a single "page changed" item from an HTML document. */
export function extractPageItem(
  html: string,
  pageUrl: string,
  sourceId: number,
  keywords = ''
): { item: FeedItem; pageHash: string } | null {
  const titleTag = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title =
    metaContent(html, 'og:title') ||
    metaContent(html, 'twitter:title') ||
    stripHtml(titleTag?.[1] || '') ||
    new URL(pageUrl).hostname;
  const description =
    metaContent(html, 'og:description') ||
    metaContent(html, 'description') ||
    metaContent(html, 'twitter:description');
  const body = stripHtml(html).slice(0, 2_000);
  const summary = (description || body).slice(0, 500);

  const terms = keywords
    .split(/[,\s，]+/)
    .map((word) => word.trim().toLowerCase())
    .filter(Boolean);
  if (terms.length && !terms.some((word) => `${title} ${summary}`.toLowerCase().includes(word))) {
    return null;
  }

  const pageHash = crypto
    .createHash('sha256')
    .update(`${title}\n${summary}\n${body.slice(0, 1_000)}`)
    .digest('hex');
  const hash = crypto
    .createHash('sha256')
    .update(`${sourceId}:${pageUrl}:${pageHash}`)
    .digest('hex');

  return {
    pageHash,
    item: {
      guid: pageUrl,
      title: title.slice(0, 300),
      url: pageUrl,
      summary,
      publishedAt: new Date().toISOString(),
      hash
    }
  };
}

/**
 * URL sources first try RSS autodiscovery; only if no feed exists do we keep a
 * single page-change item. This keeps the crawler intentionally narrow.
 */
export async function fetchWebPage(source: {
  id: number;
  url: string;
  keywords?: string;
}): Promise<PageResult> {
  const html = await fetchText(source.url, 'Page');
  const feedUrl = discoverFeedUrl(html, source.url);
  if (feedUrl) {
    return {
      items: await fetchFeed({ id: source.id, url: feedUrl, keywords: source.keywords }),
      pageHash: null
    };
  }

  const extracted = extractPageItem(html, source.url, source.id, source.keywords);
  return extracted
    ? { items: [extracted.item], pageHash: extracted.pageHash }
    : { items: [], pageHash: null };
}
