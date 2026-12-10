import { desc, eq, asc, sql } from 'drizzle-orm';
import { db, isDatabaseConfigured } from './index.ts';
import {
  albums,
  artists,
  lyrics,
  playHistory,
  playlists,
  playlistTracks,
  syncJobs,
  tracks,
  uploadedTracks,
  users,
  type LyricLineRecord,
  type SourceProviderRef,
  type AudioSynthesisParams,
} from './schema.ts';
import { SEED_ALBUMS, SEED_ARTISTS, SEED_TRACKS } from '../data/catalogSeed.ts';
import {
  sqliteAddTrackToPlaylistRecord,
  sqliteClaimGuestData,
  sqliteCreatePlaylistRecord,
  sqliteCreateSyncJob,
  sqliteCreateUploadedTrackRecord,
  sqliteDeletePlaylistRecord,
  sqliteEnsureSeeded,
  sqliteGetCatalogTracks,
  sqliteGetLikedTracks,
  sqliteGetListeningStats,
  sqliteGetLyricsForTrack,
  sqliteGetTrackById,
  sqliteGetUploadedTracks,
  sqliteGetUserPlaylists,
  sqliteGetUserPreferences,
  sqliteLikeTrack,
  sqliteRecordPlayEvent,
  sqliteRemoveTrackFromPlaylistRecord,
  sqliteSaveLyricTranslations,
  sqliteSaveUserPreferences,
  sqliteUnlikeTrack,
  sqliteUpdatePlaylistRecord,
  sqliteUpdateSyncJobStatus,
  sqliteUpsertUserRecord,
} from './localSqlite.ts';

function useLocalSqlite(): boolean {
  return process.env.DB_MODE !== 'postgres' || !isDatabaseConfigured();
}

export interface CatalogTrackDTO {
  id: number;
  isrc: string;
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
  youtubeVideoId?: string;
  youtubeChannelTitle?: string;
  album: {
    id: number;
    slug: string;
    title: string;
    releaseYear: number;
    coverUrl: string;
    dominantColor: string;
    secondaryColor: string;
    genre: string;
    label: string;
    upc: string;
  };
  artist: {
    id: number;
    slug: string;
    name: string;
    bio: string;
    country: string;
    imageUrl: string;
    genres: string[];
    monthlyListeners: number;
  };
}

let seedPromise: Promise<void> | null = null;

export async function ensureCatalogSeeded(): Promise<void> {
  if (useLocalSqlite()) {
    sqliteEnsureSeeded();
    return;
  }
  if (!isDatabaseConfigured()) return;
  if (SEED_ARTISTS.length === 0 || SEED_TRACKS.length === 0) return;
  if (seedPromise) return seedPromise;

  seedPromise = (async () => {
    try {
      const existing = await db.select({ id: tracks.id }).from(tracks).limit(1);
      if (existing.length > 0) return;

      const insertedArtists = await db
        .insert(artists)
        .values(
          SEED_ARTISTS.map((a) => ({
            slug: a.slug,
            name: a.name,
            bio: a.bio,
            country: a.country,
            imageUrl: a.imageUrl,
            genresJson: a.genres,
            monthlyListeners: a.monthlyListeners,
          }))
        )
        .onConflictDoNothing()
        .returning({ id: artists.id, slug: artists.slug });

      const allArtists =
        insertedArtists.length === SEED_ARTISTS.length
          ? insertedArtists
          : await db.select({ id: artists.id, slug: artists.slug }).from(artists);
      const artistIdBySlug = new Map(allArtists.map((a) => [a.slug, a.id]));

      const insertedAlbums = await db
        .insert(albums)
        .values(
          SEED_ALBUMS.map((al) => ({
            slug: al.slug,
            title: al.title,
            artistId: artistIdBySlug.get(al.artistSlug)!,
            releaseYear: al.releaseYear,
            coverUrl: al.coverUrl,
            dominantColor: al.dominantColor,
            secondaryColor: al.secondaryColor,
            genre: al.genre,
            label: al.label,
            upc: al.upc,
          }))
        )
        .onConflictDoNothing()
        .returning({ id: albums.id, slug: albums.slug });

      const allAlbums =
        insertedAlbums.length === SEED_ALBUMS.length
          ? insertedAlbums
          : await db.select({ id: albums.id, slug: albums.slug }).from(albums);
      const albumIdBySlug = new Map(allAlbums.map((al) => [al.slug, al.id]));

      const insertedTracks = await db
        .insert(tracks)
        .values(
          SEED_TRACKS.map((tr) => {
            const artistMeta = SEED_ARTISTS.find((a) => a.slug === tr.artistSlug)!;
            const albumMeta = SEED_ALBUMS.find((al) => al.slug === tr.albumSlug)!;
            return {
              isrc: tr.isrc,
              albumId: albumIdBySlug.get(tr.albumSlug)!,
              artistId: artistIdBySlug.get(tr.artistSlug)!,
              trackNumber: tr.trackNumber,
              title: tr.title,
              durationSec: tr.durationSec,
              lufsIntegrated: tr.lufsIntegrated,
              truePeakDb: tr.truePeakDb,
              bpm: tr.bpm,
              musicalKey: tr.musicalKey,
              sampleRateHz: tr.sampleRateHz,
              bitDepth: tr.bitDepth,
              sourceProvidersJson: tr.sourceProviders,
              audioParamsJson: tr.audioParams,
              explicit: tr.explicit,
              searchText: `${tr.title} ${artistMeta.name} ${albumMeta.title} ${tr.isrc} ${albumMeta.genre}`.toLowerCase(),
            };
          })
        )
        .onConflictDoNothing()
        .returning({ id: tracks.id, isrc: tracks.isrc });

      const allTracks =
        insertedTracks.length === SEED_TRACKS.length
          ? insertedTracks
          : await db.select({ id: tracks.id, isrc: tracks.isrc }).from(tracks);
      const trackIdByIsrc = new Map(allTracks.map((t) => [t.isrc, t.id]));

      await db
        .insert(lyrics)
        .values(
          SEED_TRACKS.map((tr) => ({
            trackId: trackIdByIsrc.get(tr.isrc)!,
            language: 'en',
            synced: true,
            linesJson: tr.lyrics,
          }))
        )
        .onConflictDoNothing();
    } catch (error) {
      seedPromise = null;
      console.error('Catalog seed failed:', error);
      throw new Error('Failed to initialize music catalog.', { cause: error });
    }
  })();

  return seedPromise;
}

