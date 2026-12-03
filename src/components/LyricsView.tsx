import React, { useEffect, useRef, useState } from 'react';
import { Languages, Sparkles } from 'lucide-react';
import {
  computeLyricLineState,
  formatTimecode,
  getLyricLineVisualParams,
  type LyricLine,
} from '../core/audioMath';
import { gorsFetch } from '../lib/apiClient';
import { setLyricsMovingBlur } from '../store/customizationSlice';
import type { TrackDTO } from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

interface LyricsViewProps {
  currentTrack: TrackDTO | null;
  onSeek: (sec: number) => void;
}

const LANGUAGES = [
  { code: 'original', label: 'Original' },
  { code: 'es', label: 'Spanish' },
  { code: 'ja', label: 'Japanese' },
  { code: 'de', label: 'German' },
  { code: 'fr', label: 'French' },
  { code: 'ko', label: 'Korean' },
];

export const LyricsView: React.FC<LyricsViewProps> = ({ currentTrack, onSeek }) => {
  const dispatch = useAppDispatch();
  const currentTimeSec = useAppSelector((s) => s.player.currentTimeSec);
  const lyricsMovingBlur = useAppSelector((s) => s.customization.lyricsMovingBlur);

  const [lines, setLines] = useState<LyricLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [targetLang, setTargetLang] = useState('original');
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!currentTrack) return;
    let active = true;
    setLoading(true);
    setError(null);
    gorsFetch<{ lines: LyricLine[] }>(`/api/tracks/${currentTrack.id}/lyrics`)
      .then((res) => {
        if (active) setLines(res.lines);
      })
      .catch(() => {
        if (active) setLines([]);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentTrack]);

  const { activeIndex, lineProgress } = computeLyricLineState(
    lines,
    currentTimeSec,
    currentTrack?.durationSec ?? 0
  );

  // Smoothly keep the active lyric line centered during playback
  useEffect(() => {
    if (activeIndex >= 0 && activeLineRef.current) {
      activeLineRef.current.scrollIntoView({
        behavior: 'smooth',
        block: 'center',
      });
    }
  }, [activeIndex]);

  const handleLanguageChange = async (lang: string) => {
    setTargetLang(lang);
    if (!currentTrack || lang === 'original') return;

    const alreadyPresent = lines.every((l) => l.translations && l.translations[lang]);
    if (alreadyPresent) return;

    setTranslating(true);
    try {
      const res = await gorsFetch<{ lines: LyricLine[] }>(
        `/api/tracks/${currentTrack.id}/translate`,
        {
          method: 'POST',
          body: JSON.stringify({ targetLang: lang }),
        }
      );
      setLines(res.lines);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation failed');
    } finally {
      setTranslating(false);
    }
  };

  if (!currentTrack) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16 text-center text-sm text-[#939BA6]">
        Start playing a track to view time-synced lyrics and translations.
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-center gap-3">
          <img
            src={currentTrack.album.coverUrl}
            alt={currentTrack.album.title}
            referrerPolicy="no-referrer"
            className="h-12 w-12 rounded-lg object-cover border border-white/10"
          />
          <div>
            <h1 className="font-display text-xl font-semibold text-[#F1F3F5]">
              {currentTrack.title}
            </h1>
            <p className="text-xs text-[#939BA6]">
              {currentTrack.artist.name} · {currentTrack.album.title}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => dispatch(setLyricsMovingBlur(!lyricsMovingBlur))}
            aria-pressed={lyricsMovingBlur}
            className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
              lyricsMovingBlur
                ? 'border-white/20 bg-[#1B2029] text-[#F1F3F5]'
                : 'border-white/10 bg-[#14181F] text-[#939BA6]'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Moving Blur: {lyricsMovingBlur ? 'On' : 'Off'}</span>
          </button>

          <label className="flex items-center gap-2 text-xs text-[#939BA6]">
            <Languages className="h-4 w-4" aria-hidden="true" />
            <span>Translation</span>
            <select
              aria-label="Lyrics translation language"
              value={targetLang}
              onChange={(e) => void handleLanguageChange(e.target.value)}
              className="rounded-lg border border-white/12 bg-[#14181F] px-3 py-1.5 text-xs font-medium text-[#F1F3F5]"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code}>
                  {lang.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {translating && (
        <p className="text-xs text-[#939BA6]">Translating lyrics...</p>
      )}
      {error && <p className="text-xs text-red-300">{error}</p>}

      {loading ? (
        <div className="space-y-3">
          {[1, 2, 3, 4].map((n) => (
            <div key={n} className="h-10 rounded-lg bg-[#14181F] animate-pulse" />
          ))}
        </div>
      ) : lines.length === 0 ? (
        <p className="py-12 text-center text-sm text-[#939BA6]">
          No synced lyrics available for this recording.
        </p>
      ) : (
        <div
          data-testid="lyrics-moving-blur-list"
          className="space-y-4 py-8"
        >
          {lines.map((line, index) => {
            const { isActive, opacity, blurPx } = getLyricLineVisualParams(
              index,
              activeIndex,
              lyricsMovingBlur
            );
            const translated =
              targetLang !== 'original' ? line.translations?.[targetLang] : undefined;
            const chars = Array.from(line.text);
            const litCharCount = isActive
              ? Math.max(1, Math.round(chars.length * lineProgress))
              : 0;

            return (
              <button
                key={`${line.timeSec}-${index}`}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                onClick={() => onSeek(line.timeSec)}
                data-lyric-active={isActive ? 'true' : 'false'}
                data-blur-px={blurPx}
                style={{
                  opacity,
                  filter: blurPx > 0 ? `blur(${blurPx}px)` : 'blur(0px)',
                }}
                className={`group flex w-full items-start gap-4 rounded-xl px-5 py-3.5 text-left transition-[filter,opacity,transform,background-color] duration-500 ease-out hover:!opacity-100 hover:!blur-none ${
                  isActive
                    ? 'bg-[#14181F] border border-white/[0.08] translate-x-1'
                    : 'hover:bg-[#14181F]/60'
                }`}
              >
                <span className="mt-1.5 w-10 shrink-0 text-xs font-mono-tabular text-[#939BA6]">
                  {formatTimecode(line.timeSec)}
                </span>

                <div className="space-y-1.5 min-w-0 flex-1">
                  {isActive ? (
                    <p
                      data-testid="active-lyric-line"
                      className="font-display text-2xl sm:text-3xl font-bold leading-snug tracking-tight"
                    >
                      {chars.map((char, charIdx) => (
                        <span
                          key={charIdx}
                          className="transition-colors duration-150"
                          style={{
                            color:
                              charIdx < litCharCount
                                ? 'var(--gors-accent)'
                                : 'rgba(241, 243, 245, 0.36)',
                          }}
                        >
                          {char}
                        </span>
                      ))}
                    </p>
                  ) : (
                    <p className="font-display text-lg sm:text-xl font-normal leading-snug text-[#F1F3F5]">
                      {line.text}
                    </p>
                  )}

                  {translated && (
                    <p
                      className={`text-sm ${
                        isActive ? 'text-[#F1F3F5]/90 font-medium' : 'text-[#939BA6]'
                      }`}
                    >
                      {translated}
                    </p>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
