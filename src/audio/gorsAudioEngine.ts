import Hls from 'hls.js';
import {
  calculateR128GainDb,
  computePlaybackPitchRate,
  EQ_BANDS_HZ,
  equalPowerCrossfadeGains,
} from '../core/audioMath';
import type { TrackDTO } from '../store/playerSlice';

const OFFLINE_CACHE_NAME = 'gors-offline-audio-v1';

interface DeckNodes {
  audio: HTMLAudioElement;
  hls: Hls | null;
  source: MediaElementAudioSourceNode | null;
  gain: GainNode | null;
  loadedTrackId: number | null;
}

function inferImageMimeType(url: string): string {
  const lower = url.toLowerCase();
  if (lower.includes('.png')) return 'image/png';
  if (lower.includes('.webp')) return 'image/webp';
  if (lower.includes('.svg')) return 'image/svg+xml';
  return 'image/jpeg';
}

function needsWebAudioDSP(params: {
  track: TrackDTO | null;
  r128Enabled: boolean;
  targetLufs: number;
  eqBandsDb: number[];
  spatialWidth: number;
}): boolean {
  const hasEq = params.eqBandsDb.some((db) => Math.abs(db) > 0.05);
  const hasSpatial = Math.abs(params.spatialWidth - 0.25) > 0.02;
  if (hasEq || hasSpatial) return true;
  if (params.r128Enabled && params.track) {
    const calc = calculateR128GainDb(
      params.track.lufsIntegrated,
      params.targetLufs,
      params.track.truePeakDb
    );
    return Math.abs(calc.gainDb) > 0.35;
  }
  return false;
}

class GorsAudioEngine {
  private ctx: AudioContext | null = null;
  private eqFilters: BiquadFilterNode[] = [];
  private masterGain: GainNode | null = null;
  private r128Gain: GainNode | null = null;
  private stereoPanner: StereoPannerNode | null = null;
  private limiter: DynamicsCompressorNode | null = null;
  private analyser: AnalyserNode | null = null;
  private frequencyData: Uint8Array<ArrayBuffer> = new Uint8Array(new ArrayBuffer(64));

  private decks: [DeckNodes, DeckNodes];
  private activeDeckIndex: 0 | 1 = 0;
  private preloadedTrackId: number | null = null;
  private preloadedUrl: string | null = null;
  private crossfadeTimer: number | null = null;
  private lastPositionSyncMs = 0;
  private lastMetadataTrackId: number | null = null;

  private onProgressCb: ((timeSec: number, durationSec: number) => void) | null = null;
  private onEndedCb: (() => void) | null = null;
  private onErrorCb: ((message: string) => void) | null = null;

