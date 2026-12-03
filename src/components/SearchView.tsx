import React, { useEffect, useRef, useState } from 'react';
import { ListPlus, Loader2, Music2, Pause, Play, Search, User, X } from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { hashVideoIdToTrackId, youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { useYouTubeSearch } from '../hooks/useYouTubeSearch';
import { gorsFetch } from '../lib/apiClient';
import type { YouTubeSearchTrackItem } from '../server/youtubeDataApi';
import {
  openYouTubeArtist,
  setQueue,
  upsertExternalTrack,
  type TrackDTO,
} from '../store/playerSlice';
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
  'Rex Orange County',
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
      setPlaylistFeedback('Create a playlist in the sidebar first.');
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

      {playlistFeedback && (
        <div className="glass-pill inline-flex rounded-full px-5 py-2 text-xs text-white/90">
          {playlistFeedback}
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
              Type a track or artist for instant suggestions.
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
          {artists.length > 0 && (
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
                {artists.slice(0, 6).map((artist) => (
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
          <section aria-labelledby="search-songs-heading" className="space-y-3">
            <h2
              id="search-songs-heading"
              className="font-display text-lg font-semibold text-white px-1"
            >
              Songs
            </h2>
            <div data-testid="search-results-list" className="space-y-1">
              {results.map((item, idx) => {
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

                    <div className="flex items-center gap-3 shrink-0">
                      <span className="text-xs font-mono-tabular text-white/50">
                        {formatTimecode(item.durationSec)}
                      </span>
                      <button
                        type="button"
                        onClick={() => void handleSaveToPlaylist(item)}
                        aria-label={`Save ${item.title} to playlist`}
                        title="Save to playlist"
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white transition-colors"
                      >
                        <ListPlus className="h-4 w-4" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
};
