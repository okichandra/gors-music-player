import type { LyricWordTiming, ParsedLyricLine } from './lrclib';

export interface ParsedWordLyricsResult {
  synced: boolean;
  wordSynced: boolean;
  lines: ParsedLyricLine[];
}

function decodeXmlEntities(raw: string): string {
  return raw
    .replace(/&amp;/g, '&')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&#(\d+);/g, (_m, code) => String.fromCharCode(Number(code)));
}

/**
 * Parses TTML timestamps ("27.395", "0:27.440", "1:02:03.400", "27395ms") into seconds.
 */
export function parseTtmlTimestampSec(raw: string | undefined | null): number | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  if (trimmed.endsWith('ms')) {
    const ms = Number(trimmed.slice(0, -2));
    return Number.isFinite(ms) ? Math.round((ms / 1000) * 1000) / 1000 : null;
  }

  if (trimmed.endsWith('s')) {
    const s = Number(trimmed.slice(0, -1));
    return Number.isFinite(s) ? Math.round(s * 1000) / 1000 : null;
  }

  const parts = trimmed.split(':');
  if (parts.length === 1) {
    const sec = Number(parts[0]);
    return Number.isFinite(sec) ? Math.round(sec * 1000) / 1000 : null;
  }
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (!Number.isFinite(mins) || !Number.isFinite(secs)) return null;
    return Math.round((mins * 60 + secs) * 1000) / 1000;
  }
  if (parts.length === 3) {
    const hrs = Number(parts[0]);
    const mins = Number(parts[1]);
    const secs = Number(parts[2]);
    if (!Number.isFinite(hrs) || !Number.isFinite(mins) || !Number.isFinite(secs)) return null;
    return Math.round((hrs * 3600 + mins * 60 + secs) * 1000) / 1000;
  }
  return null;
}

function getAttr(attrStr: string, names: string[]): string | undefined {
  for (const name of names) {
    const re = new RegExp(`(?:^|\\s)${name.replace(/:/g, ':')}\\s*=\\s*"([^"]*)"`, 'i');
    const match = attrStr.match(re);
    if (match) return match[1];
  }
  return undefined;
}

function insertInstrumentalBreaks(lines: ParsedLyricLine[]): ParsedLyricLine[] {
  if (lines.length === 0) return [];
  const sorted = lines.slice().sort((a, b) => a.timeSec - b.timeSec);
  const output: ParsedLyricLine[] = [];

  for (let i = 0; i < sorted.length; i++) {
    const cur = sorted[i];
    const prev = output[output.length - 1];
    if (prev && !prev.isInstrumental && !cur.isInstrumental) {
      const prevEnd =
        prev.words && prev.words.length > 0
          ? prev.words[prev.words.length - 1].endSec
          : prev.timeSec + 3.5;
      if (cur.timeSec - prevEnd >= 6.0) {
        output.push({
          timeSec: Math.round((prevEnd + 0.6) * 100) / 100,
          text: '',
          isInstrumental: true,
        });
      }
    }
    output.push(cur);
  }

  return output;
}

/**
 * Parses Apple/BetterLyrics/Unison TTML XML into timed vocal lines with word/syllable spans.
 */
