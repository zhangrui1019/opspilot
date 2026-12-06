export interface BriefSource {
  id: number;
  tenantId: string;
  type: 'rss' | 'url';
  name: string;
  url: string;
  active: boolean;
  keywords: string;
  lastHash: string | null;
  lastFetchAt: string | null;
  lastError: string | null;
  createdAt: string;
}

export interface BriefItem {
  id: number;
  tenantId: string;
  sourceId: number | null;
  title: string;
  url: string;
  summary: string;
  publishedAt: string | null;
  hash: string;
}

export interface BriefSettings {
  frequency: 'daily' | 'twice';
  times: string[];
  timezone: string;
  maxItems: number;
  language: string;
  channels: string[];
}

export interface BriefContent {
  version: 1;
  briefDate: string;
  generatedAt: string;
  items: Array<{
    title: string;
    url: string;
    source: string;
    summary: string;
    publishedAt: string | null;
    why?: string;
    action?: string;
  }>;
  sourceErrors: Array<{ source: string; error: string }>;
}

export interface Brief {
  id: number;
  tenantId: string;
  slot: string;
  briefDate: string;
  content: BriefContent;
  generatedAt: string;
  pushedAt: string | null;
  pushError: string | null;
}
