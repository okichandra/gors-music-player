import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Filter, Loader2, Music2, Pause, Play, Search, User, X } from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { hashVideoIdToTrackId, youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { useYouTubeSearch } from '../hooks/useYouTubeSearch';
import type { YouTubeSearchTrackItem } from '../server/youtubeDataApi';
import {
  openYouTubeArtist,
  setQueue,
  upsertExternalTrack,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';
import type { PlaylistDTO } from './DiscoverView';
import { SongActionsMenu } from './SongActionsMenu';

interface SearchViewProps {
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onPlayTrack: (track: TrackDTO) => void;
  onTogglePlay: () => void;
  playlists: PlaylistDTO[];
  onRefreshPlaylists: () => void;
}

const SUGGESTED_STARTERS = [
  'Rex Orange County',
  'Daft Punk',
  'Acoustic Guitar',
  'Jazz Piano',
  'City Pop',
];

type SearchScope = 'all' | 'songs' | 'artists';
type SongFilterMode = 'all' | 'short' | 'liked';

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
  const likedTrackIds = useAppSelector((s) => s.player.likedTrackIds);
  const likedTracks = useAppSelector((s) => s.player.likedTracks);

  const {
    results,
    artists,
    suggestions,
    loading,
    error,
    hasSearched,
    triggerImmediateSearch,
  } = useYouTubeSearch(searchQuery, 320);

  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [highlightedIdx, setHighlightedIdx] = useState(-1);
  const [scope, setScope] = useState<SearchScope>('all');
  const [songFilter, setSongFilter] = useState<SongFilterMode>('all');
  const [resultRefineText, setResultRefineText] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const showFeedback = (msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2400);
  };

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

  const filteredResults = useMemo(() => {
    const refine = resultRefineText.trim().toLowerCase();
    return results.filter((item) => {
      if (songFilter === 'short' && item.durationSec > 240) {
        return false;
      }
      if (songFilter === 'liked') {
        const candidateId =
          item.catalogTrackId ?? hashVideoIdToTrackId(item.videoId || item.title);
        const likedMatch =
          likedTrackIds.includes(candidateId) ||
          likedTracks.some((lt) => lt.youtubeVideoId === item.videoId);
        if (!likedMatch) return false;
      }
      if (refine) {
        const hay = `${item.title} ${item.artistName} ${item.channelTitle}`.toLowerCase();
        if (!hay.includes(refine)) return false;
      }
      return true;
    });
  }, [likedTrackIds, likedTracks, resultRefineText, results, songFilter]);

  const filteredArtists = useMemo(() => {
    const refine = resultRefineText.trim().toLowerCase();
    if (!refine) return artists;
    return artists.filter((a) => a.name.toLowerCase().includes(refine));
  }, [artists, resultRefineText]);

  const handlePlaySearchItem = (item: YouTubeSearchTrackItem) => {
    setDropdownOpen(false);
    const candidateId =
      item.catalogTrackId ?? hashVideoIdToTrackId(item.videoId || item.title);
    if (currentTrackId === candidateId) {
      onTogglePlay();
      return;
    }

    const mappedTracks = filteredResults.map((r) => youtubeItemToTrackDTO(r));
    for (const tr of mappedTracks) {
      dispatch(upsertExternalTrack(tr));
    }
    const selectedTrack =
      mappedTracks.find((t) => t.id === candidateId) ?? youtubeItemToTrackDTO(item);

    dispatch(setQueue(mappedTracks.map((t) => t.id)));
    onPlayTrack(selectedTrack);
  };

  const trimmed = searchQuery.trim();
  const showSuggestions =
    dropdownOpen && trimmed.length > 0 && (loading || suggestions.length > 0);

  return (
    <div className="mx-auto max-w-5xl space-y-8 pb-8">
      <div className="px-1">
        <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
          Search
        </h1>
      </div>

      {/* Floating Frosted Pill Search Input & Lightweight Suggestions */}
      <div ref={containerRef} className="relative">
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/55"
            aria-hidden="true"
          />
          <input
            ref={inputRef}
            type="text"
            role="combobox"
            aria-label="Search songs or artists"
            aria-expanded={showSuggestions}
            aria-autocomplete="list"
            value={searchQuery}
            onFocus={() => setDropdownOpen(true)}
            onChange={(e) => {
              onSearchChange(e.target.value);
              setDropdownOpen(true);
            }}
            onKeyDown={handleKeyDown}
            placeholder="Songs, artists, or albums..."
            className="glass-pill w-full rounded-full py-3.5 pl-12 pr-20 text-sm text-white placeholder:text-white/50 focus:bg-white/15 focus:border-white/35 focus:outline-none transition-colors"
          />
          <div className="absolute right-4 top-1/2 flex -translate-y-1/2 items-center gap-2">
            {loading && (
              <Loader2
                className="h-4 w-4 animate-spin text-white/75"
                aria-label="Loading search results"
              />
            )}
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  onSearchChange('');
                  setResultRefineText('');
                  setDropdownOpen(false);
                  inputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/65 hover:bg-white/15 hover:text-white transition-colors"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>

        {showSuggestions && (
          <div
            role="listbox"
            aria-label="Search suggestions"
            className="mt-2.5 overflow-hidden rounded-2xl border border-white/15 bg-[#10141E]/95"
          >
            {loading && suggestions.length === 0 ? (
              <div className="flex items-center gap-2.5 px-5 py-3.5 text-xs text-white/65">
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                <span>Searching...</span>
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
                      className={`flex w-full items-center gap-3 px-5 py-3 text-left text-xs transition-colors ${
                        highlightedIdx === idx
                          ? 'bg-white/15 text-white'
                          : 'text-white/85 hover:bg-white/[0.06]'
                      }`}
                    >
                      <Search className="h-3.5 w-3.5 shrink-0 text-white/50" aria-hidden="true" />
                      <span className="truncate">{suggestion}</span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>

      {/* Song Filter Bar (dedicated to Search tab) */}
      {trimmed && (results.length > 0 || artists.length > 0) && (
        <div
          data-testid="search-filter-bar"
          className="flex flex-wrap items-center justify-between gap-3 px-1"
        >
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Result scope">
            {(['all', 'songs', 'artists'] as const).map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setScope(tab)}
                aria-pressed={scope === tab}
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium capitalize transition-colors ${
                  scope === tab
                    ? 'bg-white text-[#080A0F]'
                    : 'glass-pill text-white/75 hover:bg-white/15 hover:text-white'
                }`}
              >
                {tab}
              </button>
            ))}

            {scope !== 'artists' && (
              <>
                <span className="mx-1 h-4 w-px bg-white/15" aria-hidden="true" />
                <button
                  type="button"
                  onClick={() => setSongFilter('all')}
                  aria-pressed={songFilter === 'all'}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    songFilter === 'all'
                      ? 'bg-white/20 text-white'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  All lengths
                </button>
                <button
                  type="button"
                  onClick={() => setSongFilter(songFilter === 'short' ? 'all' : 'short')}
                  aria-pressed={songFilter === 'short'}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    songFilter === 'short'
                      ? 'bg-white/20 text-white'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Under 4 min
                </button>
                <button
                  type="button"
                  onClick={() => setSongFilter(songFilter === 'liked' ? 'all' : 'liked')}
                  aria-pressed={songFilter === 'liked'}
                  className={`rounded-full px-3 py-1.5 text-xs font-medium transition-colors ${
                    songFilter === 'liked'
                      ? 'bg-white/20 text-white'
                      : 'text-white/60 hover:text-white'
                  }`}
                >
                  Liked only
                </button>
              </>
            )}
          </div>

          <div className="relative w-full sm:w-56">
            <Filter
              className="pointer-events-none absolute left-3.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-white/45"
              aria-hidden="true"
            />
            <input
              type="text"
              aria-label="Filter songs in results"
              value={resultRefineText}
              onChange={(e) => setResultRefineText(e.target.value)}
              placeholder="Filter songs..."
              className="w-full rounded-full border border-white/15 bg-white/[0.05] py-1.5 pl-9 pr-7 text-xs text-white placeholder:text-white/45 focus:outline-none focus:border-white/35"
            />
            {resultRefineText && (
              <button
                type="button"
                onClick={() => setResultRefineText('')}
                aria-label="Clear song filter"
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-white/50 hover:text-white"
              >
                <X className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            )}
          </div>
        </div>
      )}

      {feedback && (
        <div role="status" className="glass-pill inline-flex rounded-full px-5 py-2 text-xs text-white/90">
          {feedback}
        </div>
      )}

      {!trimmed ? (
        <section className="py-12 text-center space-y-5">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.06] text-white/70">
            <Search className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-1.5">
            <h2 className="font-display text-lg font-semibold text-white">
              Search Music & Artists
            </h2>
            <p className="text-xs text-white/55">
              Type a track or artist for instant suggestions and song filters.
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
            {SUGGESTED_STARTERS.map((term) => (
              <button
                key={term}
                type="button"
                onClick={() => handleSelectSuggestion(term)}
                className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
              >
                {term}
              </button>
            ))}
          </div>
        </section>
      ) : loading && results.length === 0 ? (
        <div className="space-y-3" aria-busy="true" aria-label="Loading search results">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-14 rounded-2xl bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : error ? (
        <div
          data-testid="search-error-state"
          className="py-10 text-center space-y-4"
        >
          <p className="text-sm text-red-200">{error}</p>
          <button
            type="button"
            onClick={() => triggerImmediateSearch()}
            className="glass-pill rounded-full px-5 py-2 text-xs font-medium text-white hover:bg-white/20"
          >
            Try Again
          </button>
        </div>
      ) : hasSearched && results.length === 0 && artists.length === 0 ? (
        <div
          data-testid="search-empty-state"
          className="py-12 text-center space-y-4"
        >
          <p className="font-display text-base font-semibold text-white">
            No results for &quot;{trimmed}&quot;
          </p>
          <button
            type="button"
            onClick={() => onSearchChange('')}
            className="glass-pill rounded-full px-5 py-2 text-xs font-medium text-white hover:bg-white/20"
          >
            Clear
          </button>
        </div>
      ) : (
        <div className="space-y-10">
          {/* Spotify-Inspired Borderless Artists Section */}
          {scope !== 'songs' && filteredArtists.length > 0 && (
            <section aria-labelledby="search-artists-heading" className="space-y-4">
              <h2
                id="search-artists-heading"
                className="font-display text-lg font-semibold text-white px-1"
              >
                Artists
              </h2>
              <div
                data-testid="search-artists-list"
                className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 gap-3"
              >
                {filteredArtists.slice(0, 6).map((artist) => (
                  <button
                    key={artist.id}
                    type="button"
                    onClick={() =>
                      dispatch(
                        openYouTubeArtist({
                          id: artist.id,
                          channelId: artist.channelId,
                          name: artist.name,
                          imageUrl: artist.imageUrl,
                        })
                      )
                    }
                    className="group flex flex-col items-center gap-3 rounded-2xl p-3 text-center transition-colors hover:bg-white/[0.05]"
                  >
                    {artist.imageUrl ? (
                      <img
                        src={artist.imageUrl}
                        alt={artist.name}
                        referrerPolicy="no-referrer"
                        className="h-24 w-24 rounded-full object-cover shadow-lg transition-transform duration-300 group-hover:scale-[1.04]"
                      />
                    ) : (
                      <div className="flex h-24 w-24 items-center justify-center rounded-full bg-white/[0.07] text-white/60">
                        <User className="h-8 w-8" aria-hidden="true" />
                      </div>
                    )}
                    <div className="w-full min-w-0">
                      <p className="truncate text-sm font-semibold text-white">
                        {artist.name}
                      </p>
                      <p className="text-[11px] text-white/50">Artist</p>
                    </div>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Clean Transparent Songs List */}
          {scope !== 'artists' && (
            <section aria-labelledby="search-songs-heading" className="space-y-3">
              <div className="flex items-center justify-between px-1">
                <h2
                  id="search-songs-heading"
                  className="font-display text-lg font-semibold text-white"
                >
                  Songs
                </h2>
                {filteredResults.length !== results.length && (
                  <span className="text-xs text-white/50">
                    Showing {filteredResults.length} of {results.length}
                  </span>
                )}
              </div>

              {filteredResults.length === 0 ? (
                <div className="py-8 text-center space-y-3">
                  <p className="text-xs text-white/60">
                    No songs match your current filter.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setSongFilter('all');
                      setResultRefineText('');
                    }}
                    className="glass-pill rounded-full px-4 py-1.5 text-xs font-medium text-white hover:bg-white/15"
                  >
                    Reset Filters
                  </button>
                </div>
              ) : (
                <div data-testid="search-results-list" className="space-y-1">
                  {filteredResults.map((item, idx) => {
                    const trackDto = youtubeItemToTrackDTO(item);
                    const candidateId =
                      item.catalogTrackId ?? hashVideoIdToTrackId(item.videoId || item.title);
                    const isActive = currentTrackId === candidateId;
                    return (
                      <div
                        key={`${item.source}-${item.videoId}-${idx}`}
                        data-testid={`search-result-${item.videoId}`}
                        className="group flex items-center justify-between gap-4 rounded-2xl px-3 sm:px-4 py-2.5 transition-colors hover:bg-white/[0.06]"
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
                            className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full transition-colors ${
                              isActive
                                ? 'bg-white text-[#080A0F]'
                                : 'text-white/65 hover:bg-white/15 hover:text-white'
                            }`}
                          >
                            {isActive && isPlaying ? (
                              <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
                            ) : (
                              <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
                            )}
                          </button>

                          {item.thumbnailUrl ? (
                            <img
                              src={item.thumbnailUrl}
                              alt={item.title}
                              referrerPolicy="no-referrer"
                              className="h-11 w-11 shrink-0 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-white/55">
                              <Music2 className="h-4 w-4" aria-hidden="true" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => handlePlaySearchItem(item)}
                              className="block max-w-full truncate text-left text-sm font-medium text-white hover:opacity-85"
                              style={isActive ? { color: 'var(--gors-accent)' } : undefined}
                            >
                              {item.title}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                dispatch(
                                  openYouTubeArtist({
                                    id: item.channelId || item.artistName,
                                    channelId: item.channelId || '',
                                    name: item.artistName,
                                    imageUrl: item.thumbnailUrl,
                                  })
                                )
                              }
                              className="truncate text-xs text-white/55 hover:text-white transition-colors"
                            >
                              {item.artistName}
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2.5 shrink-0">
                          <span className="text-xs font-mono-tabular text-white/50">
                            {formatTimecode(item.durationSec)}
                          </span>
                          <SongActionsMenu
                            track={trackDto}
                            playlists={playlists}
                            onRefreshPlaylists={onRefreshPlaylists}
                            onNotify={showFeedback}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
};