export function parseWordSyncedTtml(ttml: string): ParsedWordLyricsResult {
  if (!ttml || typeof ttml !== 'string' || !ttml.includes('<p')) {
    return { synced: false, wordSynced: false, lines: [] };
  }

  const lines: ParsedLyricLine[] = [];
  let hasWordTimings = false;

  // Extract <p ...>...</p> blocks cleanly
  const pRegex = /<p\b([^>]*)>([\s\S]*?)<\/p>/gi;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(ttml)) !== null) {
    const pAttrs = pMatch[1] || '';
    const inner = pMatch[2] || '';
    const pBegin = parseTtmlTimestampSec(getAttr(pAttrs, ['begin'])) ?? 0;
    const pEnd = parseTtmlTimestampSec(getAttr(pAttrs, ['end']));

    // Match innermost timed <span> tokens (handles optional wrapper spans cleanly)
    const spanRegex = /<span\b([^>]*)>([\s\S]*?)<\/span>/gi;
    const rawTokens: Array<{
      text: string;
      begin: number;
      end: number;
      isBg: boolean;
      spaceAfter: boolean;
    }> = [];

    // Strip outer x-bg wrapper tags while keeping a marker on inner timed spans
    const normalizedInner = inner.replace(
      /<span\b([^>]*ttm:role\s*=\s*"x-bg"[^>]*)>([\s\S]*?)<\/span>/gi,
      (_full, _bgAttrs, bgContent: string) =>
        bgContent.replace(/<span\b/gi, '<span data-gors-bg="1"')
    );

    const spanMatches: Array<{
      attrs: string;
      content: string;
      endIdx: number;
      startIdx: number;
    }> = [];
    let sMatch: RegExpExecArray | null;
    while ((sMatch = spanRegex.exec(normalizedInner)) !== null) {
      spanMatches.push({
        attrs: sMatch[1] || '',
        content: sMatch[2] || '',
        startIdx: sMatch.index,
        endIdx: sMatch.index + sMatch[0].length,
      });
    }

    for (let i = 0; i < spanMatches.length; i++) {
      const curSpan = spanMatches[i];
      const nextSpan = spanMatches[i + 1];
      const between = normalizedInner.slice(
        curSpan.endIdx,
        nextSpan ? nextSpan.startIdx : normalizedInner.length
      );
      const cleanWord = decodeXmlEntities(curSpan.content.replace(/<[^>]+>/g, ''));
      if (!cleanWord.trim()) continue;

      const sBegin = parseTtmlTimestampSec(getAttr(curSpan.attrs, ['begin']));
      const sEnd = parseTtmlTimestampSec(getAttr(curSpan.attrs, ['end']));
      const isBg = /data-gors-bg="1"|ttm:role="x-bg"/i.test(curSpan.attrs);
      const hasTrailingSpace =
        /\s$/.test(cleanWord) || /^\s+/.test(between);

      if (sBegin !== null) {
        hasWordTimings = true;
        rawTokens.push({
          text: cleanWord.trim(),
          begin: sBegin,
          end: sEnd !== null && sEnd >= sBegin ? sEnd : sBegin + 0.35,
          isBg,
          spaceAfter: Boolean(nextSpan) && hasTrailingSpace,
        });
      }
    }

    if (rawTokens.length > 0) {
      const words: LyricWordTiming[] = rawTokens.map((t) => ({
        text: t.text,
        startSec: t.begin,
        endSec: t.end,
        ...(t.isBg ? { isBackground: true } : {}),
        spaceAfter: t.spaceAfter,
      }));
      const lineText = words
        .map((w, idx) => (w.spaceAfter && idx < words.length - 1 ? `${w.text} ` : w.text))
        .join('')
        .trim();
      const lastWordEnd = words[words.length - 1].endSec;

      lines.push({
        timeSec: words[0].startSec,
        endSec: pEnd !== null ? Math.min(pEnd, lastWordEnd) : lastWordEnd,
        text: lineText,
        words,
      });
    } else {
      const plain = decodeXmlEntities(inner.replace(/<[^>]+>/g, ''))
        .replace(/\s+/g, ' ')
        .trim();
      if (plain) {
        lines.push({
          timeSec: pBegin,
          ...(pEnd !== null ? { endSec: pEnd } : {}),
          text: plain,
        });
      }
    }
  }

  return {
    synced: lines.length > 0,
    wordSynced: hasWordTimings,
    lines: insertInstrumentalBreaks(lines),
  };
}

interface YouLyPlusSyllabusEntry {
  time?: number;
  duration?: number;
  text?: string;
}

interface YouLyPlusLineEntry {
  time?: number;
  duration?: number;
  text?: string;
  syllabus?: YouLyPlusSyllabusEntry[];
  element?: {
    key?: string;
    singer?: string;
  };
}

/**
 * Parses YouLy+ / LyricsPlus v2 JSON payloads into word/syllable timed LyricLines.
 */
