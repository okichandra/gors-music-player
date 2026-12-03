import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Download,
  ListPlus,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings,
} from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { gorsFetch } from '../lib/apiClient';
import type { YouTubeSearchResponse } from '../server/youtubeDataApi';
import {
  navigateView,
  setQueue,
  upsertExternalTrack,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

export interface PlaylistDTO {
  id: number;
  title: string;
  description: string;
  sourceService: string;
  coverUrl: string;
  trackIds: number[];
}

interface DiscoverViewProps {
  playlists: PlaylistDTO[];
  selectedPlaylistId: number | null;
  onClearPlaylistFilter: () => void;
  onRefreshPlaylists: () => void;
  onPlayTrack: (track: TrackDTO) => void;
  onTogglePlay: () => void;
  onToggleOffline: (trackId: number) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  playlists,
  selectedPlaylistId,
  onClearPlaylistFilter,
  onRefreshPlaylists,
  onPlayTrack,
  onTogglePlay,
  onToggleOffline,
  searchQuery,
  onSearchChange,
}) => {
  const dispatch = useAppDispatch();
  const {
    catalog,
    currentTrackId,
    isPlaying,
    offlineTrackIds,
  } = useAppSelector((s) => s.player);
  const compactDensity = useAppSelector((s) => s.customization.compactDensity);

  const [discoverTracks, setDiscoverTracks] = useState<TrackDTO[]>([]);
  const [discoverLoading, setDiscoverLoading] = useState(true);
  const [discoverError, setDiscoverError] = useState<string | null>(null);
  const [apiKeyConfigured, setApiKeyConfigured] = useState(true);
  const [playlistFeedback, setPlaylistFeedback] = useState<string | null>(null);

  const loadYouTubeDiscover = useCallback(async () => {
    setDiscoverLoading(true);
    setDiscoverError(null);
    try {
      const res = await gorsFetch<YouTubeSearchResponse>('/api/youtube/discover?maxResults=12');
      setApiKeyConfigured(res.apiKeyConfigured);
      if (res.error) {
        setDiscoverError(res.error);
        setDiscoverTracks([]);
      } else {
        setDiscoverTracks(res.items.map((item) => youtubeItemToTrackDTO(item)));
      }
    } catch (err) {
      setDiscoverError(
        err instanceof Error ? err.message : 'Failed to load YouTube Music tracks'
      );
      setDiscoverTracks([]);
    } finally {
      setDiscoverLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadYouTubeDiscover();
  }, [loadYouTubeDiscover]);

  const activePlaylist = useMemo(
    () =>
      selectedPlaylistId !== null
        ? playlists.find((p) => p.id === selectedPlaylistId) ?? null
        : null,
    [playlists, selectedPlaylistId]
  );

  const displayedTracks = useMemo(() => {
    let base: TrackDTO[];
    if (activePlaylist) {
      base = activePlaylist.trackIds
        .map((id) => catalog.find((t) => t.id === id))
        .filter((t): t is TrackDTO => Boolean(t));
    } else {
      base = discoverTracks;
    }

    if (!searchQuery.trim()) return base;
    const q = searchQuery.trim().toLowerCase();
    return base.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.name.toLowerCase().includes(q) ||
        t.album.title.toLowerCase().includes(q)
    );
  }, [activePlaylist, catalog, discoverTracks, searchQuery]);

  const handlePlayAll = () => {
    if (!displayedTracks.length) return;
    for (const tr of displayedTracks) {
      dispatch(upsertExternalTrack(tr));
    }
    dispatch(setQueue(displayedTracks.map((t) => t.id)));
    onPlayTrack(displayedTracks[0]);
  };

  const handleAddToActivePlaylist = async (track: TrackDTO) => {
    const target = playlists[0];
    if (!target) {
      setPlaylistFeedback('Create a playlist in the sidebar first.');
      window.setTimeout(() => setPlaylistFeedback(null), 2200);
      return;
    }
    try {
      let persistedId = track.id;
      if (track.youtubeVideoId) {
        const res = await gorsFetch<{ trackId: number }>('/api/youtube/track', {
          method: 'POST',
          body: JSON.stringify({
            videoId: track.youtubeVideoId,
            title: track.title,
            artistName: track.artist.name,
            channelTitle: track.youtubeChannelTitle || track.album.title,
            thumbnailUrl: track.album.coverUrl,
            durationSec: track.durationSec,
          }),
        });
        persistedId = res.trackId;
      }
      await gorsFetch(`/api/playlists/${target.id}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ trackId: persistedId }),
      });
      setPlaylistFeedback(`Added "${track.title}" to ${target.title}`);
      window.setTimeout(() => setPlaylistFeedback(null), 2200);
      onRefreshPlaylists();
    } catch (err) {
      setPlaylistFeedback(err instanceof Error ? err.message : 'Failed to add track');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-8 px-4 py-7 sm:px-8">
      <section aria-labelledby="discover-heading">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-4">
          <div className="flex flex-wrap items-center gap-4">
            <div>
              <h1 id="discover-heading" className="font-display text-2xl font-semibold text-[#F1F3F5]">
                {activePlaylist ? activePlaylist.title : 'Discover'}
              </h1>
              <p className="mt-1 text-xs text-[#939BA6]">
                {activePlaylist
                  ? `${activePlaylist.sourceService.toUpperCase()} saved playlist`
                  : 'Music charts and audio streams powered directly by YouTube Data API'}
              </p>
            </div>

            {selectedPlaylistId !== null && (
              <button
                type="button"
                onClick={onClearPlaylistFilter}
                className="text-xs font-medium text-[#939BA6] hover:text-[#F1F3F5] underline underline-offset-4"
              >
                Back to YouTube Charts
              </button>
            )}
            {playlistFeedback && (
              <span className="text-xs text-[#F1F3F5]">{playlistFeedback}</span>
            )}
          </div>

          <div className="flex items-center gap-3">
            {selectedPlaylistId === null && (
              <button
                type="button"
                onClick={() => void loadYouTubeDiscover()}
                aria-label="Refresh YouTube Music charts"
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#14181F] px-3 py-1.5 text-xs font-medium text-[#F1F3F5] hover:bg-[#1B2029]"
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Refresh
              </button>
            )}

            <span className="text-xs font-mono-tabular text-[#939BA6]">
              {displayedTracks.length} Tracks
            </span>

            <button
              type="button"
              onClick={handlePlayAll}
              disabled={displayedTracks.length === 0}
              className="inline-flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-semibold text-[#0B0D10] transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
              style={{ backgroundColor: 'var(--gors-accent)' }}
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              Play Queue
            </button>
          </div>
        </div>

        {discoverLoading && selectedPlaylistId === null ? (
          <div className="mt-4 space-y-2">
            {[1, 2, 3, 4, 5].map((n) => (
              <div
                key={n}
                className="h-14 rounded-lg bg-white/[0.03] animate-pulse"
              />
            ))}
          </div>
        ) : !activePlaylist && (!apiKeyConfigured || discoverError) ? (
          <div
            data-testid="discover-youtube-empty"
            className="mt-6 rounded-xl border border-white/[0.08] bg-[#14181F]/60 p-8 text-center space-y-4"
          >
            <div className="space-y-1.5 max-w-lg mx-auto">
              <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
                {apiKeyConfigured
                  ? 'Unable to load YouTube Music charts'
                  : 'YouTube Data API Key Required'}
              </h2>
              <p className="text-xs leading-relaxed text-[#939BA6]">
                {discoverError ||
                  'GORS streams exclusively from YouTube Data API v3 with no dummy catalog. Set YOUTUBE_API_KEY in your server .env file to populate trending tracks and search.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => dispatch(navigateView('search'))}
                className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-[#0B0D10]"
                style={{ backgroundColor: 'var(--gors-accent)' }}
              >
                <Search className="h-3.5 w-3.5" aria-hidden="true" />
                Open Search
              </button>
              <button
                type="button"
                onClick={() => dispatch(navigateView('settings'))}
                className="inline-flex items-center gap-1.5 rounded-lg border border-white/12 bg-[#0B0D10] px-4 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.04]"
              >
                <Settings className="h-3.5 w-3.5" aria-hidden="true" />
                Engine Settings
              </button>
            </div>
          </div>
        ) : displayedTracks.length === 0 ? (
          <div className="mt-6 rounded-xl border border-white/[0.07] p-8 text-center space-y-3">
            <p className="text-sm text-[#939BA6]">
              {activePlaylist
                ? 'This playlist has no tracks yet. Save songs from Search to build your playlist.'
                : 'No matching tracks found.'}
            </p>
            <div className="flex items-center justify-center gap-2">
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => onSearchChange('')}
                  className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.04]"
                >
                  Clear Filter
                </button>
              )}
              <button
                type="button"
                onClick={() => dispatch(navigateView('search'))}
                className="rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.04]"
              >
                Search YouTube
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-3 divide-y divide-white/[0.05] border-b border-white/[0.05]">
            {displayedTracks.map((track, idx) => {
              const isActive = currentTrackId === track.id;
              const isOffline = offlineTrackIds.includes(track.id);
              return (
                <div
                  key={`${track.id}-${track.youtubeVideoId || idx}`}
                  className={`flex items-center justify-between gap-3 px-2 transition-colors hover:bg-white/[0.03] ${
                    compactDensity ? 'py-2' : 'py-3'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        isActive ? onTogglePlay() : onPlayTrack(track)
                      }
                      aria-label={
                        isActive && isPlaying
                          ? `Pause ${track.title}`
                          : `Play ${track.title}`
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

                    <span className="hidden sm:inline-block w-5 text-right text-xs font-mono-tabular text-[#939BA6]">
                      {idx + 1}
                    </span>

                    <img
                      src={track.album.coverUrl}
                      alt={track.title}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 shrink-0 rounded-md object-cover border border-white/10"
                    />

                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => (isActive ? onTogglePlay() : onPlayTrack(track))}
                        className="block max-w-full truncate text-left text-sm font-medium hover:underline"
                        style={isActive ? { color: 'var(--gors-accent)' } : { color: '#F1F3F5' }}
                      >
                        {track.title}
                      </button>
                      <p className="truncate text-xs text-[#939BA6]">
                        {track.artist.name} · {track.album.title}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <span className="hidden md:inline text-xs font-mono-tabular text-[#939BA6]">
                      {track.youtubeVideoId ? `YT:${track.youtubeVideoId}` : track.isrc}
                    </span>
                    <span className="text-xs font-mono-tabular text-[#939BA6] w-10 text-right">
                      {formatTimecode(track.durationSec)}
                    </span>

                    <div className="flex items-center gap-1">
                      {!track.youtubeVideoId && (
                        <button
                          type="button"
                          onClick={() => onToggleOffline(track.id)}
                          aria-label={
                            isOffline
                              ? `Remove offline copy of ${track.title}`
                              : `Save ${track.title} offline`
                          }
                          className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#939BA6] hover:text-[#F1F3F5] hover:bg-white/[0.04]"
                          style={isOffline ? { color: 'var(--gors-accent)' } : undefined}
                        >
                          {isOffline ? (
                            <Check className="h-3.5 w-3.5" aria-hidden="true" />
                          ) : (
                            <Download className="h-3.5 w-3.5" aria-hidden="true" />
                          )}
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => void handleAddToActivePlaylist(track)}
                        aria-label={`Add ${track.title} to playlist`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-md text-[#939BA6] hover:text-[#F1F3F5] hover:bg-white/[0.04]"
                      >
                        <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
