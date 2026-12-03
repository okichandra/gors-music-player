import type { AudioSynthesisParams, LyricLineRecord, SourceProviderRef } from '../db/schema';

export interface SeedArtist {
  slug: string;
  name: string;
  bio: string;
  country: string;
  imageUrl: string;
  genres: string[];
  monthlyListeners: number;
}

export interface SeedAlbum {
  slug: string;
  title: string;
  artistSlug: string;
  releaseYear: number;
  coverUrl: string;
  dominantColor: string;
  secondaryColor: string;
  genre: string;
  label: string;
  upc: string;
}

export interface SeedTrack {
  isrc: string;
  albumSlug: string;
  artistSlug: string;
  trackNumber: number;
  title: string;
  durationSec: number;
  lufsIntegrated: number;
  truePeakDb: number;
  bpm: number;
  musicalKey: string;
  sampleRateHz: number;
  bitDepth: number;
  explicit: boolean;
  sourceProviders: SourceProviderRef[];
  audioParams: AudioSynthesisParams;
  lyrics: LyricLineRecord[];
}

export const DEFAULT_ALBUM_ART =
  '/src/assets/images/album_nocturne_amber_1794838682251.jpg';

// Plain local catalog has been removed: tracks come from YouTube Data API and user uploads.
export const SEED_ARTISTS: SeedArtist[] = [];
export const SEED_ALBUMS: SeedAlbum[] = [];
export const SEED_TRACKS: SeedTrack[] = [];
