import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Check,
  Disc,
  Download,
  ListPlus,
  Music2,
  Pause,
  Play,
  RefreshCw,
  Search,
  Settings,
  User,
} from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { gorsFetch } from '../lib/apiClient';
import type {
  YouTubeAlbumCard,
  YouTubeArtistCard,
  YouTubeSearchResponse,
} from '../server/youtubeDataApi';
import {
  navigateView,
  openYouTubeAlbum,
  openYouTubeArtist,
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
  const catalog = useAppSelector((s) => s.player.catalog);
  const currentTrackId = useAppSelector((s) => s.player.currentTrackId);
  const isPlaying = useAppSelector((s) => s.player.isPlaying);
  const offlineTrackIds = useAppSelector((s) => s.player.offlineTrackIds);
  const compactDensity = useAppSelector((s) => s.customization.compactDensity);

  const [discoverTracks, setDiscoverTracks] = useState<TrackDTO[]>([]);
  const [discoverArtists, setDiscoverArtists] = useState<YouTubeArtistCard[]>([]);
  const [discoverAlbums, setDiscoverAlbums] = useState<YouTubeAlbumCard[]>([]);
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
        setDiscoverArtists([]);
        setDiscoverAlbums([]);
      } else {
        setDiscoverTracks(res.items.map((item) => youtubeItemToTrackDTO(item)));
        setDiscoverArtists(res.artists ?? []);
        setDiscoverAlbums(res.albums ?? []);
      }
    } catch (err) {
      setDiscoverError(
        err instanceof Error ? err.message : 'Unable to load music charts'
      );
      setDiscoverTracks([]);
      setDiscoverArtists([]);
      setDiscoverAlbums([]);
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

  const showCuratedSections =
    !activePlaylist && !searchQuery.trim() && !discoverLoading && !discoverError && apiKeyConfigured;

  return (
    <div className="mx-auto max-w-6xl space-y-10 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div>
          <h1 id="discover-heading" className="font-display text-3xl font-semibold tracking-tight text-white">
            {activePlaylist ? activePlaylist.title : 'Discover'}
          </h1>
          {activePlaylist && (
            <button
              type="button"
              onClick={onClearPlaylistFilter}
              className="glass-pill mt-2 inline-flex items-center rounded-full px-3.5 py-1 text-xs font-medium text-white/80 hover:bg-white/15 hover:text-white transition-colors"
            >
              Back to Discover
            </button>
          )}
          {playlistFeedback && (
            <p className="mt-2 text-xs text-white/80">{playlistFeedback}</p>
          )}
        </div>

        <div className="flex items-center gap-2.5">
          {selectedPlaylistId === null && (
            <button
              type="button"
              onClick={() => void loadYouTubeDiscover()}
              aria-label="Refresh Discover"
              title="Refresh"
              className="glass-pill inline-flex h-10 w-10 items-center justify-center rounded-full text-white/80 hover:bg-white/15 hover:text-white transition-colors"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
            </button>
          )}

          <button
            type="button"
            onClick={handlePlayAll}
            disabled={displayedTracks.length === 0}
            className="inline-flex h-10 items-center gap-2 rounded-full bg-white/95 px-5 text-xs font-semibold text-[#080A0F] transition-colors hover:bg-white disabled:opacity-40 whitespace-nowrap"
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            <span>Play All</span>
          </button>
        </div>
      </div>

      {discoverLoading && selectedPlaylistId === null ? (
        <div className="space-y-8">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="aspect-square rounded-2xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
          <div className="space-y-2.5">
            {[1, 2, 3, 4, 5].map((n) => (
              <div key={n} className="h-14 rounded-2xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        </div>
      ) : !activePlaylist && (!apiKeyConfigured || discoverError) ? (
        <div
          data-testid="discover-youtube-empty"
          className="py-12 text-center space-y-5"
        >
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-white/[0.07] text-white/80">
            <Music2 className="h-5 w-5" aria-hidden="true" />
          </div>
          <div className="space-y-2 max-w-md mx-auto">
            <h2 className="font-display text-lg font-semibold text-white">
              {apiKeyConfigured ? 'Unable to load music charts' : 'Connect YouTube Music'}
            </h2>
            <p className="text-xs leading-relaxed text-white/60">
              {discoverError ||
                'Add YOUTUBE_API_KEY in server configuration to explore artists, albums, and trending music.'}
            </p>
          </div>
          <div className="flex flex-wrap items-center justify-center gap-3">
            <button
              type="button"
              onClick={() => dispatch(navigateView('search'))}
              className="inline-flex items-center gap-2 rounded-full bg-white/95 px-5 py-2.5 text-xs font-semibold text-[#080A0F] hover:bg-white transition-colors"
            >
              <Search className="h-3.5 w-3.5" aria-hidden="true" />
              Search Music
            </button>
            <button
              type="button"
              onClick={() => dispatch(navigateView('settings'))}
              className="glass-pill inline-flex items-center gap-2 rounded-full px-5 py-2.5 text-xs font-medium text-white hover:bg-white/15 transition-colors"
            >
              <Settings className="h-3.5 w-3.5" aria-hidden="true" />
              Settings
            </button>
          </div>
        </div>
      ) : (
        <div className="space-y-12">
          {/* Borderless Featured Artists on Canvas */}
          {showCuratedSections && discoverArtists.length > 0 && (
            <section aria-labelledby="discover-artists-heading" className="space-y-4">
              <h2
                id="discover-artists-heading"
                className="font-display text-xl font-semibold text-white px-1"
              >
                Artists
              </h2>
              <div
                data-testid="discover-artists-grid"
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3"
              >
                {discoverArtists.slice(0, 6).map((artist) => (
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

          {/* Borderless Albums & Releases on Canvas */}
          {showCuratedSections && discoverAlbums.length > 0 && (
            <section aria-labelledby="discover-albums-heading" className="space-y-4">
              <h2
                id="discover-albums-heading"
                className="font-display text-xl font-semibold text-white px-1"
              >
                Albums & Releases
              </h2>
              <div
                data-testid="discover-albums-grid"
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4"
              >
                {discoverAlbums.slice(0, 8).map((album) => (
                  <button
                    key={album.id}
                    type="button"
                    onClick={() =>
                      dispatch(
                        openYouTubeAlbum({
                          id: album.id,
                          playlistId: album.playlistId,
                          title: album.title,
                          artistName: album.artistName,
                          coverUrl: album.coverUrl,
                        })
                      )
                    }
                    className="group rounded-2xl p-2.5 text-left transition-colors hover:bg-white/[0.05]"
                  >
                    {album.coverUrl ? (
                      <div className="aspect-square w-full overflow-hidden rounded-2xl shadow-lg bg-white/[0.04]">
                        <img
                          src={album.coverUrl}
                          alt={album.title}
                          referrerPolicy="no-referrer"
                          className={`h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.32] ${
                            album.coverUrl.includes('ytimg.com') ? 'scale-[1.28]' : ''
                          }`}
                        />
                      </div>
                    ) : (
                      <div className="flex aspect-square w-full items-center justify-center rounded-2xl bg-white/[0.06] text-white/50">
                        <Disc className="h-10 w-10" aria-hidden="true" />
                      </div>
                    )}
                    <p className="mt-2.5 truncate text-sm font-semibold text-white">
                      {album.title}
                    </p>
                    <p className="mt-0.5 truncate text-xs text-white/55">
                      {album.artistName}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Borderless Trending Songs / Active Playlist */}
          <section aria-labelledby="discover-songs-heading" className="space-y-3">
            <h2
              id="discover-songs-heading"
              className="font-display text-xl font-semibold text-white px-1"
            >
              {activePlaylist ? 'Tracks' : 'Trending Songs'}
            </h2>

            {displayedTracks.length === 0 ? (
              <div className="py-10 text-center space-y-4">
                <p className="text-sm text-white/65">
                  {activePlaylist
                    ? 'This playlist has no tracks yet.'
                    : 'No matching tracks found.'}
                </p>
                <div className="flex items-center justify-center gap-3">
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => onSearchChange('')}
                      className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                    >
                      Clear Filter
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => dispatch(navigateView('search'))}
                    className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
                  >
                    Open Search
                  </button>
                </div>
              </div>
            ) : (
              <div data-testid="discover-songs-list" className="space-y-1">
                {displayedTracks.map((track, idx) => {
                  const isActive = currentTrackId === track.id;
                  const isOffline = offlineTrackIds.includes(track.id);
                  return (
                    <div
                      key={`${track.id}-${track.youtubeVideoId || 'yt'}-${idx}`}
                      className={`group flex items-center justify-between gap-4 rounded-2xl px-3 sm:px-4 transition-colors hover:bg-white/[0.06] ${
                        compactDensity ? 'py-2' : 'py-2.5'
                      }`}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3.5">
                        <span className="hidden sm:inline-block w-5 text-right text-xs font-mono-tabular text-white/40">
                          {idx + 1}
                        </span>

                        <button
                          type="button"
                          onClick={() => (isActive ? onTogglePlay() : onPlayTrack(track))}
                          aria-label={
                            isActive && isPlaying
                              ? `Pause ${track.title}`
                              : `Play ${track.title}`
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

                        {track.album.coverUrl ? (
                          <img
                            src={track.album.coverUrl}
                            alt={track.title}
                            referrerPolicy="no-referrer"
                            className="h-11 w-11 shrink-0 rounded-lg object-cover"
                          />
                        ) : (
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] text-white/50">
                            <Music2 className="h-4 w-4" aria-hidden="true" />
                          </div>
                        )}

                        <div className="min-w-0">
                          <button
                            type="button"
                            onClick={() => (isActive ? onTogglePlay() : onPlayTrack(track))}
                            className="block max-w-full truncate text-left text-sm font-medium text-white hover:opacity-85"
                            style={isActive ? { color: 'var(--gors-accent)' } : undefined}
                          >
                            {track.title}
                          </button>
                          <p className="truncate text-xs text-white/55">
                            {track.artist.name}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="text-xs font-mono-tabular text-white/50">
                          {formatTimecode(track.durationSec)}
                        </span>

                        {!track.youtubeVideoId && (
                          <button
                            type="button"
                            onClick={() => onToggleOffline(track.id)}
                            aria-label={
                              isOffline
                                ? `Remove offline copy of ${track.title}`
                                : `Save ${track.title} offline`
                            }
                            className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white transition-colors"
                            style={isOffline ? { color: 'var(--gors-accent)' } : undefined}
                          >
                            {isOffline ? (
                              <Check className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              <Download className="h-4 w-4" aria-hidden="true" />
                            )}
                          </button>
                        )}

                        <button
                          type="button"
                          onClick={() => void handleAddToActivePlaylist(track)}
                          aria-label={`Add ${track.title} to playlist`}
                          title="Add to playlist"
                          className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white transition-colors"
                        >
                          <ListPlus className="h-4 w-4" aria-hidden="true" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
