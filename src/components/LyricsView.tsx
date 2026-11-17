import React, { useEffect, useState } from 'react';
import { Languages } from 'lucide-react';
import { findActiveLyricIndex, formatTimecode, type LyricLine } from '../core/audioMath';
import { gorsFetch } from '../lib/apiClient';
import type { TrackDTO } from '../store/playerSlice';
import { useAppSelector } from '../store/store';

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
  const currentTimeSec = useAppSelector((s) => s.player.currentTimeSec);
  const [lines, setLines] = useState<LyricLine[]>([]);
  const [loading, setLoading] = useState(false);
  const [targetLang, setTargetLang] = useState('original');
  const [translating, setTranslating] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!currentTrack) return;
    let active = true;
    setLoading(true);
    setError(null);
    gorsFetch<{ lines: LyricLine[] }>(`/api/tracks/${currentTrack.id}/lyrics`)
      .then((res) => {
        if (active) setLines(res.lines);
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Unable to load lyrics');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [currentTrack]);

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

  const activeIndex = findActiveLyricIndex(lines, currentTimeSec);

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
          No synced lyrics available for this instrumental recording.
        </p>
      ) : (
        <div className="space-y-3 py-4">
          {lines.map((line, index) => {
            const isActive = index === activeIndex;
            const translated =
              targetLang !== 'original' ? line.translations?.[targetLang] : undefined;

            return (
              <button
                key={`${line.timeSec}-${index}`}
                type="button"
                onClick={() => onSeek(line.timeSec)}
                className={`flex w-full items-start gap-4 rounded-lg px-4 py-3 text-left transition-colors ${
                  isActive ? 'bg-[#1B2029]' : 'hover:bg-[#14181F]'
                }`}
              >
                <span className="mt-1 w-10 shrink-0 text-xs font-mono-tabular text-[#939BA6]">
                  {formatTimecode(line.timeSec)}
                </span>
                <div className="space-y-1">
                  <p
                    className={`font-display text-lg sm:text-xl leading-snug transition-colors ${
                      isActive ? 'font-semibold text-[#F1F3F5]' : 'text-[#939BA6]'
                    }`}
                    style={isActive ? { color: 'var(--gors-accent)' } : undefined}
                  >
                    {line.text}
                  </p>
                  {translated && (
                    <p className="text-sm text-[#F1F3F5]/80">{translated}</p>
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
