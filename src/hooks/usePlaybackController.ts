import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useStore } from 'react-redux';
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
import { useAppDispatch, useAppSelector, type RootState } from '../store/store';

function hasYouTubeStream(track: TrackDTO | null | undefined, ytEnabled: boolean): boolean {
  if (!track || !ytEnabled) return false;
  return Boolean(track.youtubeVideoId && track.youtubeVideoId.trim().length > 0);
}

export function usePlaybackController() {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();

  // Subscribe only to low-frequency fields so currentTimeSec ticks do NOT re-render App
  const catalog = useAppSelector((s) => s.player.catalog);
  const currentTrackId = useAppSelector((s) => s.player.currentTrackId);
  const volume = useAppSelector((s) => s.player.volume);
  const muted = useAppSelector((s) => s.player.muted);
  const speed = useAppSelector((s) => s.player.speed);
  const r128Enabled = useAppSelector((s) => s.player.r128Enabled);
  const targetLufs = useAppSelector((s) => s.player.targetLufs);
  const pitchSemitones = useAppSelector((s) => s.player.pitchSemitones);
  const preservePitch = useAppSelector((s) => s.player.preservePitch);
  const eqBandsDb = useAppSelector((s) => s.player.eqBandsDb);
  const spatialWidth = useAppSelector((s) => s.player.spatialWidth);
  const youtubeStreamingEnabled = useAppSelector(
    (s) => s.customization.youtubeStreamingEnabled
  );

  // Synchronous lookup map avoids stale-closure misses when playing newly searched YouTube tracks
  const trackLookupRef = useRef<Map<number, TrackDTO>>(new Map());
  useMemo(() => {
    for (const t of catalog) {
      trackLookupRef.current.set(t.id, t);
    }
  }, [catalog]);

  const loggedTrackPlayRef = useRef<number | null>(null);

  const currentTrack: TrackDTO | null = useMemo(() => {
    if (currentTrackId === null) return null;
    return (
      trackLookupRef.current.get(currentTrackId) ??
      catalog.find((t) => t.id === currentTrackId) ??
      null
    );
  }, [currentTrackId, catalog]);

  const getNextTrackId = useCallback(
    (direction: 1 | -1): number | null => {
      const { queue, currentTrackId: curId, shuffle, repeatMode } = store.getState().player;
      if (!queue.length) return null;
      if (repeatMode === 'one' && direction === 1) return curId;

      if (shuffle && queue.length > 1) {
        const candidates = queue.filter((id) => id !== curId);
        return candidates[Math.floor(Math.random() * candidates.length)] ?? queue[0];
      }

      const idx = curId ? queue.indexOf(curId) : -1;
      if (idx === -1) return queue[0];
      const nextIdx = idx + direction;
      if (nextIdx >= queue.length) {
        return repeatMode === 'all' ? queue[0] : null;
      }
      if (nextIdx < 0) {
        return repeatMode === 'all' ? queue[queue.length - 1] : queue[0];
      }
      return queue[nextIdx];
    },
    [store]
  );

  const playTrack = useCallback(
    async (track: TrackDTO) => {
      const state = store.getState().player;
      const custom = store.getState().customization;

      // Register synchronously so subsequent play/seek calls see the active track
      trackLookupRef.current.set(track.id, track);
      dispatch(upsertExternalTrack(track));
      dispatch(setCurrentTrack({ trackId: track.id, autoPlay: true }));
      dispatch(setIsBuffering(true));
      loggedTrackPlayRef.current = null;

      if (hasYouTubeStream(track, custom.youtubeStreamingEnabled)) {
        // Trigger YouTube IFrame load/play synchronously before any await so mobile user gesture stays active
        ytAudioBridge.loadAndPlay(track.youtubeVideoId!, {
          volume: state.volume,
          muted: state.muted,
          speed: state.speed,
        });

        void gorsAudio.pause();

        dispatch(
          setResolutionMeta({
            provider: 'youtube_data_api',
            notice: custom.hideVideoPlayer
              ? 'Streaming audio via YouTube Data API (video hidden)'
              : 'Streaming via YouTube Data API',
          })
        );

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
    [dispatch, store]
  );

  const playTrackById = useCallback(
    async (trackId: number) => {
      const state = store.getState().player;
      const track =
        trackLookupRef.current.get(trackId) ?? state.catalog.find((t) => t.id === trackId);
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
    [dispatch, playTrack, store]
  );

  const togglePlayPause = useCallback(async () => {
    const state = store.getState().player;
    const custom = store.getState().customization;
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
  }, [dispatch, playTrack, store]);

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
    const state = store.getState().player;
    const custom = store.getState().customization;
    if (state.currentTimeSec > 3) {
      const active =
        state.currentTrackId !== null
          ? trackLookupRef.current.get(state.currentTrackId)
          : null;
      if (hasYouTubeStream(active, custom.youtubeStreamingEnabled)) {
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
  }, [dispatch, getNextTrackId, playTrackById, store]);

  const seekTo = useCallback(
    (seconds: number) => {
      const state = store.getState().player;
      const custom = store.getState().customization;
      const active =
        state.currentTrackId !== null
          ? trackLookupRef.current.get(state.currentTrackId)
          : null;
      if (hasYouTubeStream(active, custom.youtubeStreamingEnabled)) {
        ytAudioBridge.seekTo(seconds);
      } else {
        gorsAudio.seek(seconds);
      }
      dispatch(setPlaybackProgress({ currentTimeSec: seconds }));
    },
    [dispatch, store]
  );

  const toggleOfflineDownload = useCallback(
    async (trackId: number) => {
      const state = store.getState().player;
      const custom = store.getState().customization;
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
    [dispatch, store]
  );

  // Sync volume, mute, speed, and DSP in real time across both engines
  useEffect(() => {
    if (hasYouTubeStream(currentTrack, youtubeStreamingEnabled)) {
      ytAudioBridge.setVolume(volume);
      ytAudioBridge.setMuted(muted);
      ytAudioBridge.setPlaybackRate(speed);
    } else {
      gorsAudio.applyDSP({
        track: currentTrack,
        r128Enabled,
        targetLufs,
        speed,
        pitchSemitones,
        preservePitch,
        volume,
        muted,
        eqBandsDb,
        spatialWidth,
      });
    }
  }, [
    currentTrack,
    youtubeStreamingEnabled,
    r128Enabled,
    targetLufs,
    speed,
    pitchSemitones,
    preservePitch,
    volume,
    muted,
    eqBandsDb,
    spatialWidth,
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

        const state = store.getState().player;
        const activeId = state.currentTrackId;
        if (activeId && timeSec >= 5 && loggedTrackPlayRef.current !== activeId) {
          loggedTrackPlayRef.current = activeId;
          void gorsFetch('/api/plays', {
            method: 'POST',
            body: JSON.stringify({
              trackId: activeId,
              durationListenedSec: Math.round(state.durationSec || 30),
              sourceProvider: state.activeProvider,
              lufsApplied: state.targetLufs,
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
            provider: store.getState().player.activeProvider,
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
  }, [dispatch, playNext, playPrev, seekTo, store, togglePlayPause]);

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