export async function getCatalogTracks(query?: string): Promise<CatalogTrackDTO[]> {
  if (useLocalSqlite()) {
    return sqliteGetCatalogTracks(query);
  }
  try {
    await ensureCatalogSeeded();
    const rows = await db
      .select({
        track: tracks,
        album: albums,
        artist: artists,
      })
      .from(tracks)
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .innerJoin(artists, eq(tracks.artistId, artists.id))
      .orderBy(asc(albums.id), asc(tracks.trackNumber));

    const mapped: CatalogTrackDTO[] = rows.map((r) => ({
      id: r.track.id,
      isrc: r.track.isrc,
      trackNumber: r.track.trackNumber,
      title: r.track.title,
      durationSec: r.track.durationSec,
      lufsIntegrated: r.track.lufsIntegrated,
      truePeakDb: r.track.truePeakDb,
      bpm: r.track.bpm,
      musicalKey: r.track.musicalKey,
      sampleRateHz: r.track.sampleRateHz,
      bitDepth: r.track.bitDepth,
      explicit: r.track.explicit,
      sourceProviders: r.track.sourceProvidersJson,
      audioParams: r.track.audioParamsJson,
      album: {
        id: r.album.id,
        slug: r.album.slug,
        title: r.album.title,
        releaseYear: r.album.releaseYear,
        coverUrl: r.album.coverUrl,
        dominantColor: r.album.dominantColor,
        secondaryColor: r.album.secondaryColor,
        genre: r.album.genre,
        label: r.album.label,
        upc: r.album.upc,
      },
      artist: {
        id: r.artist.id,
        slug: r.artist.slug,
        name: r.artist.name,
        bio: r.artist.bio,
        country: r.artist.country,
        imageUrl: r.artist.imageUrl,
        genres: r.artist.genresJson,
        monthlyListeners: r.artist.monthlyListeners,
      },
    }));

    if (!query || !query.trim()) {
      return mapped;
    }

    const q = query.trim().toLowerCase();
    return mapped.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.artist.name.toLowerCase().includes(q) ||
        item.album.title.toLowerCase().includes(q) ||
        item.isrc.toLowerCase().includes(q) ||
        item.album.genre.toLowerCase().includes(q)
    );
  } catch (error) {
    console.error('Database query failed in getCatalogTracks:', error);
    throw new Error('Failed to load catalog tracks.', { cause: error });
  }
}

export async function getTrackById(trackId: number): Promise<CatalogTrackDTO | null> {
  if (useLocalSqlite()) return sqliteGetTrackById(trackId);
  const all = await getCatalogTracks();
  return all.find((t) => t.id === trackId) ?? null;
}

