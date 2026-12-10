import { extractYouTubeDurationSec, MemorySearchCache } from '../core/searchCache.ts';
import { searchExternalProviders } from './pythonBridge.ts';

export interface YouTubeSearchTrackItem {
  videoId: string;
  title: string;
  artistName: string;
  channelTitle: string;
  channelId?: string;
  thumbnailUrl: string;
  durationSec: number;
  publishedAt?: string;
  source: 'youtube_data_api_v3' | 'ytmusicapi';
  catalogTrackId?: number;
}

export interface YouTubeArtistCard {
  id: string;
  name: string;
  channelId: string;
  imageUrl: string;
  subtitle: string;
}

export interface YouTubeAlbumCard {
  id: string;
  playlistId: string;
  title: string;
  artistName: string;
  coverUrl: string;
}

export interface YouTubeSearchResponse {
  query: string;
  items: YouTubeSearchTrackItem[];
  suggestions: string[];
  artists?: YouTubeArtistCard[];
  albums?: YouTubeAlbumCard[];
  source: 'youtube_data_api_v3' | 'ytmusicapi';
  apiKeyConfigured: boolean;
  cached: boolean;
  error?: string;
}

const ytSearchCache = new MemorySearchCache<YouTubeSearchResponse>(100, 5 * 60 * 1000);
const ytDiscoverCache = new MemorySearchCache<YouTubeSearchResponse>(10, 5 * 60 * 1000);
const ytCollectionCache = new MemorySearchCache<YouTubeSearchResponse>(50, 5 * 60 * 1000);

function decodeHtmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>');
}

function cleanArtistName(channelTitle: string): string {
  return (
    channelTitle
      .replace(/\s*-\s*Topic$/i, '')
      .replace(/\s*VEVO$/i, '')
      .trim() || channelTitle
  );
}

function normalizeArtistKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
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

async function fetchDurationsForVideoIds(
  videoIds: string[],
  apiKey: string
): Promise<Map<string, number>> {
  const durationMap = new Map<string, number>();
  if (videoIds.length === 0) return durationMap;

  try {
    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('part', 'contentDetails');
    videosUrl.searchParams.set('id', videoIds.slice(0, 25).join(','));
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
  } catch {
    // Ignore duration lookup failure
  }
  return durationMap;
}

