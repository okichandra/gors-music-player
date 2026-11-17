import { useCallback, useEffect, useRef } from 'react';
import { gorsAudio } from '../audio/gorsAudioEngine';
import { gorsFetch } from '../lib/apiClient';
import {
  addOfflineTrackId,
  removeOfflineTrackId,
  setIsBuffering,
  setIsPlaying,
  setOfflineTrackIds,
  setPlaybackProgress,
  setResolutionMeta,
  setCurrentTrack,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

export function usePlaybackController() {
  const dispatch = useAppDispatch();
  const player = useAppSelector((s) => s.player);
  const customization = useAppSelector((s) => s.customization);

  const playerRef = useRef(player);
  playerRef.current = player;
  const customRef = useRef(customization);
  customRef.current = customization;

  const loggedTrackPlayRef = useRef<number | null>(null);
  const preloadedNextForRef = useRef<number | null>(null);

  const currentTrack: TrackDTO | null =
    player.catalog.find((t) => t.id === player.currentTrackId) ?? null;

  const getNextTrackId = useCallback(
    (direction: 1 | -1): number | null => {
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
    },
    []
  );

  const playTrackById = useCallback(
    async (trackId: number) => {
      const state = playerRef.current;
      const custom = customRef.current;
      const track = state.catalog.find((t) => t.id === trackId);
      if (!track) return;

      dispatch(setCurrentTrack({ trackId, autoPlay: true }));
      dispatch(setIsBuffering(true));
      loggedTrackPlayRef.current = null;
      preloadedNextForRef.current = null;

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

  const togglePlayPause = useCallback(async () => {
    const state = playerRef.current;
    if (state.isPlaying) {
      await gorsAudio.pause();
      dispatch(setIsPlaying(false));
    } else if (state.currentTrackId) {
      if (state.currentTimeSec === 0) {
        await playTrackById(state.currentTrackId);
      } else {
        await gorsAudio.resume();
        dispatch(setIsPlaying(true));
      }
    } else if (state.catalog.length > 0) {
      await playTrackById(state.catalog[0].id);
    }
  }, [dispatch, playTrackById]);

  const playNext = useCallback(async () => {
    const nextId = getNextTrackId(1);
    if (nextId !== null) {
      await playTrackById(nextId);
    } else {
      await gorsAudio.pause();
      dispatch(setIsPlaying(false));
    }
  }, [dispatch, getNextTrackId, playTrackById]);

  const playPrev = useCallback(async () => {
    if (playerRef.current.currentTimeSec > 3) {
      gorsAudio.seek(0);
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
      gorsAudio.seek(seconds);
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

  // Sync DSP changes in real time
  useEffect(() => {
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
  }, [
    currentTrack,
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

  // Bind audio engine callbacks & Media Session API once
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
              durationListenedSec: Math.round(
                playerRef.current.durationSec || 30
              ),
              sourceProvider: playerRef.current.activeProvider,
              lufsApplied: playerRef.current.targetLufs,
              scrobbleTarget: 'lastfm',
            }),
          }).catch(() => {});
        }

        // Preload next track 10s before end for gapless playback
        const dur = durationSec || playerRef.current.durationSec;
        if (
          activeId &&
          dur > 15 &&
          dur - timeSec <= 10 &&
          preloadedNextForRef.current !== activeId
        ) {
          preloadedNextForRef.current = activeId;
          const nextId = getNextTrackId(1);
          if (nextId && nextId !== activeId) {
            void gorsFetch<{ streamUrl: string; hlsMasterUrl: string }>('/api/resolve-stream', {
              method: 'POST',
              body: JSON.stringify({
                trackId: nextId,
                preferredOrder: customRef.current.providerPriority,
                blockedProviders: customRef.current.simulatedBlockedProviders,
              }),
            })
              .then((res) => {
                const useHls = playerRef.current.streamMode === 'hls';
                gorsAudio.preloadNext(
                  nextId,
                  useHls ? res.hlsMasterUrl : res.streamUrl,
                  useHls
                );
              })
              .catch(() => {});
          }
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
  }, [dispatch, getNextTrackId, playNext, playPrev, seekTo, togglePlayPause]);

  return {
    currentTrack,
    playTrackById,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    toggleOfflineDownload,
  };
}
