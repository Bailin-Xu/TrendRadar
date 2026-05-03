import axios from 'axios';
import * as cheerio from 'cheerio';
import type { SearchResult } from '../types.js';

// User Agent 列表
const USER_AGENTS = [
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.2 Safari/605.1.15'
];

// 频率限制器
class RateLimiter {
  private lastRequestTime = 0;
  private minInterval: number;

  constructor(minIntervalMs: number = 5000) {
    this.minInterval = minIntervalMs;
  }

  async wait(): Promise<void> {
    const elapsed = Date.now() - this.lastRequestTime;
    if (elapsed < this.minInterval) {
      await new Promise(resolve => setTimeout(resolve, this.minInterval - elapsed));
    }
    this.lastRequestTime = Date.now();
  }
}

const bingLimiter = new RateLimiter(5000);
const googleLimiter = new RateLimiter(10000);
const duckduckgoLimiter = new RateLimiter(3000);
const hackernewsLimiter = new RateLimiter(1000);
const redditLimiter = new RateLimiter(3000);
const githubLimiter = new RateLimiter(5000);

function getRandomUserAgent(): string {
  return USER_AGENTS[Math.floor(Math.random() * USER_AGENTS.length)];
}

export async function searchBing(query: string): Promise<SearchResult[]> {
  await bingLimiter.wait();

  try {
    const response = await axios.get('https://www.bing.com/search', {
      params: {
        q: query,
        count: 20
      },
      headers: {
        'User-Agent': getRandomUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5',
        'Accept-Encoding': 'gzip, deflate, br'
      },
      timeout: 15000
    });

    const $ = cheerio.load(response.data);
    const results: SearchResult[] = [];

    $('li.b_algo').each((_, element) => {
      const titleElement = $(element).find('h2 a');
      const title = titleElement.text().trim();
      const url = titleElement.attr('href');
      const snippet = $(element).find('.b_caption p').text().trim();

      if (title && url && url.startsWith('http')) {
        results.push({
          title,
          content: snippet,
          url,
          source: 'bing'
        });
      }
    });

    console.log(`Bing search for "${query}": found ${results.length} results`);
    return results;
  } catch (error) {
    console.error('Bing search error:', error);
    return [];
  }
}

export async function searchGoogle(query: string): Promise<SearchResult[]> {
  await googleLimiter.wait();

  try {
    const response = await axios.get('https://www.google.com/search', {
      params: {
        q: query,
        num: 20,
        hl: 'en'
      },
      headers: {
        'User-Agent': getRandomUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5'
      },
      timeout: 15000
    });

    const $ = cheerio.load(response.data);
    const results: SearchResult[] = [];

    $('div.g').each((_, element) => {
      const titleElement = $(element).find('h3').first();
      const title = titleElement.text().trim();
      const linkElement = $(element).find('a').first();
      const url = linkElement.attr('href');
      const snippet = $(element).find('.VwiC3b').text().trim();

      if (title && url && url.startsWith('http')) {
        results.push({
          title,
          content: snippet,
          url,
          source: 'google'
        });
      }
    });

    console.log(`Google search for "${query}": found ${results.length} results`);
    return results;
  } catch (error) {
    console.error('Google search error:', error);
    return [];
  }
}

// DuckDuckGo 搜索（使用 HTML 版本）
export async function searchDuckDuckGo(query: string): Promise<SearchResult[]> {
  await duckduckgoLimiter.wait();

  try {
    const response = await axios.get('https://html.duckduckgo.com/html/', {
      params: {
        q: query
      },
      headers: {
        'User-Agent': getRandomUserAgent(),
        'Accept': 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
        'Accept-Language': 'en-US,en;q=0.5'
      },
      timeout: 15000
    });

    const $ = cheerio.load(response.data);
    const results: SearchResult[] = [];

    $('.result').each((_, element) => {
      const titleElement = $(element).find('.result__title a');
      const title = titleElement.text().trim();
      const rawUrl = titleElement.attr('href');
      const snippet = $(element).find('.result__snippet').text().trim();

      // DuckDuckGo 使用重定向 URL，需要提取实际 URL
      let url = rawUrl;
      if (rawUrl && rawUrl.includes('uddg=')) {
        try {
          const urlParams = new URLSearchParams(rawUrl.split('?')[1]);
          url = decodeURIComponent(urlParams.get('uddg') || rawUrl);
        } catch {
          url = rawUrl;
        }
      }

      if (title && url && url.startsWith('http')) {
        results.push({
          title,
          content: snippet,
          url,
          source: 'duckduckgo'
        });
      }
    });

    console.log(`DuckDuckGo search for "${query}": found ${results.length} results`);
    return results;
  } catch (error) {
    console.error('DuckDuckGo search error:', error);
    return [];
  }
}

