import { extractYouTubeDurationSec, MemorySearchCache } from '../core/searchCache.ts';
import { searchExternalProviders } from './pythonBridge.ts';

export interface YouTubeSearchTrackItem {
  videoId: string;
  title: string;
  artistName: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSec: number;
  publishedAt?: string;
  source: 'youtube_data_api_v3' | 'ytmusicapi';
  catalogTrackId?: number;
}

export interface YouTubeSearchResponse {
  query: string;
  items: YouTubeSearchTrackItem[];
  suggestions: string[];
  source: 'youtube_data_api_v3' | 'ytmusicapi';
  apiKeyConfigured: boolean;
  cached: boolean;
  error?: string;
}

const ytSearchCache = new MemorySearchCache<YouTubeSearchResponse>(100, 5 * 60 * 1000);
const ytDiscoverCache = new MemorySearchCache<YouTubeSearchResponse>(10, 5 * 60 * 1000);

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function buildSuggestions(items: YouTubeSearchTrackItem[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];

  const pushUnique = (candidate: string) => {
    const clean = candidate.trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    if (seen.has(key)) return;
    seen.add(key);
    out.push(clean);
  };

  for (const item of items) {
    pushUnique(`${item.title} - ${item.artistName}`);
    pushUnique(item.artistName);
  }
  return out.slice(0, 7);
}

function isUsableApiKey(raw: string | undefined): string {
  const trimmed = (raw || '').trim();
  if (!trimmed || trimmed === 'false' || trimmed === 'MY_YOUTUBE_API_KEY') {
    return '';
  }
  return trimmed;
}

export async function searchYouTubeDataApi(
  query: string,
  maxResults: number = 8
): Promise<YouTubeSearchResponse> {
  const cleanQuery = query.trim();
  const apiKey = isUsableApiKey(process.env.YOUTUBE_API_KEY);
  const apiKeyConfigured = Boolean(apiKey);

  if (!cleanQuery) {
    return {
      query: '',
      items: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured,
      cached: false,
    };
  }

  const cached = ytSearchCache.get(`yt:${cleanQuery}`);
  if (cached) {
    return { ...cached, cached: true };
  }

  if (apiKeyConfigured) {
    try {
      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('videoCategoryId', '10'); // Music category
      searchUrl.searchParams.set('maxResults', String(Math.min(12, Math.max(1, maxResults))));
      searchUrl.searchParams.set('q', cleanQuery);
      searchUrl.searchParams.set('key', apiKey);

      const searchRes = await fetch(searchUrl.toString());
      if (!searchRes.ok) {
        const errBody = await searchRes.text();
        let apiMsg = `YouTube Data API returned HTTP ${searchRes.status}`;
        try {
          const parsed = JSON.parse(errBody) as { error?: { message?: string } };
          if (parsed.error?.message) apiMsg = parsed.error.message;
        } catch {
          // keep generic HTTP message
        }
        return {
          query: cleanQuery,
          items: [],
          suggestions: [],
          source: 'youtube_data_api_v3',
          apiKeyConfigured: true,
          cached: false,
          error: apiMsg,
        };
      }

      const searchJson = (await searchRes.json()) as {
        items?: Array<{
          id?: { videoId?: string };
          snippet?: {
            title?: string;
            channelTitle?: string;
            publishedAt?: string;
            thumbnails?: {
              high?: { url?: string };
              medium?: { url?: string };
              default?: { url?: string };
            };
          };
        }>;
      };

      const rawItems = (searchJson.items ?? []).filter((it) => it.id?.videoId);
      const videoIds = rawItems.map((it) => it.id!.videoId!).join(',');

      const durationMap = new Map<string, number>();
      if (videoIds) {
        const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
        videosUrl.searchParams.set('part', 'contentDetails');
        videosUrl.searchParams.set('id', videoIds);
        videosUrl.searchParams.set('key', apiKey);
        const videosRes = await fetch(videosUrl.toString());
        if (videosRes.ok) {
          const videosJson = (await videosRes.json()) as {
            items?: Array<{ id?: string; contentDetails?: { duration?: string } }>;
          };
          for (const v of videosJson.items ?? []) {
            if (v.id && v.contentDetails?.duration) {
              durationMap.set(v.id, extractYouTubeDurationSec(v.contentDetails.duration));
            }
          }
        }
      }

      const items: YouTubeSearchTrackItem[] = rawItems.map((it) => {
        const vid = it.id!.videoId!;
        const rawTitle = decodeHtmlEntities(it.snippet?.title || 'Untitled Track');
        const channel = decodeHtmlEntities(it.snippet?.channelTitle || 'YouTube Music');
        const cleanArtist = channel.replace(/\s*-\s*Topic$/i, '').trim() || channel;
        const thumb =
          it.snippet?.thumbnails?.high?.url ||
          it.snippet?.thumbnails?.medium?.url ||
          it.snippet?.thumbnails?.default?.url ||
          '';

        return {
          videoId: vid,
          title: rawTitle,
          artistName: cleanArtist,
          channelTitle: channel,
          thumbnailUrl: thumb,
          durationSec: durationMap.get(vid) ?? 180,
          publishedAt: it.snippet?.publishedAt,
          source: 'youtube_data_api_v3',
        };
      });

      const payload: YouTubeSearchResponse = {
        query: cleanQuery,
        items,
        suggestions: buildSuggestions(items),
        source: 'youtube_data_api_v3',
        apiKeyConfigured: true,
        cached: false,
      };
      ytSearchCache.set(`yt:${cleanQuery}`, payload);
      return payload;
    } catch (err) {
      return {
        query: cleanQuery,
        items: [],
        suggestions: [],
        source: 'youtube_data_api_v3',
        apiKeyConfigured: true,
        cached: false,
        error:
          err instanceof Error
            ? `YouTube Data API request failed: ${err.message}`
            : 'YouTube Data API request failed',
      };
    }
  }

  // Optional ytmusicapi Python bridge if installed locally; otherwise no fake catalog fallback
  try {
    const bridge = await searchExternalProviders(cleanQuery, 'ytmusic', Math.min(8, maxResults));
    if (bridge.tracks.length > 0) {
      const items: YouTubeSearchTrackItem[] = bridge.tracks.map((tr) => ({
        videoId: tr.externalId,
        title: tr.title,
        artistName: tr.artistName,
        channelTitle: `${tr.artistName} - Topic`,
        thumbnailUrl: tr.externalId
          ? `https://i.ytimg.com/vi/${tr.externalId}/hqdefault.jpg`
          : '',
        durationSec: tr.durationSec || 180,
        source: 'ytmusicapi',
      }));
      const payload: YouTubeSearchResponse = {
        query: cleanQuery,
        items,
        suggestions: buildSuggestions(items),
        source: 'ytmusicapi',
        apiKeyConfigured: false,
        cached: false,
      };
      ytSearchCache.set(`yt:${cleanQuery}`, payload);
      return payload;
    }
  } catch {
    // No fallback to dummy catalog
  }

  return {
    query: cleanQuery,
    items: [],
    suggestions: [],
    source: 'youtube_data_api_v3',
    apiKeyConfigured: false,
    cached: false,
    error:
      'YOUTUBE_API_KEY is not configured on the server. Add YOUTUBE_API_KEY in .env to search and stream via YouTube Data API.',
  };
}