export async function getLyricsForTrack(trackId: number): Promise<{
  trackId: number;
  language: string;
  synced: boolean;
  lines: LyricLineRecord[];
} | null> {
  if (useLocalSqlite()) return sqliteGetLyricsForTrack(trackId);
  try {
    await ensureCatalogSeeded();
    const rows = await db.select().from(lyrics).where(eq(lyrics.trackId, trackId)).limit(1);
    if (!rows.length) return null;
    return {
      trackId: rows[0].trackId,
      language: rows[0].language,
      synced: rows[0].synced,
      lines: rows[0].linesJson,
    };
  } catch (error) {
    console.error('Database query failed in getLyricsForTrack:', error);
    throw new Error('Failed to load track lyrics.', { cause: error });
  }
}

export async function saveLyricTranslations(
  trackId: number,
  targetLang: string,
  translatedTexts: string[]
): Promise<LyricLineRecord[]> {
  if (useLocalSqlite()) return sqliteSaveLyricTranslations(trackId, targetLang, translatedTexts);
  try {
    const existing = await db.select().from(lyrics).where(eq(lyrics.trackId, trackId)).limit(1);
    if (!existing.length) return [];
    const updatedLines = existing[0].linesJson.map((line, index) => ({
      ...line,
      translations: {
        ...(line.translations ?? {}),
        [targetLang]: translatedTexts[index] ?? line.text,
      },
    }));
    await db
      .update(lyrics)
      .set({ linesJson: updatedLines })
      .where(eq(lyrics.trackId, trackId));
    return updatedLines;
  } catch (error) {
    console.error('Database update failed in saveLyricTranslations:', error);
    throw new Error('Failed to persist translated lyrics.', { cause: error });
  }
}

export async function upsertUserRecord(
  uid: string,
  email: string,
  displayName?: string
) {
  if (useLocalSqlite()) return sqliteUpsertUserRecord(uid, email, displayName);
  try {
    const res = await db
      .insert(users)
      .values({
        uid,
        email,
        displayName: displayName || email.split('@')[0] || 'Listener',
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          email,
          updatedAt: new Date(),
        },
      })
      .returning();
    return res[0];
  } catch (error) {
    console.error('Database upsert failed in upsertUserRecord:', error);
    throw new Error('Failed to sync user profile.', { cause: error });
  }
}

export async function getUserPreferences(uid: string): Promise<Record<string, unknown>> {
  if (useLocalSqlite()) return sqliteGetUserPreferences(uid);
  try {
    const rows = await db.select().from(users).where(eq(users.uid, uid)).limit(1);
    return rows[0]?.preferencesJson ?? {};
  } catch (error) {
    console.error('Database query failed in getUserPreferences:', error);
    throw new Error('Failed to load user preferences.', { cause: error });
  }
}

export async function saveUserPreferences(
  uid: string,
  email: string,
  preferences: Record<string, unknown>
) {
  if (useLocalSqlite()) return sqliteSaveUserPreferences(uid, email, preferences);
  try {
    const res = await db
      .insert(users)
      .values({
        uid,
        email,
        preferencesJson: preferences,
      })
      .onConflictDoUpdate({
        target: users.uid,
        set: {
          preferencesJson: preferences,
          updatedAt: new Date(),
        },
      })
      .returning();
    return res[0];
  } catch (error) {
    console.error('Database save failed in saveUserPreferences:', error);
    throw new Error('Failed to save user preferences.', { cause: error });
  }
}

export async function getUserPlaylists(uid: string) {
  if (useLocalSqlite()) return sqliteGetUserPlaylists(uid);
  try {
    await ensureCatalogSeeded();
    const userPlaylists = await db
      .select()
      .from(playlists)
      .where(eq(playlists.userUid, uid))
      .orderBy(desc(playlists.createdAt));

    if (userPlaylists.length === 0) {
      return [];
    }

    const result = [];
    for (const pl of userPlaylists) {
      const items = await db
        .select({ trackId: playlistTracks.trackId })
        .from(playlistTracks)
        .where(eq(playlistTracks.playlistId, pl.id))
        .orderBy(asc(playlistTracks.position));
      result.push({
        ...pl,
        trackIds: items.map((i) => i.trackId),
      });
    }
    return result;
  } catch (error) {
    console.error('Database query failed in getUserPlaylists:', error);
    throw new Error('Failed to load playlists.', { cause: error });
  }
}

