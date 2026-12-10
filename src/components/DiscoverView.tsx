import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Disc,
  Download,
  GripVertical,
  Heart,
  ListMusic,
  Music2,
  Pause,
  Pencil,
  Play,
  RefreshCw,
  Search,
  Settings,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { reorderArray } from '../core/waveform';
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
import { DiscoverSongMap } from './DiscoverSongMap';
import { SongActionsMenu } from './SongActionsMenu';

export interface PlaylistDTO {
  id: number;
  title: string;
  description: string;
  sourceService: string;
  coverUrl: string;
  trackIds: number[];
  tracks?: TrackDTO[];
}

interface DiscoverViewProps {
  playlists: PlaylistDTO[];
  selectedPlaylistId: number | null;
  selectedLikedSongs: boolean;
  onSelectPlaylist: (id: number | null) => void;
  onSelectLikedSongs: (open: boolean) => void;
  onClearPlaylistFilter: () => void;
  onRefreshPlaylists: () => void;
  onPlayTrack: (track: TrackDTO) => void;
  onTogglePlay: () => void;
  onToggleOffline: (trackId: number) => void;
}

export const DiscoverView: React.FC<DiscoverViewProps> = ({
  playlists,
  selectedPlaylistId,
  selectedLikedSongs,
  onSelectPlaylist,
  onSelectLikedSongs,
  onClearPlaylistFilter,
  onRefreshPlaylists,
  onPlayTrack,
  onTogglePlay,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const catalog = useAppSelector((s) => s.player.catalog);
  const likedTracks = useAppSelector((s) => s.player.likedTracks);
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
  const [feedback, setFeedback] = useState<string | null>(null);

  // Playlist editor states
  const [renaming, setRenaming] = useState(false);
  const [renameInput, setRenameInput] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [editorBusy, setEditorBusy] = useState(false);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dragOverIndex, setDragOverIndex] = useState<number | null>(null);
  const [optimisticTrackIds, setOptimisticTrackIds] = useState<number[] | null>(null);

  const showFeedback = useCallback((msg: string) => {
    setFeedback(msg);
    window.setTimeout(() => setFeedback(null), 2400);
  }, []);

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

  // Reset editor UI state when switching playlists
  useEffect(() => {
    setRenaming(false);
    setConfirmDelete(false);
    setDragIndex(null);
    setDragOverIndex(null);
    setOptimisticTrackIds(null);
    if (activePlaylist) {
      setRenameInput(activePlaylist.title);
    }
  }, [activePlaylist?.id]);

  // Resolve active playlist tracks preserving order from optimisticTrackIds or playlist.trackIds
  const playlistTracks = useMemo(() => {
    if (!activePlaylist) return [];
    const hydratedMap = new Map<number, TrackDTO>();
    for (const tr of activePlaylist.tracks ?? []) {
      hydratedMap.set(tr.id, tr);
    }
    for (const tr of catalog) {
      if (!hydratedMap.has(tr.id)) hydratedMap.set(tr.id, tr);
    }
    const order = optimisticTrackIds ?? activePlaylist.trackIds;
    return order
      .map((id) => hydratedMap.get(id))
      .filter((t): t is TrackDTO => Boolean(t));
  }, [activePlaylist, catalog, optimisticTrackIds]);

  const displayedTracks = useMemo(() => {
    if (selectedLikedSongs) return likedTracks;
    if (activePlaylist) return playlistTracks;
    return discoverTracks;
  }, [activePlaylist, discoverTracks, likedTracks, playlistTracks, selectedLikedSongs]);

  const handlePlaySafe = useCallback(
    (track: TrackDTO) => {
      dispatch(upsertExternalTrack(track));
      onPlayTrack(track);
    },
    [dispatch, onPlayTrack]
  );

  const handlePlayAll = () => {
    if (!displayedTracks.length) return;
    for (const tr of displayedTracks) {
      dispatch(upsertExternalTrack(tr));
    }
    dispatch(setQueue(displayedTracks.map((t) => t.id)));
    onPlayTrack(displayedTracks[0]);
  };

  const handleRenameSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activePlaylist || !renameInput.trim() || editorBusy) return;
    setEditorBusy(true);
    try {
      await gorsFetch(`/api/playlists/${activePlaylist.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ title: renameInput.trim() }),
      });
      setRenaming(false);
      showFeedback(`Renamed playlist to "${renameInput.trim()}"`);
      onRefreshPlaylists();
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Unable to rename playlist');
    } finally {
      setEditorBusy(false);
    }
  };

  const handleDeletePlaylist = async () => {
    if (!activePlaylist || editorBusy) return;
    setEditorBusy(true);
    try {
      const deletedTitle = activePlaylist.title;
      await gorsFetch(`/api/playlists/${activePlaylist.id}`, {
        method: 'DELETE',
      });
      setConfirmDelete(false);
      onClearPlaylistFilter();
      showFeedback(`Deleted "${deletedTitle}"`);
      onRefreshPlaylists();
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Unable to delete playlist');
    } finally {
      setEditorBusy(false);
    }
  };

  const handleReorderTracks = async (fromIdx: number, toIdx: number) => {
    if (!activePlaylist || fromIdx === toIdx || editorBusy) return;
    const reordered = reorderArray(playlistTracks, fromIdx, toIdx);
    const nextIds = reordered.map((t) => t.id);
    setOptimisticTrackIds(nextIds);
    setEditorBusy(true);
    try {
      await gorsFetch(`/api/playlists/${activePlaylist.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ trackIds: nextIds }),
      });
      onRefreshPlaylists();
    } catch (err) {
      setOptimisticTrackIds(null);
      showFeedback(err instanceof Error ? err.message : 'Unable to reorder tracks');
    } finally {
      setEditorBusy(false);
      setOptimisticTrackIds(null);
    }
  };

  const handleRemoveFromPlaylist = async (track: TrackDTO) => {
    if (!activePlaylist || editorBusy) return;
    setEditorBusy(true);
    try {
      await gorsFetch(`/api/playlists/${activePlaylist.id}/tracks/${track.id}`, {
        method: 'DELETE',
      });
      showFeedback(`Removed "${track.title}"`);
      onRefreshPlaylists();
    } catch (err) {
      showFeedback(err instanceof Error ? err.message : 'Unable to remove track');
    } finally {
      setEditorBusy(false);
    }
  };

  const isMainDiscover = !activePlaylist && !selectedLikedSongs;
  const activePlaylistCover =
    playlistTracks[0]?.album.coverUrl || activePlaylist?.coverUrl || '';

  return (
    <div className="mx-auto max-w-6xl space-y-10 pb-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 px-1">
        <div className="flex items-center gap-4 min-w-0">
          {activePlaylist && (
            <div className="h-16 w-16 shrink-0 overflow-hidden rounded-2xl border border-white/15 bg-white/[0.06] flex items-center justify-center">
              {activePlaylistCover ? (
                <img
                  src={activePlaylistCover}
                  alt={activePlaylist.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-cover"
                />
              ) : (
                <ListMusic className="h-7 w-7 text-white/60" aria-hidden="true" />
              )}
            </div>
          )}

          {selectedLikedSongs && (
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-rose-500/70 to-amber-500/60 text-white shadow-lg">
              <Heart className="h-7 w-7 fill-current" aria-hidden="true" />
            </div>
          )}

          <div className="min-w-0">
            {activePlaylist && renaming ? (
              <form onSubmit={handleRenameSubmit} className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  aria-label="Edit playlist name"
                  value={renameInput}
                  onChange={(e) => setRenameInput(e.target.value)}
                  autoFocus
                  className="rounded-full border border-white/25 bg-white/10 px-4 py-1.5 text-lg font-semibold text-white focus:outline-none focus:border-white/50"
                />
                <button
                  type="submit"
                  disabled={editorBusy || !renameInput.trim()}
                  className="rounded-full bg-white px-4 py-1.5 text-xs font-semibold text-[#080A0F] hover:bg-white/90 disabled:opacity-40"
                >
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setRenaming(false);
                    setRenameInput(activePlaylist.title);
                  }}
                  className="glass-pill rounded-full px-3.5 py-1.5 text-xs font-medium text-white/80 hover:bg-white/15"
                >
                  Cancel
                </button>
              </form>
            ) : (
              <h1
                id="discover-heading"
                className="font-display text-3xl font-semibold tracking-tight text-white truncate"
              >
                {selectedLikedSongs
                  ? 'Liked Songs'
                  : activePlaylist
                  ? activePlaylist.title
                  : 'Discover'}
              </h1>
            )}

            {!isMainDiscover && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={onClearPlaylistFilter}
                  className="glass-pill inline-flex items-center rounded-full px-3.5 py-1 text-xs font-medium text-white/80 hover:bg-white/15 hover:text-white transition-colors"
                >
                  Back to Discover
                </button>

                {activePlaylist && !renaming && (
                  <button
                    type="button"
                    onClick={() => {
                      setRenameInput(activePlaylist.title);
                      setRenaming(true);
                    }}
                    aria-label="Rename playlist"
                    className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium text-white/80 hover:bg-white/15 hover:text-white transition-colors"
                  >
                    <Pencil className="h-3 w-3" aria-hidden="true" />
                    <span>Rename</span>
                  </button>
                )}

                {activePlaylist && !confirmDelete && (
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(true)}
                    aria-label="Delete playlist"
                    className="glass-pill inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-medium text-rose-200 hover:bg-rose-500/20 transition-colors"
                  >
                    <Trash2 className="h-3 w-3" aria-hidden="true" />
                    <span>Delete</span>
                  </button>
                )}

                {activePlaylist && confirmDelete && (
                  <div className="inline-flex items-center gap-1.5 rounded-full border border-rose-400/40 bg-rose-500/15 px-2.5 py-1 text-xs">
                    <span className="text-rose-100 px-1">Delete playlist?</span>
                    <button
                      type="button"
                      disabled={editorBusy}
                      onClick={() => void handleDeletePlaylist()}
                      className="rounded-full bg-rose-500 px-3 py-0.5 font-semibold text-white hover:bg-rose-400"
                    >
                      Confirm Delete
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      className="rounded-full px-2.5 py-0.5 text-white/80 hover:bg-white/10"
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            )}

            {feedback && (
              <p role="status" className="mt-2 text-xs text-white/85">
                {feedback}
              </p>
            )}
          </div>
        </div>

        <div className="flex items-center gap-2.5">
          {isMainDiscover && (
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

      {/* Playlist or Liked Songs Focused View */}
      {!isMainDiscover ? (
        <section aria-labelledby="discover-songs-heading" className="space-y-3">
          <div className="flex items-center justify-between px-1">
            <h2
              id="discover-songs-heading"
              className="font-display text-xl font-semibold text-white"
            >
              {selectedLikedSongs
                ? `${likedTracks.length} Liked ${likedTracks.length === 1 ? 'Song' : 'Songs'}`
                : `${playlistTracks.length} ${playlistTracks.length === 1 ? 'Track' : 'Tracks'}`}
            </h2>
            {activePlaylist && playlistTracks.length > 1 && (
              <span className="text-[11px] text-white/45">
                Drag tracks or use arrows to reorder
              </span>
            )}
          </div>

          {displayedTracks.length === 0 ? (
            <div className="py-12 text-center space-y-4">
              <p className="text-sm text-white/65">
                {selectedLikedSongs
                  ? 'You have not liked any songs yet. Use the options menu on any song to save favorites.'
                  : 'This playlist has no tracks yet. Add songs from Discover, Song Map, or Search.'}
              </p>
              <button
                type="button"
                onClick={() => dispatch(navigateView('search'))}
                className="glass-pill rounded-full px-5 py-2 text-xs font-medium text-white hover:bg-white/15"
              >
                Browse Search
              </button>
            </div>
          ) : (
            <div
              data-testid={activePlaylist ? 'playlist-editor-tracks' : 'liked-songs-list'}
              className="space-y-1"
            >
              {displayedTracks.map((track, idx) => {
                const isActive = currentTrackId === track.id;
                const isOffline = offlineTrackIds.includes(track.id);
                const isDragTarget = activePlaylist && dragOverIndex === idx && dragIndex !== idx;
                return (
                  <div
                    key={`${track.id}-${track.youtubeVideoId || 'yt'}-${idx}`}
                    draggable={Boolean(activePlaylist)}
                    onDragStart={() => {
                      if (activePlaylist) setDragIndex(idx);
                    }}
                    onDragOver={(e) => {
                      if (activePlaylist) {
                        e.preventDefault();
                        setDragOverIndex(idx);
                      }
                    }}
                    onDragLeave={() => {
                      if (dragOverIndex === idx) setDragOverIndex(null);
                    }}
                    onDrop={(e) => {
                      if (!activePlaylist) return;
                      e.preventDefault();
                      if (dragIndex !== null && dragIndex !== idx) {
                        void handleReorderTracks(dragIndex, idx);
                      }
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    onDragEnd={() => {
                      setDragIndex(null);
                      setDragOverIndex(null);
                    }}
                    className={`group flex items-center justify-between gap-3 rounded-2xl px-3 sm:px-4 transition-colors hover:bg-white/[0.06] ${
                      compactDensity ? 'py-2' : 'py-2.5'
                    } ${isDragTarget ? 'ring-1 ring-white/40 bg-white/[0.08]' : ''}`}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3">
                      {activePlaylist && (
                        <span
                          className="cursor-grab text-white/35 group-hover:text-white/65 shrink-0"
                          aria-hidden="true"
                          title="Drag to reorder"
                        >
                          <GripVertical className="h-4 w-4" />
                        </span>
                      )}

                      <span className="hidden sm:inline-block w-5 text-right text-xs font-mono-tabular text-white/40">
                        {idx + 1}
                      </span>

                      <button
                        type="button"
                        onClick={() => (isActive ? onTogglePlay() : handlePlaySafe(track))}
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
                          onClick={() => (isActive ? onTogglePlay() : handlePlaySafe(track))}
                          className="block max-w-full truncate text-left text-sm font-medium text-white hover:opacity-85"
                          style={isActive ? { color: 'var(--gors-accent)' } : undefined}
                        >
                          {track.title}
                        </button>
                        <p className="truncate text-xs text-white/55">{track.artist.name}</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                      <span className="text-xs font-mono-tabular text-white/50 mr-1">
                        {formatTimecode(track.durationSec)}
                      </span>

                      {activePlaylist && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0 || editorBusy}
                            onClick={() => void handleReorderTracks(idx, idx - 1)}
                            aria-label={`Move ${track.title} up`}
                            title="Move up"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-white disabled:opacity-25"
                          >
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === displayedTracks.length - 1 || editorBusy}
                            onClick={() => void handleReorderTracks(idx, idx + 1)}
                            aria-label={`Move ${track.title} down`}
                            title="Move down"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white/50 hover:bg-white/10 hover:text-white disabled:opacity-25"
                          >
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                          <button
                            type="button"
                            disabled={editorBusy}
                            onClick={() => void handleRemoveFromPlaylist(track)}
                            aria-label={`Remove ${track.title} from playlist`}
                            title="Remove from playlist"
                            className="inline-flex h-7 w-7 items-center justify-center rounded-full text-white/50 hover:bg-rose-500/20 hover:text-rose-200 disabled:opacity-30"
                          >
                            <X className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </>
                      )}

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

                      <SongActionsMenu
                        track={track}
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
      ) : (
        /* Unfiltered Main Discover Feed */
        <div className="space-y-12">
          {/* Your Playlists & Liked Songs Shelf */}
          {(playlists.length > 0 || likedTracks.length > 0) && (
            <section aria-labelledby="discover-playlists-heading" className="space-y-4">
              <h2
                id="discover-playlists-heading"
                className="font-display text-xl font-semibold text-white px-1"
              >
                Your Playlists
              </h2>
              <div
                data-testid="discover-playlists-grid"
                className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3.5"
              >
                <button
                  type="button"
                  onClick={() => onSelectLikedSongs(true)}
                  className="group rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-left transition-colors hover:bg-white/[0.09]"
                >
                  <div className="flex aspect-square w-full items-center justify-center rounded-xl bg-gradient-to-br from-rose-500/70 to-amber-500/60 text-white shadow-lg">
                    <Heart className="h-9 w-9 fill-current" aria-hidden="true" />
                  </div>
                  <p className="mt-2.5 truncate text-sm font-semibold text-white">Liked Songs</p>
                  <p className="text-xs text-white/55">
                    {likedTracks.length} {likedTracks.length === 1 ? 'song' : 'songs'}
                  </p>
                </button>

                {playlists.map((pl) => {
                  const cover = pl.tracks?.[0]?.album.coverUrl || pl.coverUrl || '';
                  return (
                    <button
                      key={pl.id}
                      type="button"
                      onClick={() => onSelectPlaylist(pl.id)}
                      className="group rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-left transition-colors hover:bg-white/[0.09]"
                    >
                      {cover ? (
                        <div className="aspect-square w-full overflow-hidden rounded-xl bg-white/[0.06]">
                          <img
                            src={cover}
                            alt={pl.title}
                            referrerPolicy="no-referrer"
                            className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-105"
                          />
                        </div>
                      ) : (
                        <div className="flex aspect-square w-full items-center justify-center rounded-xl bg-white/[0.06] text-white/50">
                          <ListMusic className="h-9 w-9" aria-hidden="true" />
                        </div>
                      )}
                      <p className="mt-2.5 truncate text-sm font-semibold text-white">
                        {pl.title}
                      </p>
                      <p className="text-xs text-white/55">
                        {pl.trackIds.length} {pl.trackIds.length === 1 ? 'song' : 'songs'}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Interactive World Song Map */}
          <DiscoverSongMap
            playlists={playlists}
            onRefreshPlaylists={onRefreshPlaylists}
            onPlayTrack={handlePlaySafe}
            onTogglePlay={onTogglePlay}
            onNotify={showFeedback}
          />

          {/* Artists, Albums & Trending Songs */}
          {discoverLoading ? (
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
          ) : !apiKeyConfigured || discoverError ? (
            <div
              data-testid="discover-youtube-empty"
              className="py-10 text-center space-y-5"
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
            <>
              {discoverArtists.length > 0 && (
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

              {discoverAlbums.length > 0 && (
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

              <section aria-labelledby="discover-songs-heading" className="space-y-3">
                <h2
                  id="discover-songs-heading"
                  className="font-display text-xl font-semibold text-white px-1"
                >
                  Trending Songs
                </h2>
                <div data-testid="discover-songs-list" className="space-y-1">
                  {discoverTracks.map((track, idx) => {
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
                            onClick={() => (isActive ? onTogglePlay() : handlePlaySafe(track))}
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
                              onClick={() => (isActive ? onTogglePlay() : handlePlaySafe(track))}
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

                        <div className="flex items-center gap-2.5 shrink-0">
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

                          <SongActionsMenu
                            track={track}
                            playlists={playlists}
                            onRefreshPlaylists={onRefreshPlaylists}
                            onNotify={showFeedback}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </>
          )}
        </div>
      )}
    </div>
  );
};
