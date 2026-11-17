import React, { useMemo, useState } from 'react';
import {
  Check,
  Download,
  Globe,
  ListPlus,
  Pause,
  Play,
} from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import { STUDIO_HERO_IMAGE } from '../data/catalogSeed';
import { gorsFetch } from '../lib/apiClient';
import {
  openAlbumView,
  openArtistView,
  setQueue,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';
import type { ExternalProviderTrack } from '../server/pythonBridge';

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
  onPlayTrack: (trackId: number) => void;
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
    catalogLoading,
    catalogError,
    currentTrackId,
    isPlaying,
    offlineTrackIds,
  } = useAppSelector((s) => s.player);
  const compactDensity = useAppSelector((s) => s.customization.compactDensity);

  const [playlistFeedback, setPlaylistFeedback] = useState<string | null>(null);
  const [providerResults, setProviderResults] = useState<ExternalProviderTrack[]>([]);
  const [providerNotice, setProviderNotice] = useState<string | null>(null);
  const [searchingProviders, setSearchingProviders] = useState(false);

  const albums = useMemo(() => {
    const map = new Map<string, TrackDTO['album'] & { artistName: string; artistSlug: string }>();
    for (const track of catalog) {
      if (!map.has(track.album.slug)) {
        map.set(track.album.slug, {
          ...track.album,
          artistName: track.artist.name,
          artistSlug: track.artist.slug,
        });
      }
    }
    return Array.from(map.values());
  }, [catalog]);

  const filteredTracks = useMemo(() => {
    let base = catalog;
    if (selectedPlaylistId !== null) {
      const pl = playlists.find((p) => p.id === selectedPlaylistId);
      if (pl) {
        base = pl.trackIds
          .map((id) => catalog.find((t) => t.id === id))
          .filter((t): t is TrackDTO => Boolean(t));
      }
    }
    if (!searchQuery.trim()) return base;
    const q = searchQuery.trim().toLowerCase();
    return base.filter(
      (t) =>
        t.title.toLowerCase().includes(q) ||
        t.artist.name.toLowerCase().includes(q) ||
        t.album.title.toLowerCase().includes(q) ||
        t.isrc.toLowerCase().includes(q) ||
        t.album.genre.toLowerCase().includes(q)
    );
  }, [catalog, playlists, selectedPlaylistId, searchQuery]);

  const handlePlayAll = () => {
    if (!filteredTracks.length) return;
    dispatch(setQueue(filteredTracks.map((t) => t.id)));
    onPlayTrack(filteredTracks[0].id);
  };

  const handleAddToActivePlaylist = async (trackId: number) => {
    const target = playlists[0];
    if (!target) return;
    try {
      await gorsFetch(`/api/playlists/${target.id}/tracks`, {
        method: 'POST',
        body: JSON.stringify({ trackId }),
      });
      setPlaylistFeedback(`Added to ${target.title}`);
      window.setTimeout(() => setPlaylistFeedback(null), 2000);
      onRefreshPlaylists();
    } catch (err) {
      setPlaylistFeedback(err instanceof Error ? err.message : 'Failed to add track');
    }
  };

  const handleSearchProviders = async () => {
    if (!searchQuery.trim()) return;
    setSearchingProviders(true);
    setProviderNotice(null);
    try {
      const res = await gorsFetch<{
        tracks: ExternalProviderTrack[];
        errors: Record<string, string>;
      }>(`/api/providers/search?q=${encodeURIComponent(searchQuery.trim())}&source=all`);
      setProviderResults(res.tracks);
      if (res.tracks.length === 0) {
        const errMessages = Object.entries(res.errors || {})
          .map(([k, v]) => `${k}: ${v}`)
          .join(' · ');
        setProviderNotice(
          errMessages || 'No external tracks returned.'
        );
      }
    } catch (err) {
      setProviderNotice(err instanceof Error ? err.message : 'Provider search failed');
    } finally {
      setSearchingProviders(false);
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10 px-4 py-7 sm:px-8">
      {/* Calm blended listening banner (no shadow, blends cleanly with #0B0D10) */}
      <section className="overflow-hidden rounded-xl border border-white/[0.07]">
        <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch">
          <div className="flex flex-col justify-between p-6 sm:p-8 lg:col-span-6">
            <div>
              <p className="text-xs text-[#939BA6]">
                Standalone Lossless Deck · EBU R128 Normalized
              </p>
              <h1 className="mt-2.5 font-display text-3xl font-semibold tracking-tight text-[#F1F3F5]">
                Private, uninterrupted listening
              </h1>
              <p className="mt-2.5 max-w-prose text-sm leading-relaxed text-[#939BA6]">
                Stream reference recordings with ISRC cross-source fallback, adaptive bitrate delivery, and offline cache storage.
              </p>
            </div>

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handlePlayAll}
                disabled={filteredTracks.length === 0}
                className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-sm font-semibold text-[#0B0D10] transition-opacity hover:opacity-90 disabled:opacity-40 whitespace-nowrap"
                style={{ backgroundColor: 'var(--gors-accent)' }}
              >
                <Play className="h-4 w-4 fill-current" aria-hidden="true" />
                Play Reference Queue
              </button>

              {searchQuery.trim() && (
                <button
                  type="button"
                  onClick={() => void handleSearchProviders()}
                  disabled={searchingProviders}
                  className="inline-flex items-center gap-2 rounded-lg border border-white/12 px-4 py-2.5 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.04]"
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                  {searchingProviders
                    ? 'Querying spotapi & ytmusicapi...'
                    : 'Search Spotify & YT Music'}
                </button>
              )}
            </div>
          </div>

          <div className="relative min-h-[200px] lg:col-span-6">
            <img
              src={STUDIO_HERO_IMAGE}
              alt="Quiet architectural listening room with turntable and brushed aluminum amplifier"
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
            <div
              aria-hidden="true"
              className="absolute inset-0 bg-gradient-to-r from-[#0B0D10] via-[#0B0D10]/30 to-transparent hidden lg:block"
            />
          </div>
        </div>
      </section>

      {/* External Provider Search Results (spotapi + ytmusicapi) */}
      {(providerResults.length > 0 || providerNotice) && (
        <section className="space-y-3 border-b border-white/[0.07] pb-6">
          <div className="flex items-center justify-between">
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              External Provider Results
            </h2>
            <button
              type="button"
              onClick={() => {
                setProviderResults([]);
                setProviderNotice(null);
              }}
              className="text-xs text-[#939BA6] hover:text-[#F1F3F5]"
            >
              Dismiss
            </button>
          </div>
          {providerNotice && (
            <p className="text-xs text-[#939BA6]">{providerNotice}</p>
          )}
          {providerResults.length > 0 && (
            <div className="divide-y divide-white/[0.06]">
              {providerResults.map((item, i) => (
                <div
                  key={`${item.provider}-${item.externalId}-${i}`}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div>
                    <p className="font-medium text-[#F1F3F5]">{item.title}</p>
                    <p className="text-[#939BA6]">
                      {item.artistName} · {item.albumTitle} · {item.provider}
                    </p>
                  </div>
                  <span className="font-mono-tabular text-[#939BA6]">
                    {formatTimecode(item.durationSec)}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* Reference Albums — blended directly into main #0B0D10 background, zero shadows */}
      <section aria-labelledby="albums-heading">
        <div className="flex items-baseline justify-between border-b border-white/[0.07] pb-3">
          <h2 id="albums-heading" className="font-display text-lg font-semibold text-[#F1F3F5]">
            Reference Albums
          </h2>
          <span className="text-xs font-mono-tabular text-[#939BA6]">
            {albums.length} Releases
          </span>
        </div>

        <div className="mt-5 grid grid-cols-2 gap-5 sm:grid-cols-3 lg:grid-cols-5">
          {albums.map((album) => (
            <button
              key={album.slug}
              type="button"
              onClick={() => dispatch(openAlbumView(album.slug))}
              className="group text-left rounded-lg p-2 transition-colors hover:bg-white/[0.03]"
            >
              <div className="aspect-square w-full overflow-hidden rounded-lg">
                <img
                  src={album.coverUrl}
                  alt={`${album.title} album cover`}
                  referrerPolicy="no-referrer"
                  loading="lazy"
                  className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                />
              </div>
              <div className="mt-3">
                <p className="truncate text-sm font-semibold text-[#F1F3F5]">{album.title}</p>
                <p className="mt-0.5 truncate text-xs text-[#939BA6]">
                  {album.artistName} · <span className="font-mono-tabular">{album.releaseYear}</span>
                </p>
              </div>
            </button>
          ))}
        </div>
      </section>

      {/* Catalog Track Table */}
      <section aria-labelledby="tracks-heading">
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/[0.07] pb-3">
          <div className="flex items-center gap-4">
            <h2 id="tracks-heading" className="font-display text-lg font-semibold text-[#F1F3F5]">
              {selectedPlaylistId !== null
                ? playlists.find((p) => p.id === selectedPlaylistId)?.title || 'Playlist'
                : 'Catalog Tracks'}
            </h2>
            {selectedPlaylistId !== null && (
              <button
                type="button"
                onClick={onClearPlaylistFilter}
                className="text-xs font-medium text-[#939BA6] hover:text-[#F1F3F5] underline underline-offset-4"
              >
                Show all
              </button>
            )}
            {playlistFeedback && (
              <span className="text-xs text-[#939BA6]">{playlistFeedback}</span>
            )}
          </div>
          <span className="text-xs font-mono-tabular text-[#939BA6]">
            {filteredTracks.length} Tracks
          </span>
        </div>

        {catalogLoading ? (
          <div className="mt-4 space-y-2">
            {[1, 2, 3, 4].map((n) => (
              <div
                key={n}
                className="h-12 rounded-lg bg-white/[0.03] animate-pulse"
              />
            ))}
          </div>
        ) : catalogError ? (
          <div className="mt-4 rounded-lg border border-red-500/30 p-4 text-sm text-red-300">
            {catalogError}
          </div>
        ) : filteredTracks.length === 0 ? (
          <div className="mt-4 rounded-lg border border-white/[0.07] p-8 text-center">
            <p className="text-sm text-[#939BA6]">No matching recordings found.</p>
            <button
              type="button"
              onClick={() => {
                onSearchChange('');
                onClearPlaylistFilter();
              }}
              className="mt-3 rounded-lg border border-white/12 px-4 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.04]"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div className="mt-2 divide-y divide-white/[0.05] border-b border-white/[0.05]">
            {filteredTracks.map((track, idx) => {
              const isActive = currentTrackId === track.id;
              const isOffline = offlineTrackIds.includes(track.id);
              return (
                <div
                  key={track.id}
                  className={`flex items-center justify-between gap-3 px-2 transition-colors hover:bg-white/[0.03] ${
                    compactDensity ? 'py-2' : 'py-3'
                  }`}
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <button
                      type="button"
                      onClick={() =>
                        isActive ? onTogglePlay() : onPlayTrack(track.id)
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
                      alt={track.album.title}
                      referrerPolicy="no-referrer"
                      className="h-10 w-10 shrink-0 rounded-md object-cover"
                    />

                    <div className="min-w-0">
                      <p
                        className="truncate text-sm font-medium"
                        style={isActive ? { color: 'var(--gors-accent)' } : { color: '#F1F3F5' }}
                      >
                        {track.title}
                      </p>
                      <div className="flex items-center gap-1.5 text-xs text-[#939BA6] truncate">
                        <button
                          type="button"
                          onClick={() => dispatch(openArtistView(track.artist.slug))}
                          className="hover:text-[#F1F3F5] truncate"
                        >
                          {track.artist.name}
                        </button>
                        <span aria-hidden="true">·</span>
                        <button
                          type="button"
                          onClick={() => dispatch(openAlbumView(track.album.slug))}
                          className="hover:text-[#F1F3F5] truncate"
                        >
                          {track.album.title}
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-4 shrink-0">
                    <span className="hidden md:inline text-xs font-mono-tabular text-[#939BA6]">
                      {track.isrc}
                    </span>
                    <span className="hidden lg:inline text-xs font-mono-tabular text-[#939BA6]">
                      {track.lufsIntegrated.toFixed(1)} LUFS
                    </span>
                    <span className="text-xs font-mono-tabular text-[#939BA6] w-10 text-right">
                      {formatTimecode(track.durationSec)}
                    </span>

                    <div className="flex items-center gap-1">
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

                      <button
                        type="button"
                        onClick={() => void handleAddToActivePlaylist(track.id)}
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