// Hacker News API（官方免费 API）
interface HNSearchResult {
  hits: Array<{
    objectID: string;
    title: string;
    url: string | null;
    story_text: string | null;
    author: string;
    points: number;
    num_comments: number;
    created_at: string;
  }>;
}

export async function searchHackerNews(query: string): Promise<SearchResult[]> {
  await hackernewsLimiter.wait();

  try {
    // 使用 Algolia 提供的 HN 搜索 API
    const oneDayAgo = Math.floor((Date.now() - 24 * 3600 * 1000) / 1000);
    const response = await axios.get<HNSearchResult>('https://hn.algolia.com/api/v1/search', {
      params: {
        query: query,
        tags: 'story', // 只搜索故事，排除评论
        hitsPerPage: 20,
        numericFilters: `created_at_i>${oneDayAgo}` // 只搜最近24小时
      },
      timeout: 15000
    });

    const results: SearchResult[] = response.data.hits
      .filter(hit => hit.url || hit.story_text) // 确保有内容
      .map(hit => ({
        title: hit.title,
        content: hit.story_text || hit.title,
        url: hit.url || `https://news.ycombinator.com/item?id=${hit.objectID}`,
        source: 'hackernews' as const,
        sourceId: hit.objectID,
        publishedAt: new Date(hit.created_at),
        score: hit.points,
        commentCount: hit.num_comments,
        author: {
          name: hit.author,
          username: hit.author
        }
      }));

    console.log(`Hacker News search for "${query}": found ${results.length} results`);
    return results;
  } catch (error) {
    console.error('Hacker News search error:', error);
    return [];
  }
}

// Reddit JSON API（无需 auth，匿名限速约 1 req/s）
interface RedditListing {
  data: {
    children: Array<{
      data: {
        id: string;
        title: string;
        selftext: string;
        url: string;
        permalink: string;
        score: number;
        num_comments: number;
        subreddit: string;
        author: string;
        created_utc: number;
        is_self: boolean;
      };
    }>;
  };
}

export async function searchReddit(query: string): Promise<SearchResult[]> {
  await redditLimiter.wait();

  try {
    const oneDayAgo = Math.floor((Date.now() - 24 * 3600 * 1000) / 1000);
    const response = await axios.get<RedditListing>('https://www.reddit.com/search.json', {
      params: {
        q: query,
        sort: 'hot',
        t: 'week',
        limit: 20,
        restrict_sr: false
      },
      headers: {
        'User-Agent': 'TrendRadar/1.0 (hotspot monitoring tool)',
        'Accept': 'application/json'
      },
      timeout: 15000
    });

    const results: SearchResult[] = response.data.data.children
      .filter(({ data }) => data.score > 5 && data.created_utc > oneDayAgo - 6 * 24 * 3600)
      .map(({ data }) => ({
        title: data.title,
        content: data.selftext?.slice(0, 500) || data.title,
        url: data.is_self
          ? `https://www.reddit.com${data.permalink}`
          : data.url,
        source: 'reddit' as const,
        sourceId: data.id,
        publishedAt: new Date(data.created_utc * 1000),
        score: data.score,
        commentCount: data.num_comments,
        author: { name: data.author, username: data.author }
      }));

    console.log(`Reddit search for "${query}": found ${results.length} results`);
    return results;
  } catch (error) {
    console.error('Reddit search error:', error);
    return [];
  }
}

// GitHub Search API（无 token 60 req/h，有 token 5000 req/h）
interface GitHubSearchResponse {
  items: Array<{
    id: number;
    full_name: string;
    description: string | null;
    html_url: string;
    stargazers_count: number;
    language: string | null;
    updated_at: string;
    owner: { login: string; avatar_url: string };
  }>;
}

