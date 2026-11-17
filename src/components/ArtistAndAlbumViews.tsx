import React from 'react';
import { ArrowLeft, Check, Download, Play } from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import {
  navigateView,
  openAlbumView,
  openArtistView,
  setQueue,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

interface ArtistAndAlbumProps {
  onPlayTrack: (trackId: number) => void;
  onToggleOffline: (trackId: number) => void;
}

export const ArtistView: React.FC<ArtistAndAlbumProps> = ({
  onPlayTrack,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const { catalog, selectedArtistSlug, currentTrackId, offlineTrackIds } = useAppSelector(
    (s) => s.player
  );

  const artistTracks = catalog.filter((t) => t.artist.slug === selectedArtistSlug);
  const artist = artistTracks[0]?.artist;

  if (!artist) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          className="inline-flex items-center gap-2 text-xs text-[#939BA6] hover:text-[#F1F3F5]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Discover
        </button>
        <p className="mt-6 text-sm text-[#939BA6]">Artist not found.</p>
      </div>
    );
  }

  const albums = Array.from(
    new Map(artistTracks.map((t) => [t.album.slug, t.album])).values()
  );

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-10">
      <button
        type="button"
        onClick={() => dispatch(navigateView('discover'))}
        className="inline-flex items-center gap-2 text-xs font-medium text-[#939BA6] hover:text-[#F1F3F5]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to Discover
      </button>

      <section className="flex flex-col sm:flex-row gap-6 items-start border-b border-white/10 pb-8">
        <img
          src={artist.imageUrl}
          alt={artist.name}
          referrerPolicy="no-referrer"
          className="h-36 w-36 rounded-xl object-cover border border-white/10 shrink-0"
        />
        <div className="space-y-3">
          <p className="text-xs text-[#939BA6]">
            {artist.country} · {artist.genres.join(' / ')} ·{' '}
            <span className="font-mono-tabular">
              {artist.monthlyListeners.toLocaleString()} listeners
            </span>
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#F1F3F5]">
            {artist.name}
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-[#939BA6]">
            {artist.bio}
          </p>
          <button
            type="button"
            onClick={() => {
              dispatch(setQueue(artistTracks.map((t) => t.id)));
              onPlayTrack(artistTracks[0].id);
            }}
            className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-[#0B0D10]"
            style={{ backgroundColor: 'var(--gors-accent)' }}
          >
            <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
            Play Discography
          </button>
        </div>
      </section>

      <section className="space-y-4">
        <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Releases</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
          {albums.map((al) => (
            <button
              key={al.slug}
              type="button"
              onClick={() => dispatch(openAlbumView(al.slug))}
              className="text-left rounded-xl border border-white/8 bg-[#14181F] p-3 hover:bg-[#1B2029]"
            >
              <img
                src={al.coverUrl}
                alt={al.title}
                referrerPolicy="no-referrer"
                className="aspect-square w-full rounded-lg object-cover"
              />
              <p className="mt-2.5 truncate text-sm font-semibold text-[#F1F3F5]">{al.title}</p>
              <p className="text-xs font-mono-tabular text-[#939BA6]">
                {al.releaseYear} · {al.genre}
              </p>
            </button>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">Recordings</h2>
        <div className="divide-y divide-white/6 border-y border-white/8">
          {artistTracks.map((track) => {
            const isOffline = offlineTrackIds.includes(track.id);
            return (
              <div
                key={track.id}
                className="flex items-center justify-between gap-4 py-3 px-2 hover:bg-[#14181F]"
              >
                <div className="flex items-center gap-3 min-w-0">
                  <button
                    type="button"
                    onClick={() => onPlayTrack(track.id)}
                    aria-label={`Play ${track.title}`}
                    className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/12 text-[#F1F3F5]"
                    style={
                      currentTrackId === track.id
                        ? { borderColor: 'var(--gors-accent)', color: 'var(--gors-accent)' }
                        : undefined
                    }
                  >
                    <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                  </button>
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-[#F1F3F5]">{track.title}</p>
                    <p className="truncate text-xs text-[#939BA6]">
                      {track.album.title} · <span className="font-mono-tabular">{track.isrc}</span>
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-4 shrink-0">
                  <span className="text-xs font-mono-tabular text-[#939BA6]">
                    {formatTimecode(track.durationSec)}
                  </span>
                  <button
                    type="button"
                    onClick={() => onToggleOffline(track.id)}
                    aria-label={`Toggle offline for ${track.title}`}
                    className="text-[#939BA6] hover:text-[#F1F3F5]"
                  >
                    {isOffline ? (
                      <Check className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <Download className="h-4 w-4" aria-hidden="true" />
                    )}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
};

export const AlbumView: React.FC<ArtistAndAlbumProps> = ({
  onPlayTrack,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const { catalog, selectedAlbumSlug, currentTrackId, offlineTrackIds } = useAppSelector(
    (s) => s.player
  );

  const albumTracks = catalog.filter((t) => t.album.slug === selectedAlbumSlug);
  const first = albumTracks[0];

  if (!first) {
    return (
      <div className="mx-auto max-w-4xl px-4 py-12">
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          className="inline-flex items-center gap-2 text-xs text-[#939BA6] hover:text-[#F1F3F5]"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          Back to Discover
        </button>
        <p className="mt-6 text-sm text-[#939BA6]">Album not found.</p>
      </div>
    );
  }

  const { album, artist } = first;

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6 space-y-8">
      <button
        type="button"
        onClick={() => dispatch(navigateView('discover'))}
        className="inline-flex items-center gap-2 text-xs font-medium text-[#939BA6] hover:text-[#F1F3F5]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to Discover
      </button>

      <section className="flex flex-col sm:flex-row gap-6 items-start border-b border-white/10 pb-8">
        <img
          src={album.coverUrl}
          alt={album.title}
          referrerPolicy="no-referrer"
          className="h-44 w-44 rounded-xl object-cover border border-white/10 shrink-0"
        />
        <div className="space-y-3">
          <p className="text-xs text-[#939BA6]">
            {album.genre} · {album.label} · <span className="font-mono-tabular">{album.releaseYear}</span> · UPC{' '}
            <span className="font-mono-tabular">{album.upc}</span>
          </p>
          <h1 className="font-display text-3xl font-semibold text-[#F1F3F5]">
            {album.title}
          </h1>
          <button
            type="button"
            onClick={() => dispatch(openArtistView(artist.slug))}
            className="text-sm font-medium text-[#939BA6] hover:text-[#F1F3F5] underline underline-offset-4"
          >
            {artist.name}
          </button>
          <div className="pt-2">
            <button
              type="button"
              onClick={() => {
                dispatch(setQueue(albumTracks.map((t) => t.id)));
                onPlayTrack(albumTracks[0].id);
              }}
              className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-semibold text-[#0B0D10]"
              style={{ backgroundColor: 'var(--gors-accent)' }}
            >
              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
              Play Album
            </button>
          </div>
        </div>
      </section>

      <section className="divide-y divide-white/6 border-b border-white/8">
        {albumTracks.map((track) => {
          const isOffline = offlineTrackIds.includes(track.id);
          return (
            <div
              key={track.id}
              className="flex items-center justify-between gap-4 py-3 px-2 hover:bg-[#14181F]"
            >
              <div className="flex items-center gap-4 min-w-0">
                <span className="w-5 text-right text-xs font-mono-tabular text-[#939BA6]">
                  {track.trackNumber}
                </span>
                <button
                  type="button"
                  onClick={() => onPlayTrack(track.id)}
                  aria-label={`Play ${track.title}`}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-md border border-white/12 text-[#F1F3F5]"
                  style={
                    currentTrackId === track.id
                      ? { borderColor: 'var(--gors-accent)', color: 'var(--gors-accent)' }
                      : undefined
                  }
                >
                  <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                </button>
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium text-[#F1F3F5]">{track.title}</p>
                  <p className="text-xs font-mono-tabular text-[#939BA6]">
                    {track.isrc} · {track.bitDepth}-bit/{(track.sampleRateHz / 1000).toFixed(0)}kHz ·{' '}
                    {track.lufsIntegrated.toFixed(1)} LUFS
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-4 shrink-0">
                <span className="text-xs font-mono-tabular text-[#939BA6]">
                  {formatTimecode(track.durationSec)}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleOffline(track.id)}
                  aria-label={`Download ${track.title}`}
                  className="text-[#939BA6] hover:text-[#F1F3F5]"
                >
                  {isOffline ? (
                    <Check className="h-4 w-4" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                </button>
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
};
