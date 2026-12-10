import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import type {
  AudioSynthesisParams,
  LyricLineRecord,
  SourceProviderRef,
} from './schema.ts';
import type { CatalogTrackDTO } from './repository.ts';
import {
  generateSessionToken,
  hashPassword,
  hashSessionToken,
  isValidEmail,
  normalizeEmail,
  verifyPassword,
} from '../server/localAuth.ts';

declare global {
  var _gorsSqliteDb: DatabaseSync | undefined;
  var _gorsSqlitePath: string | undefined;
}

export interface LocalUserDTO {
  uid: string;
  email: string;
  displayName: string;
  createdAt: string;
}

export function getLocalDatabasePath(): string {
  const configured = process.env.LOCAL_DB_PATH?.trim() || './data/gors-local.db';
  return path.resolve(process.cwd(), configured);
}

function initSchema(db: DatabaseSync) {
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS local_users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      uid TEXT NOT NULL UNIQUE,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL DEFAULT 'Listener',
      password_hash TEXT NOT NULL DEFAULT '',
      preferences_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS local_sessions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      token_hash TEXT NOT NULL UNIQUE,
      user_uid TEXT NOT NULL,
      expires_at INTEGER NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      FOREIGN KEY (user_uid) REFERENCES local_users(uid) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS artists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      bio TEXT NOT NULL,
      country TEXT NOT NULL,
      image_url TEXT NOT NULL,
      genres_json TEXT NOT NULL DEFAULT '[]',
      monthly_listeners INTEGER NOT NULL DEFAULT 0
    );

    CREATE TABLE IF NOT EXISTS albums (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      slug TEXT NOT NULL UNIQUE,
      title TEXT NOT NULL,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      release_year INTEGER NOT NULL,
      cover_url TEXT NOT NULL,
      dominant_color TEXT NOT NULL,
      secondary_color TEXT NOT NULL,
      genre TEXT NOT NULL,
      label TEXT NOT NULL,
      upc TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      isrc TEXT NOT NULL UNIQUE,
      album_id INTEGER NOT NULL REFERENCES albums(id) ON DELETE CASCADE,
      artist_id INTEGER NOT NULL REFERENCES artists(id) ON DELETE CASCADE,
      track_number INTEGER NOT NULL,
      title TEXT NOT NULL,
      duration_sec INTEGER NOT NULL,
      lufs_integrated REAL NOT NULL DEFAULT -14.0,
      true_peak_db REAL NOT NULL DEFAULT -1.0,
      bpm INTEGER NOT NULL DEFAULT 100,
      musical_key TEXT NOT NULL DEFAULT 'C minor',
      sample_rate_hz INTEGER NOT NULL DEFAULT 48000,
      bit_depth INTEGER NOT NULL DEFAULT 24,
      source_providers_json TEXT NOT NULL DEFAULT '[]',
      audio_params_json TEXT NOT NULL,
      explicit INTEGER NOT NULL DEFAULT 0,
      search_text TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS lyrics (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      track_id INTEGER NOT NULL UNIQUE REFERENCES tracks(id) ON DELETE CASCADE,
      language TEXT NOT NULL DEFAULT 'en',
      synced INTEGER NOT NULL DEFAULT 1,
      lines_json TEXT NOT NULL DEFAULT '[]'
    );

    CREATE TABLE IF NOT EXISTS playlists (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      source_service TEXT NOT NULL DEFAULT 'gors',
      external_id TEXT,
      cover_url TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS playlist_tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      playlist_id INTEGER NOT NULL REFERENCES playlists(id) ON DELETE CASCADE,
      track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
      position INTEGER NOT NULL DEFAULT 0,
      added_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS play_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
      played_at TEXT NOT NULL DEFAULT (datetime('now')),
      duration_listened_sec INTEGER NOT NULL DEFAULT 0,
      source_provider TEXT NOT NULL DEFAULT 'youtube_data_api',
      scrobble_status TEXT NOT NULL DEFAULT 'logged',
      lufs_applied REAL NOT NULL DEFAULT -14.0
    );

    CREATE TABLE IF NOT EXISTS sync_jobs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      job_type TEXT NOT NULL,
      target_service TEXT NOT NULL,
      payload_json TEXT NOT NULL DEFAULT '{}',
      status TEXT NOT NULL DEFAULT 'queued',
      result_json TEXT NOT NULL DEFAULT '{}',
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      updated_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS uploaded_tracks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      title TEXT NOT NULL,
      artist_name TEXT NOT NULL,
      album_title TEXT NOT NULL DEFAULT 'Personal Vault',
      isrc TEXT NOT NULL,
      mime_type TEXT NOT NULL,
      file_size_bytes INTEGER NOT NULL,
      duration_sec INTEGER NOT NULL DEFAULT 180,
      file_hash TEXT NOT NULL,
      created_at TEXT NOT NULL DEFAULT (datetime('now'))
    );

    CREATE TABLE IF NOT EXISTS liked_songs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_uid TEXT NOT NULL,
      track_id INTEGER NOT NULL REFERENCES tracks(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT (datetime('now')),
      UNIQUE(user_uid, track_id)
    );

    CREATE INDEX IF NOT EXISTS idx_local_sessions_uid ON local_sessions(user_uid);
    CREATE INDEX IF NOT EXISTS idx_playlists_uid ON playlists(user_uid);
    CREATE INDEX IF NOT EXISTS idx_play_history_uid ON play_history(user_uid);
    CREATE INDEX IF NOT EXISTS idx_liked_songs_uid ON liked_songs(user_uid);
  `);

  // Purge any legacy plain dummy catalog tracks or starter playlist
  db.exec(`
    DELETE FROM playlist_tracks WHERE track_id IN (
      SELECT id FROM tracks WHERE isrc LIKE 'USGRS%' OR isrc LIKE 'SEGRS%' OR isrc LIKE 'JPGRS%' OR isrc LIKE 'NOGRS%' OR isrc LIKE 'DEGRS%'
    );
    DELETE FROM play_history WHERE track_id IN (
      SELECT id FROM tracks WHERE isrc LIKE 'USGRS%' OR isrc LIKE 'SEGRS%' OR isrc LIKE 'JPGRS%' OR isrc LIKE 'NOGRS%' OR isrc LIKE 'DEGRS%'
    );
    DELETE FROM lyrics WHERE track_id IN (
      SELECT id FROM tracks WHERE isrc LIKE 'USGRS%' OR isrc LIKE 'SEGRS%' OR isrc LIKE 'JPGRS%' OR isrc LIKE 'NOGRS%' OR isrc LIKE 'DEGRS%'
    );
    DELETE FROM tracks WHERE isrc LIKE 'USGRS%' OR isrc LIKE 'SEGRS%' OR isrc LIKE 'JPGRS%' OR isrc LIKE 'NOGRS%' OR isrc LIKE 'DEGRS%';
    DELETE FROM albums WHERE slug IN ('nocturne-in-amber', 'cobalt-horizon', 'basalt-and-moss', 'velvet-interlude', 'anodized-studies');
    DELETE FROM artists WHERE slug IN ('kaelen-voss', 'soren-lindqvist', 'aki-takahashi', 'maren-solberg', 'clara-vance');
    DELETE FROM playlists WHERE title = 'Late Night Reference' AND source_service = 'gors';
  `);
}

function seedLocalCatalog(_db: DatabaseSync) {
  // Plain dummy catalog removed: tracks are sourced dynamically from YouTube Data API and user uploads.
}

export function getSqliteDb(): DatabaseSync {
  const dbPath = getLocalDatabasePath();
  if (!global._gorsSqliteDb || global._gorsSqlitePath !== dbPath) {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
    const db = new DatabaseSync(dbPath);
    initSchema(db);
    seedLocalCatalog(db);
    global._gorsSqliteDb = db;
    global._gorsSqlitePath = dbPath;
  }
  return global._gorsSqliteDb;
}

export function sqliteEnsureSeeded(): void {
  getSqliteDb();
}

function mapSqliteTrackRow(r: Record<string, unknown>): CatalogTrackDTO {
  const providers = JSON.parse(String(r.t_source_providers_json)) as SourceProviderRef[];
  const isrcStr = String(r.t_isrc);
  const ytRef = providers.find((p) => p.provider === 'ytmusic' && p.externalId);
  const ytVideoId = ytRef?.externalId || (isrcStr.startsWith('YT:') ? isrcStr.slice(3) : undefined);

  return {
    id: Number(r.t_id),
    isrc: isrcStr,
    trackNumber: Number(r.t_track_number),
    title: String(r.t_title),
    durationSec: Number(r.t_duration_sec),
    lufsIntegrated: Number(r.t_lufs_integrated),
    truePeakDb: Number(r.t_true_peak_db),
    bpm: Number(r.t_bpm),
    musicalKey: String(r.t_musical_key),
    sampleRateHz: Number(r.t_sample_rate_hz),
    bitDepth: Number(r.t_bit_depth),
    explicit: Boolean(r.t_explicit),
    sourceProviders: providers,
    audioParams: JSON.parse(String(r.t_audio_params_json)) as AudioSynthesisParams,
    youtubeVideoId: ytVideoId,
    youtubeChannelTitle: ytVideoId ? String(r.al_title) : undefined,
    album: {
      id: Number(r.al_id),
      slug: String(r.al_slug),
      title: String(r.al_title),
      releaseYear: Number(r.al_release_year),
      coverUrl: String(r.al_cover_url),
      dominantColor: String(r.al_dominant_color),
      secondaryColor: String(r.al_secondary_color),
      genre: String(r.al_genre),
      label: String(r.al_label),
      upc: String(r.al_upc),
    },
    artist: {
      id: Number(r.ar_id),
      slug: String(r.ar_slug),
      name: String(r.ar_name),
      bio: String(r.ar_bio),
      country: String(r.ar_country),
      imageUrl: String(r.ar_image_url),
      genres: JSON.parse(String(r.ar_genres_json)) as string[],
      monthlyListeners: Number(r.ar_monthly_listeners),
    },
  };
}

const TRACK_SELECT_SQL = `
  SELECT
    t.id AS t_id, t.isrc AS t_isrc, t.track_number AS t_track_number, t.title AS t_title,
    t.duration_sec AS t_duration_sec, t.lufs_integrated AS t_lufs_integrated,
    t.true_peak_db AS t_true_peak_db, t.bpm AS t_bpm, t.musical_key AS t_musical_key,
    t.sample_rate_hz AS t_sample_rate_hz, t.bit_depth AS t_bit_depth,
    t.explicit AS t_explicit, t.source_providers_json AS t_source_providers_json,
    t.audio_params_json AS t_audio_params_json,
    al.id AS al_id, al.slug AS al_slug, al.title AS al_title, al.release_year AS al_release_year,
    al.cover_url AS al_cover_url, al.dominant_color AS al_dominant_color,
    al.secondary_color AS al_secondary_color, al.genre AS al_genre, al.label AS al_label, al.upc AS al_upc,
    ar.id AS ar_id, ar.slug AS ar_slug, ar.name AS ar_name, ar.bio AS ar_bio,
    ar.country AS ar_country, ar.image_url AS ar_image_url,
    ar.genres_json AS ar_genres_json, ar.monthly_listeners AS ar_monthly_listeners
  FROM tracks t
  INNER JOIN albums al ON t.album_id = al.id
  INNER JOIN artists ar ON t.artist_id = ar.id
