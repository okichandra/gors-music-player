import { useCallback, useEffect, useRef, useState } from 'react';
import { MemorySearchCache } from '../core/searchCache';
import { gorsFetch } from '../lib/apiClient';
import type {
  YouTubeArtistCard,
  YouTubeSearchResponse,
  YouTubeSearchTrackItem,
} from '../server/youtubeDataApi';

const clientSearchCache = new MemorySearchCache<YouTubeSearchResponse>(50, 5 * 60 * 1000);

export interface UseYouTubeSearchResult {
  results: YouTubeSearchTrackItem[];
  artists: YouTubeArtistCard[];
  suggestions: string[];
  loading: boolean;
  error: string | null;
  source: string | null;
  cacheHit: boolean;
  apiKeyConfigured: boolean;
  hasSearched: boolean;
  triggerImmediateSearch: (overrideQuery?: string) => void;
  clearCache: () => void;
}

export function useYouTubeSearch(
  query: string,
  debounceMs: number = 320
): UseYouTubeSearchResult {
  const [results, setResults] = useState<YouTubeSearchTrackItem[]>([]);
  const [artists, setArtists] = useState<YouTubeArtistCard[]>([]);
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [source, setSource] = useState<string | null>(null);
  const [cacheHit, setCacheHit] = useState(false);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);

  const abortRef = useRef<AbortController | null>(null);
  const timerRef = useRef<number | null>(null);

  const executeQuery = useCallback(async (rawQuery: string) => {
    const clean = rawQuery.trim();

    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }

    if (!clean) {
      setLoading(false);
      setError(null);
      setResults([]);
      setArtists([]);
      setSuggestions([]);
      setCacheHit(false);
      setHasSearched(false);
      return;
    }

    const cached = clientSearchCache.get(clean);
    if (cached) {
      setResults(cached.items);
      setArtists(cached.artists ?? []);
      setSuggestions(cached.suggestions);
      setSource(cached.source);
      setApiKeyConfigured(cached.apiKeyConfigured);
      setCacheHit(true);
      setLoading(false);
      setError(null);
      setHasSearched(true);
      return;
    }

    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError(null);
    setCacheHit(false);

    try {
      const data = await gorsFetch<YouTubeSearchResponse>(
        `/api/youtube/search?q=${encodeURIComponent(clean)}&maxResults=8`,
        { signal: controller.signal }
      );
      if (controller.signal.aborted) return;

      if (data.error) {
        setError(data.error);
      } else {
        setError(null);
        clientSearchCache.set(clean, data);
      }
      setResults(data.items);
      setArtists(data.artists ?? []);
      setSuggestions(data.suggestions);
      setSource(data.source);
      setApiKeyConfigured(data.apiKeyConfigured);
      setCacheHit(Boolean(data.cached));
      setHasSearched(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') {
        return;
      }
      if (err instanceof Error && err.name === 'AbortError') {
        return;
      }
      setError(err instanceof Error ? err.message : 'Search failed');
      setHasSearched(true);
    } finally {
      if (abortRef.current === controller) {
        abortRef.current = null;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }

    const clean = query.trim();

    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }

    if (!clean) {
      setLoading(false);
      setError(null);
      setResults([]);
      setArtists([]);
      setSuggestions([]);
      setCacheHit(false);
      setHasSearched(false);
      return;
    }

    const cached = clientSearchCache.get(clean);
    if (cached) {
      setResults(cached.items);
      setArtists(cached.artists ?? []);
      setSuggestions(cached.suggestions);
      setSource(cached.source);
      setApiKeyConfigured(cached.apiKeyConfigured);
      setCacheHit(true);
      setLoading(false);
      setError(null);
      setHasSearched(true);
      return;
    }

    setLoading(true);
    timerRef.current = window.setTimeout(() => {
      void executeQuery(clean);
    }, debounceMs);

    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, [query, debounceMs, executeQuery]);

  useEffect(() => {
    return () => {
      if (abortRef.current) {
        abortRef.current.abort();
      }
    };
  }, []);

  const triggerImmediateSearch = useCallback(
    (overrideQuery?: string) => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      void executeQuery(overrideQuery ?? query);
    },
    [executeQuery, query]
  );

  const clearCache = useCallback(() => {
    clientSearchCache.clear();
  }, []);

  return {
    results,
    artists,
    suggestions,
    loading,
    error,
    source,
    cacheHit,
    apiKeyConfigured,
    hasSearched,
    triggerImmediateSearch,
    clearCache,
  };
}
