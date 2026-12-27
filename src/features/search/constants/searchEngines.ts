import { SearchEngine } from '@/shared/types';

export const SEARCH_ENGINES: SearchEngine[] = [
  {
    id: 'google',
    name: 'Google',
    url: 'https://www.google.com/search?q=',
  },
  {
    id: 'bing',
    name: 'Bing',
    url: 'https://www.bing.com/search?q=',
  },
  {
    id: 'baidu',
    name: 'Baidu',
    url: 'https://www.baidu.com/s?wd=',
  },
  {
    id: 'duckduckgo',
    name: 'DuckDuckGo',
    url: 'https://duckduckgo.com/?q=',
  },
  {
    id: 'yahoo',
    name: 'Yahoo',
    url: 'https://search.yahoo.com/search?p=',
  },
  {
    id: 'ecosia',
    name: 'Ecosia',
    url: 'https://www.ecosia.org/search?q=',
  },
  {
    id: 'yandex',
    name: 'Yandex',
    url: 'https://yandex.com/search/?text=',
  },
];

// 垂直站内搜索预设模板（支持 %s 占位符）
export interface SearchEnginePreset {
  id: string;
  name: string;
  url: string;
}

export const CUSTOM_SEARCH_PRESETS: SearchEnginePreset[] = [
  {
    id: 'preset-github',
    name: 'GitHub',
    url: 'https://github.com/search?q=%s',
  },
  {
    id: 'preset-bilibili',
    name: 'Bilibili',
    url: 'https://search.bilibili.com/all?keyword=%s',
  },
  {
    id: 'preset-youtube',
    name: 'YouTube',
    url: 'https://www.youtube.com/results?search_query=%s',
  },
  {
    id: 'preset-wikipedia',
    name: 'Wikipedia',
    url: 'https://en.wikipedia.org/wiki/%s',
  },
  {
    id: 'preset-scholar',
    name: 'Scholar',
    url: 'https://scholar.google.com/scholar?q=%s',
  },
  {
    id: 'preset-mdn',
    name: 'MDN',
    url: 'https://developer.mozilla.org/en-US/search?q=%s',
  },
];

// 默认使用 Google 搜索引擎
export const DEFAULT_SEARCH_ENGINE: SearchEngine = SEARCH_ENGINES.find(e => e.id === 'google')!;

/**
 * 校验并规范化自定义搜索引擎 URL 模板。
 * 仅允许 http/https 协议，未填写协议时自动补全 https://。
 */
export function normalizeSearchEngineUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;

  const hasProtocol = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(trimmed);
  const candidate = hasProtocol ? trimmed : `https://${trimmed}`;

  // 用安全占位文本替换 %s / {query} 后交给 URL 构造器校验
  const testUrl = candidate.replace(/%s|\{query\}/g, 'query');
  try {
    const parsed = new URL(testUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    if (!parsed.hostname) {
      return null;
    }
    return candidate;
  } catch {
    return null;
  }
}

/**
 * 根据搜索引擎 URL 模板与查询词拼接最终跳转地址。
 * 支持 %s 与 {query} 占位符；若无占位符则直接拼接到末尾（兼容旧版前缀格式）。
 */
export function buildSearchUrl(template: string, query: string): string {
  const encodedQuery = encodeURIComponent(query);
  if (template.includes('%s')) {
    return template.replace(/%s/g, encodedQuery);
  }
  if (template.includes('{query}')) {
    return template.replace(/\{query\}/g, encodedQuery);
  }
  return `${template}${encodedQuery}`;
}