`;

export function sqliteGetCatalogTracks(query?: string): CatalogTrackDTO[] {
  const db = getSqliteDb();
  const rows = db
    .prepare(`${TRACK_SELECT_SQL} ORDER BY al.id ASC, t.track_number ASC`)
    .all() as Array<Record<string, unknown>>;

  const mapped: CatalogTrackDTO[] = rows.map(mapSqliteTrackRow);

  if (!query || !query.trim()) return mapped;
  const q = query.trim().toLowerCase();
  return mapped.filter(
    (item) =>
      item.title.toLowerCase().includes(q) ||
      item.artist.name.toLowerCase().includes(q) ||
      item.album.title.toLowerCase().includes(q) ||
      item.isrc.toLowerCase().includes(q) ||
      item.album.genre.toLowerCase().includes(q)
  );
}

export function sqliteGetTrackById(trackId: number): CatalogTrackDTO | null {
  return sqliteGetCatalogTracks().find((t) => t.id === trackId) ?? null;
}

export function sqliteGetLyricsForTrack(trackId: number): {
  trackId: number;
  language: string;
  synced: boolean;
  lines: LyricLineRecord[];
} | null {
  const db = getSqliteDb();
  const row = db
    .prepare('SELECT track_id, language, synced, lines_json FROM lyrics WHERE track_id = ? LIMIT 1')
    .get(trackId) as { track_id: number; language: string; synced: number; lines_json: string } | undefined;
  if (!row) return null;
  return {
    trackId: Number(row.track_id),
    language: row.language,
    synced: Boolean(row.synced),
    lines: JSON.parse(row.lines_json) as LyricLineRecord[],
  };
}

export function sqliteSaveLyricTranslations(
  trackId: number,
  targetLang: string,
  translatedTexts: string[]
): LyricLineRecord[] {
  const db = getSqliteDb();
  const existing = sqliteGetLyricsForTrack(trackId);
  if (!existing) return [];
  const updatedLines = existing.lines.map((line, index) => ({
    ...line,
    translations: {
      ...(line.translations ?? {}),
      [targetLang]: translatedTexts[index] ?? line.text,
    },
  }));
  db.prepare('UPDATE lyrics SET lines_json = ? WHERE track_id = ?').run(
    JSON.stringify(updatedLines),
    trackId
  );
  return updatedLines;
}

export function sqliteUpsertUserRecord(
  uid: string,
  email: string,
  displayName?: string
) {
  const db = getSqliteDb();
  const cleanEmail = normalizeEmail(email);
  const name = displayName?.trim() || cleanEmail.split('@')[0] || 'Listener';
  db.prepare(`
    INSERT INTO local_users (uid, email, display_name)
    VALUES (?, ?, ?)
    ON CONFLICT(uid) DO UPDATE SET
      email = excluded.email,
      display_name = COALESCE(NULLIF(excluded.display_name, ''), local_users.display_name),
      updated_at = datetime('now')
  `).run(uid, cleanEmail, name);

  return db
    .prepare('SELECT id, uid, email, display_name AS displayName, created_at AS createdAt FROM local_users WHERE uid = ?')
    .get(uid);
}

export function sqliteRegisterLocalUser(params: {
  email: string;
  password: string;
  displayName?: string;
}): { user: LocalUserDTO; token: string; expiresAtMs: number } {
  const db = getSqliteDb();
  const email = normalizeEmail(params.email);
  if (!isValidEmail(email)) {
    throw new Error('Please enter a valid email address.');
  }
  if (!params.password || params.password.length < 6) {
    throw new Error('Password must be at least 6 characters.');
  }

  const existing = db
    .prepare('SELECT id FROM local_users WHERE email = ? LIMIT 1')
    .get(email);
  if (existing) {
    throw new Error('An account with this email already exists.');
  }

  const uid = `usr_${crypto.randomUUID()}`;
  const displayName =
    params.displayName?.trim() || email.split('@')[0] || 'Listener';
  const passwordHash = hashPassword(params.password);

  db.prepare(`
    INSERT INTO local_users (uid, email, display_name, password_hash)
    VALUES (?, ?, ?, ?)
  `).run(uid, email, displayName, passwordHash);

  const user = db
    .prepare('SELECT uid, email, display_name AS displayName, created_at AS createdAt FROM local_users WHERE uid = ?')
    .get(uid) as unknown as LocalUserDTO;

  const session = sqliteCreateSession(uid);
  return { user, token: session.token, expiresAtMs: session.expiresAtMs };
}

export function sqliteAuthenticateLocalUser(params: {
  email: string;
  password: string;
}): { user: LocalUserDTO; token: string; expiresAtMs: number } {
  const db = getSqliteDb();
  const email = normalizeEmail(params.email);
  if (!email || !params.password) {
    throw new Error('Email and password are required.');
  }

  const row = db
    .prepare(
      'SELECT uid, email, display_name AS displayName, password_hash AS passwordHash, created_at AS createdAt FROM local_users WHERE email = ? LIMIT 1'
    )
    .get(email) as
    | {
        uid: string;
        email: string;
        displayName: string;
        passwordHash: string;
        createdAt: string;
      }
    | undefined;

  if (!row || !row.passwordHash || !verifyPassword(params.password, row.passwordHash)) {
    throw new Error('Invalid email or password.');
  }

  const session = sqliteCreateSession(row.uid);
  return {
    user: {
      uid: row.uid,
      email: row.email,
      displayName: row.displayName,
      createdAt: row.createdAt,
    },
    token: session.token,
    expiresAtMs: session.expiresAtMs,
  };
}

export function sqliteCreateSession(userUid: string): {
  token: string;
  expiresAtMs: number;
} {
  const db = getSqliteDb();
  const ttlHours = Math.max(1, Number(process.env.SESSION_TTL_HOURS || 168));
  const expiresAtMs = Date.now() + ttlHours * 60 * 60 * 1000;
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);

  db.prepare('DELETE FROM local_sessions WHERE expires_at <= ?').run(Date.now());
  db.prepare(
    'INSERT INTO local_sessions (token_hash, user_uid, expires_at) VALUES (?, ?, ?)'
  ).run(tokenHash, userUid, expiresAtMs);

  return { token, expiresAtMs };
}

export function sqliteGetSessionUser(token: string): LocalUserDTO | null {
  if (!token) return null;
  const db = getSqliteDb();
  const tokenHash = hashSessionToken(token);
  const row = db
    .prepare(`
      SELECT u.uid, u.email, u.display_name AS displayName, u.created_at AS createdAt, s.expires_at AS expiresAt
      FROM local_sessions s
      INNER JOIN local_users u ON s.user_uid = u.uid
      WHERE s.token_hash = ?
      LIMIT 1
    `)
    .get(tokenHash) as
    | (LocalUserDTO & { expiresAt: number })
    | undefined;

  if (!row) return null;
  if (row.expiresAt <= Date.now()) {
    db.prepare('DELETE FROM local_sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }

  return {
    uid: row.uid,
    email: row.email,
    displayName: row.displayName,
    createdAt: row.createdAt,
  };
}

export function sqliteDeleteSession(token: string): void {
  if (!token) return;
  const db = getSqliteDb();
  db.prepare('DELETE FROM local_sessions WHERE token_hash = ?').run(
    hashSessionToken(token)
  );
}

export function sqliteGetUserPreferences(uid: string): Record<string, unknown> {
  const db = getSqliteDb();
  const row = db
    .prepare('SELECT preferences_json FROM local_users WHERE uid = ? LIMIT 1')
    .get(uid) as { preferences_json: string } | undefined;
  if (!row) return {};
  try {
    return JSON.parse(row.preferences_json) as Record<string, unknown>;
  } catch {
    return {};
  }
}

export function sqliteSaveUserPreferences(
  uid: string,
  email: string,
  preferences: Record<string, unknown>
) {
  const db = getSqliteDb();
  const cleanEmail = normalizeEmail(email);
  const json = JSON.stringify(preferences);
  db.prepare(`
    INSERT INTO local_users (uid, email, display_name, password_hash, preferences_json)
    VALUES (?, ?, ?, '', ?)
    ON CONFLICT(uid) DO UPDATE SET
      preferences_json = excluded.preferences_json,
      updated_at = datetime('now')
  `).run(uid, cleanEmail, cleanEmail.split('@')[0] || 'Listener', json);

  return db
    .prepare('SELECT uid, email, display_name AS displayName, preferences_json AS preferencesJson FROM local_users WHERE uid = ?')
    .get(uid);
}

function sanitizePlaylistCover(rawCover: string, tracks: CatalogTrackDTO[]): string {
  const firstTrackCover = tracks[0]?.album.coverUrl?.trim() || '';
  if (firstTrackCover) return firstTrackCover;
  if (!rawCover || rawCover.includes('album_nocturne_amber')) return '';
  return rawCover;
}

export function sqliteGetUserPlaylists(uid: string) {
  const db = getSqliteDb();
  const userPlaylists = db
    .prepare(`
      SELECT id, user_uid AS userUid, title, description, source_service AS sourceService,
             external_id AS externalId, cover_url AS coverUrl, created_at AS createdAt, updated_at AS updatedAt
      FROM playlists
      WHERE user_uid = ?
      ORDER BY id DESC
    `)
    .all(uid) as Array<{
      id: number;
      userUid: string;
      title: string;
      description: string;
      sourceService: string;
      externalId: string | null;
      coverUrl: string;
      createdAt: string;
      updatedAt: string;
    }>;

  if (userPlaylists.length === 0) {
    return [];
  }

  const selectHydratedItems = db.prepare(`
    ${TRACK_SELECT_SQL.replace('FROM tracks t', 'FROM playlist_tracks pt INNER JOIN tracks t ON pt.track_id = t.id')}
    WHERE pt.playlist_id = ?
    ORDER BY pt.position ASC, pt.id ASC
  `);

  return userPlaylists.map((pl) => {
    const rows = selectHydratedItems.all(pl.id) as Array<Record<string, unknown>>;
    const tracks = rows.map(mapSqliteTrackRow);
    return {
      ...pl,
      coverUrl: sanitizePlaylistCover(pl.coverUrl, tracks),
      trackIds: tracks.map((t) => t.id),
      tracks,
    };
  });
}

export function sqliteUpsertYouTubeTrack(params: {
  videoId: string;
  title: string;
  artistName: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSec: number;
}): number {
  const db = getSqliteDb();
  const isrc = `YT:${params.videoId}`;
  const existing = db
    .prepare('SELECT id FROM tracks WHERE isrc = ?')
    .get(isrc) as { id: number } | undefined;
  if (existing) return existing.id;

  const artistSlug = `yt-${params.artistName.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48) || 'artist'}`;
  db.prepare(`
    INSERT OR IGNORE INTO artists (slug, name, bio, country, image_url, genres_json, monthly_listeners)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).run(
    artistSlug,
    params.artistName,
    `YouTube Music artist (${params.channelTitle}).`,
    'Global',
    params.thumbnailUrl,
    JSON.stringify(['YouTube Music']),
    0
  );
  const artistRow = db
    .prepare('SELECT id FROM artists WHERE slug = ?')
    .get(artistSlug) as { id: number };

  const albumSlug = `yt-video-${params.videoId}`;
  db.prepare(`
    INSERT OR IGNORE INTO albums (slug, title, artist_id, release_year, cover_url, dominant_color, secondary_color, genre, label, upc)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    albumSlug,
    params.channelTitle || 'YouTube Data API',
    artistRow.id,
    new Date().getFullYear(),
    params.thumbnailUrl,
    '#7C9CF5',
    '#1B2029',
    'YouTube Music',
    'YouTube Data API',
    '000000000000'
  );
  const albumRow = db
    .prepare('SELECT id FROM albums WHERE slug = ?')
    .get(albumSlug) as { id: number };

  const providers: SourceProviderRef[] = [
    {
      provider: 'ytmusic',
      externalId: params.videoId,
      available: true,
      bitrateKbps: 256,
      format: 'OPUS',
    },
  ];
  const audioParams: AudioSynthesisParams = {
    baseFreqHz: 146.83,
    chordProgression: [0, 3, 7, 10],
    tempoBpm: 96,
    waveform: 'electric_keys',
    harmonicProfile: [1, 0.4, 0.2],
  };

  const info = db
    .prepare(`
      INSERT INTO tracks (
        isrc, album_id, artist_id, track_number, title, duration_sec,
        lufs_integrated, true_peak_db, bpm, musical_key, sample_rate_hz,
        bit_depth, source_providers_json, audio_params_json, explicit, search_text
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      isrc,
      albumRow.id,
      artistRow.id,
      1,
      params.title,
      Math.max(1, Math.round(params.durationSec || 180)),
      -14.0,
      -1.0,
      96,
      'C minor',
      48000,
      24,
      JSON.stringify(providers),
      JSON.stringify(audioParams),
      0,
      `${params.title} ${params.artistName} ${params.channelTitle} ${params.videoId}`.toLowerCase()
    );

  return Number(info.lastInsertRowid);
}

