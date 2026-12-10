import React, { useEffect, useRef } from 'react';
import { gorsAudio } from '../audio/gorsAudioEngine';
import { ytAudioBridge } from '../audio/ytAudioBridge';
import { youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { gorsFetch } from '../lib/apiClient';
import type { YouTubeSearchResponse } from '../server/youtubeDataApi';
import {
  setCurrentTrack,
  setIsBuffering,
  setIsPlaying,
  setPlaybackProgress,
  setResolutionMeta,
  upsertExternalTrack,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

interface YTPlayerInstance {
  loadVideoById: (videoId: string) => void;
  cueVideoById: (videoId: string) => void;
  playVideo: () => void;
  pauseVideo: () => void;
  seekTo: (seconds: number, allowSeekAhead: boolean) => void;
  setVolume: (volume: number) => void;
  mute: () => void;
  unMute: () => void;
  setPlaybackRate: (rate: number) => void;
  getCurrentTime: () => number;
  getDuration: () => number;
  getPlayerState: () => number;
  destroy: () => void;
}

declare global {
  interface Window {
    YT?: {
      Player: new (
        element: HTMLElement | string,
        options: {
          height: string | number;
          width: string | number;
          videoId?: string;
          playerVars?: Record<string, number | string>;
          events?: {
            onReady?: () => void;
            onStateChange?: (event: { data: number }) => void;
            onError?: (event: { data: number }) => void;
          };
        }
      ) => YTPlayerInstance;
      PlayerState?: {
        ENDED: number;
        PLAYING: number;
        PAUSED: number;
        BUFFERING: number;
      };
    };
    onYouTubeIframeAPIReady?: () => void;
  }
}

interface HiddenYouTubePlayerProps {
  currentTrack: TrackDTO | null;
  onEnded: () => void;
}

const YT_ERROR_MESSAGES: Record<number, string> = {
  2: 'Invalid YouTube video ID.',
  5: 'YouTube HTML5 player could not decode this stream.',
  100: 'This YouTube video was removed or marked private.',
  101: 'The video owner disabled embedded playback for this track.',
  150: 'The video owner disabled embedded playback for this track.',
};

/**
 * Mounts YouTube IFrame Player API in an audio-only container positioned within
 * viewport bounds (non-throttled on mobile browsers) when `hideVideoPlayer` is enabled.
 */
export const HiddenYouTubePlayer: React.FC<HiddenYouTubePlayerProps> = ({
  currentTrack,
  onEnded,
}) => {
  const dispatch = useAppDispatch();
  const youtubeStreamingEnabled = useAppSelector(
    (s) => s.customization.youtubeStreamingEnabled
  );
  const hideVideoPlayer = useAppSelector((s) => s.customization.hideVideoPlayer);
  const volume = useAppSelector((s) => s.player.volume);
  const muted = useAppSelector((s) => s.player.muted);
  const speed = useAppSelector((s) => s.player.speed);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const playerRef = useRef<YTPlayerInstance | null>(null);
  const readyRef = useRef(false);
  const pendingCommandRef = useRef<{
    videoId: string;
    opts?: { volume?: number; muted?: boolean; speed?: number; startSeconds?: number };
  } | null>(null);
  const fallbackAttemptedRef = useRef<Set<string>>(new Set());

  const currentTrackRef = useRef(currentTrack);
  currentTrackRef.current = currentTrack;

  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;

  const volumeRef = useRef(volume);
  volumeRef.current = volume;
  const mutedRef = useRef(muted);
  mutedRef.current = muted;
  const speedRef = useRef(speed);
  speedRef.current = speed;

  useEffect(() => {
    if (!youtubeStreamingEnabled) {
      ytAudioBridge.unregister();
      return;
    }

    let cancelled = false;
    let progressTimer: number | null = null;
    let scriptWaitTimer: number | null = null;

    const clearProgressTimer = () => {
      if (progressTimer !== null) {
        window.clearInterval(progressTimer);
        progressTimer = null;
      }
    };

    let lastReportedSec = -1;
    const startProgressTimer = () => {
      clearProgressTimer();
      progressTimer = window.setInterval(() => {
        if (!ytAudioBridge.isSessionActive()) {
          clearProgressTimer();
          return;
        }
        const p = playerRef.current;
        if (!p || !readyRef.current) return;
        try {
          const cur = p.getCurrentTime();
          const dur = p.getDuration();
          if (Number.isFinite(cur) && Math.abs(cur - lastReportedSec) >= 0.05) {
            lastReportedSec = cur;
            dispatch(
              setPlaybackProgress({
                currentTimeSec: cur,
                durationSec: Number.isFinite(dur) && dur > 0 ? dur : undefined,
              })
            );
            if (currentTrackRef.current) {
              gorsAudio.updateMediaSessionPosition(
                cur,
                Number.isFinite(dur) && dur > 0 ? dur : currentTrackRef.current.durationSec,
                speedRef.current
              );
            }
          }
        } catch {
          // Ignore transient player polling
        }
      }, 120);
    };

    const applyOpts = (
      p: YTPlayerInstance,
      opts?: { volume?: number; muted?: boolean; speed?: number; startSeconds?: number }
    ) => {
      const vol = opts?.volume ?? volumeRef.current;
      const isMuted = opts?.muted ?? mutedRef.current;
      const rate = opts?.speed ?? speedRef.current;
      try {
        p.setVolume(Math.round(vol * 100));
        if (isMuted) p.mute();
        else p.unMute();
        if (typeof p.setPlaybackRate === 'function') {
          p.setPlaybackRate(rate);
        }
      } catch {
        // Ignore transient option sync error
      }
    };

    const tryFallbackEmbed = async (failedTrack: TrackDTO) => {
      const failedVideoId = failedTrack.youtubeVideoId;
      if (!failedVideoId || fallbackAttemptedRef.current.has(failedVideoId)) {
        return false;
      }
      fallbackAttemptedRef.current.add(failedVideoId);

      try {
        const q = `${failedTrack.title} ${failedTrack.artist.name} audio`.trim();
        const res = await gorsFetch<YouTubeSearchResponse>(
          `/api/youtube/search?q=${encodeURIComponent(q)}&maxResults=5`
        );
        const alt = res.items.find(
          (item) => item.videoId && item.videoId !== failedVideoId
        );
        if (!alt || cancelled) return false;

        fallbackAttemptedRef.current.add(alt.videoId);
        const altTrack = youtubeItemToTrackDTO(alt);
        dispatch(upsertExternalTrack(altTrack));
        dispatch(setCurrentTrack({ trackId: altTrack.id, autoPlay: true }));
        dispatch(
          setResolutionMeta({
            provider: 'youtube_data_api',
            notice: 'Switched to embeddable audio version',
          })
        );

        if (playerRef.current && readyRef.current) {
          applyOpts(playerRef.current);
          playerRef.current.loadVideoById(alt.videoId);
          playerRef.current.playVideo();
        }
        return true;
      } catch {
        return false;
      }
    };

    const ensurePlayerCreated = (initialVideoId: string) => {
      if (cancelled || !containerRef.current || !window.YT?.Player || !initialVideoId) return;
      if (playerRef.current) return;

      const playerVars: Record<string, number | string> = {
        autoplay: 1,
        controls: 0,
        disablekb: 1,
        fs: 0,
        modestbranding: 1,
        playsinline: 1,
        rel: 0,
        enablejsapi: 1,
      };
      if (window.location.protocol === 'https:') {
        playerVars.origin = window.location.origin;
      }

      playerRef.current = new window.YT.Player(containerRef.current, {
        height: '120',
        width: '120',
        videoId: initialVideoId,
        playerVars,
        events: {
          onReady: () => {
            if (cancelled || !playerRef.current) return;
            readyRef.current = true;
            applyOpts(playerRef.current);
            if (pendingCommandRef.current) {
              const cmd = pendingCommandRef.current;
              pendingCommandRef.current = null;
              applyOpts(playerRef.current, cmd.opts);
              if (cmd.videoId !== initialVideoId) {
                playerRef.current.loadVideoById(cmd.videoId);
              }
              if (cmd.opts?.startSeconds && cmd.opts.startSeconds > 0.25) {
                playerRef.current.seekTo(cmd.opts.startSeconds, true);
              }
              playerRef.current.playVideo();
            } else if (ytAudioBridge.isSessionActive()) {
              playerRef.current.playVideo();
            }
          },
          onStateChange: (event) => {
            if (cancelled || !ytAudioBridge.isSessionActive()) return;
            const state = event.data;
            if (state === 1) {
              dispatch(setIsBuffering(false));
              dispatch(setIsPlaying(true));
              if (currentTrackRef.current) {
                gorsAudio.updateMediaSession(currentTrackRef.current, {
                  isPlaying: true,
                  durationSec: currentTrackRef.current.durationSec,
                  playbackRate: speedRef.current,
                });
              }
              startProgressTimer();
            } else if (state === 3) {
              dispatch(setIsBuffering(true));
            } else if (state === 2) {
              dispatch(setIsBuffering(false));
              dispatch(setIsPlaying(false));
              if (currentTrackRef.current) {
                gorsAudio.updateMediaSession(currentTrackRef.current, { isPlaying: false });
              }
              clearProgressTimer();
            } else if (state === 0) {
              clearProgressTimer();
              dispatch(setIsBuffering(false));
              dispatch(setIsPlaying(false));
              onEndedRef.current();
            }
          },
          onError: (event) => {
            clearProgressTimer();
            if (!ytAudioBridge.isSessionActive()) return;
            const failedTrack = currentTrackRef.current;
            const shouldTryFallback =
              failedTrack?.youtubeVideoId &&
              (event.data === 101 ||
                event.data === 150 ||
                event.data === 100 ||
                event.data === 5);

            if (shouldTryFallback && failedTrack) {
              void tryFallbackEmbed(failedTrack).then((switched) => {
                if (switched || cancelled) return;
                dispatch(setIsBuffering(false));
                dispatch(setIsPlaying(false));
                dispatch(
                  setResolutionMeta({
                    provider: 'youtube_data_api',
                    notice:
                      YT_ERROR_MESSAGES[event.data] ||
                      `YouTube playback error (code ${event.data}).`,
                  })
                );
              });
              return;
            }

            dispatch(setIsBuffering(false));
            dispatch(setIsPlaying(false));
            dispatch(
              setResolutionMeta({
                provider: 'youtube_data_api',
                notice:
                  YT_ERROR_MESSAGES[event.data] ||
                  `YouTube playback error (code ${event.data}).`,
              })
            );
          },
        },
      });
    };

    const loadScriptIfNeeded = () => {
      if (window.YT?.Player) {
        if (pendingCommandRef.current?.videoId) {
          ensurePlayerCreated(pendingCommandRef.current.videoId);
        }
        return;
      }

      if (!document.getElementById('gors-yt-iframe-api')) {
        const prevReady = window.onYouTubeIframeAPIReady;
        window.onYouTubeIframeAPIReady = () => {
          if (prevReady) prevReady();
          if (pendingCommandRef.current?.videoId) {
            ensurePlayerCreated(pendingCommandRef.current.videoId);
          }
        };
        const tag = document.createElement('script');
        tag.id = 'gors-yt-iframe-api';
        tag.src = 'https://www.youtube.com/iframe_api';
        tag.async = true;
        tag.onerror = () => {
          dispatch(setIsBuffering(false));
          dispatch(setIsPlaying(false));
          dispatch(
            setResolutionMeta({
              provider: 'youtube_data_api',
              notice: 'Unable to load YouTube IFrame Player API.',
            })
          );
        };
        document.head.appendChild(tag);
      } else {
        scriptWaitTimer = window.setInterval(() => {
          if (window.YT?.Player) {
            if (scriptWaitTimer !== null) {
              window.clearInterval(scriptWaitTimer);
              scriptWaitTimer = null;
            }
            if (pendingCommandRef.current?.videoId) {
              ensurePlayerCreated(pendingCommandRef.current.videoId);
            }
          }
        }, 120);
      }
    };

    if (!hideVideoPlayer) {
      loadScriptIfNeeded();
    }

    ytAudioBridge.register({
      loadAndPlay: (videoId, opts) => {
        if (!videoId) return;
        if (playerRef.current && readyRef.current) {
          applyOpts(playerRef.current, opts);
          playerRef.current.loadVideoById(videoId);
          if (opts?.startSeconds && opts.startSeconds > 0.25) {
            playerRef.current.seekTo(opts.startSeconds, true);
          }
          playerRef.current.playVideo();
        } else {
          pendingCommandRef.current = { videoId, opts };
          loadScriptIfNeeded();
        }
      },
      play: () => {
        if (playerRef.current && readyRef.current) {
          playerRef.current.playVideo();
        }
      },
      pause: () => {
        clearProgressTimer();
        if (playerRef.current && readyRef.current) {
          try {
            playerRef.current.pauseVideo();
          } catch {
            // Ignore pause when uninitialized
          }
        }
      },
      seekTo: (seconds) => {
        if (playerRef.current && readyRef.current) {
          playerRef.current.seekTo(Math.max(0, seconds), true);
        }
      },
      setVolume: (vol) => {
        if (playerRef.current && readyRef.current) {
          playerRef.current.setVolume(Math.round(vol * 100));
        }
      },
      setMuted: (isMuted) => {
        if (playerRef.current && readyRef.current) {
          if (isMuted) playerRef.current.mute();
          else playerRef.current.unMute();
        }
      },
      setPlaybackRate: (rate) => {
        if (
          playerRef.current &&
          readyRef.current &&
          typeof playerRef.current.setPlaybackRate === 'function'
        ) {
          playerRef.current.setPlaybackRate(rate);
        }
      },
    });

    return () => {
      cancelled = true;
      clearProgressTimer();
      if (scriptWaitTimer !== null) window.clearInterval(scriptWaitTimer);
      ytAudioBridge.unregister();
      if (playerRef.current) {
        try {
          playerRef.current.destroy();
        } catch {
          // Ignore destroy failure
        }
        playerRef.current = null;
        readyRef.current = false;
      }
    };
  }, [youtubeStreamingEnabled, dispatch]);

  if (!youtubeStreamingEnabled) return null;

  return (
    <div
      data-testid="hidden-youtube-video-container"
      data-video-hidden={hideVideoPlayer ? 'true' : 'false'}
      data-video-id={currentTrack?.youtubeVideoId || ''}
      aria-hidden="true"
      className={
        hideVideoPlayer
          ? 'fixed bottom-1 right-1 -z-20 h-16 w-16 overflow-hidden opacity-[0.004] pointer-events-none'
          : 'fixed bottom-20 right-4 z-20 h-28 w-48 overflow-hidden rounded-lg border border-white/10 bg-[#0B0D10]'
      }
    >
      <div ref={containerRef} />
    </div>
  );
};