export function parseYouLyPlusResponse(payload: unknown): ParsedWordLyricsResult {
  if (!payload || typeof payload !== 'object') {
    return { synced: false, wordSynced: false, lines: [] };
  }
  const obj = payload as {
    type?: unknown;
    lyrics?: unknown;
  };
  if (!Array.isArray(obj.lyrics) || obj.lyrics.length === 0) {
    return { synced: false, wordSynced: false, lines: [] };
  }

  const lines: ParsedLyricLine[] = [];
  let hasWordTimings = false;

  for (const rawEntry of obj.lyrics as YouLyPlusLineEntry[]) {
    if (!rawEntry || typeof rawEntry !== 'object') continue;
    const lineTimeMs = Number(rawEntry.time);
    const lineDurMs = Number(rawEntry.duration || 0);
    if (!Number.isFinite(lineTimeMs)) continue;

    const lineStartSec = Math.round((lineTimeMs / 1000) * 1000) / 1000;
    const lineEndSec =
      Number.isFinite(lineDurMs) && lineDurMs > 0
        ? Math.round(((lineTimeMs + lineDurMs) / 1000) * 1000) / 1000
        : undefined;

    const syllabusList = Array.isArray(rawEntry.syllabus) ? rawEntry.syllabus : [];
    const words: LyricWordTiming[] = [];

    for (let i = 0; i < syllabusList.length; i++) {
      const syl = syllabusList[i];
      if (!syl || typeof syl.text !== 'string') continue;
      const trimmed = syl.text.trim();
      if (!trimmed) continue;

      const sMs = Number(syl.time);
      const dMs = Number(syl.duration || 0);
      if (!Number.isFinite(sMs)) continue;

      hasWordTimings = true;
      const startSec = Math.round((sMs / 1000) * 1000) / 1000;
      const endSec =
        Number.isFinite(dMs) && dMs > 0
          ? Math.round(((sMs + dMs) / 1000) * 1000) / 1000
          : startSec + 0.35;

      words.push({
        text: trimmed,
        startSec,
        endSec,
        spaceAfter: /\s$/.test(syl.text) && i < syllabusList.length - 1,
      });
    }

    const lineText =
      typeof rawEntry.text === 'string' && rawEntry.text.trim()
        ? rawEntry.text.trim()
        : words
            .map((w, idx) => (w.spaceAfter && idx < words.length - 1 ? `${w.text} ` : w.text))
            .join('')
            .trim();

    if (!lineText) continue;

    const lastWordEnd = words.length > 0 ? words[words.length - 1].endSec : undefined;
    const resolvedEndSec =
      lastWordEnd !== undefined && lineEndSec !== undefined
        ? Math.min(lineEndSec, lastWordEnd)
        : lastWordEnd ?? lineEndSec;

    lines.push({
      timeSec: words[0]?.startSec ?? lineStartSec,
      ...(resolvedEndSec !== undefined ? { endSec: resolvedEndSec } : {}),
      text: lineText,
      ...(words.length > 0 ? { words } : {}),
    });
  }

  return {
    synced: lines.length > 0,
    wordSynced: hasWordTimings && String(obj.type || '').toUpperCase() !== 'LINE',
    lines: insertInstrumentalBreaks(lines),
  };
}

export interface GroupedWordTokens {
  tokens: Array<{
    wordIndex: number;
    token: LyricWordTiming;
  }>;
  isBackground: boolean;
}

/**
 * Groups consecutive syllable tokens with spaceAfter === false into non-wrapping word clusters
 * while preserving each syllable's individual timing.
 */
export function groupWordTokensForDisplay(words: LyricWordTiming[]): GroupedWordTokens[] {
  if (!words.length) return [];
  const groups: GroupedWordTokens[] = [];
  let current: GroupedWordTokens | null = null;

  for (let i = 0; i < words.length; i++) {
    const token = words[i];
    if (!current) {
      current = {
        tokens: [{ wordIndex: i, token }],
        isBackground: Boolean(token.isBackground),
      };
    } else {
      current.tokens.push({ wordIndex: i, token });
    }

    if (token.spaceAfter !== false || i === words.length - 1) {
      groups.push(current);
      current = null;
    }
  }
  return groups;
}

/**
 * Evaluates real-time highlight state and 0..1 progress for a word/syllable token.
 */
export function computeWordTokenProgress(
  token: LyricWordTiming,
  currentTimeSec: number
): {
  status: 'done' | 'active' | 'upcoming';
  progress: number;
} {
  if (currentTimeSec >= token.endSec) {
    return { status: 'done', progress: 1 };
  }
  if (currentTimeSec < token.startSec) {
    return { status: 'upcoming', progress: 0 };
  }
  const span = Math.max(0.06, token.endSec - token.startSec);
  const progress = Math.max(0, Math.min(1, (currentTimeSec - token.startSec) / span));
  return { status: 'active', progress: Number(progress.toFixed(3)) };
}