function syncPlaylistCoverFromFirstTrack(db: DatabaseSync, playlistId: number) {
  const row = db
    .prepare(`
      SELECT al.cover_url AS coverUrl
      FROM playlist_tracks pt
      INNER JOIN tracks t ON pt.track_id = t.id
      INNER JOIN albums al ON t.album_id = al.id
      WHERE pt.playlist_id = ?
      ORDER BY pt.position ASC, pt.id ASC
      LIMIT 1
    `)
    .get(playlistId) as { coverUrl?: string } | undefined;

  const nextCover = row?.coverUrl?.trim() || '';
  db.prepare(
    "UPDATE playlists SET cover_url = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(nextCover, playlistId);
}

export function sqliteCreatePlaylistRecord(params: {
  uid: string;
  title: string;
  description: string;
  sourceService: string;
  externalId?: string | null;
  coverUrl: string;
  trackIds: number[];
}) {
  const db = getSqliteDb();
  const initialCover =
    params.coverUrl && !params.coverUrl.includes('album_nocturne_amber')
      ? params.coverUrl
      : '';
  const info = db
    .prepare(`
      INSERT INTO playlists (user_uid, title, description, source_service, external_id, cover_url)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.uid,
      params.title,
      params.description,
      params.sourceService,
      params.externalId ?? null,
      initialCover
    );
  const playlistId = Number(info.lastInsertRowid);
  const insertItem = db.prepare(
    'INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?, ?, ?)'
  );
  params.trackIds.forEach((tid, idx) => insertItem.run(playlistId, tid, idx));
  if (params.trackIds.length > 0) {
    syncPlaylistCoverFromFirstTrack(db, playlistId);
  }

  return sqliteGetUserPlaylists(params.uid).find((p) => p.id === playlistId)!;
}

export function sqliteAddTrackToPlaylistRecord(
  playlistId: number,
  trackId: number,
  uid?: string
) {
  const db = getSqliteDb();
  const pl = db
    .prepare('SELECT id, user_uid AS userUid FROM playlists WHERE id = ? LIMIT 1')
    .get(playlistId) as { id: number; userUid: string } | undefined;
  if (!pl) {
    throw new Error('Playlist not found.');
  }
  if (uid && pl.userUid !== uid) {
    throw new Error('You do not have permission to modify this playlist.');
  }

  const existing = db
    .prepare('SELECT track_id AS trackId FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC')
    .all(playlistId) as Array<{ trackId: number }>;
  if (existing.some((e) => Number(e.trackId) === trackId)) return;
  db.prepare(
    'INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?, ?, ?)'
  ).run(playlistId, trackId, existing.length);
  syncPlaylistCoverFromFirstTrack(db, playlistId);
}

export function sqliteUpdatePlaylistRecord(
  uid: string,
  playlistId: number,
  patch: { title?: string; description?: string; trackIds?: number[] }
) {
  const db = getSqliteDb();
  const pl = db
    .prepare('SELECT id, user_uid AS userUid FROM playlists WHERE id = ? LIMIT 1')
    .get(playlistId) as { id: number; userUid: string } | undefined;
  if (!pl) {
    throw new Error('Playlist not found.');
  }
  if (pl.userUid !== uid) {
    throw new Error('You do not have permission to edit this playlist.');
  }

  if (typeof patch.title === 'string' && patch.title.trim()) {
    db.prepare(
      "UPDATE playlists SET title = ?, updated_at = datetime('now') WHERE id = ? AND user_uid = ?"
    ).run(patch.title.trim(), playlistId, uid);
  }
  if (typeof patch.description === 'string') {
    db.prepare(
      "UPDATE playlists SET description = ?, updated_at = datetime('now') WHERE id = ? AND user_uid = ?"
    ).run(patch.description.trim(), playlistId, uid);
  }

  if (Array.isArray(patch.trackIds)) {
    const validIds = patch.trackIds
      .map(Number)
      .filter((n, idx, arr) => Number.isFinite(n) && n > 0 && arr.indexOf(n) === idx);
    db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ?').run(playlistId);
    const insertStmt = db.prepare(
      'INSERT INTO playlist_tracks (playlist_id, track_id, position) VALUES (?, ?, ?)'
    );
    validIds.forEach((tid, idx) => insertStmt.run(playlistId, tid, idx));
    syncPlaylistCoverFromFirstTrack(db, playlistId);
  }

  return sqliteGetUserPlaylists(uid).find((p) => p.id === playlistId) ?? null;
}

export function sqliteDeletePlaylistRecord(uid: string, playlistId: number): boolean {
  const db = getSqliteDb();
  const res = db
    .prepare('DELETE FROM playlists WHERE id = ? AND user_uid = ?')
    .run(playlistId, uid);
  return Number(res.changes) > 0;
}

export function sqliteRemoveTrackFromPlaylistRecord(
  uid: string,
  playlistId: number,
  trackId: number
) {
  const db = getSqliteDb();
  const pl = db
    .prepare('SELECT id, user_uid AS userUid FROM playlists WHERE id = ? LIMIT 1')
    .get(playlistId) as { id: number; userUid: string } | undefined;
  if (!pl) {
    throw new Error('Playlist not found.');
  }
  if (pl.userUid !== uid) {
    throw new Error('You do not have permission to edit this playlist.');
  }

  db.prepare('DELETE FROM playlist_tracks WHERE playlist_id = ? AND track_id = ?').run(
    playlistId,
    trackId
  );

  const remaining = db
    .prepare('SELECT id FROM playlist_tracks WHERE playlist_id = ? ORDER BY position ASC, id ASC')
    .all(playlistId) as Array<{ id: number }>;
  const updatePos = db.prepare('UPDATE playlist_tracks SET position = ? WHERE id = ?');
  remaining.forEach((row, idx) => updatePos.run(idx, row.id));

  syncPlaylistCoverFromFirstTrack(db, playlistId);
  return sqliteGetUserPlaylists(uid).find((p) => p.id === playlistId) ?? null;
}

export function sqliteGetLikedTracks(uid: string): {
  trackIds: number[];
  tracks: CatalogTrackDTO[];
} {
  const db = getSqliteDb();
  const rows = db
    .prepare(`
      ${TRACK_SELECT_SQL.replace('FROM tracks t', 'FROM liked_songs ls INNER JOIN tracks t ON ls.track_id = t.id')}
      WHERE ls.user_uid = ?
      ORDER BY ls.id DESC
    `)
    .all(uid) as Array<Record<string, unknown>>;

  const tracks = rows.map(mapSqliteTrackRow);
  return {
    trackIds: tracks.map((t) => t.id),
    tracks,
  };
}

export function sqliteLikeTrack(uid: string, trackId: number): boolean {
  const db = getSqliteDb();
  const exists = db.prepare('SELECT id FROM tracks WHERE id = ? LIMIT 1').get(trackId);
  if (!exists) return false;
  db.prepare('INSERT OR IGNORE INTO liked_songs (user_uid, track_id) VALUES (?, ?)').run(
    uid,
    trackId
  );
  return true;
}

export function sqliteUnlikeTrack(uid: string, trackId: number): boolean {
  const db = getSqliteDb();
  const res = db
    .prepare('DELETE FROM liked_songs WHERE user_uid = ? AND track_id = ?')
    .run(uid, trackId);
  return Number(res.changes) > 0;
}

export function sqliteClaimGuestData(guestUid: string, userUid: string): void {
  if (!guestUid || !userUid || guestUid === userUid || !guestUid.startsWith('guest_')) {
    return;
  }
  const db = getSqliteDb();
  db.prepare('UPDATE playlists SET user_uid = ? WHERE user_uid = ?').run(userUid, guestUid);
  db.prepare(
    'INSERT OR IGNORE INTO liked_songs (user_uid, track_id, created_at) SELECT ?, track_id, created_at FROM liked_songs WHERE user_uid = ?'
  ).run(userUid, guestUid);
  db.prepare('DELETE FROM liked_songs WHERE user_uid = ?').run(guestUid);
  db.prepare('UPDATE play_history SET user_uid = ? WHERE user_uid = ?').run(userUid, guestUid);
  db.prepare('UPDATE sync_jobs SET user_uid = ? WHERE user_uid = ?').run(userUid, guestUid);
  db.prepare('UPDATE uploaded_tracks SET user_uid = ? WHERE user_uid = ?').run(userUid, guestUid);

  const guestPrefsRow = db
    .prepare('SELECT preferences_json FROM local_users WHERE uid = ? LIMIT 1')
    .get(guestUid) as { preferences_json?: string } | undefined;
  if (guestPrefsRow?.preferences_json && guestPrefsRow.preferences_json !== '{}') {
    const userPrefsRow = db
      .prepare('SELECT preferences_json FROM local_users WHERE uid = ? LIMIT 1')
      .get(userUid) as { preferences_json?: string } | undefined;
    if (!userPrefsRow?.preferences_json || userPrefsRow.preferences_json === '{}') {
      db.prepare(
        "UPDATE local_users SET preferences_json = ?, updated_at = datetime('now') WHERE uid = ?"
      ).run(guestPrefsRow.preferences_json, userUid);
    }
    db.prepare('DELETE FROM local_users WHERE uid = ?').run(guestUid);
  }
}

export function sqliteRecordPlayEvent(params: {
  uid: string;
  trackId: number;
  durationListenedSec: number;
  sourceProvider: string;
  lufsApplied: number;
  scrobbleTarget?: string;
}) {
  const db = getSqliteDb();
  const exists = db
    .prepare('SELECT id FROM tracks WHERE id = ?')
    .get(params.trackId) as { id: number } | undefined;
  if (!exists) {
    return null;
  }
  const info = db
    .prepare(`
      INSERT INTO play_history (user_uid, track_id, duration_listened_sec, source_provider, scrobble_status, lufs_applied)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.uid,
      params.trackId,
      params.durationListenedSec,
      params.sourceProvider,
      params.scrobbleTarget ? 'queued' : 'logged',
      params.lufsApplied
    );
  return db
    .prepare('SELECT * FROM play_history WHERE id = ?')
    .get(Number(info.lastInsertRowid));
}

export function sqliteGetListeningStats(uid: string) {
  const db = getSqliteDb();
  const historyRows = db
    .prepare(`
      SELECT
        ph.id AS h_id, ph.track_id AS h_track_id, ph.played_at AS h_played_at,
        ph.duration_listened_sec AS h_duration_listened_sec,
        ph.source_provider AS h_source_provider, ph.scrobble_status AS h_scrobble_status,
        t.title AS trackTitle, t.isrc AS isrc,
        ar.name AS artistName, al.title AS albumTitle, al.cover_url AS coverUrl
      FROM play_history ph
      INNER JOIN tracks t ON ph.track_id = t.id
      INNER JOIN artists ar ON t.artist_id = ar.id
      INNER JOIN albums al ON t.album_id = al.id
      WHERE ph.user_uid = ?
      ORDER BY ph.id DESC
      LIMIT 100
    `)
    .all(uid) as Array<Record<string, unknown>>;

  const totalPlays = historyRows.length;
  const totalSeconds = historyRows.reduce(
    (sum, r) => sum + Number(r.h_duration_listened_sec || 0),
    0
  );

  const artistCounts = new Map<string, number>();
  const trackCounts = new Map<
    string,
    { title: string; artist: string; count: number; isrc: string }
  >();
  const providerCounts = new Map<string, number>();

  for (const r of historyRows) {
    const artistName = String(r.artistName);
    const provider = String(r.h_source_provider);
    const isrc = String(r.isrc);
    const title = String(r.trackTitle);
    artistCounts.set(artistName, (artistCounts.get(artistName) ?? 0) + 1);
    providerCounts.set(provider, (providerCounts.get(provider) ?? 0) + 1);
    const prev = trackCounts.get(isrc);
    trackCounts.set(isrc, {
      title,
      artist: artistName,
      isrc,
      count: (prev?.count ?? 0) + 1,
    });
  }

  const jobs = db
    .prepare(`
      SELECT id, user_uid AS userUid, job_type AS jobType, target_service AS targetService,
             status, created_at AS createdAt, updated_at AS updatedAt
      FROM sync_jobs
      WHERE user_uid = ?
      ORDER BY id DESC
      LIMIT 15
    `)
    .all(uid);

  return {
    totalPlays,
    totalMinutes: Math.round(totalSeconds / 60),
    topArtists: Array.from(artistCounts.entries())
      .map(([name, plays]) => ({ name, plays }))
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 5),
    topTracks: Array.from(trackCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5),
    providerBreakdown: Array.from(providerCounts.entries()).map(([provider, count]) => ({
      provider,
      count,
    })),
    recentHistory: historyRows.slice(0, 12).map((r) => ({
      id: Number(r.h_id),
      trackId: Number(r.h_track_id),
      title: String(r.trackTitle),
      artist: String(r.artistName),
      album: String(r.albumTitle),
      coverUrl: String(r.coverUrl),
      isrc: String(r.isrc),
      playedAt: String(r.h_played_at),
      durationListenedSec: Number(r.h_duration_listened_sec),
      sourceProvider: String(r.h_source_provider),
      scrobbleStatus: String(r.h_scrobble_status),
    })),
    syncJobs: jobs,
  };
}