export async function createPlaylistRecord(params: {
  uid: string;
  title: string;
  description: string;
  sourceService: string;
  externalId?: string | null;
  coverUrl: string;
  trackIds: number[];
}) {
  if (useLocalSqlite()) return sqliteCreatePlaylistRecord(params);
  try {
    const inserted = await db
      .insert(playlists)
      .values({
        userUid: params.uid,
        title: params.title,
        description: params.description,
        sourceService: params.sourceService,
        externalId: params.externalId ?? null,
        coverUrl: params.coverUrl,
      })
      .returning();

    for (let i = 0; i < params.trackIds.length; i++) {
      await db.insert(playlistTracks).values({
        playlistId: inserted[0].id,
        trackId: params.trackIds[i],
        position: i,
      });
    }

    return {
      ...inserted[0],
      trackIds: params.trackIds,
    };
  } catch (error) {
    console.error('Database insert failed in createPlaylistRecord:', error);
    throw new Error('Failed to create playlist.', { cause: error });
  }
}

export async function addTrackToPlaylistRecord(
  playlistId: number,
  trackId: number,
  uid?: string
) {
  if (useLocalSqlite()) return sqliteAddTrackToPlaylistRecord(playlistId, trackId, uid);
  try {
    const existing = await db
      .select()
      .from(playlistTracks)
      .where(eq(playlistTracks.playlistId, playlistId));
    if (existing.some((e) => e.trackId === trackId)) {
      return;
    }
    await db.insert(playlistTracks).values({
      playlistId,
      trackId,
      position: existing.length,
    });
  } catch (error) {
    console.error('Database insert failed in addTrackToPlaylistRecord:', error);
    throw new Error('Failed to add track to playlist.', { cause: error });
  }
}

export async function updatePlaylistRecord(
  uid: string,
  playlistId: number,
  patch: { title?: string; description?: string; trackIds?: number[] }
) {
  return sqliteUpdatePlaylistRecord(uid, playlistId, patch);
}

export async function deletePlaylistRecord(uid: string, playlistId: number) {
  return sqliteDeletePlaylistRecord(uid, playlistId);
}

export async function removeTrackFromPlaylistRecord(
  uid: string,
  playlistId: number,
  trackId: number
) {
  return sqliteRemoveTrackFromPlaylistRecord(uid, playlistId, trackId);
}

export async function getLikedTracks(uid: string) {
  return sqliteGetLikedTracks(uid);
}

export async function likeTrack(uid: string, trackId: number) {
  return sqliteLikeTrack(uid, trackId);
}

export async function unlikeTrack(uid: string, trackId: number) {
  return sqliteUnlikeTrack(uid, trackId);
}

export function claimGuestData(guestUid: string, userUid: string) {
  return sqliteClaimGuestData(guestUid, userUid);
}

export async function recordPlayEvent(params: {
  uid: string;
  trackId: number;
  durationListenedSec: number;
  sourceProvider: string;
  lufsApplied: number;
  scrobbleTarget?: string;
}) {
  if (useLocalSqlite()) return sqliteRecordPlayEvent(params);
  try {
    const inserted = await db
      .insert(playHistory)
      .values({
        userUid: params.uid,
        trackId: params.trackId,
        durationListenedSec: params.durationListenedSec,
        sourceProvider: params.sourceProvider,
        scrobbleStatus: params.scrobbleTarget ? 'queued' : 'logged',
        lufsApplied: params.lufsApplied,
      })
      .returning();
    return inserted[0];
  } catch (error) {
    console.error('Database insert failed in recordPlayEvent:', error);
    throw new Error('Failed to log play event.', { cause: error });
  }
}

