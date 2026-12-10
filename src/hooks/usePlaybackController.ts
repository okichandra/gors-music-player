import { useCallback, useEffect, useMemo, useRef } from 'react';
import { useStore } from 'react-redux';
import { gorsAudio } from '../audio/gorsAudioEngine';
import { ytAudioBridge } from '../audio/ytAudioBridge';
import {
  buildPlaybackSnapshot,
  loadPlaybackSnapshot,
  savePlaybackSnapshot,
} from '../core/playbackPersistence';
import { gorsFetch } from '../lib/apiClient';
import {
  addOfflineTrackId,
  hydratePlaybackSnapshot,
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
  const isPlaying = useAppSelector((s) => s.player.isPlaying);
  const queue = useAppSelector((s) => s.player.queue);
  const shuffle = useAppSelector((s) => s.player.shuffle);
  const repeatMode = useAppSelector((s) => s.player.repeatMode);
  const activeView = useAppSelector((s) => s.player.activeView);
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
  const hideVideoPlayer = useAppSelector((s) => s.customization.hideVideoPlayer);

  // Synchronous lookup map avoids stale-closure misses when playing newly searched YouTube tracks
  const trackLookupRef = useRef<Map<number, TrackDTO>>(new Map());
  useMemo(() => {
    for (const t of catalog) {
      trackLookupRef.current.set(t.id, t);
    }
  }, [catalog]);

  const loggedTrackPlayRef = useRef<number | null>(null);
  const fallbackToIframeTracksRef = useRef<Set<number>>(new Set());
  const streamInfoCacheRef = useRef<Map<string, { available: boolean; streamUrl?: string }>>(
    new Map()
  );
  const snapshotRestoredRef = useRef(false);
  const lastSnapshotPersistMsRef = useRef(0);

  const currentTrack: TrackDTO | null = useMemo(() => {
    if (currentTrackId === null) return null;
    return (
      trackLookupRef.current.get(currentTrackId) ??
      catalog.find((t) => t.id === currentTrackId) ??
      null
    );
  }, [currentTrackId, catalog]);

  const persistCurrentSnapshot = useCallback(
    (force: boolean = false) => {
      const now = Date.now();
      if (!force && now - lastSnapshotPersistMsRef.current < 2000) return;

      const s = store.getState().player;
      const track =
        s.currentTrackId !== null
          ? trackLookupRef.current.get(s.currentTrackId) ??
            s.catalog.find((t) => t.id === s.currentTrackId) ??
            null
          : null;

      const snapshot = buildPlaybackSnapshot({
        currentTrack: track,
        catalog: s.catalog,
        queue: s.queue,
        currentTimeSec: s.currentTimeSec,
        durationSec: s.durationSec,
        shuffle: s.shuffle,
        repeatMode: s.repeatMode,
        activeView: s.activeView,
        nowMs: now,
      });
      if (snapshot) {
        lastSnapshotPersistMsRef.current = now;
        savePlaybackSnapshot(snapshot);
      }
    },
    [store]
  );

  // Restore last played song, queue, and timestamp immediately on mount
  useEffect(() => {
    if (snapshotRestoredRef.current) return;
    snapshotRestoredRef.current = true;
    const saved = loadPlaybackSnapshot();
    if (!saved) return;

    trackLookupRef.current.set(saved.currentTrack.id, saved.currentTrack);
    for (const t of saved.queueTracks) {
      trackLookupRef.current.set(t.id, t);
    }
    dispatch(hydratePlaybackSnapshot(saved));
    gorsAudio.updateMediaSession(saved.currentTrack, {
      isPlaying: false,
      currentTimeSec: saved.currentTimeSec,
      durationSec: saved.durationSec,
      playbackRate: store.getState().player.speed,
    });
  }, [dispatch, store]);

  // Persist snapshot immediately on meaningful state transitions & when backgrounded/hidden
  useEffect(() => {
    persistCurrentSnapshot(true);
  }, [currentTrackId, isPlaying, queue.length, shuffle, repeatMode, activeView, persistCurrentSnapshot]);

  useEffect(() => {
    const flushSnapshot = () => persistCurrentSnapshot(true);
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        persistCurrentSnapshot(true);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', flushSnapshot);
    window.addEventListener('beforeunload', flushSnapshot);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', flushSnapshot);
      window.removeEventListener('beforeunload', flushSnapshot);
    };
  }, [persistCurrentSnapshot]);

  const shouldUseIframeForTrack = useCallback(
    (track: TrackDTO | null | undefined): boolean => {
      const custom = store.getState().customization;
      if (!hasYouTubeStream(track, custom.youtubeStreamingEnabled)) return false;
      // Use YouTube iframe only when user wants visible video player OR direct <audio> failed for this track
      return !custom.hideVideoPlayer || fallbackToIframeTracksRef.current.has(track!.id);
    },
    [store]
  );

  const getNextTrackId = useCallback(
    (direction: 1 | -1): number | null => {
      const { queue: q, currentTrackId: curId, shuffle: isShuffled, repeatMode: rep } =
        store.getState().player;
      if (!q.length) return null;
      if (rep === 'one' && direction === 1) return curId;

      if (isShuffled && q.length > 1) {
        const candidates = q.filter((id) => id !== curId);
        return candidates[Math.floor(Math.random() * candidates.length)] ?? q[0];
      }

      const idx = curId ? q.indexOf(curId) : -1;
      if (idx === -1) return q[0];
      const nextIdx = idx + direction;
      if (nextIdx >= q.length) {
        return rep === 'all' ? q[0] : null;
      }
      if (nextIdx < 0) {
        return rep === 'all' ? q[q.length - 1] : q[0];
      }
      return q[nextIdx];
    },
    [store]
  );

  const playTrack = useCallback(
    async (track: TrackDTO, options?: { startTimeSec?: number }) => {
      const state = store.getState().player;
      const custom = store.getState().customization;
      const startTimeSec = options?.startTimeSec ?? 0;

      // Register synchronously so subsequent play/seek calls see the active track
      trackLookupRef.current.set(track.id, track);
      dispatch(upsertExternalTrack(track));
      dispatch(setCurrentTrack({ trackId: track.id, autoPlay: true }));
      if (startTimeSec > 0) {
        dispatch(setPlaybackProgress({ currentTimeSec: startTimeSec }));
      }
      dispatch(setIsBuffering(true));
      loggedTrackPlayRef.current = null;

      // Always keep OS Media Session metadata synced for every track
      gorsAudio.updateMediaSession(track, {
        isPlaying: true,
        currentTimeSec: startTimeSec,
        durationSec: track.durationSec,
        playbackRate: state.speed,
      });

      const isYouTube = hasYouTubeStream(track, custom.youtubeStreamingEnabled);
      const useIframeFallback = isYouTube && shouldUseIframeForTrack(track);

      if (useIframeFallback) {
        void gorsAudio.pause();
        ytAudioBridge.loadAndPlay(track.youtubeVideoId!, {
          volume: state.volume,
          muted: state.muted,
          speed: state.speed,
          startSeconds: startTimeSec,
        });

        dispatch(
          setResolutionMeta({
            provider: 'youtube_data_api',
            notice: custom.hideVideoPlayer
              ? 'Streaming via YouTube player fallback'
              : 'Streaming video via YouTube Data API',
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

        persistCurrentSnapshot(true);
        return;
      }

      // Stop any prior iframe fallback cleanly before playing via real HTML5 <audio>
      ytAudioBridge.deactivate();

      if (isYouTube && track.youtubeVideoId) {
        const quality = custom.youtubeAudioQuality || 'bestaudio';
        const infoCacheKey = `${track.youtubeVideoId}:${quality}`;
        let streamInfo = streamInfoCacheRef.current.get(infoCacheKey);

        if (!streamInfo) {
          try {
            streamInfo = await gorsFetch<{ available: boolean; streamUrl?: string }>(
              `/api/youtube/stream-info/${encodeURIComponent(
                track.youtubeVideoId
              )}?quality=${encodeURIComponent(quality)}`
            );
            streamInfoCacheRef.current.set(infoCacheKey, streamInfo);
          } catch {
            streamInfo = { available: false };
          }
        }

        const latestState = store.getState().player;
        if (latestState.currentTrackId !== track.id) {
          return;
        }

        if (!streamInfo.available || !streamInfo.streamUrl) {
          fallbackToIframeTracksRef.current.add(track.id);
          ytAudioBridge.loadAndPlay(track.youtubeVideoId, {
            volume: latestState.volume,
            muted: latestState.muted,
            speed: latestState.speed,
            startSeconds: startTimeSec,
          });
          dispatch(
            setResolutionMeta({
              provider: 'youtube_data_api',
              notice: 'Streaming via YouTube player fallback',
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
          persistCurrentSnapshot(true);
          return;
        }

        const ytStreamUrl = streamInfo.streamUrl;

        dispatch(
          setResolutionMeta({
            provider: 'youtube_html5_audio',
            notice: 'Streaming via HTML5 audio with background playback',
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

        try {
          await gorsAudio.playTrack({
            track,
            streamUrl: ytStreamUrl,
            hlsMasterUrl: ytStreamUrl,
            useHls: false,
            crossfadeSec: latestState.crossfadeSec,
            r128Enabled: latestState.r128Enabled,
            targetLufs: latestState.targetLufs,
            speed: latestState.speed,
            pitchSemitones: latestState.pitchSemitones,
            preservePitch: latestState.preservePitch,
            volume: latestState.volume,
            muted: latestState.muted,
            eqBandsDb: latestState.eqBandsDb,
            spatialWidth: latestState.spatialWidth,
            startTimeSec,
          });
          dispatch(setIsPlaying(true));
          dispatch(setIsBuffering(false));
          persistCurrentSnapshot(true);
          return;
        } catch {
          // Graceful fallback to YouTube IFrame player if direct <audio> is rejected
          fallbackToIframeTracksRef.current.add(track.id);
          ytAudioBridge.loadAndPlay(track.youtubeVideoId, {
            volume: latestState.volume,
            muted: latestState.muted,
            speed: latestState.speed,
            startSeconds: startTimeSec,
          });
          dispatch(
            setResolutionMeta({
              provider: 'youtube_data_api',
              notice: 'Switched to YouTube embed fallback',
            })
          );
          persistCurrentSnapshot(true);
          return;
        }
      }

      // Non-YouTube uploaded track or local vault audio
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
          startTimeSec,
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
        persistCurrentSnapshot(true);
      }
    },
    [dispatch, persistCurrentSnapshot, shouldUseIframeForTrack, store]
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

  const pausePlayback = useCallback(async () => {
    const state = store.getState().player;
    const active =
      state.currentTrackId !== null
        ? trackLookupRef.current.get(state.currentTrackId) ??
          state.catalog.find((t) => t.id === state.currentTrackId)
        : null;

    if (shouldUseIframeForTrack(active)) {
      ytAudioBridge.pause();
    } else {
      await gorsAudio.pause();
    }
    dispatch(setIsPlaying(false));
    if (active) {
      gorsAudio.updateMediaSession(active, {
        isPlaying: false,
        currentTimeSec: state.currentTimeSec,
        durationSec: state.durationSec || active.durationSec,
        playbackRate: state.speed,
      });
    }
    persistCurrentSnapshot(true);
  }, [dispatch, persistCurrentSnapshot, shouldUseIframeForTrack, store]);

  const resumePlayback = useCallback(async () => {
    const state = store.getState().player;
    const active =
      state.currentTrackId !== null
        ? trackLookupRef.current.get(state.currentTrackId) ??
          state.catalog.find((t) => t.id === state.currentTrackId)
        : null;

    if (!active) return;

    if (shouldUseIframeForTrack(active)) {
      if (!ytAudioBridge.isSessionActive()) {
        await playTrack(active, { startTimeSec: state.currentTimeSec });
      } else {
        ytAudioBridge.play();
        dispatch(setIsPlaying(true));
      }
      gorsAudio.updateMediaSession(active, {
        isPlaying: true,
        currentTimeSec: state.currentTimeSec,
        durationSec: state.durationSec || active.durationSec,
        playbackRate: state.speed,
      });
      return;
    }

    // After a mobile page reload, <audio> has no loaded src yet: load cleanly at saved timestamp
    if (!gorsAudio.hasActiveAudioLoadedFor(active.id) || state.currentTimeSec === 0) {
      await playTrack(active, { startTimeSec: state.currentTimeSec });
    } else {
      await gorsAudio.resume();
      dispatch(setIsPlaying(true));
      gorsAudio.updateMediaSession(active, {
        isPlaying: true,
        currentTimeSec: state.currentTimeSec,
        durationSec: state.durationSec || active.durationSec,
        playbackRate: state.speed,
      });
    }
    persistCurrentSnapshot(true);
  }, [dispatch, persistCurrentSnapshot, playTrack, shouldUseIframeForTrack, store]);

  const togglePlayPause = useCallback(async () => {
    const state = store.getState().player;
    if (state.isPlaying) {
      await pausePlayback();
    } else {
      await resumePlayback();
    }
  }, [pausePlayback, resumePlayback, store]);

  const playNext = useCallback(async () => {
    const nextId = getNextTrackId(1);
    if (nextId !== null) {
      await playTrackById(nextId);
    } else {
      ytAudioBridge.deactivate();
      await gorsAudio.pause();
      dispatch(setIsPlaying(false));
    }
  }, [dispatch, getNextTrackId, playTrackById]);

  const playPrev = useCallback(async () => {
    const state = store.getState().player;
    const active =
      state.currentTrackId !== null
        ? trackLookupRef.current.get(state.currentTrackId) ??
          state.catalog.find((t) => t.id === state.currentTrackId)
        : null;

    if (state.currentTimeSec > 3) {
      if (shouldUseIframeForTrack(active)) {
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
  }, [dispatch, getNextTrackId, playTrackById, shouldUseIframeForTrack, store]);

  const seekTo = useCallback(
    (seconds: number) => {
      const state = store.getState().player;
      const active =
        state.currentTrackId !== null
          ? trackLookupRef.current.get(state.currentTrackId) ??
            state.catalog.find((t) => t.id === state.currentTrackId)
          : null;
      if (shouldUseIframeForTrack(active)) {
        ytAudioBridge.seekTo(seconds);
      } else {
        gorsAudio.seek(seconds);
      }
      dispatch(setPlaybackProgress({ currentTimeSec: seconds }));
      persistCurrentSnapshot(true);
    },
    [dispatch, persistCurrentSnapshot, shouldUseIframeForTrack, store]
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

  // Sync volume, mute, speed, and DSP in real time across engines
  useEffect(() => {
    const custom = store.getState().customization;
    const isIframeActive =
      hasYouTubeStream(currentTrack, youtubeStreamingEnabled) &&
      (!hideVideoPlayer || (currentTrack ? fallbackToIframeTracksRef.current.has(currentTrack.id) : false));

    if (isIframeActive && custom.youtubeStreamingEnabled) {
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
    hideVideoPlayer,
    r128Enabled,
    targetLufs,
    speed,
    pitchSemitones,
    preservePitch,
    volume,
    muted,
    eqBandsDb,
    spatialWidth,
    store,
  ]);

  // Keep latest handlers in refs so Media Session OS buttons always run up-to-date logic
  const handlersRef = useRef({
    play: resumePlayback,
    pause: pausePlayback,
    prev: playPrev,
    next: playNext,
    seek: seekTo,
    persist: persistCurrentSnapshot,
  });
  handlersRef.current = {
    play: resumePlayback,
    pause: pausePlayback,
    prev: playPrev,
    next: playNext,
    seek: seekTo,
    persist: persistCurrentSnapshot,
  };

  // Bind HTML5 audio engine callbacks & full Media Session API once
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
        const active =
          activeId !== null
            ? trackLookupRef.current.get(activeId) ??
              state.catalog.find((t) => t.id === activeId)
            : null;
        if (active) {
          gorsAudio.updateMediaSessionPosition(
            timeSec,
            durationSec || state.durationSec || active.durationSec,
            state.speed
          );
        }

        handlersRef.current.persist(false);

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
        void handlersRef.current.next();
      },
      onError: (msg) => {
        const state = store.getState().player;
        const custom = store.getState().customization;
        const active =
          state.currentTrackId !== null
            ? trackLookupRef.current.get(state.currentTrackId) ??
              state.catalog.find((t) => t.id === state.currentTrackId)
            : null;

        // If direct HTML5 <audio> failed on a YouTube track, transparently fall back to YouTube IFrame once
        if (
          active &&
          hasYouTubeStream(active, custom.youtubeStreamingEnabled) &&
          !fallbackToIframeTracksRef.current.has(active.id)
        ) {
          fallbackToIframeTracksRef.current.add(active.id);
          ytAudioBridge.loadAndPlay(active.youtubeVideoId!, {
            volume: state.volume,
            muted: state.muted,
            speed: state.speed,
            startSeconds: state.currentTimeSec,
          });
          dispatch(
            setResolutionMeta({
              provider: 'youtube_data_api',
              notice: 'Switched to YouTube embed fallback',
            })
          );
          return;
        }

        dispatch(setIsBuffering(false));
        dispatch(setIsPlaying(false));
        dispatch(
          setResolutionMeta({
            provider: state.activeProvider,
            notice: msg,
          })
        );
      },
    });

    gorsAudio.bindMediaSessionHandlers({
      onPlay: () => void handlersRef.current.play(),
      onPause: () => void handlersRef.current.pause(),
      onPrev: () => void handlersRef.current.prev(),
      onNext: () => void handlersRef.current.next(),
      onSeek: (sec) => handlersRef.current.seek(sec),
      onSeekBackward: (offset) => {
        const cur = store.getState().player.currentTimeSec;
        handlersRef.current.seek(Math.max(0, cur - offset));
      },
      onSeekForward: (offset) => {
        const s = store.getState().player;
        const maxDur = s.durationSec || Number.MAX_SAFE_INTEGER;
        handlersRef.current.seek(Math.min(maxDur, s.currentTimeSec + offset));
      },
    });
  }, [dispatch, store]);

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