export function sqliteCreateSyncJob(params: {
  uid: string;
  jobType: string;
  targetService: string;
  payload: Record<string, unknown>;
  status?: string;
  result?: Record<string, unknown>;
}) {
  const db = getSqliteDb();
  const info = db
    .prepare(`
      INSERT INTO sync_jobs (user_uid, job_type, target_service, payload_json, status, result_json)
      VALUES (?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.uid,
      params.jobType,
      params.targetService,
      JSON.stringify(params.payload),
      params.status ?? 'queued',
      JSON.stringify(params.result ?? {})
    );
  return db
    .prepare(
      'SELECT id, user_uid AS userUid, job_type AS jobType, target_service AS targetService, status, created_at AS createdAt FROM sync_jobs WHERE id = ?'
    )
    .get(Number(info.lastInsertRowid)) as { id: number };
}

export function sqliteUpdateSyncJobStatus(
  jobId: number,
  status: string,
  result: Record<string, unknown>
) {
  const db = getSqliteDb();
  db.prepare(
    "UPDATE sync_jobs SET status = ?, result_json = ?, updated_at = datetime('now') WHERE id = ?"
  ).run(status, JSON.stringify(result), jobId);
}

export function sqliteCreateUploadedTrackRecord(params: {
  uid: string;
  title: string;
  artistName: string;
  albumTitle: string;
  isrc: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSec: number;
  fileHash: string;
}) {
  const db = getSqliteDb();
  const info = db
    .prepare(`
      INSERT INTO uploaded_tracks (user_uid, title, artist_name, album_title, isrc, mime_type, file_size_bytes, duration_sec, file_hash)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)
    .run(
      params.uid,
      params.title,
      params.artistName,
      params.albumTitle,
      params.isrc,
      params.mimeType,
      params.fileSizeBytes,
      params.durationSec,
      params.fileHash
    );
  return db
    .prepare(
      'SELECT id, user_uid AS userUid, title, artist_name AS artistName, album_title AS albumTitle, isrc, mime_type AS mimeType, file_size_bytes AS fileSizeBytes, duration_sec AS durationSec, file_hash AS fileHash, created_at AS createdAt FROM uploaded_tracks WHERE id = ?'
    )
    .get(Number(info.lastInsertRowid)) as { id: number };
}

