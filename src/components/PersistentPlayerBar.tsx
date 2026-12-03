import React from 'react';
import {
  Check,
  Download,
  FileText,
  Music2,
  Pause,
  Play,
  Repeat,
  Repeat1,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import {
  cycleRepeatMode,
  navigateView,
  openArtistView,
  openYouTubeArtist,
  setVolume,
  toggleMute,
  toggleShuffle,
  type TrackDTO,
} from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

interface PersistentPlayerBarProps {
  currentTrack: TrackDTO | null;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (sec: number) => void;
  onToggleOffline: (trackId: number) => void;
}

// Isolated time-tick subscriber so 300ms playback ticks never re-render the full player capsule
const MiniProgressScrubber: React.FC<{
  fallbackDurationSec: number;
  onSeek: (sec: number) => void;
}> = ({ fallbackDurationSec, onSeek }) => {
  const currentTimeSec = useAppSelector((s) => s.player.currentTimeSec);
  const durationSec = useAppSelector((s) => s.player.durationSec);
  const effectiveDur = durationSec || fallbackDurationSec;

  return (
    <div className="hidden sm:flex w-full items-center gap-2">
      <span className="w-9 text-right text-[11px] font-mono-tabular text-white/55">
        {formatTimecode(currentTimeSec)}
      </span>
      <input
        type="range"
        aria-label="Seek position"
        min={0}
        max={effectiveDur}
        step={0.5}
        value={Math.min(currentTimeSec, effectiveDur)}
        onChange={(e) => onSeek(Number(e.target.value))}
        className="gors-slider w-full"
      />
      <span className="w-9 text-[11px] font-mono-tabular text-white/55">
        {formatTimecode(effectiveDur)}
      </span>
    </div>
  );
};

export const PersistentPlayerBar: React.FC<PersistentPlayerBarProps> = ({
  currentTrack,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const isPlaying = useAppSelector((s) => s.player.isPlaying);
  const isBuffering = useAppSelector((s) => s.player.isBuffering);
  const volume = useAppSelector((s) => s.player.volume);
  const muted = useAppSelector((s) => s.player.muted);
  const repeatMode = useAppSelector((s) => s.player.repeatMode);
  const shuffle = useAppSelector((s) => s.player.shuffle);
  const offlineTrackIds = useAppSelector((s) => s.player.offlineTrackIds);
  const activeView = useAppSelector((s) => s.player.activeView);

  if (!currentTrack || activeView === 'player') return null;

  const isOffline = offlineTrackIds.includes(currentTrack.id);

  const handleOpenPlayer = () => {
    dispatch(navigateView('player'));
  };

  const handleOpenArtist = () => {
    if (currentTrack.youtubeVideoId) {
      dispatch(
        openYouTubeArtist({
          id: currentTrack.artist.slug || currentTrack.artist.name,
          channelId: '',
          name: currentTrack.artist.name,
          imageUrl: currentTrack.album.coverUrl,
        })
      );
    } else {
      dispatch(openArtistView(currentTrack.artist.slug));
    }
  };

  return (
    <aside
      aria-label="Music Player"
      className="glass-pill fixed bottom-[72px] inset-x-3 md:bottom-4 md:inset-x-6 lg:mx-auto lg:max-w-5xl z-30 rounded-full shadow-2xl"
    >
      <div className="flex items-center justify-between gap-3 sm:gap-5 px-3 py-1.5 sm:px-5 sm:py-2">
        {/* Track Info */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={handleOpenPlayer}
            aria-label={`Open player for ${currentTrack.title}`}
            className="h-10 w-10 shrink-0 overflow-hidden rounded-full bg-white/10"
          >
            {currentTrack.album.coverUrl ? (
              <img
                src={currentTrack.album.coverUrl}
                alt={currentTrack.title}
                referrerPolicy="no-referrer"
                className="h-full w-full object-cover"
              />
            ) : (
              <div className="flex h-full w-full items-center justify-center text-white/60">
                <Music2 className="h-4 w-4" aria-hidden="true" />
              </div>
            )}
          </button>

          <div className="min-w-0">
            <button
              type="button"
              onClick={handleOpenPlayer}
              className="block max-w-full truncate text-sm font-semibold text-white hover:opacity-85 text-left"
            >
              {currentTrack.title}
            </button>
            <button
              type="button"
              onClick={handleOpenArtist}
              className="block max-w-full truncate text-xs text-white/65 hover:text-white text-left"
            >
              {currentTrack.artist.name}
            </button>
          </div>
        </div>

        {/* Center Transport & Isolated Scrub */}
        <div className="flex flex-col items-center gap-1 sm:flex-1 sm:max-w-md">
          <div className="flex items-center gap-1 sm:gap-2.5">
            <button
              type="button"
              onClick={() => dispatch(toggleShuffle())}
              aria-label="Shuffle"
              aria-pressed={shuffle}
              className={`hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                shuffle ? 'bg-white/20 text-white' : 'text-white/60 hover:text-white'
              }`}
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full bg-white text-[#080A0F] transition-colors hover:bg-white/90"
            >
              {isBuffering ? (
                <span className="h-3.5 w-3.5 rounded-full border-2 border-[#080A0F] border-t-transparent animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next"
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-white/80 hover:bg-white/10 hover:text-white transition-colors"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => dispatch(cycleRepeatMode())}
              aria-label={`Repeat: ${repeatMode}`}
              className={`hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors ${
                repeatMode !== 'off'
                  ? 'bg-white/20 text-white'
                  : 'text-white/60 hover:text-white'
              }`}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          <MiniProgressScrubber
            fallbackDurationSec={currentTrack.durationSec}
            onSeek={onSeek}
          />
        </div>

        {/* Right Icon-Only Utility Pills & Volume */}
        <div className="flex sm:flex-1 items-center justify-end gap-1.5">
          <button
            type="button"
            onClick={() =>
              dispatch(navigateView(activeView === 'lyrics' ? 'discover' : 'lyrics'))
            }
            aria-label="Lyrics"
            title="Lyrics"
            className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
              activeView === 'lyrics'
                ? 'bg-white/25 text-white'
                : 'text-white/75 hover:bg-white/10 hover:text-white'
            }`}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
          </button>

          {!currentTrack.youtubeVideoId && (
            <button
              type="button"
              onClick={() => onToggleOffline(currentTrack.id)}
              aria-label={isOffline ? 'Remove offline copy' : 'Save offline'}
              title={isOffline ? 'Saved offline' : 'Save offline'}
              className={`inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors ${
                isOffline
                  ? 'bg-white/25 text-white'
                  : 'text-white/75 hover:bg-white/10 hover:text-white'
              }`}
            >
              {isOffline ? (
                <Check className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Download className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          )}

          <button
            type="button"
            onClick={() => dispatch(toggleMute())}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-full text-white/70 hover:bg-white/10 hover:text-white"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <input
            type="range"
            aria-label="Volume"
            min={0}
            max={1}
            step={0.02}
            value={muted ? 0 : volume}
            onChange={(e) => dispatch(setVolume(Number(e.target.value)))}
            className="gors-slider w-20 hidden md:block"
          />
        </div>
      </div>
    </aside>
  );
};
