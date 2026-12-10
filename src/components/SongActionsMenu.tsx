import React, { useEffect, useRef, useState } from 'react';
import {
  Check,
  Heart,
  ListMusic,
  ListPlus,
  MoreHorizontal,
  Plus,
} from 'lucide-react';
import { gorsFetch } from '../lib/apiClient';
import {
  enqueueTrack,
  setLikedSongs,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

export interface SongPlaylistSummary {
  id: number;
  title: string;
  trackIds: number[];
}

interface SongActionsMenuProps {
  track: TrackDTO;
  playlists: SongPlaylistSummary[];
  onRefreshPlaylists: () => void;
  onNotify?: (msg: string) => void;
}

export const SongActionsMenu: React.FC<SongActionsMenuProps> = ({
  track,
  playlists,
  onRefreshPlaylists,
  onNotify,
}) => {
  const dispatch = useAppDispatch();
  const likedTrackIds = useAppSelector((s) => s.player.likedTrackIds);
  const likedTracks = useAppSelector((s) => s.player.likedTracks);

  const [open, setOpen] = useState(false);
  const [playlistPickerOpen, setPlaylistPickerOpen] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [busy, setBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);

  const isLiked =
    likedTrackIds.includes(track.id) ||
    (Boolean(track.youtubeVideoId) &&
      likedTracks.some((t) => t.youtubeVideoId === track.youtubeVideoId));

  useEffect(() => {
    if (!open) return;
    const handleOutside = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
        setPlaylistPickerOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
        setPlaylistPickerOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      document.removeEventListener('mousedown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [open]);

  const notify = (msg: string) => {
    setStatusMsg(msg);
    onNotify?.(msg);
    window.setTimeout(() => setStatusMsg(null), 1800);
  };

  const resolvePersistedTrackId = async (): Promise<number> => {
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
      return res.trackId;
    }
    return track.id;
  };

  const handleAddToQueue = () => {
    dispatch(enqueueTrack(track));
    notify(`Queued "${track.title}"`);
    setOpen(false);
  };

  const handleToggleLike = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const existingLiked = likedTracks.find(
        (t) =>
          t.id === track.id ||
          (track.youtubeVideoId && t.youtubeVideoId === track.youtubeVideoId)
      );
      if (isLiked && existingLiked) {
        const res = await gorsFetch<{ trackIds: number[]; tracks: TrackDTO[] }>(
          `/api/liked-songs/${existingLiked.id}`,
          { method: 'DELETE' }
        );
        dispatch(setLikedSongs(res));
        notify('Removed from Liked Songs');
      } else {
        const persistedId = await resolvePersistedTrackId();
        const res = await gorsFetch<{ trackIds: number[]; tracks: TrackDTO[] }>(
          '/api/liked-songs',
          {
            method: 'POST',
            body: JSON.stringify({ trackId: persistedId }),
          }
        );
        dispatch(setLikedSongs(res));
        notify('Added to Liked Songs');
      }
      setOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to update liked songs');
    } finally {
      setBusy(false);
    }
  };

  const handleAddToPlaylist = async (playlistId: number, playlistTitle: string) => {
    if (busy) return;
    setBusy(true);
    try {
      const persistedId = await resolvePersistedTrackId();
      await gorsFetch(`/api/playlists/${playlistId}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ trackId: persistedId }),
      });
      onRefreshPlaylists();
      notify(`Added to "${playlistTitle}"`);
      setOpen(false);
      setPlaylistPickerOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Unable to add to playlist');
    } finally {
      setBusy(false);
    }
  };

  const handleCreateAndAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = newPlaylistName.trim();
    if (!clean || busy) return;
    setBusy(true);
    try {
      const persistedId = await resolvePersistedTrackId();
      await gorsFetch('/api/playlists', {
        method: 'POST',
        body: JSON.stringify({
          title: clean,
          description: 'GORS playlist',
          trackIds: [persistedId],
        }),
      });
      setNewPlaylistName('');
      onRefreshPlaylists();
      notify(`Created "${clean}" & added song`);
      setOpen(false);
      setPlaylistPickerOpen(false);
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Failed to create playlist');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div ref={containerRef} className="relative shrink-0">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
          setPlaylistPickerOpen(false);
        }}
        aria-label={`Options for ${track.title}`}
        aria-expanded={open}
        title="More options"
        className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
          open
            ? 'bg-white/20 text-white'
            : 'text-white/60 hover:bg-white/10 hover:text-white'
        }`}
      >
        <MoreHorizontal className="h-4 w-4" aria-hidden="true" />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={`Actions for ${track.title}`}
          onClick={(e) => e.stopPropagation()}
          className="absolute right-0 top-9 z-40 w-60 rounded-2xl border border-white/15 bg-[#121722]/95 backdrop-blur-xl p-1.5 shadow-2xl"
        >
          <button
            type="button"
            role="menuitem"
            onClick={handleAddToQueue}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-white/90 hover:bg-white/10 transition-colors"
          >
            <ListPlus className="h-3.5 w-3.5 text-white/70 shrink-0" aria-hidden="true" />
            <span>Add to queue</span>
          </button>

          <button
            type="button"
            role="menuitem"
            disabled={busy}
            onClick={() => void handleToggleLike()}
            className="flex w-full items-center gap-2.5 rounded-xl px-3 py-2 text-left text-xs font-medium text-white/90 hover:bg-white/10 transition-colors disabled:opacity-50"
          >
            <Heart
              className={`h-3.5 w-3.5 shrink-0 ${
                isLiked ? 'fill-current text-rose-400' : 'text-white/70'
              }`}
              aria-hidden="true"
            />
            <span>{isLiked ? 'Remove from Liked Songs' : 'Add to Liked Songs'}</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => setPlaylistPickerOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-xs font-medium text-white/90 hover:bg-white/10 transition-colors"
          >
            <span className="flex items-center gap-2.5">
              <ListMusic className="h-3.5 w-3.5 text-white/70 shrink-0" aria-hidden="true" />
              <span>Add to playlist</span>
            </span>
            <span className="text-[10px] text-white/45">
              {playlistPickerOpen ? 'Hide' : `${playlists.length}`}
            </span>
          </button>

          {playlistPickerOpen && (
            <div className="mt-1 border-t border-white/10 pt-1.5 space-y-1">
              {playlists.length > 0 && (
                <div className="max-h-36 overflow-y-auto space-y-0.5">
                  {playlists.map((pl) => (
                    <button
                      key={pl.id}
                      type="button"
                      disabled={busy}
                      onClick={() => void handleAddToPlaylist(pl.id, pl.title)}
                      className="flex w-full items-center justify-between gap-2 rounded-lg px-3 py-1.5 text-left text-xs text-white/80 hover:bg-white/10 hover:text-white transition-colors"
                    >
                      <span className="truncate">{pl.title}</span>
                      {pl.trackIds.includes(track.id) && (
                        <Check
                          className="h-3 w-3 shrink-0"
                          style={{ color: 'var(--gors-accent, #7C9CF5)' }}
                          aria-hidden="true"
                        />
                      )}
                    </button>
                  ))}
                </div>
              )}

              <form onSubmit={handleCreateAndAdd} className="flex items-center gap-1.5 px-1.5 pt-1">
                <input
                  type="text"
                  aria-label="New playlist title"
                  value={newPlaylistName}
                  onChange={(e) => setNewPlaylistName(e.target.value)}
                  placeholder="New playlist..."
                  className="min-w-0 flex-1 rounded-full border border-white/15 bg-white/[0.06] px-2.5 py-1 text-[11px] text-white placeholder:text-white/40 focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={busy || !newPlaylistName.trim()}
                  aria-label="Create playlist and add song"
                  className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/90 text-[#080A0F] hover:bg-white disabled:opacity-40"
                >
                  <Plus className="h-3 w-3" aria-hidden="true" />
                </button>
              </form>
            </div>
          )}

          {statusMsg && (
            <p className="px-3 py-1 text-[11px] text-white/70">{statusMsg}</p>
          )}
        </div>
      )}
    </div>
  );
};
