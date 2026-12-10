import React, { useEffect, useRef, useState } from 'react';
import { Languages, Music2, Sparkles } from 'lucide-react';
import {
  computeLyricCharState,
  computeLyricLineState,
  getLyricLineVisualParams,
  shouldUseLineByLineSync,
  type LyricLine,
} from '../core/audioMath';
import {
  computeWordTokenProgress,
  groupWordTokensForDisplay,
} from '../core/wordLyrics';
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

const LYRIC_LINE_TYPOGRAPHY =
  'font-display text-xl sm:text-2xl font-semibold leading-[1.38] tracking-tight';

export const LyricsView: React.FC<LyricsViewProps> = ({ currentTrack, onSeek }) => {
  const dispatch = useAppDispatch();
  const currentTimeSec = useAppSelector((s) => s.player.currentTimeSec);
  const lyricsMovingBlur = useAppSelector((s) => s.customization.lyricsMovingBlur);
  const animationSpeed = useAppSelector((s) => s.customization.animationSpeed);

  const [lines, setLines] = useState<LyricLine[]>([]);
  const [sourceLabel, setSourceLabel] = useState<string>('');
  const [sourceId, setSourceId] = useState<string>('');
  const [wordSynced, setWordSynced] = useState<boolean>(false);
  const [loading, setLoading] = useState(false);
  const [targetLang, setTargetLang] = useState('original');
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const activeLineRef = useRef<HTMLButtonElement | null>(null);
  const scrollRafRef = useRef<number | null>(null);
  const manualScrollUntilRef = useRef<number>(0);

  useEffect(() => {
    if (!currentTrack) return;
    let active = true;
    setLoading(true);
    setError(null);
    setTargetLang('original');
    setSourceLabel('');
    setSourceId('');
    setWordSynced(false);
    manualScrollUntilRef.current = 0;

    const params = new URLSearchParams({
      title: currentTrack.title,
      artist: currentTrack.artist.name,
      album: currentTrack.album.title,
      duration: String(Math.round(currentTrack.durationSec || 180)),
    });
    if (currentTrack.youtubeVideoId) {
      params.set('videoId', currentTrack.youtubeVideoId);
    }

    gorsFetch<{
      lines: LyricLine[];
      wordSynced?: boolean;
      source?: string;
      sourceLabel?: string;
    }>(`/api/lyrics/synced?${params.toString()}`)
      .then(async (res) => {
        if (!active) return;
        if (res.lines && res.lines.length > 0) {
          setLines(res.lines);
          setWordSynced(Boolean(res.wordSynced));
          setSourceId(res.source || '');
          setSourceLabel(res.sourceLabel || '');
          return;
        }
        const fallback = await gorsFetch<{
          lines: LyricLine[];
          wordSynced?: boolean;
          source?: string;
          sourceLabel?: string;
        }>(`/api/tracks/${currentTrack.id}/lyrics`).catch(() => ({
          lines: [],
          wordSynced: false,
          source: '',
          sourceLabel: '',
        }));
        if (active) {
          setLines(fallback.lines ?? []);
          setWordSynced(Boolean(fallback.wordSynced));
          setSourceId(fallback.source || '');
          setSourceLabel(fallback.sourceLabel || '');
        }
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
    currentTrack?.youtubeVideoId,
  ]);

  const { activeIndex, lineProgress } = computeLyricLineState(
    lines,
    currentTimeSec,
    currentTrack?.durationSec ?? 0
  );

  // Automatic fallback strategy when only LRCLIB line-level data exists
  const useLineByLineFallback = shouldUseLineByLineSync({
    lines,
    bpm: currentTrack?.bpm,
    explicitMode: 'auto',
  });

  // Silky exponential-damped row centering inside the lyrics scroll container
  useEffect(() => {
    const container = scrollContainerRef.current;
    const targetEl = activeLineRef.current;
    if (activeIndex < 0 || !container || !targetEl) return;
    if (Date.now() < manualScrollUntilRef.current) return;

    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }

    const containerRect = container.getBoundingClientRect();
    const targetRect = targetEl.getBoundingClientRect();
    const targetOffsetInContainer =
      targetRect.top - containerRect.top + container.scrollTop;
    const rawTargetTop =
      targetOffsetInContainer -
      container.clientHeight * 0.42 +
      targetEl.clientHeight / 2;
    const maxScroll = Math.max(0, container.scrollHeight - container.clientHeight);
    const targetTop = Math.max(0, Math.min(maxScroll, rawTargetTop));

    const reducedMotion =
      animationSpeed === 'reduced' ||
      (typeof window !== 'undefined' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    if (reducedMotion) {
      container.scrollTop = targetTop;
      return;
    }

    let lastTime = performance.now();
    const damping = animationSpeed === 'snappy' ? 9.5 : 6.2;

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const diff = targetTop - container.scrollTop;
      if (Math.abs(diff) <= 0.6) {
        container.scrollTop = targetTop;
        scrollRafRef.current = null;
        return;
      }
      const alpha = 1 - Math.exp(-damping * dt);
      container.scrollTop += diff * alpha;
      scrollRafRef.current = requestAnimationFrame(tick);
    };

    scrollRafRef.current = requestAnimationFrame(tick);

    return () => {
      if (scrollRafRef.current !== null) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = null;
      }
    };
  }, [activeIndex, animationSpeed, lines.length]);

  const handleManualScrollIntent = () => {
    manualScrollUntilRef.current = Date.now() + 2800;
    if (scrollRafRef.current !== null) {
      cancelAnimationFrame(scrollRafRef.current);
      scrollRafRef.current = null;
    }
  };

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
    <div className="mx-auto max-w-4xl space-y-4">
      {/* Transparent Header Over Full Blurred Album Cover Backdrop */}
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div className="flex items-center gap-4 min-w-0">
          {currentTrack.album.coverUrl ? (
            <div className="h-14 w-14 shrink-0 overflow-hidden rounded-2xl shadow-lg bg-white/10">
              <img
                src={currentTrack.album.coverUrl}
                alt={currentTrack.album.title}
                referrerPolicy="no-referrer"
                className={`h-full w-full object-cover ${
                  currentTrack.album.coverUrl.includes('ytimg.com') ? 'scale-[1.38]' : ''
                }`}
              />
            </div>
          ) : (
            <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white/[0.08] text-white/60">
              <Music2 className="h-5 w-5" aria-hidden="true" />
            </div>
          )}
          <div className="min-w-0">
            <h1 className="truncate font-display text-xl font-semibold text-white">
              {currentTrack.title}
            </h1>
            <p className="truncate text-xs text-white/75">{currentTrack.artist.name}</p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => dispatch(setLyricsMovingBlur(!lyricsMovingBlur))}
            aria-pressed={lyricsMovingBlur}
            className={`glass-pill inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-xs font-medium transition-colors ${
              lyricsMovingBlur ? 'text-white bg-white/15' : 'text-white/60 hover:text-white'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Focus Blur</span>
          </button>

          <label className="glass-pill relative inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs text-white hover:bg-white/15 transition-colors cursor-pointer">
            <Languages className="h-3.5 w-3.5 text-white/75 shrink-0" aria-hidden="true" />
            <select
              aria-label="Lyrics translation language"
              value={targetLang}
              onChange={(e) => void handleLanguageChange(e.target.value)}
              className="appearance-none bg-transparent pr-1 text-xs font-medium text-white focus:outline-none cursor-pointer"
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

      {translating && <p className="px-2 text-xs text-white/70">Translating lyrics...</p>}
      {error && <p className="px-2 text-xs text-red-300">{error}</p>}

      {loading ? (
        <div className="py-6 space-y-5">
          {[1, 2, 3, 4, 5].map((n) => (
            <div key={n} className="h-9 w-3/4 rounded-full bg-white/[0.08] animate-pulse" />
          ))}
        </div>
      ) : lines.length === 0 ? (
        <div className="py-16 text-center">
          <p className="text-sm text-white/70">
            No synced lyrics found for this song yet.
          </p>
        </div>
      ) : (
        <div
          ref={scrollContainerRef}
          onWheel={handleManualScrollIntent}
          onTouchStart={handleManualScrollIntent}
          data-testid="lyrics-moving-blur-list"
          data-sync-mode={wordSynced ? 'word' : useLineByLineFallback ? 'line' : 'char'}
          data-lyrics-source={sourceId || 'none'}
          style={{
            maskImage:
              'linear-gradient(to bottom, transparent 0%, black 8%, black 88%, transparent 100%)',
            WebkitMaskImage:
              'linear-gradient(to bottom, transparent 0%, black 8%, black 88%, transparent 100%)',
          }}
          className="no-scrollbar h-[calc(100dvh-250px)] min-h-[380px] overflow-y-auto px-1 sm:px-4 pt-10 pb-36 space-y-5"
        >
          {lines.map((line, index) => {
            const { isActive, opacity, blurPx } = getLyricLineVisualParams(
              index,
              activeIndex,
              lyricsMovingBlur
            );
            const translated =
              targetLang !== 'original' ? line.translations?.[targetLang] : undefined;
            const hasWordTiming = Boolean(line.words && line.words.length > 0);
            const wordGroups =
              isActive && !line.isInstrumental && hasWordTiming
                ? groupWordTokensForDisplay(line.words!)
                : [];
            const fallbackCharState =
              isActive && !line.isInstrumental && !hasWordTiming && !useLineByLineFallback
                ? computeLyricCharState(line.text, lineProgress)
                : { wordGroups: [], activeCharIndex: -1 };

            return (
              <button
                key={`${line.timeSec}-${index}`}
                ref={isActive ? activeLineRef : undefined}
                type="button"
                onClick={() => {
                  manualScrollUntilRef.current = 0;
                  onSeek(line.timeSec);
                }}
                aria-label={line.isInstrumental ? 'Instrumental break' : line.text}
                data-lyric-active={isActive ? 'true' : 'false'}
                data-lyric-instrumental={line.isInstrumental ? 'true' : 'false'}
                data-blur-px={blurPx}
                style={{
                  opacity: isActive ? 1 : opacity,
                  filter: !isActive && blurPx > 0 ? `blur(${blurPx}px)` : 'blur(0px)',
                }}
                className="block w-full bg-transparent border-0 px-2 py-2 text-left transition-[filter,opacity] duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] hover:!opacity-100 hover:!blur-none focus:outline-none"
              >
                <div className="space-y-1.5">
                  {line.isInstrumental ? (
                    <div
                      data-testid={isActive ? 'active-instrumental-line' : undefined}
                      className={`inline-flex items-center gap-2.5 py-2 transition-opacity duration-500 ${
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
                  ) : isActive && hasWordTiming ? (
                    <p
                      data-testid="active-lyric-line"
                      className={LYRIC_LINE_TYPOGRAPHY}
                    >
                      {wordGroups.map((group, gIdx) => (
                        <span
                          key={`${index}-wg-${gIdx}`}
                          className={`inline-block whitespace-nowrap mr-[0.28em] ${
                            group.isBackground ? 'text-base sm:text-lg font-medium opacity-85' : ''
                          }`}
                        >
                          {group.tokens.map(({ wordIndex, token }) => {
                            const { status, progress } = computeWordTokenProgress(
                              token,
                              currentTimeSec
                            );
                            const pct = Math.round(progress * 100);
                            const isLit = status === 'done' || status === 'active';

                            return (
                              <span
                                key={`${index}-wt-${wordIndex}`}
                                data-lyric-word-state={status}
                                className="inline-block transition-[filter,opacity] duration-300 ease-out"
                                style={
                                  status === 'done'
                                    ? {
                                        color: '#FFFFFF',
                                        opacity: 1,
                                        filter: 'blur(0px)',
                                      }
                                    : status === 'active'
                                    ? {
                                        backgroundImage: `linear-gradient(90deg, #FFFFFF 0%, #FFFFFF ${pct}%, rgba(255,255,255,0.42) ${Math.min(
                                          100,
                                          pct + 18
                                        )}%)`,
                                        WebkitBackgroundClip: 'text',
                                        WebkitTextFillColor: 'transparent',
                                        opacity: 1,
                                        filter: 'blur(0px)',
                                      }
                                    : {
                                        color: 'rgba(255, 255, 255, 0.38)',
                                        opacity: 0.5,
                                        filter: lyricsMovingBlur ? 'blur(2px)' : 'blur(0px)',
                                      }
                                }
                                data-lit={isLit ? 'true' : 'false'}
                              >
                                {token.text}
                              </span>
                            );
                          })}
                        </span>
                      ))}
                    </p>
                  ) : isActive && useLineByLineFallback ? (
                    <p
                      data-testid="active-lyric-line"
                      className={`${LYRIC_LINE_TYPOGRAPHY} text-white transition-colors duration-500`}
                    >
                      {line.text}
                    </p>
                  ) : isActive ? (
                    <p
                      data-testid="active-lyric-line"
                      className={LYRIC_LINE_TYPOGRAPHY}
                    >
                      {fallbackCharState.wordGroups.map((group, wordIdx) => (
                        <span
                          key={`${index}-w-${wordIdx}`}
                          className="inline-block whitespace-nowrap mr-[0.28em]"
                        >
                          {group.chars.map((char, charOffset) => {
                            const globalCharIdx = group.startCharIndex + charOffset;
                            const isLit = globalCharIdx <= fallbackCharState.activeCharIndex;
                            return (
                              <span
                                key={`${index}-c-${globalCharIdx}`}
                                data-lyric-char-lit={isLit ? 'true' : 'false'}
                                className="inline-block transition-[filter,opacity,color] duration-200 ease-out"
                                style={{
                                  color: isLit ? '#FFFFFF' : 'rgba(255, 255, 255, 0.38)',
                                  opacity: isLit ? 1 : 0.45,
                                  filter:
                                    !isLit && lyricsMovingBlur
                                      ? 'blur(2.2px)'
                                      : 'blur(0px)',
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
                    <p className={`${LYRIC_LINE_TYPOGRAPHY} text-white/55 transition-colors duration-500`}>
                      {line.text}
                    </p>
                  )}

                  {translated && !line.isInstrumental && (
                    <p
                      className={`text-sm transition-colors duration-500 ${
                        isActive ? 'text-white/95 font-medium' : 'text-white/50'
                      }`}
                    >
                      {translated}
                    </p>
                  )}
                </div>
              </button>
            );
          })}

          {sourceLabel && (
            <div className="pt-8 px-2 text-xs text-white/45">
              {sourceId === 'unison' ? (
                <a
                  href="https://unison.betterlyrics.org"
                  target="_blank"
                  rel="noreferrer"
                  className="hover:text-white/75 transition-colors"
                >
                  Word-synced lyrics via Unison
                </a>
              ) : (
                <span>
                  {wordSynced ? 'Word-synced' : 'Synced'} via {sourceLabel}
                </span>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
