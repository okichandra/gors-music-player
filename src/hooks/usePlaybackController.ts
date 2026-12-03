import { useCallback, useEffect, useRef } from 'react';
import { gorsAudio } from '../audio/gorsAudioEngine';
import { ytAudioBridge } from '../audio/ytAudioBridge';
import { gorsFetch } from '../lib/apiClient';
import {
  addOfflineTrackId,
  removeOfflineTrackId,
  setCurrentTrack,
  setIsBuffering,
  setIsPlaying,
  setOfflineTrackIds,
  setPlaybackProgress,
  setResolutionMeta,
  upsertExternalTrack,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

function hasYouTubeStream(track: TrackDTO | null | undefined, ytEnabled: boolean): boolean {
  if (!track || !ytEnabled) return false;
  return Boolean(track.youtubeVideoId && track.youtubeVideoId.trim().length > 0);
}

export function usePlaybackController() {
  const dispatch = useAppDispatch();
  const player = useAppSelector((s) => s.player);
  const customization = useAppSelector((s) => s.customization);

  const playerRef = useRef(player);
  playerRef.current = player;
  const customRef = useRef(customization);
  customRef.current = customization;

  // Synchronous lookup map avoids stale-closure misses when playing newly searched YouTube tracks
  const trackLookupRef = useRef<Map<number, TrackDTO>>(new Map());
  for (const t of player.catalog) {
    trackLookupRef.current.set(t.id, t);
  }

  const loggedTrackPlayRef = useRef<number | null>(null);
  const preloadedNextForRef = useRef<number | null>(null);

  const currentTrack: TrackDTO | null =
    (player.currentTrackId !== null
      ? trackLookupRef.current.get(player.currentTrackId) ??
        player.catalog.find((t) => t.id === player.currentTrackId)
      : null) ?? null;

  const getNextTrackId = useCallback((direction: 1 | -1): number | null => {
    const { queue, currentTrackId, shuffle, repeatMode } = playerRef.current;
    if (!queue.length) return null;
    if (repeatMode === 'one' && direction === 1) return currentTrackId;

    if (shuffle && queue.length > 1) {
      const candidates = queue.filter((id) => id !== currentTrackId);
      return candidates[Math.floor(Math.random() * candidates.length)] ?? queue[0];
    }

    const idx = currentTrackId ? queue.indexOf(currentTrackId) : -1;
    if (idx === -1) return queue[0];
    const nextIdx = idx + direction;
    if (nextIdx >= queue.length) {
      return repeatMode === 'all' ? queue[0] : null;
    }
    if (nextIdx < 0) {
      return repeatMode === 'all' ? queue[queue.length - 1] : queue[0];
    }
    return queue[nextIdx];
  }, []);

  const playTrack = useCallback(
    async (track: TrackDTO) => {
      const state = playerRef.current;
      const custom = customRef.current;

      // Immediately register synchronously so subsequent play/seek calls see the active track
      trackLookupRef.current.set(track.id, track);
      dispatch(upsertExternalTrack(track));
      dispatch(setCurrentTrack({ trackId: track.id, autoPlay: true }));
      dispatch(setIsBuffering(true));
      loggedTrackPlayRef.current = null;
      preloadedNextForRef.current = null;

      if (hasYouTubeStream(track, custom.youtubeStreamingEnabled)) {
        // Stop local synthesized/file engine so it never overlaps YouTube audio
        await gorsAudio.pause();

        dispatch(
          setResolutionMeta({
            provider: 'youtube_data_api',
            notice: custom.hideVideoPlayer
              ? 'Streaming audio via YouTube Data API (video hidden)'
              : 'Streaming via YouTube Data API',
          })
        );

        ytAudioBridge.loadAndPlay(track.youtubeVideoId!, {
          volume: state.volume,
          muted: state.muted,
          speed: state.speed,
        });

        // Best-effort metadata persistence in local SQLite for playlists & stats
        void gorsFetch('/api/youtube/track', {
          method: 'POST',
          body: JSON.stringify({
            videoId: track.youtubeVideoId,
            title: track.title,
            artistName: track.artist.name,
            channelTitle: track.youtubeChannelTitle || track.artist.name,
            thumbnailUrl: track.album.coverUrl,
            durationSec: track.durationSec,
          }),
        }).catch(() => {});

        return;
      }

      // Non-YouTube local uploaded track or offline cached audio
      ytAudioBridge.pause();
      try {
        const resolved = await gorsFetch<{
          resolution: { selectedProvider: string; reason: string };
          streamUrl: string;
          hlsMasterUrl: string;
        }>('/api/resolve-stream', {
          method: 'POST',
          body: JSON.stringify({
            trackId: track.id,
            preferredOrder: custom.providerPriority,
            blockedProviders: custom.simulatedBlockedProviders,
          }),
        });

        dispatch(
          setResolutionMeta({
            provider: resolved.resolution.selectedProvider,
            notice: resolved.resolution.reason,
          })
        );

        await gorsAudio.playTrack({
          track,
          streamUrl: resolved.streamUrl,
          hlsMasterUrl: resolved.hlsMasterUrl,
          useHls: state.streamMode === 'hls',
          crossfadeSec: state.crossfadeSec,
          r128Enabled: state.r128Enabled,
          targetLufs: state.targetLufs,
          speed: state.speed,
          pitchSemitones: state.pitchSemitones,
          preservePitch: state.preservePitch,
          volume: state.volume,
          muted: state.muted,
          eqBandsDb: state.eqBandsDb,
          spatialWidth: state.spatialWidth,
        });

        dispatch(setIsPlaying(true));
      } catch (err) {
        dispatch(
          setResolutionMeta({
            provider: 'offline',
            notice: err instanceof Error ? err.message : 'Unable to resolve stream',
          })
        );
        dispatch(setIsPlaying(false));
      } finally {
        dispatch(setIsBuffering(false));
      }
    },
    [dispatch]
  );

  const playTrackById = useCallback(
    async (trackId: number) => {
      const track =
        trackLookupRef.current.get(trackId) ??
        playerRef.current.catalog.find((t) => t.id === trackId);
      if (!track) {
        dispatch(
          setResolutionMeta({
            provider: 'youtube_data_api',
            notice: 'Selected track is no longer in the active queue.',
          })
        );
        return;
      }
      await playTrack(track);
    },
    [dispatch, playTrack]
  );

  const togglePlayPause = useCallback(async () => {
    const state = playerRef.current;
    const custom = customRef.current;
    const active =
      state.currentTrackId !== null
        ? trackLookupRef.current.get(state.currentTrackId) ??
          state.catalog.find((t) => t.id === state.currentTrackId)
        : null;

    if (!active) return;

    if (hasYouTubeStream(active, custom.youtubeStreamingEnabled)) {
      if (state.isPlaying) {
        ytAudioBridge.pause();
        dispatch(setIsPlaying(false));
      } else if (state.currentTimeSec === 0) {
        await playTrack(active);
      } else {
        ytAudioBridge.play();
        dispatch(setIsPlaying(true));
      }
      return;
    }

    if (state.isPlaying) {
      await gorsAudio.pause();
      dispatch(setIsPlaying(false));
    } else if (state.currentTimeSec === 0) {
      await playTrack(active);
    } else {
      await gorsAudio.resume();
      dispatch(setIsPlaying(true));
    }
  }, [dispatch, playTrack]);

  const playNext = useCallback(async () => {
    const nextId = getNextTrackId(1);
    if (nextId !== null) {
      await playTrackById(nextId);
    } else {
      ytAudioBridge.pause();
      await gorsAudio.pause();
      dispatch(setIsPlaying(false));
    }
  }, [dispatch, getNextTrackId, playTrackById]);

  const playPrev = useCallback(async () => {
    if (playerRef.current.currentTimeSec > 3) {
      const active =
        playerRef.current.currentTrackId !== null
          ? trackLookupRef.current.get(playerRef.current.currentTrackId)
          : null;
      if (hasYouTubeStream(active, customRef.current.youtubeStreamingEnabled)) {
        ytAudioBridge.seekTo(0);
      } else {
        gorsAudio.seek(0);
      }
      dispatch(setPlaybackProgress({ currentTimeSec: 0 }));
      return;
    }
    const prevId = getNextTrackId(-1);
    if (prevId !== null) {
      await playTrackById(prevId);
    }
  }, [dispatch, getNextTrackId, playTrackById]);

  const seekTo = useCallback(
    (seconds: number) => {
      const active =
        playerRef.current.currentTrackId !== null
          ? trackLookupRef.current.get(playerRef.current.currentTrackId)
          : null;
      if (hasYouTubeStream(active, customRef.current.youtubeStreamingEnabled)) {
        ytAudioBridge.seekTo(seconds);
      } else {
        gorsAudio.seek(seconds);
      }
      dispatch(setPlaybackProgress({ currentTimeSec: seconds }));
    },
    [dispatch]
  );

  const toggleOfflineDownload = useCallback(
    async (trackId: number) => {
      const state = playerRef.current;
      const custom = customRef.current;
      if (state.offlineTrackIds.includes(trackId)) {
        await gorsAudio.removeOfflineTrack(trackId);
        dispatch(removeOfflineTrackId(trackId));
        return;
      }

      const resolved = await gorsFetch<{ streamUrl: string }>('/api/resolve-stream', {
        method: 'POST',
        body: JSON.stringify({
          trackId,
          preferredOrder: custom.providerPriority,
          blockedProviders: custom.simulatedBlockedProviders,
        }),
      });
      const ok = await gorsAudio.cacheTrackOffline(trackId, resolved.streamUrl);
      if (ok) {
        dispatch(addOfflineTrackId(trackId));
      }
    },
    [dispatch]
  );

  // Sync volume, mute, speed, and DSP in real time across both engines
  useEffect(() => {
    if (hasYouTubeStream(currentTrack, customization.youtubeStreamingEnabled)) {
      ytAudioBridge.setVolume(player.volume);
      ytAudioBridge.setMuted(player.muted);
      ytAudioBridge.setPlaybackRate(player.speed);
    } else {
      gorsAudio.applyDSP({
        track: currentTrack,
        r128Enabled: player.r128Enabled,
        targetLufs: player.targetLufs,
        speed: player.speed,
        pitchSemitones: player.pitchSemitones,
        preservePitch: player.preservePitch,
        volume: player.volume,
        muted: player.muted,
        eqBandsDb: player.eqBandsDb,
        spatialWidth: player.spatialWidth,
      });
    }
  }, [
    currentTrack,
    customization.youtubeStreamingEnabled,
    player.r128Enabled,
    player.targetLufs,
    player.speed,
    player.pitchSemitones,
    player.preservePitch,
    player.volume,
    player.muted,
    player.eqBandsDb,
    player.spatialWidth,
  ]);

  // Bind HTML5 audio engine callbacks & Media Session API once
  useEffect(() => {
    void gorsAudio.getCachedTrackIds().then((ids) => {
      dispatch(setOfflineTrackIds(ids));
    });

    gorsAudio.setCallbacks({
      onProgress: (timeSec, durationSec) => {
        dispatch(
          setPlaybackProgress({
            currentTimeSec: timeSec,
            durationSec: durationSec || undefined,
          })
        );

        const activeId = playerRef.current.currentTrackId;
        if (activeId && timeSec >= 5 && loggedTrackPlayRef.current !== activeId) {
          loggedTrackPlayRef.current = activeId;
          void gorsFetch('/api/plays', {
            method: 'POST',
            body: JSON.stringify({
              trackId: activeId,
              durationListenedSec: Math.round(playerRef.current.durationSec || 30),
              sourceProvider: playerRef.current.activeProvider,
              lufsApplied: playerRef.current.targetLufs,
              scrobbleTarget: 'lastfm',
            }),
          }).catch(() => {});
        }
      },
      onEnded: () => {
        void playNext();
      },
      onError: (msg) => {
        dispatch(
          setResolutionMeta({
            provider: playerRef.current.activeProvider,
            notice: msg,
          })
        );
      },
    });

    gorsAudio.bindMediaSessionHandlers({
      onPlay: () => void togglePlayPause(),
      onPause: () => void togglePlayPause(),
      onPrev: () => void playPrev(),
      onNext: () => void playNext(),
      onSeek: (sec) => seekTo(sec),
    });
  }, [dispatch, playNext, playPrev, seekTo, togglePlayPause]);

  return {
    currentTrack,
    playTrack,
    playTrackById,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    toggleOfflineDownload,
  };
}
