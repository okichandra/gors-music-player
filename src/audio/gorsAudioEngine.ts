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

  private onProgressCb: ((timeSec: number, durationSec: number) => void) | null = null;
  private onEndedCb: (() => void) | null = null;
  private onErrorCb: ((message: string) => void) | null = null;

  constructor() {
    this.decks = [this.createDeck(0), this.createDeck(1)];
  }

  private createDeck(index: 0 | 1): DeckNodes {
    const audio = new Audio();
    audio.crossOrigin = 'anonymous';
    audio.preload = 'auto';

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

    return { audio, hls: null, source: null, gain: null };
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
        void this.ctx.resume();
      }
      return;
    }

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    this.ctx = ctx;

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

  private attachMediaUrl(deck: DeckNodes, url: string, useHls: boolean) {
    if (deck.hls) {
      deck.hls.destroy();
      deck.hls = null;
    }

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
  }) {
    this.ensureAudioGraph();

    // Check offline Cache Storage first for zero-network playback
    const isHlsCapableManifest = params.useHls && !params.streamUrl.includes('/api/stream/');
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
      this.attachMediaUrl(nextDeck, resolvedUrl, isHlsCapableManifest && !isOfflineBlob);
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

    if (this.crossfadeTimer) {
      window.clearInterval(this.crossfadeTimer);
      this.crossfadeTimer = null;
    }

    const doCrossfade = !prevDeck.audio.paused && params.crossfadeSec > 0 && prevDeck.gain && nextDeck.gain;
    if (doCrossfade && prevDeck.gain && nextDeck.gain) {
      nextDeck.gain.gain.value = 0;
      const steps = 20;
      const intervalMs = (params.crossfadeSec * 1000) / steps;
      let step = 0;
      await nextDeck.audio.play().catch(() => {});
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
      await nextDeck.audio.play().catch(() => {});
    }

    this.updateMediaSession(params.track);
  }

  public preloadNext(trackId: number, url: string, useHls: boolean) {
    if (this.preloadedTrackId === trackId) return;
    const standbyIndex: 0 | 1 = this.activeDeckIndex === 0 ? 1 : 0;
    const standby = this.decks[standbyIndex];
    if (!standby.audio.paused) return;
    this.attachMediaUrl(standby, url, useHls);
    this.preloadedTrackId = trackId;
    this.preloadedUrl = url;
  }

  public async pause() {
    const active = this.decks[this.activeDeckIndex];
    active.audio.pause();
    if ('mediaSession' in navigator) {
      navigator.mediaSession.playbackState = 'paused';
    }
  }

  public async resume() {
    this.ensureAudioGraph();
    const active = this.decks[this.activeDeckIndex];
    if (active.audio.src) {
      await active.audio.play().catch(() => {});
      if ('mediaSession' in navigator) {
        navigator.mediaSession.playbackState = 'playing';
      }
    }
  }

  public seek(seconds: number) {
    const active = this.decks[this.activeDeckIndex];
    if (Number.isFinite(seconds)) {
      active.audio.currentTime = Math.max(0, seconds);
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

  public updateMediaSession(track: TrackDTO) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title,
      artist: track.artist.name,
      album: track.album.title,
      artwork: [
        { src: track.album.coverUrl, sizes: '512x512', type: 'image/jpeg' },
      ],
    });
    navigator.mediaSession.playbackState = 'playing';
  }

  public bindMediaSessionHandlers(handlers: {
    onPlay: () => void;
    onPause: () => void;
    onPrev: () => void;
    onNext: () => void;
    onSeek: (timeSec: number) => void;
  }) {
    if (!('mediaSession' in navigator)) return;
    navigator.mediaSession.setActionHandler('play', handlers.onPlay);
    navigator.mediaSession.setActionHandler('pause', handlers.onPause);
    navigator.mediaSession.setActionHandler('previoustrack', handlers.onPrev);
    navigator.mediaSession.setActionHandler('nexttrack', handlers.onNext);
    navigator.mediaSession.setActionHandler('seekto', (details) => {
      if (typeof details.seekTime === 'number') {
        handlers.onSeek(details.seekTime);
      }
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
