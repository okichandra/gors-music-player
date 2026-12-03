import React from 'react';
import {
  Check,
  Download,
  FileText,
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

export const PersistentPlayerBar: React.FC<PersistentPlayerBarProps> = ({
  currentTrack,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onToggleOffline,
}) => {
  const dispatch = useAppDispatch();
  const {
    isPlaying,
    isBuffering,
    currentTimeSec,
    durationSec,
    volume,
    muted,
    repeatMode,
    shuffle,
    activeProvider,
    offlineTrackIds,
    r128Enabled,
    targetLufs,
    activeView,
  } = useAppSelector((s) => s.player);

  if (!currentTrack) return null;

  const isOffline = offlineTrackIds.includes(currentTrack.id);
  const effectiveDur = durationSec || currentTrack.durationSec;

  const providerLabel =
    activeProvider === 'youtube_data_api'
      ? 'YouTube Data API'
      : activeProvider.replace(/_/g, ' ');

  const handleOpenPlayer = () => {
    dispatch(navigateView(activeView === 'player' ? 'discover' : 'player'));
  };

  return (
    <aside
      aria-label="Persistent Music Player"
      className="fixed bottom-[52px] md:bottom-0 inset-x-0 z-30 border-t border-white/[0.08] bg-[#0B0D10]/95 backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-4 px-4 py-2.5 sm:px-6">
        {/* Track Info — clicking cover or song title opens Standalone Player */}
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button
            type="button"
            onClick={handleOpenPlayer}
            aria-label={`Open standalone player for ${currentTrack.title}`}
            className="h-11 w-11 shrink-0 overflow-hidden rounded-lg border border-white/10 bg-[#0B0D10]"
          >
            <img
              src={currentTrack.album.coverUrl}
              alt={`${currentTrack.album.title} cover`}
              referrerPolicy="no-referrer"
              className="h-full w-full object-cover"
            />
          </button>

          <div className="min-w-0">
            <button
              type="button"
              onClick={handleOpenPlayer}
              className="block max-w-full truncate text-sm font-semibold text-[#F1F3F5] hover:underline text-left"
            >
              {currentTrack.title}
            </button>
            <div className="flex items-center gap-1.5 text-xs text-[#939BA6] truncate">
              <button
                type="button"
                onClick={() => dispatch(openArtistView(currentTrack.artist.slug))}
                className="hover:text-[#F1F3F5] truncate"
              >
                {currentTrack.artist.name}
              </button>
              <span className="hidden sm:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden sm:inline font-mono-tabular">
                {currentTrack.isrc}
              </span>
              <span className="hidden md:inline" aria-hidden="true">
                ·
              </span>
              <span className="hidden md:inline">{providerLabel}</span>
              {r128Enabled && (
                <>
                  <span className="hidden lg:inline" aria-hidden="true">
                    ·
                  </span>
                  <span className="hidden lg:inline font-mono-tabular">
                    {targetLufs.toFixed(0)} LUFS
                  </span>
                </>
              )}
            </div>
          </div>
        </div>

        {/* Center Transport & Progress */}
        <div className="flex flex-col items-center gap-1.5 sm:flex-1 sm:max-w-md">
          <div className="flex items-center gap-2 sm:gap-3">
            <button
              type="button"
              onClick={() => dispatch(toggleShuffle())}
              aria-label="Toggle shuffle"
              aria-pressed={shuffle}
              className={`hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                shuffle ? 'text-[#F1F3F5]' : 'text-[#939BA6] hover:text-[#F1F3F5]'
              }`}
              style={shuffle ? { color: 'var(--gors-accent)' } : undefined}
            >
              <Shuffle className="h-3.5 w-3.5" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              aria-label="Previous track"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#939BA6] hover:text-[#F1F3F5] transition-colors"
            >
              <SkipBack className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              aria-label={isPlaying ? 'Pause playback' : 'Play track'}
              className="inline-flex h-9 w-9 items-center justify-center rounded-full text-[#0B0D10] transition-opacity hover:opacity-90"
              style={{ backgroundColor: 'var(--gors-accent)' }}
            >
              {isBuffering ? (
                <span className="h-3.5 w-3.5 rounded-full border-2 border-[#0B0D10] border-t-transparent animate-spin" />
              ) : isPlaying ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              aria-label="Next track"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#939BA6] hover:text-[#F1F3F5] transition-colors"
            >
              <SkipForward className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() => dispatch(cycleRepeatMode())}
              aria-label={`Repeat mode: ${repeatMode}`}
              className="hidden sm:inline-flex h-8 w-8 items-center justify-center rounded-md text-[#939BA6] hover:text-[#F1F3F5] transition-colors"
              style={repeatMode !== 'off' ? { color: 'var(--gors-accent)' } : undefined}
            >
              {repeatMode === 'one' ? (
                <Repeat1 className="h-3.5 w-3.5" aria-hidden="true" />
              ) : (
                <Repeat className="h-3.5 w-3.5" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="hidden sm:flex w-full items-center gap-2">
            <span className="w-9 text-right text-[11px] font-mono-tabular text-[#939BA6]">
              {formatTimecode(currentTimeSec)}
            </span>
            <input
              type="range"
              aria-label="Seek playback position"
              min={0}
              max={effectiveDur}
              step={0.5}
              value={Math.min(currentTimeSec, effectiveDur)}
              onChange={(e) => onSeek(Number(e.target.value))}
              className="gors-slider w-full"
            />
            <span className="w-9 text-[11px] font-mono-tabular text-[#939BA6]">
              {formatTimecode(effectiveDur)}
            </span>
          </div>
        </div>

        {/* Right Controls: Lyrics next to Save + Volume */}
        <div className="flex sm:flex-1 items-center justify-end gap-2">
          <button
            type="button"
            onClick={() =>
              dispatch(navigateView(activeView === 'lyrics' ? 'discover' : 'lyrics'))
            }
            aria-label="Toggle live synced lyrics"
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/10 px-2.5 text-xs font-medium text-[#939BA6] hover:text-[#F1F3F5] hover:bg-white/[0.04] transition-colors"
            style={
              activeView === 'lyrics'
                ? { color: 'var(--gors-accent)', borderColor: 'var(--gors-accent)' }
                : undefined
            }
          >
            <FileText className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden sm:inline">Lyrics</span>
          </button>

          <button
            type="button"
            onClick={() => onToggleOffline(currentTrack.id)}
            aria-label={isOffline ? 'Remove offline copy' : 'Download track for offline listening'}
            className="inline-flex h-9 items-center gap-1.5 rounded-md border border-white/10 px-2.5 text-xs font-medium text-[#939BA6] hover:text-[#F1F3F5] hover:bg-white/[0.04] transition-colors"
            style={
              isOffline
                ? { color: 'var(--gors-accent)', borderColor: 'var(--gors-accent)' }
                : undefined
            }
          >
            {isOffline ? (
              <>
                <Check className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Offline</span>
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                <span className="hidden sm:inline">Save</span>
              </>
            )}
          </button>

          <button
            type="button"
            onClick={() => dispatch(toggleMute())}
            aria-label={muted ? 'Unmute audio' : 'Mute audio'}
            className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-md text-[#939BA6] hover:text-[#F1F3F5]"
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Volume2 className="h-4 w-4" aria-hidden="true" />
            )}
          </button>

          <input
            type="range"
            aria-label="Master volume"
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
