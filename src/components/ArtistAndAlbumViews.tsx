import React, { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Check,
  Disc,
  Download,
  Heart,
  Music2,
  Pause,
  Play,
  Share2,
  Shuffle,
  User,
} from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { gorsFetch } from '../lib/apiClient';
import type { YouTubeSearchResponse } from '../server/youtubeDataApi';
import {
  navigateView,
  openAlbumView,
  openArtistView,
  setQueue,
  toggleShuffle,
  upsertExternalTrack,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';
import type { PlaylistDTO } from './DiscoverView';
import { SongActionsMenu } from './SongActionsMenu';

interface ArtistAndAlbumProps {
  playlists: PlaylistDTO[];
  onRefreshPlaylists: () => void;
  onPlayTrack: (track: TrackDTO) => void;
  onTogglePlay: () => void;
  onToggleOffline: (trackId: number) => void;
}

export const ArtistView: React.FC<ArtistAndAlbumProps> = ({
  playlists,
  onRefreshPlaylists,
  onPlayTrack,
  onTogglePlay,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const catalog = useAppSelector((s) => s.player.catalog);
  const selectedArtistSlug = useAppSelector((s) => s.player.selectedArtistSlug);
  const selectedYouTubeArtist = useAppSelector((s) => s.player.selectedYouTubeArtist);
  const currentTrackId = useAppSelector((s) => s.player.currentTrackId);
  const isPlaying = useAppSelector((s) => s.player.isPlaying);
  const shuffle = useAppSelector((s) => s.player.shuffle);
  const offlineTrackIds = useAppSelector((s) => s.player.offlineTrackIds);

  const [ytTracks, setYtTracks] = useState<TrackDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [followed, setFollowed] = useState(false);

  useEffect(() => {
    if (!selectedYouTubeArtist) return;
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({
      type: 'artist',
      id: selectedYouTubeArtist.channelId || selectedYouTubeArtist.id,
      q: selectedYouTubeArtist.name,
    });
    gorsFetch<YouTubeSearchResponse>(`/api/youtube/collection?${params.toString()}`)
      .then((res) => {
        if (active) {
          setYtTracks((res.items ?? []).map((it) => youtubeItemToTrackDTO(it)));
        }
      })
      .catch(() => {
        if (active) setYtTracks([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedYouTubeArtist]);

  const savedTracks = selectedArtistSlug
    ? catalog.filter((t) => t.artist.slug === selectedArtistSlug)
    : [];

  const artistName = selectedYouTubeArtist?.name || savedTracks[0]?.artist.name;
  const artistImage = selectedYouTubeArtist?.imageUrl || savedTracks[0]?.artist.imageUrl;
  const tracks = selectedYouTubeArtist ? ytTracks : savedTracks;

  if (!artistName) {
    return (
      <div className="mx-auto max-w-4xl py-10 space-y-6">
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          className="glass-pill inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </button>
        <p className="py-10 text-center text-sm text-white/60">Artist not found.</p>
      </div>
    );
  }

  const savedAlbums = !selectedYouTubeArtist
    ? Array.from(new Map(savedTracks.map((t) => [t.album.slug, t.album])).values())
    : [];

  const handlePlayAll = () => {
    if (!tracks.length) return;
    for (const t of tracks) {
      dispatch(upsertExternalTrack(t));
    }
    dispatch(setQueue(tracks.map((t) => t.id)));
    onPlayTrack(tracks[0]);
  };

  const handlePlayItem = (track: TrackDTO) => {
    if (currentTrackId === track.id) {
      onTogglePlay();
      return;
    }
    for (const t of tracks) {
      dispatch(upsertExternalTrack(t));
    }
    dispatch(setQueue(tracks.map((t) => t.id)));
    onPlayTrack(track);
  };

  const heroArt = artistImage || tracks[0]?.album.coverUrl || '';

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      {/* Spotify-Inspired Full-Bleed Hero Banner */}
      <section
        data-testid="artist-hero-banner"
        className="relative overflow-hidden rounded-3xl min-h-[260px] sm:min-h-[340px] flex flex-col justify-between p-5 sm:p-8"
      >
        {heroArt ? (
          <img
            src={heroArt}
            alt={artistName}
            referrerPolicy="no-referrer"
            className="absolute inset-0 h-full w-full object-cover object-center opacity-70"
          />
        ) : (
          <div className="absolute inset-0 bg-[#141A26]" />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-t from-[#080A0F] via-[#080A0F]/45 to-black/30"
        />

        <div className="relative z-10 flex items-center justify-between">
          <button
            type="button"
            onClick={() => dispatch(navigateView('discover'))}
            className="glass-pill inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>
        </div>

        <div className="relative z-10 space-y-2.5 pt-16 sm:pt-24">
          <div className="inline-flex items-center gap-1.5 text-xs font-medium text-white/90">
            <BadgeCheck className="h-4 w-4 text-[#3D91F4] shrink-0" aria-hidden="true" />
            <span>Verified Artist</span>
          </div>
          <h1 className="font-display text-4xl sm:text-6xl font-bold tracking-tight text-white">
            {artistName}
          </h1>
          <p className="text-xs sm:text-sm text-white/75">
            {tracks.length > 0 ? `${tracks.length} popular tracks` : 'Music catalog'}
          </p>
        </div>
      </section>

      {/* Editorial Action Strip directly on Canvas */}
      <div className="flex flex-wrap items-center gap-4 px-2">
        {tracks.length > 0 && (
          <button
            type="button"
            onClick={handlePlayAll}
            aria-label={`Play ${artistName}`}
            data-testid="artist-play-button"
            className="inline-flex h-13 w-13 items-center justify-center rounded-full shadow-lg transition-transform hover:scale-105"
            style={{
              backgroundColor: 'var(--gors-accent, #7C9CF5)',
              color: 'var(--gors-accent-fg, #080A0F)',
            }}
          >
            <Play className="h-5 w-5 fill-current ml-0.5" aria-hidden="true" />
          </button>
        )}

        {heroArt && (
          <img
            src={heroArt}
            alt=""
            referrerPolicy="no-referrer"
            className="h-10 w-8 rounded-md object-cover border border-white/20"
          />
        )}

        <button
          type="button"
          onClick={() => dispatch(toggleShuffle())}
          aria-label="Shuffle artist tracks"
          aria-pressed={shuffle}
          className="inline-flex h-10 w-10 items-center justify-center rounded-full transition-colors hover:text-white"
          style={{
            color: shuffle ? 'var(--gors-accent, #7C9CF5)' : 'rgba(255,255,255,0.65)',
          }}
        >
          <Shuffle className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => setFollowed((v) => !v)}
          className={`rounded-full border px-5 py-1.5 text-xs font-semibold transition-colors ${
            followed
              ? 'border-white/50 bg-white/15 text-white'
              : 'border-white/30 text-white hover:border-white/60'
          }`}
        >
          {followed ? 'Following' : 'Follow'}
        </button>
      </div>

      {savedAlbums.length > 0 && (
        <section className="space-y-4 px-2">
          <h2 className="font-display text-xl font-semibold text-white">Albums</h2>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {savedAlbums.map((al) => (
              <button
                key={al.slug}
                type="button"
                onClick={() => dispatch(openAlbumView(al.slug))}
                className="group rounded-2xl p-2 text-left hover:bg-white/[0.05] transition-colors"
              >
                <img
                  src={al.coverUrl}
                  alt={al.title}
                  referrerPolicy="no-referrer"
                  className="aspect-square w-full rounded-xl object-cover"
                />
                <p className="mt-2.5 truncate text-sm font-semibold text-white">{al.title}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Borderless Transparent "Popular" Track List */}
      <section className="space-y-3 px-2">
        <h2 className="font-display text-xl font-semibold text-white">Popular</h2>
        {loading ? (
          <div className="space-y-2.5">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-14 rounded-xl bg-white/[0.04] animate-pulse" />
            ))}
          </div>
        ) : tracks.length === 0 ? (
          <p className="py-8 text-sm text-white/60">
            No songs available for this artist right now.
          </p>
        ) : (
          <div data-testid="artist-popular-list" className="space-y-0.5">
            {tracks.map((track, idx) => {
              const isActive = currentTrackId === track.id;
              const isOffline = offlineTrackIds.includes(track.id);
              return (
                <div
                  key={`${track.id}-${track.youtubeVideoId || 'yt'}-${idx}`}
                  className="group flex items-center justify-between gap-4 rounded-xl px-3 py-2.5 hover:bg-white/[0.06] transition-colors"
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <span
                      className="w-5 text-right text-xs font-mono-tabular shrink-0"
                      style={{
                        color: isActive
                          ? 'var(--gors-accent, #7C9CF5)'
                          : 'rgba(255,255,255,0.55)',
                      }}
                    >
                      {idx + 1}
                    </span>

                    <button
                      type="button"
                      onClick={() => handlePlayItem(track)}
                      aria-label={
                        isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`
                      }
                      className="relative h-11 w-11 shrink-0 overflow-hidden rounded-lg bg-white/[0.06]"
                    >
                      {track.album.coverUrl ? (
                        <img
                          src={track.album.coverUrl}
                          alt={track.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <div className="flex h-full w-full items-center justify-center text-white/50">
                          <Music2 className="h-4 w-4" aria-hidden="true" />
                        </div>
                      )}
                      <span
                        className={`absolute inset-0 flex items-center justify-center bg-black/50 transition-opacity ${
                          isActive ? 'opacity-100' : 'opacity-0 group-hover:opacity-100'
                        }`}
                      >
                        {isActive && isPlaying ? (
                          <Pause className="h-4 w-4 fill-current text-white" aria-hidden="true" />
                        ) : (
                          <Play className="h-4 w-4 fill-current text-white ml-0.5" aria-hidden="true" />
                        )}
                      </span>
                    </button>

                    <div className="min-w-0">
                      <button
                        type="button"
                        onClick={() => handlePlayItem(track)}
                        className="block max-w-full truncate text-left text-sm font-medium"
                        style={{
                          color: isActive ? 'var(--gors-accent, #7C9CF5)' : '#FFFFFF',
                        }}
                      >
                        {track.title}
                      </button>
                      <p className="truncate text-xs text-white/55">{track.artist.name}</p>
                    </div>
                  </div>

                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="text-xs font-mono-tabular text-white/55">
                      {formatTimecode(track.durationSec)}
                    </span>
                    {!track.youtubeVideoId && (
                      <button
                        type="button"
                        onClick={() => onToggleOffline(track.id)}
                        aria-label={`Toggle offline for ${track.title}`}
                        className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white"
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
                    />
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

export const AlbumView: React.FC<ArtistAndAlbumProps> = ({
  playlists,
  onRefreshPlaylists,
  onPlayTrack,
  onTogglePlay,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const catalog = useAppSelector((s) => s.player.catalog);
  const selectedAlbumSlug = useAppSelector((s) => s.player.selectedAlbumSlug);
  const selectedYouTubeAlbum = useAppSelector((s) => s.player.selectedYouTubeAlbum);
  const currentTrackId = useAppSelector((s) => s.player.currentTrackId);
  const isPlaying = useAppSelector((s) => s.player.isPlaying);
  const offlineTrackIds = useAppSelector((s) => s.player.offlineTrackIds);

  const [ytTracks, setYtTracks] = useState<TrackDTO[]>([]);
  const [loading, setLoading] = useState(false);
  const [liked, setLiked] = useState(false);

  useEffect(() => {
    if (!selectedYouTubeAlbum) return;
    let active = true;
    setLoading(true);
    const params = new URLSearchParams({
      type: 'album',
      id: selectedYouTubeAlbum.playlistId || selectedYouTubeAlbum.id,
      q: `${selectedYouTubeAlbum.artistName} ${selectedYouTubeAlbum.title}`.trim(),
    });
    gorsFetch<YouTubeSearchResponse>(`/api/youtube/collection?${params.toString()}`)
      .then((res) => {
        if (active) {
          setYtTracks((res.items ?? []).map((it) => youtubeItemToTrackDTO(it)));
        }
      })
      .catch(() => {
        if (active) setYtTracks([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [selectedYouTubeAlbum]);

  const savedTracks = selectedAlbumSlug
    ? catalog.filter((t) => t.album.slug === selectedAlbumSlug)
    : [];

  const tracks = selectedYouTubeAlbum ? ytTracks : savedTracks;
  const albumTitle = selectedYouTubeAlbum?.title || savedTracks[0]?.album.title;
  const albumCover = selectedYouTubeAlbum?.coverUrl || savedTracks[0]?.album.coverUrl;
  const artistName = selectedYouTubeAlbum?.artistName || savedTracks[0]?.artist.name;
  const artistSlug = savedTracks[0]?.artist.slug;

  if (!albumTitle) {
    return (
      <div className="mx-auto max-w-4xl py-10 space-y-6">
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          className="glass-pill inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/15"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back
        </button>
        <p className="py-10 text-center text-sm text-white/60">Album not found.</p>
      </div>
    );
  }

  const handlePlayAll = () => {
    if (!tracks.length) return;
    for (const t of tracks) {
      dispatch(upsertExternalTrack(t));
    }
    dispatch(setQueue(tracks.map((t) => t.id)));
    onPlayTrack(tracks[0]);
  };

  const handlePlayItem = (track: TrackDTO) => {
    if (currentTrackId === track.id) {
      onTogglePlay();
      return;
    }
    for (const t of tracks) {
      dispatch(upsertExternalTrack(t));
    }
    dispatch(setQueue(tracks.map((t) => t.id)));
    onPlayTrack(track);
  };

  return (
    <div className="mx-auto max-w-5xl space-y-6 pb-10">
      {/* iOS Liquid Glass Atmospheric Album Header */}
      <section
        data-testid="album-liquid-header"
        className="relative overflow-hidden rounded-3xl p-5 sm:p-8"
      >
        {albumCover && (
          <img
            src={albumCover}
            alt=""
            aria-hidden="true"
            referrerPolicy="no-referrer"
            className="pointer-events-none absolute inset-0 h-full w-full scale-125 object-cover opacity-50 blur-2xl"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 bg-gradient-to-b from-black/25 via-[#080A0F]/40 to-[#080A0F]"
        />

        {/* Top Floating Glass Action Pills */}
        <div className="relative z-10 flex items-center justify-between">
          <button
            type="button"
            onClick={() => dispatch(navigateView('discover'))}
            className="glass-pill inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
          >
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Back</span>
          </button>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => {
                if (navigator.clipboard && typeof window !== 'undefined') {
                  void navigator.clipboard.writeText(window.location.href).catch(() => {});
                }
              }}
              aria-label="Share album"
              className="glass-pill inline-flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/20 transition-colors"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => setLiked((v) => !v)}
              aria-label={liked ? 'Remove favorite' : 'Favorite album'}
              aria-pressed={liked}
              className="glass-pill inline-flex h-10 w-10 items-center justify-center rounded-full text-white hover:bg-white/20 transition-colors"
            >
              <Heart
                className={`h-4 w-4 ${liked ? 'fill-current text-rose-400' : ''}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </div>

        {/* Artwork + Meta + Floating Circular Glass Play Button */}
        <div className="relative z-10 mt-8 flex flex-col sm:flex-row sm:items-end justify-between gap-6">
          <div className="flex flex-col sm:flex-row items-center sm:items-end gap-6">
            {albumCover ? (
              <div className="h-40 w-40 sm:h-44 sm:w-44 overflow-hidden rounded-2xl shadow-2xl shrink-0">
                <img
                  src={albumCover}
                  alt={albumTitle}
                  referrerPolicy="no-referrer"
                  className={`h-full w-full object-cover ${
                    albumCover.includes('ytimg.com') ? 'scale-[1.28]' : ''
                  }`}
                />
              </div>
            ) : (
              <div className="flex h-40 w-40 items-center justify-center rounded-2xl bg-white/10 text-white/55 shrink-0">
                <Disc className="h-12 w-12" aria-hidden="true" />
              </div>
            )}
            <div className="space-y-1.5 text-center sm:text-left">
              <h1 className="font-display text-2xl sm:text-4xl font-bold tracking-tight text-white">
                {albumTitle}
              </h1>
              {artistName && (
                <div>
                  {artistSlug ? (
                    <button
                      type="button"
                      onClick={() => dispatch(openArtistView(artistSlug))}
                      className="text-sm font-medium text-white/80 hover:text-white"
                    >
                      {artistName}
                    </button>
                  ) : (
                    <p className="text-sm font-medium text-white/80">{artistName}</p>
                  )}
                </div>
              )}
              <p className="text-xs text-white/60">
                Album · {tracks.length > 0 ? `${tracks.length} Songs` : 'Collection'}
              </p>
            </div>
          </div>

          {tracks.length > 0 && (
            <button
              type="button"
              onClick={handlePlayAll}
              aria-label={`Play ${albumTitle}`}
              className="glass-pill self-center sm:self-end inline-flex h-14 w-14 shrink-0 items-center justify-center rounded-full text-white hover:bg-white/25 transition-colors"
            >
              <Play className="h-6 w-6 fill-current ml-0.5" aria-hidden="true" />
            </button>
          )}
        </div>
      </section>

      {/* Borderless Transparent Album Track Rows */}
      {loading ? (
        <div className="space-y-2.5 px-2">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-14 rounded-xl bg-white/[0.04] animate-pulse" />
          ))}
        </div>
      ) : tracks.length === 0 ? (
        <p className="py-10 text-center text-sm text-white/60">
          No tracks found in this release.
        </p>
      ) : (
        <section className="space-y-0.5 px-2">
          {tracks.map((track, idx) => {
            const isActive = currentTrackId === track.id;
            const isOffline = offlineTrackIds.includes(track.id);
            return (
              <div
                key={`${track.id}-${track.youtubeVideoId || 'yt'}-${idx}`}
                className="flex items-center justify-between gap-4 rounded-xl px-3 sm:px-4 py-2.5 hover:bg-white/[0.06] transition-colors"
              >
                <div className="flex items-center gap-4 min-w-0 flex-1">
                  <span className="w-5 text-right text-xs font-mono-tabular text-white/45">
                    {idx + 1}
                  </span>
                  <button
                    type="button"
                    onClick={() => handlePlayItem(track)}
                    aria-label={
                      isActive && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`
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
                  <div className="min-w-0">
                    <button
                      type="button"
                      onClick={() => handlePlayItem(track)}
                      className="block max-w-full truncate text-left text-sm font-medium text-white"
                      style={isActive ? { color: 'var(--gors-accent)' } : undefined}
                    >
                      {track.title}
                    </button>
                    <p className="truncate text-xs text-white/55">{track.artist.name}</p>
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
                      aria-label={`Download ${track.title}`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full text-white/55 hover:bg-white/10 hover:text-white"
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
                  />
                </div>
              </div>
            );
          })}
        </section>
      )}
    </div>
  );
};
