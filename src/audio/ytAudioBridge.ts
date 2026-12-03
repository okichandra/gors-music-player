export interface YouTubePlayerControls {
  loadAndPlay: (
    videoId: string,
    opts?: { volume?: number; muted?: boolean; speed?: number }
  ) => void;
  play: () => void;
  pause: () => void;
  seekTo: (seconds: number) => void;
  setVolume: (volume01: number) => void;
  setMuted: (muted: boolean) => void;
  setPlaybackRate: (rate: number) => void;
}

class YouTubeAudioBridge {
  private controls: YouTubePlayerControls | null = null;
  private pendingLoad: {
    videoId: string;
    opts?: { volume?: number; muted?: boolean; speed?: number };
  } | null = null;

  public register(controls: YouTubePlayerControls) {
    this.controls = controls;
    if (this.pendingLoad) {
      const next = this.pendingLoad;
      this.pendingLoad = null;
      controls.loadAndPlay(next.videoId, next.opts);
    }
  }

  public unregister() {
    this.controls = null;
  }

  public loadAndPlay(
    videoId: string,
    opts?: { volume?: number; muted?: boolean; speed?: number }
  ) {
    if (this.controls) {
      this.pendingLoad = null;
      this.controls.loadAndPlay(videoId, opts);
    } else {
      this.pendingLoad = { videoId, opts };
    }
  }

  public play() {
    this.controls?.play();
  }

  public pause() {
    this.pendingLoad = null;
    this.controls?.pause();
  }

  public seekTo(seconds: number) {
    this.controls?.seekTo(seconds);
  }

  public setVolume(volume01: number) {
    this.controls?.setVolume(volume01);
  }

  public setMuted(muted: boolean) {
    this.controls?.setMuted(muted);
  }

  public setPlaybackRate(rate: number) {
    this.controls?.setPlaybackRate(rate);
  }
}

export const ytAudioBridge = new YouTubeAudioBridge();