export async function getListeningStats(uid: string) {
  if (useLocalSqlite()) return sqliteGetListeningStats(uid);
  try {
    const historyRows = await db
      .select({
        history: playHistory,
        trackTitle: tracks.title,
        isrc: tracks.isrc,
        artistName: artists.name,
        albumTitle: albums.title,
        coverUrl: albums.coverUrl,
      })
      .from(playHistory)
      .innerJoin(tracks, eq(playHistory.trackId, tracks.id))
      .innerJoin(artists, eq(tracks.artistId, artists.id))
      .innerJoin(albums, eq(tracks.albumId, albums.id))
      .where(eq(playHistory.userUid, uid))
      .orderBy(desc(playHistory.playedAt))
      .limit(100);

    const totalPlays = historyRows.length;
    const totalSeconds = historyRows.reduce((sum, r) => sum + r.history.durationListenedSec, 0);

    const artistCounts = new Map<string, number>();
    const trackCounts = new Map<string, { title: string; artist: string; count: number; isrc: string }>();
    const providerCounts = new Map<string, number>();

    for (const r of historyRows) {
      artistCounts.set(r.artistName, (artistCounts.get(r.artistName) ?? 0) + 1);
      providerCounts.set(r.history.sourceProvider, (providerCounts.get(r.history.sourceProvider) ?? 0) + 1);
      const prev = trackCounts.get(r.isrc);
      trackCounts.set(r.isrc, {
        title: r.trackTitle,
        artist: r.artistName,
        isrc: r.isrc,
        count: (prev?.count ?? 0) + 1,
      });
    }

    const topArtists = Array.from(artistCounts.entries())
      .map(([name, plays]) => ({ name, plays }))
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 5);

    const topTracks = Array.from(trackCounts.values())
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);

    const recentHistory = historyRows.slice(0, 12).map((r) => ({
      id: r.history.id,
      trackId: r.history.trackId,
      title: r.trackTitle,
      artist: r.artistName,
      album: r.albumTitle,
      coverUrl: r.coverUrl,
      isrc: r.isrc,
      playedAt: r.history.playedAt,
      durationListenedSec: r.history.durationListenedSec,
      sourceProvider: r.history.sourceProvider,
      scrobbleStatus: r.history.scrobbleStatus,
    }));

    const jobs = await db
      .select()
      .from(syncJobs)
      .where(eq(syncJobs.userUid, uid))
      .orderBy(desc(syncJobs.createdAt))
      .limit(15);

    return {
      totalPlays,
      totalMinutes: Math.round(totalSeconds / 60),
      topArtists,
      topTracks,
      providerBreakdown: Array.from(providerCounts.entries()).map(([provider, count]) => ({
        provider,
        count,
      })),
      recentHistory,
      syncJobs: jobs,
    };
  } catch (error) {
    console.error('Database query failed in getListeningStats:', error);
    throw new Error('Failed to load listening statistics.', { cause: error });
  }
}

export async function createSyncJob(params: {
  uid: string;
  jobType: string;
  targetService: string;
  payload: Record<string, unknown>;
  status?: string;
  result?: Record<string, unknown>;
}) {
  if (useLocalSqlite()) return sqliteCreateSyncJob(params);
  try {
    const res = await db
      .insert(syncJobs)
      .values({
        userUid: params.uid,
        jobType: params.jobType,
        targetService: params.targetService,
        payloadJson: params.payload,
        status: params.status ?? 'queued',
        resultJson: params.result ?? {},
      })
      .returning();
    return res[0];
  } catch (error) {
    console.error('Database insert failed in createSyncJob:', error);
    throw new Error('Failed to enqueue sync job.', { cause: error });
  }
}

export async function updateSyncJobStatus(
  jobId: number,
  status: string,
  result: Record<string, unknown>
) {
  if (useLocalSqlite()) {
    sqliteUpdateSyncJobStatus(jobId, status, result);
    return;
  }
  try {
    await db
      .update(syncJobs)
      .set({ status, resultJson: result, updatedAt: new Date() })
      .where(eq(syncJobs.id, jobId));
  } catch (error) {
    console.error('Database update failed in updateSyncJobStatus:', error);
  }
}

export async function createUploadedTrackRecord(params: {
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
  if (useLocalSqlite()) return sqliteCreateUploadedTrackRecord(params);
  try {
    const res = await db
      .insert(uploadedTracks)
      .values({
        userUid: params.uid,
        title: params.title,
        artistName: params.artistName,
        albumTitle: params.albumTitle,
        isrc: params.isrc,
        mimeType: params.mimeType,
        fileSizeBytes: params.fileSizeBytes,
        durationSec: params.durationSec,
        fileHash: params.fileHash,
      })
      .returning();
    return res[0];
  } catch (error) {
    console.error('Database insert failed in createUploadedTrackRecord:', error);
    throw new Error('Failed to save uploaded audio metadata.', { cause: error });
  }
}

export async function getUploadedTracks(uid: string) {
  if (useLocalSqlite()) return sqliteGetUploadedTracks(uid);
  try {
    return await db
      .select()
      .from(uploadedTracks)
      .where(eq(uploadedTracks.userUid, uid))
      .orderBy(desc(uploadedTracks.createdAt));
  } catch (error) {
    console.error('Database query failed in getUploadedTracks:', error);
    throw new Error('Failed to fetch uploaded tracks.', { cause: error });
  }
}

export async function checkSchemaReadiness(): Promise<number> {
  if (useLocalSqlite()) {
    return sqliteGetCatalogTracks().length;
  }
  const res = await db.execute(sql`SELECT COUNT(*)::int AS cnt FROM tracks`);
  return Number((res.rows[0] as { cnt?: number })?.cnt ?? 0);
}