  constructor() {
    this.decks = [this.createDeck(0), this.createDeck(1)];
    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', () => {
        if (this.ctx && this.ctx.state === 'suspended' && !this.decks[this.activeDeckIndex].audio.paused) {
          void this.ctx.resume().catch(() => {});
        }
      });
    }
  }

  private mountAudioElement(audio: HTMLAudioElement) {
    if (typeof document === 'undefined') return;
    const attach = () => {
      if (!document.body) return;
      let host = document.getElementById('gors-audio-decks');
      if (!host) {
        host = document.createElement('div');
        host.id = 'gors-audio-decks';
        host.setAttribute('aria-hidden', 'true');
        host.style.position = 'fixed';
        host.style.width = '1px';
        host.style.height = '1px';
        host.style.opacity = '0';
        host.style.pointerEvents = 'none';
        host.style.overflow = 'hidden';
        host.style.bottom = '0';
        host.style.left = '0';
        document.body.appendChild(host);
      }
      if (!host.contains(audio)) {
        host.appendChild(audio);
      }
    };

    if (document.body) {
      attach();
    } else {
      document.addEventListener('DOMContentLoaded', attach, { once: true });
    }
  }

  private createDeck(index: 0 | 1): DeckNodes {
    const audio = typeof document !== 'undefined' ? document.createElement('audio') : new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';
    audio.setAttribute('playsinline', 'true');
    audio.setAttribute('webkit-playsinline', 'true');
    audio.setAttribute('x-webkit-airplay', 'allow');
    audio.setAttribute('data-gors-deck', String(index));

    this.mountAudioElement(audio);

    audio.addEventListener('timeupdate', () => {
      if (this.activeDeckIndex === index && this.onProgressCb) {
        this.onProgressCb(
          audio.currentTime || 0,
          Number.isFinite(audio.duration) ? audio.duration : 0
        );
      }
    });

    audio.addEventListener('ended', () => {
      if (this.activeDeckIndex === index && this.onEndedCb) {
        this.onEndedCb();
      }
    });

    audio.addEventListener('error', () => {
      if (this.activeDeckIndex === index && this.onErrorCb && audio.error) {
        this.onErrorCb(`Audio playback error (${audio.error.code})`);
      }
    });

    return { audio, hls: null, source: null, gain: null, loadedTrackId: null };
  }

  public setCallbacks(callbacks: {
    onProgress: (timeSec: number, durationSec: number) => void;
    onEnded: () => void;
    onError: (msg: string) => void;
  }) {
    this.onProgressCb = callbacks.onProgress;
    this.onEndedCb = callbacks.onEnded;
    this.onErrorCb = callbacks.onError;
  }

  private ensureAudioGraph() {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return;
    }

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

    ctx.addEventListener('statechange', () => {
      if (ctx.state === 'suspended' && !this.decks[this.activeDeckIndex].audio.paused) {
        void ctx.resume().catch(() => {});
      }
    });

    this.eqFilters = EQ_BANDS_HZ.map((freq) => {
      const filter = ctx.createBiquadFilter();
      filter.type = 'peaking';
      filter.frequency.value = freq;
      filter.Q.value = 1.35;
      filter.gain.value = 0;
      return filter;
    });

    this.r128Gain = ctx.createGain();
    this.r128Gain.gain.value = 1;

    this.stereoPanner = ctx.createStereoPanner();
    this.stereoPanner.pan.value = 0;

    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.0;
    this.limiter.knee.value = 2.0;
    this.limiter.ratio.value = 12.0;
    this.limiter.attack.value = 0.003;
    this.limiter.release.value = 0.12;

    this.masterGain = ctx.createGain();
    this.masterGain.gain.value = 0.85;

    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 128;
    this.frequencyData = new Uint8Array(new ArrayBuffer(this.analyser.frequencyBinCount));

    // Chain EQ -> R128 -> Stereo -> Limiter -> MasterGain -> Analyser -> Destination
    for (let i = 0; i < this.eqFilters.length - 1; i++) {
      this.eqFilters[i].connect(this.eqFilters[i + 1]);
    }
    this.eqFilters[this.eqFilters.length - 1].connect(this.r128Gain);
    this.r128Gain.connect(this.stereoPanner);
    this.stereoPanner.connect(this.limiter);
    this.limiter.connect(this.masterGain);
    this.masterGain.connect(this.analyser);
    this.analyser.connect(ctx.destination);

    for (const deck of this.decks) {
      try {
        deck.source = ctx.createMediaElementSource(deck.audio);
        deck.gain = ctx.createGain();
        deck.gain.gain.value = 1;
        deck.source.connect(deck.gain);
        deck.gain.connect(this.eqFilters[0]);
      } catch {
        // Ignore if media source already bound
      }
    }
  }

  private attachMediaUrl(deck: DeckNodes, url: string, useHls: boolean, trackId: number) {
    if (deck.hls) {
      deck.hls.destroy();
      deck.hls = null;
    }

    deck.loadedTrackId = trackId;
    if (useHls && url.includes('.m3u8') && Hls.isSupported()) {
      const hls = new Hls({
        enableWorker: true,
        lowLatencyMode: false,
      });
      hls.loadSource(url);
      hls.attachMedia(deck.audio);
      deck.hls = hls;
    } else {
      deck.audio.src = url;
      deck.audio.load();
    }
  }

  public hasActiveAudioLoadedFor(trackId: number): boolean {
    const active = this.decks[this.activeDeckIndex];
    return active.loadedTrackId === trackId && Boolean(active.audio.currentSrc || active.audio.src);
  }

  public getActiveAudioElement(): HTMLAudioElement {
    return this.decks[this.activeDeckIndex].audio;
  }

  public async playTrack(params: {
    track: TrackDTO;
    streamUrl: string;
    hlsMasterUrl: string;
    useHls: boolean;
    crossfadeSec: number;
    r128Enabled: boolean;
    targetLufs: number;
    speed: number;
    pitchSemitones: number;
    preservePitch: boolean;
    volume: number;
    muted: boolean;
    eqBandsDb: number[];
    spatialWidth: number;
    startTimeSec?: number;
  }) {
    // Only bind WebAudio createMediaElementSource when custom EQ/spatial/R128 DSP is engaged;
    // keeping native <audio> uncaptured prevents mobile OS background AudioContext suspension!
    if (
      this.ctx ||
      needsWebAudioDSP({
        track: params.track,
        r128Enabled: params.r128Enabled,
        targetLufs: params.targetLufs,
        eqBandsDb: params.eqBandsDb,
        spatialWidth: params.spatialWidth,
      })
    ) {
      this.ensureAudioGraph();
    }

    // Check offline Cache Storage first for zero-network playback
    const isHlsCapableManifest =
      params.useHls &&
      params.hlsMasterUrl.includes('.m3u8') &&
      !params.streamUrl.includes('/api/stream/') &&
      !params.streamUrl.includes('/api/youtube/stream/');
    let resolvedUrl = isHlsCapableManifest ? params.hlsMasterUrl : params.streamUrl;
    let isOfflineBlob = false;
    if ('caches' in window) {
      try {
        const cache = await caches.open(OFFLINE_CACHE_NAME);
        const cachedResp = await cache.match(`/offline-audio/${params.track.id}`);
        if (cachedResp) {
          const blob = await cachedResp.blob();
          resolvedUrl = URL.createObjectURL(blob);
          isOfflineBlob = true;
        }
      } catch {
        // Fallback to network signed URL
      }
    }

    const prevDeck = this.decks[this.activeDeckIndex];
    const nextDeckIndex: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
    const nextDeck = this.decks[nextDeckIndex];

    if (this.preloadedTrackId === params.track.id && this.preloadedUrl && !isOfflineBlob) {
      this.preloadedTrackId = null;
      this.preloadedUrl = null;
    } else {
      this.attachMediaUrl(
        nextDeck,
        resolvedUrl,
        isHlsCapableManifest && !isOfflineBlob,
        params.track.id
      );
    }

    this.activeDeckIndex = nextDeckIndex;
    this.applyDSP({
      track: params.track,
      r128Enabled: params.r128Enabled,
      targetLufs: params.targetLufs,
      speed: params.speed,
      pitchSemitones: params.pitchSemitones,
      preservePitch: params.preservePitch,
      volume: params.volume,
      muted: params.muted,
      eqBandsDb: params.eqBandsDb,
      spatialWidth: params.spatialWidth,
    });

    if (typeof params.startTimeSec === 'number' && params.startTimeSec > 0.25) {
      const targetSec = params.startTimeSec;
      const applyStartOffset = () => {
        try {
          nextDeck.audio.currentTime = targetSec;
        } catch {
          // Ignore seek before metadata ready
        }
      };
      if (nextDeck.audio.readyState >= 1) {
        applyStartOffset();
      } else {
        nextDeck.audio.addEventListener('loadedmetadata', applyStartOffset, { once: true });
      }
    }

    if (this.crossfadeTimer) {
      window.clearInterval(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }

    const doCrossfade =
      !prevDeck.audio.paused && params.crossfadeSec > 0 && prevDeck.gain && nextDeck.gain;
    if (doCrossfade && prevDeck.gain && nextDeck.gain) {
      nextDeck.gain.gain.value = 0;
      const steps = 20;
      const intervalMs = (params.crossfadeSec * 1000) / steps;
      let step = 0;
      await nextDeck.audio.play();
      this.crossfadeTimer = window.setInterval(() => {
        step += 1;
        const gains = equalPowerCrossfadeGains(step / steps);
        if (prevDeck.gain) prevDeck.gain.gain.value = gains.outgoingGain;
        if (nextDeck.gain) nextDeck.gain.gain.value = gains.incomingGain;
        if (step >= steps) {
          if (this.crossfadeTimer) window.clearInterval(this.crossfadeTimer);
          this.crossfadeTimer = null;
          prevDeck.audio.pause();
          if (prevDeck.gain) prevDeck.gain.gain.value = 1;
        }
      }, intervalMs);
    } else {
      prevDeck.audio.pause();
      if (nextDeck.gain) nextDeck.gain.gain.value = 1;
      await nextDeck.audio.play();
    }

    this.updateMediaSession(params.track, {
      isPlaying: true,
      currentTimeSec: params.startTimeSec || 0,
      durationSec: params.track.durationSec,
      playbackRate: params.speed,
    });
  }

  public preloadNext(trackId: number, url: string, useHls: boolean) {
    if (this.preloadedTrackId === trackId) return;
    const standbyIndex: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
    const standby = this.decks[standbyIndex];
    if (!standby.audio.paused) return;
    this.attachMediaUrl(standby, url, useHls, trackId);
    this.preloadedTrackId = trackId;
    this.preloadedUrl = url;
  }

  public async pause() {
    const active = this.decks[this.activeDeckIndex];
    active.audio.pause();
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
  }

  public async resume() {
    if (this.ctx && this.ctx.state === 'suspended') {
      await this.ctx.resume().catch(() => {});
    }
    const active = this.decks[this.activeDeckIndex];
    if (active.audio.src) {
      await active.audio.play();
      if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    }
  }

  public seek(seconds: number) {
    const active = this.decks[this.activeDeckIndex];
    if (Number.isFinite(seconds)) {
      const clamped = Math.max(0, seconds);
      active.audio.currentTime = clamped;
      this.updateMediaSessionPosition(
        clamped,
        Number.isFinite(active.audio.duration) ? active.audio.duration : 0,
        active.audio.playbackRate || 1,
        true
      );
    }
  }

  public applyDSP(params: {
    track: TrackDTO | null;
    r128Enabled: boolean;
    targetLufs: number;
    speed: number;
    pitchSemitones: number;
    preservePitch: boolean;
    volume: number;
    muted: boolean;
    eqBandsDb: number[];
    spatialWidth: number;
  }) {
    if (
      !this.ctx &&
      needsWebAudioDSP({
        track: params.track,
        r128Enabled: params.r128Enabled,
        targetLufs: params.targetLufs,
        eqBandsDb: params.eqBandsDb,
        spatialWidth: params.spatialWidth,
      })
    ) {
      this.ensureAudioGraph();
    }

    const active = this.decks[this.activeDeckIndex];
    const pitchCalc = computePlaybackPitchRate(
      params.speed,
      params.pitchSemitones,
      params.preservePitch
    );

    active.audio.playbackRate = pitchCalc.playbackRate;
    const audioAny = active.audio as HTMLAudioElement & { preservesPitch?: boolean };
    if (typeof audioAny.preservesPitch === 'boolean') {
      audioAny.preservesPitch = params.preservePitch;
    }

    if (this.eqFilters.length === params.eqBandsDb.length) {
      for (let i = 0; i < this.eqFilters.length; i++) {
        this.eqFilters[i].gain.value = params.eqBandsDb[i];
      }
    }

    if (this.r128Gain) {
      if (params.r128Enabled && params.track) {
        const calc = calculateR128GainDb(
          params.track.lufsIntegrated,
          params.targetLufs,
          params.track.truePeakDb
        );
        this.r128Gain.gain.value = calc.linearGain;
      } else {
        this.r128Gain.gain.value = 1;
      }
    }

    if (this.masterGain) {
      this.masterGain.gain.value = params.muted ? 0 : params.volume;
      active.audio.volume = 1;
    } else {
      active.audio.volume = params.muted ? 0 : params.volume;
    }

    if (this.stereoPanner) {
      this.stereoPanner.pan.value = (params.spatialWidth - 0.25) * 0.15;
    }
  }

  public getSpectrumLevels(barCount: number = 32): number[] {
    if (!this.analyser) {
      return new Array(barCount).fill(0.08);
    }
    this.analyser.getByteFrequencyData(this.frequencyData);
    const out: number[] = [];
    const step = Math.max(1, Math.floor(this.frequencyData.length / barCount));
    for (let i = 0; i < barCount; i++) {
      const val = this.frequencyData[Math.min(this.frequencyData.length - 1, i * step)] / 255;
      out.push(Math.max(0.06, val));
    }
    return out;
  }

  public updateMediaSession(
    track: TrackDTO,
    opts?: {
      isPlaying?: boolean;
      currentTimeSec?: number;
      durationSec?: number;
      playbackRate?: number;
    }
  ) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;

    if (this.lastMetadataTrackId !== track.id && typeof MediaMetadata !== 'undefined') {
      this.lastMetadataTrackId = track.id;
      const rawCover = (track.album.coverUrl || '').trim();
      const artwork: MediaImage[] = [];
      if (rawCover) {
        try {
          const absUrl = new URL(rawCover, window.location.origin).toString();
          const mimeType = inferImageMimeType(absUrl);
          artwork.push(
            { src: absUrl, sizes: '256x256', type: mimeType },
            { src: absUrl, sizes: '512x512', type: mimeType }
          );
        } catch {
          // Ignore malformed artwork URL
        }
      }

      try {
        navigator.mediaSession.metadata = new MediaMetadata({
          title: track.title || 'GORS Audio',
          artist: track.artist.name || 'Artist',
          album: track.album.title || 'GORS',
          artwork,
        });
      } catch {
        // Ignore MediaMetadata errors on older browsers
      }
    }

    if (typeof opts?.isPlaying === 'boolean') {
      navigator.mediaSession.playbackState = opts.isPlaying ? 'playing' : 'paused';
    }

    if (typeof opts?.durationSec === 'number' && opts.durationSec > 0) {
      this.updateMediaSessionPosition(
        opts.currentTimeSec ?? 0,
        opts.durationSec,
        opts.playbackRate ?? 1,
        true
      );
    }
  }

  public updateMediaSessionPosition(
    currentTimeSec: number,
    durationSec: number,
    playbackRate: number = 1,
    force: boolean = false
  ) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    if (typeof navigator.mediaSession.setPositionState !== 'function') return;
    if (!Number.isFinite(durationSec) || durationSec <= 0) return;

    const now = Date.now();
    if (!force && now - this.lastPositionSyncMs < 1000) return;
    this.lastPositionSyncMs = now;

    const safeDuration = Math.max(0.1, durationSec);
    const safePosition = Math.max(0, Math.min(safeDuration, currentTimeSec || 0));
    const safeRate = Number.isFinite(playbackRate) && playbackRate > 0 ? playbackRate : 1;

    try {
      navigator.mediaSession.setPositionState({
        duration: safeDuration,
        playbackRate: safeRate,
        position: safePosition,
      });
    } catch {
      // Ignore setPositionState errors on browsers with partial MediaSession support
    }
  }

  public bindMediaSessionHandlers(handlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrev: () => void;
    onNext: () => void;
    onSeek: (timeSec: number) => void;
    onSeekBackward?: (offsetSec: number) => void;
    onSeekForward?: (offsetSec: number) => void;
  }) {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    const trySet = (
      action: MediaSessionAction,
      handler: MediaSessionActionHandler | null
    ) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Action unsupported on this browser
      }
    };

    trySet('play', handlers.onPlay);
    trySet('pause', handlers.onPause);
    trySet('previoustrack', handlers.onPrev);
    trySet('nexttrack', handlers.onNext);
    trySet('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        handlers.onSeek(details.seekTime);
      }
    });
    trySet('seekbackward', (details) => {
      handlers.onSeekBackward?.(typeof details.seekOffset === 'number' ? details.seekOffset : 10);
    });
    trySet('seekforward', (details) => {
      handlers.onSeekForward?.(typeof details.seekOffset === 'number' ? details.seekOffset : 10);
    });
  }

  public async cacheTrackOffline(trackId: number, streamUrl: string): Promise<boolean> {
    if (!('caches' in window)) return false;
    const response = await fetch(streamUrl);
    if (!response.ok) return false;
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    await cache.put(`/offline-audio/${trackId}`, response);
    return true;
  }

  public async removeOfflineTrack(trackId: number): Promise<void> {
    if (!('caches' in window)) return;
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    await cache.delete(`/offline-audio/${trackId}`);
  }

  public async getCachedTrackIds(): Promise<number[]> {
    if (!('caches' in window)) return [];
    const cache = await caches.open(OFFLINE_CACHE_NAME);
    const keys = await cache.keys();
    return keys
      .map((req) => {
        const match = req.url.match(/\/offline-audio\/(\d+)/);
        return match ? Number(match[1]) : null;
      })
      .filter((id): id is number => id !== null && Number.isFinite(id));
  }
}

export const gorsAudio = new GorsAudioEngine();
