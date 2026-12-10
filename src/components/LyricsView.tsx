import React, { useEffect, useRef, useState } from 'react';
import { Languages, Music2, Sparkles } from 'lucide-react';
import {
  computeLyricCharState,
  computeLyricLineState,
  getLyricLineVisualParams,
  shouldUseLineByLineSync,
  type LyricLine,
  type LyricSyncMode,
} from '../core/audioMath';
import { gorsFetch } from '../lib/apiClient';
import { setLyricsMovingBlur, setLyricsSyncMode } from '../store/customizationSlice';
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

const SYNC_MODES: Array<{ value: LyricSyncMode; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'line', label: 'Line' },
  { value: 'char', label: 'Chars' },
];

export const LyricsView: React.FC<LyricsViewProps> = ({ currentTrack, onSeek }) => {
  const dispatch = useAppDispatch();
  const currentTimeSec = useAppSelector((s) => s.player.currentTimeSec);
  const lyricsMovingBlur = useAppSelector((s) => s.customization.lyricsMovingBlur);
  const lyricsSyncMode = useAppSelector((s) => s.customization.lyricsSyncMode);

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
    setTargetLang('original');

    const params = new URLSearchParams({
      title: currentTrack.title,
      artist: currentTrack.artist.name,
      album: currentTrack.album.title,
      duration: String(Math.round(currentTrack.durationSec || 180)),
    });

    gorsFetch<{ lines: LyricLine[] }>(`/api/lyrics/lrclib?${params.toString()}`)
      .then(async (res) => {
        if (!active) return;
        if (res.lines && res.lines.length > 0) {
          setLines(res.lines);
          return;
        }
        const fallback = await gorsFetch<{ lines: LyricLine[] }>(
          `/api/tracks/${currentTrack.id}/lyrics`
        ).catch(() => ({ lines: [] }));
        if (active) setLines(fallback.lines ?? []);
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
  }, [
    currentTrack?.id,
    currentTrack?.title,
    currentTrack?.artist.name,
    currentTrack?.album.title,
    currentTrack?.durationSec,
  ]);

  const { activeIndex, lineProgress } = computeLyricLineState(
    lines,
    currentTimeSec,
    currentTrack?.durationSec ?? 0
  );

  const useLineByLine = shouldUseLineByLineSync({
    lines,
    bpm: currentTrack?.bpm,
    explicitMode: lyricsSyncMode,
  });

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
    if (!currentTrack || lang === 'original' || lines.length === 0) return;

    const alreadyPresent = lines.every((l) => l.translations && l.translations[lang]);
    if (alreadyPresent) return;

    setTranslating(true);
    setError(null);
    try {
      const res = await gorsFetch<{ lines: LyricLine[] }>('/api/lyrics/translate', {
        method: 'POST',
        body: JSON.stringify({ lines, targetLang: lang }),
      });
      setLines(res.lines);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Translation unavailable');
    } finally {
      setTranslating(false);
    }
  };

  if (!currentTrack) {
    return (
      <div className="mx-auto max-w-3xl py-20 text-center space-y-3">
        <Music2 className="mx-auto h-7 w-7 text-white/45" aria-hidden="true" />
        <p className="text-sm text-white/60">
          Play any song to view live synced lyrics.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-8 pb-36">
      {/* Transparent Header with Floating Pill Controls */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5">
        <div className="flex items-center gap-4 min-w-0">
          {currentTrack.album.coverUrl ? (
            <img
              src={currentTrack.album.coverUrl}
              alt={currentTrack.album.title}
              referrerPolicy="no-referrer"
              className="h-14 w-14 shrink-0 rounded-2xl object-cover"
            />
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/[0.06] text-white/60">
              <Music2 className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-semibold text-white">
              {currentTrack.title}
            </h1>
            <p className="truncate text-xs text-white/60">{currentTrack.artist.name}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div
            role="group"
            aria-label="Lyrics sync mode"
            className="glass-pill inline-flex h-9 items-center rounded-full p-1"
          >
            {SYNC_MODES.map((m) => (
              <button
                key={m.value}
                type="button"
                onClick={() => dispatch(setLyricsSyncMode(m.value))}
                aria-pressed={lyricsSyncMode === m.value}
                className={`rounded-full px-3 py-1 text-xs font-medium transition-colors ${
                  lyricsSyncMode === m.value
                    ? 'bg-white/20 text-white'
                    : 'text-white/55 hover:text-white'
                }`}
              >
                {m.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => dispatch(setLyricsMovingBlur(!lyricsMovingBlur))}
            aria-pressed={lyricsMovingBlur}
            className={`glass-pill inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-colors ${
              lyricsMovingBlur ? 'text-white' : 'text-white/55 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Focus Blur</span>
          </button>

          <label className="glass-pill inline-flex h-9 items-center gap-2 rounded-full px-3.5 text-xs text-white">
            <Languages className="h-3.5 w-3.5 text-white/70" aria-hidden="true" />
            <select
              aria-label="Lyrics translation language"
              value={targetLang}
              onChange={(e) => void handleLanguageChange(e.target.value)}
              className="bg-transparent text-xs font-medium text-white focus:outline-none cursor-pointer"
            >
              {LANGUAGES.map((lang) => (
                <option key={lang.code} value={lang.code} className="bg-[#121620] text-white">
                  {lang.label}
                </option>
              ))}
            </select>
          </label>
        </div>
      </div>

      {translating && <p className="px-2 text-xs text-white/65">Translating lyrics...</p>}
      {error && <p className="px-2 text-xs text-red-300">{error}</p>}

      {loading ? (
        <div className="py-6 space-y-5">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-9 w-3/4 rounded-full bg-white/[0.06] animate-pulse" />
          ))}
        </div>
      ) : lines.length === 0 ? (
        <div className="py-16 text-center">
          <p className="text-sm text-white/60">
            No synced lyrics found for this song yet.
          </p>
        </div>
      ) : (
        <div
          data-testid="lyrics-moving-blur-list"
          data-sync-mode={useLineByLine ? 'line' : 'char'}
          className="px-1 py-4 sm:px-4 space-y-4"
        >
          {lines.map((line, index) => {
            const { isActive, opacity, blurPx } = getLyricLineVisualParams(
              index,
              activeIndex,
              lyricsMovingBlur
            );
            const translated =
              targetLang !== 'original' ? line.translations?.[targetLang] : undefined;
            const { wordGroups, activeCharIndex } =
              isActive && !line.isInstrumental && !useLineByLine
                ? computeLyricCharState(line.text, lineProgress)
                : { wordGroups: [], activeCharIndex: -1 };

            return (
              <button
                key={`${line.timeSec}-${index}`}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                onClick={() => onSeek(line.timeSec)}
                aria-label={line.isInstrumental ? 'Instrumental break' : line.text}
                data-lyric-active={isActive ? 'true' : 'false'}
                data-lyric-instrumental={line.isInstrumental ? 'true' : 'false'}
                data-blur-px={blurPx}
                style={{
                  opacity: isActive ? 1 : opacity,
                  filter: !isActive && blurPx > 0 ? `blur(${blurPx}px)` : 'blur(0px)',
                }}
                className="block w-full bg-transparent border-0 px-2 py-2 text-left transition-[filter,opacity] duration-500 ease-out hover:!opacity-100 hover:!blur-none focus:outline-none"
              >
                <div className="space-y-1.5">
                  {line.isInstrumental ? (
                    <div
                      data-testid={isActive ? 'active-instrumental-line' : undefined}
                      className={`inline-flex items-center gap-2.5 py-2 ${
                        isActive ? 'opacity-100' : 'opacity-65'
                      }`}
                    >
                      {[0, 1, 2].map((dotIdx) => (
                        <span
                          key={dotIdx}
                          className={`inline-block rounded-full bg-white ${
                            isActive ? 'h-2.5 w-2.5 gors-inst-dot' : 'h-1.5 w-1.5 opacity-60'
                          }`}
                          style={
                            isActive
                              ? { animationDelay: `${dotIdx * 240}ms` }
                              : undefined
                          }
                        />
                      ))}
                    </div>
                  ) : isActive && useLineByLine ? (
                    <p
                      data-testid="active-lyric-line"
                      className="font-display text-xl sm:text-2xl font-semibold leading-snug tracking-tight text-white transition-colors duration-300"
                    >
                      {line.text}
                    </p>
                  ) : isActive ? (
                    <p
                      data-testid="active-lyric-line"
                      className="font-display text-xl sm:text-2xl font-semibold leading-snug tracking-tight"
                    >
                      {wordGroups.map((group, wordIdx) => (
                        <span
                          key={`${index}-w-${wordIdx}`}
                          className="inline-block whitespace-nowrap mr-[0.28em]"
                        >
                          {group.chars.map((char, charOffset) => {
                            const globalCharIdx = group.startCharIndex + charOffset;
                            const isLit = globalCharIdx <= activeCharIndex;
                            return (
                              <span
                                key={`${index}-c-${globalCharIdx}`}
                                data-lyric-char-lit={isLit ? 'true' : 'false'}
                                className={`inline-block transition-[filter,opacity,color,transform] duration-200 ${
                                  isLit ? 'gors-char-rise' : ''
                                }`}
                                style={{
                                  color: isLit ? '#FFFFFF' : 'rgba(255, 255, 255, 0.36)',
                                  opacity: isLit ? 1 : 0.42,
                                  filter:
                                    !isLit && lyricsMovingBlur
                                      ? 'blur(2.6px)'
                                      : 'blur(0px)',
                                  transform: isLit
                                    ? undefined
                                    : 'translate3d(0, 4px, 0)',
                                }}
                              >
                                {char}
                              </span>
                            );
                          })}
                        </span>
                      ))}
                    </p>
                  ) : (
                    <p className="font-display text-xl sm:text-2xl font-medium leading-snug text-white/55">
                      {line.text}
                    </p>
                  )}

                  {translated && !line.isInstrumental && (
                    <p
                      className={`text-sm ${
                        isActive ? 'text-white/95 font-medium' : 'text-white/45'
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