interface GitHubIssueSearchResponse {
  items: Array<{
    number: number;
    title: string;
    body: string | null;
    html_url: string;
    comments: number;
    created_at: string;
    user: { login: string; avatar_url: string };
    repository_url: string;
  }>;
}

export async function searchGitHub(query: string): Promise<SearchResult[]> {
  await githubLimiter.wait();

  const headers: Record<string, string> = {
    'Accept': 'application/vnd.github+json',
    'X-GitHub-Api-Version': '2022-11-28'
  };
  if (process.env.GITHUB_TOKEN) {
    headers['Authorization'] = `Bearer ${process.env.GITHUB_TOKEN}`;
  }

  try {
    const oneWeekAgo = new Date(Date.now() - 7 * 24 * 3600 * 1000).toISOString().split('T')[0];

    // 并行搜索 repo + issue
    const [repoRes, issueRes] = await Promise.allSettled([
      axios.get<GitHubSearchResponse>('https://api.github.com/search/repositories', {
        params: { q: `${query} pushed:>${oneWeekAgo}`, sort: 'updated', order: 'desc', per_page: 10 },
        headers,
        timeout: 15000
      }),
      axios.get<GitHubIssueSearchResponse>('https://api.github.com/search/issues', {
        params: { q: `${query} created:>${oneWeekAgo} type:issue`, sort: 'created', order: 'desc', per_page: 10 },
        headers,
        timeout: 15000
      })
    ]);

    const results: SearchResult[] = [];

    if (repoRes.status === 'fulfilled') {
      repoRes.value.data.items.forEach(item => {
        results.push({
          title: `[GitHub Repo] ${item.full_name}`,
          content: item.description || item.full_name,
          url: item.html_url,
          source: 'github' as const,
          sourceId: String(item.id),
          publishedAt: new Date(item.updated_at),
          score: item.stargazers_count,
          author: { name: item.owner.login, username: item.owner.login, avatar: item.owner.avatar_url }
        });
      });
    }

    if (issueRes.status === 'fulfilled') {
      issueRes.value.data.items.forEach(item => {
        results.push({
          title: `[GitHub Issue] ${item.title}`,
          content: item.body?.slice(0, 500) || item.title,
          url: item.html_url,
          source: 'github' as const,
          sourceId: `issue-${item.number}`,
          publishedAt: new Date(item.created_at),
          commentCount: item.comments,
          author: { name: item.user.login, username: item.user.login, avatar: item.user.avatar_url }
        });
      });
    }

    console.log(`GitHub search for "${query}": found ${results.length} results`);
    return results;
  } catch (error) {
    console.error('GitHub search error:', error);
    return [];
  }
}

// 去重工具函数
export function deduplicateResults(allResults: SearchResult[]): SearchResult[] {
  const uniqueUrls = new Set<string>();
  return allResults.filter(item => {
    // 标准化 URL 用于去重
    const normalizedUrl = item.url.replace(/\/$/, '').replace(/^https?:\/\/www\./, 'https://');
    if (uniqueUrls.has(normalizedUrl)) {
      return false;
    }
    uniqueUrls.add(normalizedUrl);
    return true;
  });
}

// 聚合搜索（国际搜索引擎）
export async function searchAll(query: string): Promise<SearchResult[]> {
  const sources = [
    { name: 'Bing', fn: () => searchBing(query) },
    { name: 'HackerNews', fn: () => searchHackerNews(query) },
    { name: 'Reddit', fn: () => searchReddit(query) },
    { name: 'GitHub', fn: () => searchGitHub(query) }
  ];

  const results = await Promise.allSettled(sources.map(s => s.fn()));
  const allResults: SearchResult[] = [];

  results.forEach((result, index) => {
    if (result.status === 'fulfilled') {
      allResults.push(...result.value);
    } else {
      console.warn(`${sources[index].name} search failed:`, result.reason);
    }
  });

  const uniqueResults = deduplicateResults(allResults);
  console.log(`Search aggregation for "${query}": ${allResults.length} total, ${uniqueResults.length} unique`);
  return uniqueResults;
}
