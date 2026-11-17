import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  real,
  serial,
  text,
  timestamp,
} from 'drizzle-orm/pg-core';

export interface SourceProviderRef {
  provider: 'spotify' | 'ytmusic' | 'tidal' | 'qobuz' | 'deezer' | 'jiosaavn' | 'gors_vault';
  externalId: string;
  available: boolean;
  regionBlocked?: boolean;
  bitrateKbps: number;
  format: 'FLAC' | 'HLS_AAC' | 'OPUS' | 'WAV';
}

export interface AudioSynthesisParams {
  baseFreqHz: number;
  chordProgression: number[];
  tempoBpm: number;
  waveform: 'sine' | 'triangle' | 'warm_pad' | 'electric_keys' | 'acoustic_pluck';
  harmonicProfile: number[];
}

export interface LyricLineRecord {
  timeSec: number;
  text: string;
  translations?: Record<string, string>;
}

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default('Listener'),
  preferencesJson: jsonb('preferences_json').$type<Record<string, unknown>>().notNull().default({}),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const artists = pgTable('artists', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  name: text('name').notNull(),
  bio: text('bio').notNull(),
  country: text('country').notNull(),
  imageUrl: text('image_url').notNull(),
  genresJson: jsonb('genres_json').$type<string[]>().notNull().default([]),
  monthlyListeners: integer('monthly_listeners').notNull().default(0),
});

export const albums = pgTable('albums', {
  id: serial('id').primaryKey(),
  slug: text('slug').notNull().unique(),
  title: text('title').notNull(),
  artistId: integer('artist_id')
    .references(() => artists.id, { onDelete: 'cascade' })
    .notNull(),
  releaseYear: integer('release_year').notNull(),
  coverUrl: text('cover_url').notNull(),
  dominantColor: text('dominant_color').notNull(),
  secondaryColor: text('secondary_color').notNull(),
  genre: text('genre').notNull(),
  label: text('label').notNull(),
  upc: text('upc').notNull(),
});

export const tracks = pgTable(
  'tracks',
  {
    id: serial('id').primaryKey(),
    isrc: text('isrc').notNull().unique(),
    albumId: integer('album_id')
      .references(() => albums.id, { onDelete: 'cascade' })
      .notNull(),
    artistId: integer('artist_id')
      .references(() => artists.id, { onDelete: 'cascade' })
      .notNull(),
    trackNumber: integer('track_number').notNull(),
    title: text('title').notNull(),
    durationSec: integer('duration_sec').notNull(),
    lufsIntegrated: real('lufs_integrated').notNull().default(-14.0),
    truePeakDb: real('true_peak_db').notNull().default(-1.0),
    bpm: integer('bpm').notNull().default(100),
    musicalKey: text('musical_key').notNull().default('C minor'),
    sampleRateHz: integer('sample_rate_hz').notNull().default(48000),
    bitDepth: integer('bit_depth').notNull().default(24),
    sourceProvidersJson: jsonb('source_providers_json').$type<SourceProviderRef[]>().notNull().default([]),
    audioParamsJson: jsonb('audio_params_json').$type<AudioSynthesisParams>().notNull(),
    explicit: boolean('explicit').notNull().default(false),
    searchText: text('search_text').notNull(),
  },
  (table) => [
    index('tracks_album_idx').on(table.albumId),
    index('tracks_artist_idx').on(table.artistId),
  ]
);

export const lyrics = pgTable('lyrics', {
  id: serial('id').primaryKey(),
  trackId: integer('track_id')
    .references(() => tracks.id, { onDelete: 'cascade' })
    .notNull()
    .unique(),
  language: text('language').notNull().default('en'),
  synced: boolean('synced').notNull().default(true),
  linesJson: jsonb('lines_json').$type<LyricLineRecord[]>().notNull().default([]),
});

export const playlists = pgTable(
  'playlists',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    sourceService: text('source_service').notNull().default('gors'),
    externalId: text('external_id'),
    coverUrl: text('cover_url').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('playlists_user_idx').on(table.userUid)]
);

export const playlistTracks = pgTable(
  'playlist_tracks',
  {
    id: serial('id').primaryKey(),
    playlistId: integer('playlist_id')
      .references(() => playlists.id, { onDelete: 'cascade' })
      .notNull(),
    trackId: integer('track_id')
      .references(() => tracks.id, { onDelete: 'cascade' })
      .notNull(),
    position: integer('position').notNull().default(0),
    addedAt: timestamp('added_at').defaultNow().notNull(),
  },
  (table) => [index('playlist_tracks_playlist_idx').on(table.playlistId)]
);

export const playHistory = pgTable(
  'play_history',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').notNull(),
    trackId: integer('track_id')
      .references(() => tracks.id, { onDelete: 'cascade' })
      .notNull(),
    playedAt: timestamp('played_at').defaultNow().notNull(),
    durationListenedSec: integer('duration_listened_sec').notNull().default(0),
    sourceProvider: text('source_provider').notNull().default('gors_vault'),
    scrobbleStatus: text('scrobble_status').notNull().default('pending'),
    lufsApplied: real('lufs_applied').notNull().default(-14.0),
  },
  (table) => [
    index('play_history_user_idx').on(table.userUid),
    index('play_history_played_at_idx').on(table.playedAt),
  ]
);

export const syncJobs = pgTable(
  'sync_jobs',
  {
    id: serial('id').primaryKey(),
    userUid: text('user_uid').notNull(),
    jobType: text('job_type').notNull(),
    targetService: text('target_service').notNull(),
    payloadJson: jsonb('payload_json').$type<Record<string, unknown>>().notNull().default({}),
    status: text('status').notNull().default('queued'),
    resultJson: jsonb('result_json').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('sync_jobs_user_idx').on(table.userUid)]
);

export const uploadedTracks = pgTable('uploaded_tracks', {
  id: serial('id').primaryKey(),
  userUid: text('user_uid').notNull(),
  title: text('title').notNull(),
  artistName: text('artist_name').notNull(),
  albumTitle: text('album_title').notNull().default('Local Uploads'),
  isrc: text('isrc').notNull(),
  mimeType: text('mime_type').notNull(),
  fileSizeBytes: integer('file_size_bytes').notNull(),
  durationSec: integer('duration_sec').notNull().default(180),
  fileHash: text('file_hash').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const artistsRelations = relations(artists, ({ many }) => ({
  albums: many(albums),
  tracks: many(tracks),
}));

export const albumsRelations = relations(albums, ({ one, many }) => ({
  artist: one(artists, {
    fields: [albums.artistId],
    references: [artists.id],
  }),
  tracks: many(tracks),
}));

export const tracksRelations = relations(tracks, ({ one }) => ({
  album: one(albums, {
    fields: [tracks.albumId],
    references: [albums.id],
  }),
  artist: one(artists, {
    fields: [tracks.artistId],
    references: [artists.id],
  }),
  lyrics: one(lyrics, {
    fields: [tracks.id],
    references: [lyrics.trackId],
  }),
}));

export const playlistsRelations = relations(playlists, ({ many }) => ({
  items: many(playlistTracks),
}));

export const playlistTracksRelations = relations(playlistTracks, ({ one }) => ({
  playlist: one(playlists, {
    fields: [playlistTracks.playlistId],
    references: [playlists.id],
  }),
  track: one(tracks, {
    fields: [playlistTracks.trackId],
    references: [tracks.id],
  }),
}));