export async function fetchYouTubeDiscoverTracks(
  maxResults: number = 12
): Promise<YouTubeSearchResponse> {
  const apiKey = isUsableApiKey(process.env.YOUTUBE_API_KEY);
  const apiKeyConfigured = Boolean(apiKey);

  if (!apiKeyConfigured) {
    return {
      query: 'popular_music',
      items: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: false,
      cached: false,
      error:
        'YOUTUBE_API_KEY is not configured on the server. Add YOUTUBE_API_KEY in .env to load YouTube Music tracks.',
    };
  }

  const cached = ytDiscoverCache.get('popular_music');
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const url = new URL('https://www.googleapis.com/youtube/v3/videos');
    url.searchParams.set('part', 'snippet,contentDetails');
    url.searchParams.set('chart', 'mostPopular');
    url.searchParams.set('videoCategoryId', '10');
    url.searchParams.set('maxResults', String(Math.min(16, Math.max(1, maxResults))));
    url.searchParams.set('key', apiKey);

    const res = await fetch(url.toString());
    if (!res.ok) {
      return {
        query: 'popular_music',
        items: [],
        suggestions: [],
        source: 'youtube_data_api_v3',
        apiKeyConfigured: true,
        cached: false,
        error: `YouTube Data API returned HTTP ${res.status}`,
      };
    }

    const json = (await res.json()) as {
      items?: Array<{
        id?: string;
        snippet?: {
          title?: string;
          channelTitle?: string;
          publishedAt?: string;
          thumbnails?: {
            high?: { url?: string };
            medium?: { url?: string };
            default?: { url?: string };
          };
        };
        contentDetails?: { duration?: string };
      }>;
    };

    const items: YouTubeSearchTrackItem[] = (json.items ?? [])
      .filter((it) => it.id)
      .map((it) => {
        const vid = it.id!;
        const title = decodeHtmlEntities(it.snippet?.title || 'Untitled Track');
        const channel = decodeHtmlEntities(it.snippet?.channelTitle || 'YouTube Music');
        const cleanArtist = channel.replace(/\s*-\s*Topic$/i, '').trim() || channel;
        const thumb =
          it.snippet?.thumbnails?.high?.url ||
          it.snippet?.thumbnails?.medium?.url ||
          it.snippet?.thumbnails?.default?.url ||
          `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        return {
          videoId: vid,
          title,
          artistName: cleanArtist,
          channelTitle: channel,
          thumbnailUrl: thumb,
          durationSec: it.contentDetails?.duration
            ? extractYouTubeDurationSec(it.contentDetails.duration)
            : 180,
          publishedAt: it.snippet?.publishedAt,
          source: 'youtube_data_api_v3',
        };
      });

    const payload: YouTubeSearchResponse = {
      query: 'popular_music',
      items,
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: true,
      cached: false,
    };
    ytDiscoverCache.set('popular_music', payload);
    return payload;
  } catch (err) {
    return {
      query: 'popular_music',
      items: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: true,
      cached: false,
      error:
        err instanceof Error
          ? `Failed to fetch YouTube charts: ${err.message}`
          : 'Failed to fetch YouTube charts',
    };
  }
}