async function buildArtistCardsFromTracks(
  items: YouTubeSearchTrackItem[],
  apiKey?: string,
  query?: string
): Promise<YouTubeArtistCard[]> {
  const normalizedQuery = normalizeArtistKey(query || '');

  // Score candidate items so the searched artist / official Topic channels appear before unrelated Shorts uploaders
  const scoredItems = [...items].sort((a, b) => {
    const score = (it: YouTubeSearchTrackItem): number => {
      const normName = normalizeArtistKey(it.artistName);
      const lowerTitle = it.title.toLowerCase();
      const lowerChannel = it.channelTitle.toLowerCase();
      let s = 0;
      if (normalizedQuery) {
        if (normName === normalizedQuery) s += 100;
        else if (normName.includes(normalizedQuery) || normalizedQuery.includes(normName)) s += 60;
      }
      if (lowerChannel.includes('- topic') || lowerChannel.includes('vevo')) s += 30;
      if (lowerTitle.includes('#shorts') || lowerChannel.includes('shorts')) s -= 40;
      return s;
    };
    return score(b) - score(a);
  });

  const uniqueChannels = new Map<string, YouTubeSearchTrackItem>();
  const seenNames = new Set<string>();

  for (const item of scoredItems) {
    const channelKey = item.channelId || `name:${normalizeArtistKey(item.artistName)}`;
    const nameKey = normalizeArtistKey(item.artistName);
    if (!nameKey) continue;
    if (!uniqueChannels.has(channelKey) && !seenNames.has(nameKey)) {
      uniqueChannels.set(channelKey, item);
      seenNames.add(nameKey);
    }
    if (uniqueChannels.size >= 8) break;
  }

  const artistMap = new Map<string, YouTubeArtistCard>();
  const realChannelIds = Array.from(uniqueChannels.keys()).filter(
    (k) => !k.startsWith('name:')
  );

  if (apiKey && realChannelIds.length > 0) {
    try {
      const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
      chUrl.searchParams.set('part', 'snippet');
      chUrl.searchParams.set('id', realChannelIds.join(','));
      chUrl.searchParams.set('key', apiKey);
      const chRes = await fetch(chUrl.toString());
      if (chRes.ok) {
        const chJson = (await chRes.json()) as {
          items?: Array<{
            id?: string;
            snippet?: {
              title?: string;
              thumbnails?: {
                high?: { url?: string };
                medium?: { url?: string };
                default?: { url?: string };
              };
            };
          }>;
        };
        for (const ch of chJson.items ?? []) {
          if (!ch.id) continue;
          const rawTitle = decodeHtmlEntities(ch.snippet?.title || 'Artist');
          const name = cleanArtistName(rawTitle);
          const fallbackItem = uniqueChannels.get(ch.id);
          const img =
            ch.snippet?.thumbnails?.high?.url ||
            ch.snippet?.thumbnails?.medium?.url ||
            ch.snippet?.thumbnails?.default?.url ||
            fallbackItem?.thumbnailUrl ||
            '';
          artistMap.set(ch.id, {
            id: ch.id,
            channelId: ch.id,
            name,
            imageUrl: img,
            subtitle: 'Artist',
          });
        }
      }
    } catch {
      // Fallback to track thumbnails below
    }
  }

  // Preserve ranked order from uniqueChannels and deduplicate again after channel title resolution
  const orderedArtists: YouTubeArtistCard[] = [];
  const emittedNames = new Set<string>();
  for (const [channelKey, item] of uniqueChannels.entries()) {
    const resolved = artistMap.get(channelKey) || {
      id: channelKey,
      channelId: item.channelId || '',
      name: item.artistName,
      imageUrl: item.thumbnailUrl,
      subtitle: 'Artist',
    };
    const key = normalizeArtistKey(resolved.name);
    if (key && emittedNames.has(key)) continue;
    if (key) emittedNames.add(key);
    orderedArtists.push(resolved);
  }

  return orderedArtists.slice(0, 8);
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

  const cached = ytSearchCache.get(`yt:v3:${cleanQuery}`);
  if (cached) {
    return { ...cached, cached: true };
  }

  if (apiKeyConfigured) {
    try {
      const searchUrl = new URL('https://www.googleapis.com/youtube/v3/search');
      searchUrl.searchParams.set('part', 'snippet');
      searchUrl.searchParams.set('type', 'video');
      searchUrl.searchParams.set('videoCategoryId', '10');
      searchUrl.searchParams.set('videoEmbeddable', 'true');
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
          // keep HTTP status message
        }
        return {
          query: cleanQuery,
          items: [],
          artists: [],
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
            channelId?: string;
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
      const durationMap = await fetchDurationsForVideoIds(
        rawItems.map((it) => it.id!.videoId!),
        apiKey
      );

      const items: YouTubeSearchTrackItem[] = rawItems.map((it) => {
        const vid = it.id!.videoId!;
        const rawTitle = decodeHtmlEntities(it.snippet?.title || 'Untitled Track');
        const channel = decodeHtmlEntities(it.snippet?.channelTitle || 'YouTube Music');
        const artist = cleanArtistName(channel);
        const thumb =
          it.snippet?.thumbnails?.high?.url ||
          it.snippet?.thumbnails?.medium?.url ||
          it.snippet?.thumbnails?.default?.url ||
          `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        return {
          videoId: vid,
          title: rawTitle,
          artistName: artist,
          channelTitle: channel,
          channelId: it.snippet?.channelId,
          thumbnailUrl: thumb,
          durationSec: durationMap.get(vid) ?? 180,
          publishedAt: it.snippet?.publishedAt,
          source: 'youtube_data_api_v3',
        };
      });

      const artists = await buildArtistCardsFromTracks(items, apiKey, cleanQuery);

      const payload: YouTubeSearchResponse = {
        query: cleanQuery,
        items,
        artists,
        suggestions: buildSuggestions(items),
        source: 'youtube_data_api_v3',
        apiKeyConfigured: true,
        cached: false,
      };
      ytSearchCache.set(`yt:v3:${cleanQuery}`, payload);
      return payload;
    } catch (err) {
      return {
        query: cleanQuery,
        items: [],
        artists: [],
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
      const artists = await buildArtistCardsFromTracks(items, undefined, cleanQuery);
      const payload: YouTubeSearchResponse = {
        query: cleanQuery,
        items,
        artists,
        suggestions: buildSuggestions(items),
        source: 'ytmusicapi',
        apiKeyConfigured: false,
        cached: false,
      };
      ytSearchCache.set(`yt:v3:${cleanQuery}`, payload);
      return payload;
    }
  } catch {
    // No fake fallback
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
  maxResults: number = 15
): Promise<YouTubeSearchResponse> {
  const apiKey = isUsableApiKey(process.env.YOUTUBE_API_KEY);
  const apiKeyConfigured = Boolean(apiKey);

  if (!apiKeyConfigured) {
    return {
      query: 'popular_music',
      items: [],
      artists: [],
      albums: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: false,
      cached: false,
      error:
        'YOUTUBE_API_KEY is not configured on the server. Add YOUTUBE_API_KEY in .env to load YouTube Music charts, artists, and albums.',
    };
  }

  const cached = ytDiscoverCache.get('popular_music_v2');
  if (cached) {
    return { ...cached, cached: true };
  }

  try {
    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('part', 'snippet,contentDetails,status');
    videosUrl.searchParams.set('chart', 'mostPopular');
    videosUrl.searchParams.set('videoCategoryId', '10');
    videosUrl.searchParams.set('maxResults', String(Math.min(20, Math.max(1, maxResults + 4))));
    videosUrl.searchParams.set('key', apiKey);

    const albumsUrl = new URL('https://www.googleapis.com/youtube/v3/search');
    albumsUrl.searchParams.set('part', 'snippet');
    albumsUrl.searchParams.set('type', 'playlist');
    albumsUrl.searchParams.set('q', 'official album playlist full audio');
    albumsUrl.searchParams.set('maxResults', '8');
    albumsUrl.searchParams.set('key', apiKey);

    const [videosRes, albumsRes] = await Promise.all([
      fetch(videosUrl.toString()),
      fetch(albumsUrl.toString()).catch(() => null),
    ]);

    if (!videosRes.ok) {
      return {
        query: 'popular_music',
        items: [],
        artists: [],
        albums: [],
        suggestions: [],
        source: 'youtube_data_api_v3',
        apiKeyConfigured: true,
        cached: false,
        error: `YouTube Data API returned HTTP ${videosRes.status}`,
      };
    }

    const videosJson = (await videosRes.json()) as {
      items?: Array<{
        id?: string;
        status?: { embeddable?: boolean };
        snippet?: {
          title?: string;
          channelId?: string;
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

    const items: YouTubeSearchTrackItem[] = (videosJson.items ?? [])
      .filter((it) => it.id && it.status?.embeddable !== false)
      .slice(0, maxResults)
      .map((it) => {
        const vid = it.id!;
        const title = decodeHtmlEntities(it.snippet?.title || 'Untitled Track');
        const channel = decodeHtmlEntities(it.snippet?.channelTitle || 'YouTube Music');
        const artist = cleanArtistName(channel);
        const thumb =
          it.snippet?.thumbnails?.high?.url ||
          it.snippet?.thumbnails?.medium?.url ||
          it.snippet?.thumbnails?.default?.url ||
          `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

        return {
          videoId: vid,
          title,
          artistName: artist,
          channelTitle: channel,
          channelId: it.snippet?.channelId,
          thumbnailUrl: thumb,
          durationSec: it.contentDetails?.duration
            ? extractYouTubeDurationSec(it.contentDetails.duration)
            : 180,
          publishedAt: it.snippet?.publishedAt,
          source: 'youtube_data_api_v3',
        };
      });

    // Fetch channel portraits for top unique artists
    const uniqueChannels = new Map<string, YouTubeSearchTrackItem>();
    const seenDiscoverNames = new Set<string>();
    for (const item of items) {
      const nameKey = normalizeArtistKey(item.artistName);
      if (item.channelId && !uniqueChannels.has(item.channelId) && (!nameKey || !seenDiscoverNames.has(nameKey))) {
        uniqueChannels.set(item.channelId, item);
        if (nameKey) seenDiscoverNames.add(nameKey);
      }
      if (uniqueChannels.size >= 8) break;
    }

    const artistMap = new Map<string, YouTubeArtistCard>();
    if (uniqueChannels.size > 0) {
      try {
        const chUrl = new URL('https://www.googleapis.com/youtube/v3/channels');
        chUrl.searchParams.set('part', 'snippet');
        chUrl.searchParams.set('id', Array.from(uniqueChannels.keys()).join(','));
        chUrl.searchParams.set('key', apiKey);
        const chRes = await fetch(chUrl.toString());
        if (chRes.ok) {
          const chJson = (await chRes.json()) as {
            items?: Array<{
              id?: string;
              snippet?: {
                title?: string;
                thumbnails?: {
                  high?: { url?: string };
                  medium?: { url?: string };
                  default?: { url?: string };
                };
              };
            }>;
          };
          for (const ch of chJson.items ?? []) {
            if (!ch.id) continue;
            const rawTitle = decodeHtmlEntities(ch.snippet?.title || 'Artist');
            const name = cleanArtistName(rawTitle);
            const fallbackItem = uniqueChannels.get(ch.id);
            const img =
              ch.snippet?.thumbnails?.high?.url ||
              ch.snippet?.thumbnails?.medium?.url ||
              ch.snippet?.thumbnails?.default?.url ||
              fallbackItem?.thumbnailUrl ||
              '';
            artistMap.set(ch.id, {
              id: ch.id,
              channelId: ch.id,
              name,
              imageUrl: img,
              subtitle: 'Artist',
            });
          }
        }
      } catch {
        // Fallback to track thumbnails below
      }
    }

    for (const [channelId, item] of uniqueChannels.entries()) {
      if (!artistMap.has(channelId)) {
        artistMap.set(channelId, {
          id: channelId,
          channelId,
          name: item.artistName,
          imageUrl: item.thumbnailUrl,
          subtitle: 'Artist',
        });
      }
    }

    // Parse albums / music playlists from YouTube Data API
    const albums: YouTubeAlbumCard[] = [];
    if (albumsRes && albumsRes.ok) {
      const albumsJson = (await albumsRes.json()) as {
        items?: Array<{
          id?: { playlistId?: string };
          snippet?: {
            title?: string;
            channelTitle?: string;
            thumbnails?: {
              high?: { url?: string };
              medium?: { url?: string };
              default?: { url?: string };
            };
          };
        }>;
      };
      for (const pl of albumsJson.items ?? []) {
        const pid = pl.id?.playlistId;
        if (!pid) continue;
        const rawTitle = decodeHtmlEntities(pl.snippet?.title || 'Music Collection');
        const channel = decodeHtmlEntities(pl.snippet?.channelTitle || 'YouTube Music');
        const cover =
          pl.snippet?.thumbnails?.high?.url ||
          pl.snippet?.thumbnails?.medium?.url ||
          pl.snippet?.thumbnails?.default?.url ||
          '';
        if (!cover) continue;
        albums.push({
          id: pid,
          playlistId: pid,
          title: rawTitle,
          artistName: cleanArtistName(channel),
          coverUrl: cover,
        });
      }
    }

    // If playlist search returned few items (e.g., quota limit on search), derive clean album/release cards from trending videos
    if (albums.length === 0) {
      const seenArtists = new Set<string>();
      for (const item of items) {
        const key = item.artistName.toLowerCase();
        if (seenArtists.has(key)) continue;
        seenArtists.add(key);
        albums.push({
          id: `vid-${item.videoId}`,
          playlistId: '',
          title: item.title,
          artistName: item.artistName,
          coverUrl: item.thumbnailUrl,
        });
        if (albums.length >= 6) break;
      }
    }

    const payload: YouTubeSearchResponse = {
      query: 'popular_music',
      items,
      artists: Array.from(artistMap.values()).slice(0, 8),
      albums: albums.slice(0, 8),
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: true,
      cached: false,
    };
    ytDiscoverCache.set('popular_music_v2', payload);
    return payload;
  } catch (err) {
    return {
      query: 'popular_music',
      items: [],
      artists: [],
      albums: [],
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

export async function fetchYouTubeCollectionTracks(params: {
  type: 'album' | 'artist';
  id: string;
  query?: string;
}): Promise<YouTubeSearchResponse> {
  const apiKey = isUsableApiKey(process.env.YOUTUBE_API_KEY);
  const apiKeyConfigured = Boolean(apiKey);
  const cacheKey = `${params.type}:${params.id}:${params.query || ''}`;
  const cached = ytCollectionCache.get(cacheKey);
  if (cached) return { ...cached, cached: true };

  if (!apiKeyConfigured) {
    return {
      query: params.query || params.id,
      items: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: false,
      cached: false,
      error: 'YOUTUBE_API_KEY is not configured on the server.',
    };
  }

  try {
    if (params.type === 'album' && params.id && !params.id.startsWith('vid-')) {
      const plUrl = new URL('https://www.googleapis.com/youtube/v3/playlistItems');
      plUrl.searchParams.set('part', 'snippet');
      plUrl.searchParams.set('playlistId', params.id);
      plUrl.searchParams.set('maxResults', '15');
      plUrl.searchParams.set('key', apiKey);

      const res = await fetch(plUrl.toString());
      if (res.ok) {
        const json = (await res.json()) as {
          items?: Array<{
            snippet?: {
              title?: string;
              channelTitle?: string;
              videoOwnerChannelTitle?: string;
              resourceId?: { videoId?: string };
              thumbnails?: {
                high?: { url?: string };
                medium?: { url?: string };
                default?: { url?: string };
              };
            };
          }>;
        };

        const rawItems = (json.items ?? []).filter(
          (it) =>
            it.snippet?.resourceId?.videoId &&
            it.snippet?.title !== 'Private video' &&
            it.snippet?.title !== 'Deleted video'
        );
        const durationMap = await fetchDurationsForVideoIds(
          rawItems.map((it) => it.snippet!.resourceId!.videoId!),
          apiKey
        );

        const items: YouTubeSearchTrackItem[] = rawItems.map((it) => {
          const vid = it.snippet!.resourceId!.videoId!;
          const title = decodeHtmlEntities(it.snippet?.title || 'Track');
          const channel = decodeHtmlEntities(
            it.snippet?.videoOwnerChannelTitle ||
              it.snippet?.channelTitle ||
              params.query ||
              'YouTube Music'
          );
          const thumb =
            it.snippet?.thumbnails?.high?.url ||
            it.snippet?.thumbnails?.medium?.url ||
            it.snippet?.thumbnails?.default?.url ||
            `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;

          return {
            videoId: vid,
            title,
            artistName: cleanArtistName(channel),
            channelTitle: channel,
            thumbnailUrl: thumb,
            durationSec: durationMap.get(vid) ?? 180,
            source: 'youtube_data_api_v3',
          };
        });

        const payload: YouTubeSearchResponse = {
          query: params.query || params.id,
          items,
          suggestions: [],
          source: 'youtube_data_api_v3',
          apiKeyConfigured: true,
          cached: false,
        };
        ytCollectionCache.set(cacheKey, payload);
        return payload;
      }
    }

    // Fallback or artist track lookup via YouTube search
    return searchYouTubeDataApi(params.query || params.id, 12);
  } catch (err) {
    return {
      query: params.query || params.id,
      items: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: true,
      cached: false,
      error: err instanceof Error ? err.message : 'Failed to load collection',
    };
  }
}

const ytCountryCache = new MemorySearchCache<YouTubeSearchResponse>(40, 10 * 60 * 1000);

export async function fetchYouTubeCountryTop(params: {
  countryCode: string;
  countryName: string;
  seedQuery?: string;
}): Promise<YouTubeSearchResponse> {
  const code = params.countryCode.trim().toUpperCase().slice(0, 2) || 'US';
  const name = params.countryName.trim() || 'United States';
  const cacheKey = `country:${code}:${name.toLowerCase()}`;
  const cached = ytCountryCache.get(cacheKey);
  if (cached) return { ...cached, cached: true };

  const apiKey = isUsableApiKey(process.env.YOUTUBE_API_KEY);
  const apiKeyConfigured = Boolean(apiKey);

  if (!apiKeyConfigured) {
    return {
      query: name,
      items: [],
      artists: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: false,
      cached: false,
      error: 'YOUTUBE_API_KEY is not configured on the server.',
    };
  }

  try {
    // Attempt regional YouTube Music chart first via regionCode
    const videosUrl = new URL('https://www.googleapis.com/youtube/v3/videos');
    videosUrl.searchParams.set('part', 'snippet,contentDetails,status');
    videosUrl.searchParams.set('chart', 'mostPopular');
    videosUrl.searchParams.set('videoCategoryId', '10');
    videosUrl.searchParams.set('regionCode', code);
    videosUrl.searchParams.set('maxResults', '10');
    videosUrl.searchParams.set('key', apiKey);

    let items: YouTubeSearchTrackItem[] = [];
    const videosRes = await fetch(videosUrl.toString());
    if (videosRes.ok) {
      const videosJson = (await videosRes.json()) as {
        items?: Array<{
          id?: string;
          status?: { embeddable?: boolean };
          snippet?: {
            title?: string;
            channelId?: string;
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

      items = (videosJson.items ?? [])
        .filter((it) => it.id && it.status?.embeddable !== false)
        .slice(0, 8)
        .map((it) => {
          const vid = it.id!;
          const title = decodeHtmlEntities(it.snippet?.title || 'Untitled Track');
          const channel = decodeHtmlEntities(it.snippet?.channelTitle || 'YouTube Music');
          const thumb =
            it.snippet?.thumbnails?.high?.url ||
            it.snippet?.thumbnails?.medium?.url ||
            it.snippet?.thumbnails?.default?.url ||
            `https://i.ytimg.com/vi/${vid}/hqdefault.jpg`;
          return {
            videoId: vid,
            title,
            artistName: cleanArtistName(channel),
            channelTitle: channel,
            channelId: it.snippet?.channelId,
            thumbnailUrl: thumb,
            durationSec: it.contentDetails?.duration
              ? extractYouTubeDurationSec(it.contentDetails.duration)
              : 180,
            publishedAt: it.snippet?.publishedAt,
            source: 'youtube_data_api_v3',
          };
        });
    }

    // Fallback to regional artist/music search if region chart is unsupported
    if (items.length === 0) {
      const fallbackSearch = await searchYouTubeDataApi(
        params.seedQuery || `top ${name} popular music artists hits`,
        8
      );
      if (fallbackSearch.items.length > 0) {
        ytCountryCache.set(cacheKey, fallbackSearch);
      }
      return fallbackSearch;
    }

    const artists = await buildArtistCardsFromTracks(items, apiKey, name);
    const payload: YouTubeSearchResponse = {
      query: name,
      items,
      artists: artists.slice(0, 6),
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: true,
      cached: false,
    };
    ytCountryCache.set(cacheKey, payload);
    return payload;
  } catch (err) {
    return {
      query: name,
      items: [],
      artists: [],
      suggestions: [],
      source: 'youtube_data_api_v3',
      apiKeyConfigured: true,
      cached: false,
      error: err instanceof Error ? err.message : 'Failed to load country charts',
    };
  }
}