export function sqliteGetUploadedTracks(uid: string) {
  const db = getSqliteDb();
  return db
    .prepare(
      'SELECT id, user_uid AS userUid, title, artist_name AS artistName, album_title AS albumTitle, isrc, mime_type AS mimeType, file_size_bytes AS fileSizeBytes, duration_sec AS durationSec, file_hash AS fileHash, created_at AS createdAt FROM uploaded_tracks WHERE user_uid = ? ORDER BY id DESC'
    )
    .all(uid);
}

export function sqliteGetDatabaseInfo() {
  const db = getSqliteDb();
  const usersCount = (
    db.prepare("SELECT COUNT(*) AS cnt FROM local_users WHERE password_hash != ''").get() as {
      cnt: number;
    }
  ).cnt;
  const tracksCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM tracks').get() as { cnt: number }
  ).cnt;
  const playlistsCount = (
    db.prepare('SELECT COUNT(*) AS cnt FROM playlists').get() as { cnt: number }
  ).cnt;

  return {
    engine: 'SQLite 3 (Embedded Local)',
    driver: 'Node.js node:sqlite (DatabaseSync)',
    mode: 'local',
    dbPath: process.env.LOCAL_DB_PATH?.trim() || './data/gors-local.db',
    registeredAccounts: usersCount,
    catalogTracks: tracksCount,
    playlists: playlistsCount,
    tables: [
      'local_users',
      'local_sessions',
      'artists',
      'albums',
      'tracks',
      'lyrics',
      'playlists',
      'playlist_tracks',
      'liked_songs',
      'play_history',
      'sync_jobs',
      'uploaded_tracks',
    ],
  };
}
