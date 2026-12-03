import React, { useEffect, useRef, useState } from 'react';
import { ListPlus, Loader2, Pause, Play, Search, X } from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { hashVideoIdToTrackId, youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { useYouTubeSearch } from '../hooks/useYouTubeSearch';
import { gorsFetch } from '../lib/apiClient';
import type { YouTubeSearchTrackItem } from '../server/youtubeDataApi';
import { setQueue, upsertExternalTrack, type TrackDTO } from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';
import type { PlaylistDTO } from './DiscoverView';

interface SearchViewProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onPlayTrack: (track: TrackDTO) => void;
  onTogglePlay: () => void;
  playlists: PlaylistDTO[];
  onRefreshPlaylists: () => void;
}

const SUGGESTED_STARTERS = [
  'Lo-fi Beats',
  'Daft Punk',
  'Acoustic Guitar',
  'Jazz Piano',
  'City Pop',
];

export const SearchView: React.FC<SearchViewProps> = ({
  searchQuery,
  onSearchChange,
  onPlayTrack,
  onTogglePlay,
  playlists,
  onRefreshPlaylists,
}) => {
  const dispatch = useAppDispatch();
  const currentTrackId = useAppSelector((s) => s.player.currentTrackId);
  const isPlaying = useAppSelector((s) => s.player.isPlaying);
  const resolutionNotice = useAppSelector((s) => s.player.resolutionNotice);
  const hideVideoPlayer = useAppSelector((s) => s.customization.hideVideoPlayer);
  const youtubeStreamingEnabled = useAppSelector(
    (s) => s.customization.youtubeStreamingEnabled
  );

  const {
    results,
    suggestions,
    loading,
    error,
    source,
    cacheHit,
    hasSearched,
    triggerImmediateSearch,
  } = useYouTubeSearch(searchQuery, 320);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [playlistFeedback, setPlaylistFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setHighlightedIdx(-1);
  }, [suggestions]);

  useEffect(() => {
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('click', handleOutside);
    return () => document.removeEventListener('click', handleOutside);
  }, []);

  const handleSelectSuggestion = (value: string) => {
    onSearchChange(value);
    setDropdownOpen(false);
    triggerImmediateSearch(value);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!dropdownOpen || suggestions.length === 0) {
      if (e.key === 'Enter') {
        setDropdownOpen(false);
        triggerImmediateSearch();
      }
      return;
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev + 1) % suggestions.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setHighlightedIdx((prev) => (prev <= 0 ? suggestions.length - 1 : prev - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (highlightedIdx >= 0 && suggestions[highlightedIdx]) {
        handleSelectSuggestion(suggestions[highlightedIdx]);
      } else {
        setDropdownOpen(false);
        triggerImmediateSearch();
      }
    } else if (e.key === 'Escape') {
      setDropdownOpen(false);
    }
  };

  const handlePlaySearchItem = (item: YouTubeSearchTrackItem) => {
    setDropdownOpen(false);
    const candidateId =
      item.catalogTrackId ?? hashVideoIdToTrackId(item.videoId || item.title);
    if (currentTrackId === candidateId) {
      onTogglePlay();
      return;
    }

    const mappedTracks = results.map((r) => youtubeItemToTrackDTO(r));
    for (const tr of mappedTracks) {
      dispatch(upsertExternalTrack(tr));
    }
    const selectedTrack =
      mappedTracks.find((t) => t.id === candidateId) ?? youtubeItemToTrackDTO(item);

    dispatch(setQueue(mappedTracks.map((t) => t.id)));
    onPlayTrack(selectedTrack);
  };

  const handleSaveToPlaylist = async (item: YouTubeSearchTrackItem) => {
    const target = playlists[0];
    if (!target) {
      setPlaylistFeedback('Create a playlist in the sidebar first to save tracks.');
      window.setTimeout(() => setPlaylistFeedback(null), 2600);
      return;
    }
    try {
      const saved = await gorsFetch<{ trackId: number }>('/api/youtube/track', {
        method: 'POST',
        body: JSON.stringify({
          videoId: item.videoId,
          title: item.title,
          artistName: item.artistName,
          channelTitle: item.channelTitle,
          thumbnailUrl: item.thumbnailUrl,
          durationSec: item.durationSec,
        }),
      });
      await gorsFetch(`/api/playlists/${target.id}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ trackId: saved.trackId }),
      });
      setPlaylistFeedback(`Saved "${item.title}" to ${target.title}`);
      window.setTimeout(() => setPlaylistFeedback(null), 2600);
      onRefreshPlaylists();
    } catch (err) {
      setPlaylistFeedback(err instanceof Error ? err.message : 'Unable to save track');
    }
  };

  const trimmed = searchQuery.trim();
  const showSuggestions =
    dropdownOpen && trimmed.length > 0 && (loading || suggestions.length > 0);

  return (
    <div className="mx-auto max-w-5xl space-y-6 px-4 py-7 sm:px-8">
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-white/[0.07] pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#F1F3F5]">
            Search
          </h1>
          <p className="mt-1 text-xs text-[#939BA6]">
            Search songs or artists via YouTube Data API ·{' '}
            {youtubeStreamingEnabled
              ? hideVideoPlayer
                ? 'Audio-only streaming (video player hidden)'
                : 'YouTube streaming active'
              : 'YouTube audio disabled in Settings'}
          </p>
        </div>

        {trimmed && (
          <div className="flex items-center gap-2 text-xs text-[#939BA6]">
            {loading && (
              <span className="inline-flex items-center gap-1.5 text-[#F1F3F5]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                Searching...
              </span>
            )}
            {!loading && cacheHit && <span>From memory cache</span>}
            {!loading && !cacheHit && source && (
              <span>
                {source === 'youtube_data_api_v3'
                  ? 'YouTube Data API v3'
                  : 'YT Music index'}
              </span>
            )}
          </div>
        )}
      </div>

      {/* Search Input with Live Autocomplete Suggestions Dropdown */}
      <div ref={containerRef} className="relative">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#939BA6]"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search songs or artists on YouTube"
            aria-expanded={showSuggestions}
            aria-autocomplete="list"
            value={searchQuery}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setDropdownOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Type song title or artist name..."
            className="w-full rounded-xl border border-white/12 bg-[#14181F] py-3 pl-10 pr-20 text-sm text-[#F1F3F5] placeholder:text-[#939BA6]/70 focus:border-white/30 focus:outline-none"
          />
          <div className="absolute right-3 top-1/2 flex -translate-y-1/2 items-center gap-1.5">
            {loading && (
              <Loader2
                className="h-4 w-4 animate-spin text-[#939BA6]"
                aria-label="Loading search results"
              />
            )}
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setDropdownOpen(false);
                  inputRef.current?.focus();
                }}
                aria-label="Clear search input"
                className="inline-flex h-7 w-7 items-center justify-center rounded-md text-[#939BA6] hover:bg-white/[0.06] hover:text-[#F1F3F5]"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {/* Autocomplete Suggestions */}
        {showSuggestions && (
          <div
            role="listbox"
            aria-label="Search suggestions"
            className="mt-2 overflow-hidden rounded-xl border border-white/12 bg-[#14181F]"
          >
            {loading && suggestions.length === 0 ? (
              <div className="flex items-center gap-2.5 px-4 py-3 text-xs text-[#939BA6]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Fetching suggestions...</span>
              </div>
            ) : (
              <ul className="divide-y divide-white/[0.06]">
                {suggestions.map((suggestion, idx) => (
                  <li key={`${suggestion}-${idx}`}>
                    <button
                      type="button"
                      role="option"
                      aria-selected={highlightedIdx === idx}
                      onClick={() => handleSelectSuggestion(suggestion)}
                      className={`flex w-full items-center gap-3 px-4 py-2.5 text-left text-xs transition-colors ${
                        highlightedIdx === idx
                          ? 'bg-white/[0.08] text-[#F1F3F5]'
                          : 'text-[#F1F3F5]/90 hover:bg-white/[0.04]'
                      }`}
                    >
                      <Search className="h-3.5 w-3.5 shrink-0 text-[#939BA6]" aria-hidden="true" />
                      <span className="truncate">{suggestion}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {(playlistFeedback || (currentTrackId && resolutionNotice)) && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/[0.07] bg-[#14181F]/70 px-3.5 py-2 text-xs text-[#939BA6]">
          <span>{playlistFeedback || resolutionNotice}</span>
        </div>
      )}

      {/* Results / Loading / Empty / Error States */}
      {!trimmed ? (
        <section className="rounded-xl border border-white/[0.07] bg-[#14181F]/50 p-8 text-center space-y-4">
          <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-full border border-white/10 bg-[#0B0D10] text-[#939BA6]">
            <Search className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1">
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              Find music via YouTube Data API
            </h2>
            <p className="text-xs text-[#939BA6]">
              Start typing a song or artist for debounced live suggestions and instant cached replay.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            {SUGGESTED_STARTERS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => handleSelectSuggestion(term)}
                className="rounded-lg border border-white/10 bg-[#0B0D10] px-3 py-1.5 text-xs text-[#F1F3F5] hover:border-white/25"
              >
                {term}
              </button>
            ))}
          </div>
        </section>
      ) : loading && results.length === 0 ? (
        <div className="space-y-2.5" aria-busy="true" aria-label="Loading YouTube search results">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="flex items-center justify-between gap-3 rounded-lg border border-white/[0.06] bg-[#14181F]/60 px-4 py-3 animate-pulse"
            >
              <div className="flex items-center gap-3 flex-1">
                <div className="h-11 w-11 rounded-md bg-white/[0.06]" />
                <div className="space-y-2 flex-1 max-w-xs">
                  <div className="h-3.5 rounded bg-white/[0.08] w-3/4" />
                  <div className="h-2.5 rounded bg-white/[0.05] w-1/2" />
                </div>
              </div>
              <div className="h-3 w-10 rounded bg-white/[0.06]" />
            </div>
          ))}
        </div>
      ) : error ? (
        <div
          data-testid="search-error-state"
          className="rounded-xl border border-red-500/30 bg-[#14181F] p-6 text-center space-y-3"
        >
          <p className="text-sm text-red-200">{error}</p>
          <button
            type="button"
            onClick={() => triggerImmediateSearch()}
            className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.04]"
          >
            Retry Search
          </button>
        </div>
      ) : hasSearched && results.length === 0 ? (
        <div
          data-testid="search-empty-state"
          className="rounded-xl border border-white/[0.07] bg-[#14181F]/50 p-10 text-center space-y-3"
        >
          <p className="font-display text-base font-semibold text-[#F1F3F5]">
            No tracks found for &quot;{trimmed}&quot;
          </p>
          <p className="text-xs text-[#939BA6]">
            Check spelling or try another song title or artist name.
          </p>
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.05]"
          >
            Clear Search
          </button>
        </div>
      ) : (
        <div
          data-testid="search-results-list"
          className="divide-y divide-white/[0.06] border-y border-white/[0.07]"
        >
          {results.map((item) => {
            const candidateId =
              item.catalogTrackId ?? hashVideoIdToTrackId(item.videoId || item.title);
            const isActive = currentTrackId === candidateId;
            return (
              <div
                key={`${item.source}-${item.videoId}-${item.title}`}
                data-testid={`search-result-${item.videoId}`}
                className="flex items-center justify-between gap-4 px-2 py-3 transition-colors hover:bg-white/[0.03]"
              >
                <div className="flex min-w-0 flex-1 items-center gap-3.5">
                  <button
                    type="button"
                    onClick={() => handlePlaySearchItem(item)}
                    aria-label={
                      isActive && isPlaying
                        ? `Pause ${item.title}`
                        : `Play ${item.title} by ${item.artistName}`
                    }
                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 text-[#F1F3F5] hover:border-white/25"
                    style={
                      isActive
                        ? { borderColor: 'var(--gors-accent)', color: 'var(--gors-accent)' }
                        : undefined
                    }
                  >
                    {isActive && isPlaying ? (
                      <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                    ) : (
                      <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                    )}
                  </button>

                  {item.thumbnailUrl ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.title}
                      referrerPolicy="no-referrer"
                      className="h-11 w-11 shrink-0 rounded-md object-cover border border-white/10"
                    />
                  ) : (
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md border border-white/10 bg-[#1B2029] text-xs font-mono-tabular text-[#939BA6]">
                      YT
                    </div>
                  )}

                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => handlePlaySearchItem(item)}
                      className="block max-w-full truncate text-left text-sm font-medium hover:underline"
                      style={isActive ? { color: 'var(--gors-accent)' } : { color: '#F1F3F5' }}
                    >
                      {item.title}
                    </button>
                    <p className="truncate text-xs text-[#939BA6]">
                      {item.artistName} · {item.channelTitle}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2.5 shrink-0">
                  <span className="text-xs font-mono-tabular text-[#939BA6]">
                    {formatTimecode(item.durationSec)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void handleSaveToPlaylist(item)}
                    aria-label={`Save ${item.title} to playlist`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5]"
                  >
                    <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePlaySearchItem(item)}
                    className="rounded-lg border border-white/10 px-3 py-1.5 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.05]"
                  >
                    {isActive && isPlaying ? 'Pause' : 'Play'}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
