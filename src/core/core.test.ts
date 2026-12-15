import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveProviderForTrack,
  fuzzyMatchTrack,
  type TrackMatchCandidate,
} from './isrcResolver';
import {
  calculateR128GainDb,
  equalPowerCrossfadeGains,
  computePlaybackPitchRate,
  findActiveLyricIndex,
  findFocusedLyricIndex,
  formatTimecode,
  computeLyricCharState,
  computeLyricLineState,
  computeLyricWordState,
  getLyricLineVisualParams,
  LYRIC_UNLIT_BLUR_PX,
  LYRIC_UNLIT_OPACITY,
  resolveLyricSyncIndices,
  shouldUseLineByLineSync,
} from './audioMath';
import {
  generateTrackWaveform,
  computeWaveformSeekTime,
  reorderArray,
} from './waveform';
import {
  CONTINENTS,
  COUNTRIES,
  findContinent,
  findCountry,
  getCountriesByContinent,
} from './worldMapData';
import { MemorySearchCache, extractYouTubeDurationSec } from './searchCache';
import { hashPassword, verifyPassword, isValidEmail } from '../server/localAuth';
import {
  signStreamToken,
  verifyStreamToken,
  validateAudioUploadSignature,
  RateLimiter,
} from './security';
import { parsePlaylistImportInput } from './playlistParser';
import { hashVideoIdToTrackId, youtubeItemToTrackDTO } from './youtubeTrack';
import {
  buildTimedLinesFromPlain,
  normalizeTrackForLrclib,
  parseLrcContent,
} from './lrclib';
import {
  isValidYouTubeVideoId,
  parseHttpRangeHeader,
  selectBestYouTubeAudioFormat,
} from './youtubeAudioStream';
import {
  buildPlaybackSnapshot,
  deserializePlaybackSnapshot,
  serializePlaybackSnapshot,
} from './playbackPersistence';
import {
  computeWordTokenProgress,
  groupWordTokensForDisplay,
  parseTtmlTimestampSec,
  parseWordSyncedTtml,
  parseYouLyPlusResponse,
} from './wordLyrics';
import {
  extractDominantColorsFromRgba,
  getContrastForegroundHex,
} from './coverPalette';

const sampleCatalog: TrackMatchCandidate[] = [
  {
    id: 1,
    isrc: 'USGRS2600101',
    title: 'Amber Glass',
    artistName: 'Kaelen Voss',
    durationSec: 214,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-101', available: true, regionBlocked: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'tidal', externalId: 'td-101', available: true, regionBlocked: false, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'spotify', externalId: 'sp-101', available: true, regionBlocked: false, bitrateKbps: 320, format: 'HLS_AAC' },
    ],
  },
  {
    id: 2,
    isrc: 'SEGRS2600201',
    title: 'Fjord Drift',
    artistName: 'Soren Lindqvist',
    durationSec: 242,
    sourceProviders: [
      { provider: 'deezer', externalId: 'dz-201', available: true, bitrateKbps: 1411, format: 'FLAC' },
    ],
  },
];

test('ISRC resolver skips region-blocked provider and resolves via next available source', () => {
  const result = resolveProviderForTrack(sampleCatalog[0], {
    preferredOrder: ['qobuz', 'tidal', 'spotify'],
  });
  assert.equal(result.resolved, true);
  assert.equal(result.selectedProvider, 'tidal');
  assert.equal(result.fallbackUsed, true);
  assert.match(result.reason, /ISRC USGRS2600101/);
});

test('Fuzzy matcher prioritizes exact ISRC and falls back to title + artist + duration', () => {
  const exact = fuzzyMatchTrack(
    { isrc: 'usgrs2600101', title: 'Wrong Title', artistName: 'Other' },
    sampleCatalog
  );
  assert.equal(exact.matchedBy, 'isrc');
  assert.equal(exact.match?.id, 1);

  const fuzzy = fuzzyMatchTrack(
    { title: 'Fjord Drift (Remastered)', artistName: 'Soren Lindqvist', durationSec: 243 },
    sampleCatalog
  );
  assert.equal(fuzzy.matchedBy, 'fuzzy');
  assert.equal(fuzzy.match?.id, 2);
});

test('EBU R128 loudness calculation normalizes to -14 LUFS and protects true peak ceiling', () => {
  const quiet = calculateR128GainDb(-20.0, -14.0, -4.0, -1.0);
  assert.equal(quiet.gainDb, 3.0);
  assert.equal(quiet.limitedByPeak, true);

  const loud = calculateR128GainDb(-8.5, -14.0, -0.5, -1.0);
  assert.equal(loud.gainDb, -5.5);
  assert.equal(loud.limitedByPeak, false);
});

test('Equal-power crossfade maintains constant power at midpoint', () => {
  const mid = equalPowerCrossfadeGains(0.5);
  const powerSum = mid.outgoingGain ** 2 + mid.incomingGain ** 2;
  assert.ok(Math.abs(powerSum - 1.0) < 0.01);
});

test('Tempo and pitch calculations respect preservePitch flag', () => {
  const preserved = computePlaybackPitchRate(1.25, 2, true);
  assert.equal(preserved.playbackRate, 1.25);
  assert.equal(preserved.detuneCents, 200);

  const vinylStyle = computePlaybackPitchRate(1.0, 12, false);
  assert.equal(vinylStyle.playbackRate, 2.0);
  assert.equal(vinylStyle.detuneCents, 0);
});

test('Synced lyrics lookup, character progress, and moving blur visual parameters', () => {
  const lines = [
    { timeSec: 5, text: 'First line' },
    { timeSec: 15, text: 'Second line' },
    { timeSec: 25, text: 'Third line' },
  ];
  assert.equal(findActiveLyricIndex(lines, 2), -1);
  assert.equal(findActiveLyricIndex(lines, 15), 1);
  assert.equal(findActiveLyricIndex(lines, 30), 2);
  assert.equal(formatTimecode(125), '2:05');

  const progressMid = computeLyricLineState(lines, 20, 40);
  assert.equal(progressMid.activeIndex, 1);
  assert.equal(progressMid.lineProgress, 0.5);

  const activeVisual = getLyricLineVisualParams(1, 1, true);
  assert.equal(activeVisual.isActive, true);
  assert.equal(activeVisual.blurPx, 0);
  assert.equal(activeVisual.opacity, 1);

  const neighborVisual = getLyricLineVisualParams(0, 1, true);
  assert.equal(neighborVisual.isActive, false);
  assert.ok(neighborVisual.blurPx > 0);
  assert.ok(neighborVisual.opacity < 0.6);

  const wordStart = computeLyricWordState('One two three four', 0);
  assert.deepEqual(wordStart.words, ['One', 'two', 'three', 'four']);
  assert.equal(wordStart.activeWordIndex, 0);

  const wordMid = computeLyricWordState('One two three four', 0.55);
  assert.equal(wordMid.activeWordIndex, 2);

  const wordEnd = computeLyricWordState('One two three four', 1);
  assert.equal(wordEnd.activeWordIndex, 3);

  const charStart = computeLyricCharState('Always remember', 0);
  assert.equal(charStart.totalChars, 14);
  assert.equal(charStart.activeCharIndex, 0);

  const charMid = computeLyricCharState('Always remember', 0.5);
  assert.equal(charMid.activeCharIndex, 7); // "Always re" active while remaining chars blur

  const charEnd = computeLyricCharState('Always remember', 1);
  assert.equal(charEnd.activeCharIndex, 13);
});

test('MemorySearchCache normalizes keys, expires TTL entries, and evicts oldest on capacity', () => {
  const cache = new MemorySearchCache<string>(2, 1000);
  cache.set('  Amber   Glass ', 'res1', 1000);
  assert.equal(cache.get('amber glass', 1500), 'res1');
  assert.equal(cache.get('amber glass', 2500), null); // Expired

  cache.set('q1', 'a', 3000);
  cache.set('q2', 'b', 3001);
  cache.set('q3', 'c', 3002); // Evicts q1
  assert.equal(cache.get('q1', 3005), null);
  assert.equal(cache.get('q2', 3005), 'b');
  assert.equal(cache.get('q3', 3005), 'c');
});

test('YouTube ISO-8601 duration parser converts PT#M#S to seconds', () => {
  assert.equal(extractYouTubeDurationSec('PT3M42S'), 222);
  assert.equal(extractYouTubeDurationSec('PT1H2M5S'), 3725);
  assert.equal(extractYouTubeDurationSec('invalid'), 180);
});

test('Local scrypt password hashing verifies matching password and rejects wrong password', () => {
  const hash = hashPassword('study1234');
  assert.equal(verifyPassword('study1234', hash), true);
  assert.equal(verifyPassword('wrongpass', hash), false);
  assert.equal(isValidEmail('student@example.edu'), true);
  assert.equal(isValidEmail('bad-email'), false);
});

test('Signed stream URLs verify valid tokens and reject tampered or expired tokens', () => {
  const token = signStreamToken({ trackId: 1, isrc: 'USGRS2600101', provider: 'tidal', uid: 'u1' }, 60);
  const ok = verifyStreamToken(token);
  assert.equal(ok.valid, true);

  const expired = verifyStreamToken(token, Math.floor(Date.now() / 1000) + 120);
  assert.equal(expired.valid, false);

  const tampered = verifyStreamToken(token + 'x');
  assert.equal(tampered.valid, false);
});

test('Upload signature validator accepts WAV/FLAC and blocks script/executable payloads', () => {
  const wavBytes = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x41, 0x56, 0x45, 0x00]);
  assert.equal(validateAudioUploadSignature(wavBytes, 'audio/wav').valid, true);

  const scriptBytes = new TextEncoder().encode('<script>alert(1)</script>padding');
  assert.equal(validateAudioUploadSignature(scriptBytes, 'audio/wav').valid, false);
});

test('Rate limiter enforces window ceiling', () => {
  const limiter = new RateLimiter(2, 10_000);
  assert.equal(limiter.consume('ip1', 1000).allowed, true);
  assert.equal(limiter.consume('ip1', 2000).allowed, true);
  assert.equal(limiter.consume('ip1', 3000).allowed, false);
  assert.equal(limiter.consume('ip1', 12_000).allowed, true);
});

test('Playlist import parser detects Spotify URL, YouTube Music URL, and M3U lines', () => {
  const sp = parsePlaylistImportInput('https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(sp.sourceService, 'spotify');
  assert.ok(sp.tracks.length > 0);

  const yt = parsePlaylistImportInput('https://music.youtube.com/playlist?list=PL1234567890');
  assert.equal(yt.sourceService, 'ytmusic');

  const m3u = parsePlaylistImportInput('Kaelen Voss - Amber Glass\nSoren Lindqvist - Fjord Drift');
  assert.equal(m3u.sourceService, 'm3u');
  assert.equal(m3u.tracks.length, 2);
});

test('youtubeItemToTrackDTO produces playable TrackDTO with YouTube video ID and deterministic ID', () => {
  const dto = youtubeItemToTrackDTO({
    videoId: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    artistName: 'Rick Astley',
    channelTitle: 'Rick Astley',
    thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    durationSec: 213,
  });

  assert.equal(dto.id, hashVideoIdToTrackId('dQw4w9WgXcQ'));
  assert.equal(dto.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(dto.isrc, 'YT:dQw4w9WgXcQ');
  assert.equal(dto.title, 'Never Gonna Give You Up');
  assert.equal(dto.artist.name, 'Rick Astley');
  assert.equal(dto.durationSec, 213);
});

test('normalizeTrackForLrclib cleans YouTube video suffixes and extracts artist/title', () => {
  const cleaned = normalizeTrackForLrclib(
    'Rick Astley - Never Gonna Give You Up (Official Video) [4K Remaster]',
    'Rick Astley - Topic'
  );
  assert.equal(cleaned.artist, 'Rick Astley');
  assert.equal(cleaned.title, 'Never Gonna Give You Up');

  const thirdParty = normalizeTrackForLrclib(
    'Counting Crows - A Long December (Lyrics)',
    'Infinite Music'
  );
  assert.equal(thirdParty.artist, 'Counting Crows');
  assert.equal(thirdParty.title, 'A Long December');
});

test('parseLrcContent parses sorted synced timestamps and supports plain fallback', () => {
  const lrc = `
[ar:Daft Punk]
[00:25.50] Second line
[00:10.20][01:05.00] Repeated chorus
  `;
  const lines = parseLrcContent(lrc);
  assert.equal(lines.length, 3);
  assert.equal(lines[0].timeSec, 10.2);
  assert.equal(lines[0].text, 'Repeated chorus');
  assert.equal(lines[1].timeSec, 25.5);
  assert.equal(lines[2].timeSec, 65);

  const plain = buildTimedLinesFromPlain('Line A\nLine B', 60);
  assert.equal(plain.length, 2);
  assert.ok(plain[0].timeSec < plain[1].timeSec);

  const lrcWithInstrumental = `
[02:23.05] It's been a long, lonely December
[02:28.06]
[02:29.50] ♪
[02:39.56] I miss your face, you're in my head
  `;
  const instLines = parseLrcContent(lrcWithInstrumental);
  assert.equal(instLines.length, 3);
  assert.equal(instLines[0].text, "It's been a long, lonely December");
  assert.equal(instLines[1].isInstrumental, true);
  assert.equal(instLines[1].timeSec, 148.06);
  assert.equal(instLines[2].text, "I miss your face, you're in my head");

  // Verify 02:23.05 ends cleanly at 02:28.06 instead of stretching to 02:39.56
  const vocalEnd = computeLyricLineState(instLines, 148.0, 260);
  assert.equal(vocalEnd.activeIndex, 0);
  assert.ok(vocalEnd.lineProgress > 0.98);

  const duringInstrumental = computeLyricLineState(instLines, 152.0, 260);
  assert.equal(duringInstrumental.activeIndex, 1);
});

test('shouldUseLineByLineSync selects line-by-line for low-tempo songs and sparse phrasing', () => {
  const fastLines = [
    { timeSec: 10, text: 'Fast line one' },
    { timeSec: 13, text: 'Fast line two' },
    { timeSec: 16, text: 'Fast line three' },
  ];
  const slowLines = [
    { timeSec: 10, text: 'Slow ballad line one' },
    { timeSec: 17.5, text: 'Slow ballad line two' },
    { timeSec: 25, text: 'Slow ballad line three' },
  ];

  assert.equal(shouldUseLineByLineSync({ lines: fastLines, explicitMode: 'line' }), true);
  assert.equal(shouldUseLineByLineSync({ lines: slowLines, explicitMode: 'char' }), false);
  assert.equal(shouldUseLineByLineSync({ lines: fastLines, bpm: 74, explicitMode: 'auto' }), true);
  assert.equal(shouldUseLineByLineSync({ lines: slowLines, bpm: 110, explicitMode: 'auto' }), true);
  assert.equal(shouldUseLineByLineSync({ lines: fastLines, bpm: 120, explicitMode: 'auto' }), false);
});

test('Waveform generator produces deterministic bounded amplitudes, seek math, and array reorder', () => {
  const barsA = generateTrackWaveform('yt-video-123', 48);
  const barsB = generateTrackWaveform('yt-video-123', 48);
  const barsC = generateTrackWaveform('yt-video-999', 48);

  assert.equal(barsA.length, 48);
  assert.deepEqual(barsA, barsB);
  assert.notDeepEqual(barsA, barsC);
  assert.ok(barsA.every((v) => v >= 0.18 && v <= 1.0));

  assert.equal(computeWaveformSeekTime(0.5, 200), 100);
  assert.equal(computeWaveformSeekTime(-0.2, 200), 0);
  assert.equal(computeWaveformSeekTime(1.5, 200), 200);

  assert.deepEqual(reorderArray([10, 20, 30, 40], 0, 2), [20, 30, 10, 40]);
  assert.deepEqual(reorderArray([10, 20, 30, 40], 3, 1), [10, 40, 20, 30]);
});

test('World Song Map covers all continents with clickable country nodes', () => {
  assert.equal(CONTINENTS.length, 6);
  assert.ok(COUNTRIES.length >= 20);
  for (const continent of CONTINENTS) {
    const nodes = getCountriesByContinent(continent.id);
    assert.ok(nodes.length >= 2, `${continent.name} should have countries`);
  }
  assert.equal(findContinent('asia')?.name, 'Asia');
  assert.equal(findCountry('jp')?.name, 'Japan');
});

test('YouTube HTML5 audio selector prioritizes cross-browser audio/mp4 and parses HTTP byte ranges', () => {
  assert.equal(isValidYouTubeVideoId('dQw4w9WgXcQ'), true);
  assert.equal(isValidYouTubeVideoId('../bad'), false);

  const formats = [
    { itag: 251, url: 'https://cdn.example/251', mimeType: 'audio/webm; codecs="opus"', bitrate: 160000, contentLength: '3500000' },
    { itag: 139, url: 'https://cdn.example/139', mimeType: 'audio/mp4; codecs="mp4a.40.5"', bitrate: 48000, contentLength: '1300000' },
    { itag: 140, url: 'https://cdn.example/140', mimeType: 'audio/mp4; codecs="mp4a.40.2"', bitrate: 128000, contentLength: '3400000' },
  ];

  const best = selectBestYouTubeAudioFormat(formats, 'bestaudio');
  assert.equal(best?.itag, 140);
  assert.equal(best?.mimeType, 'audio/mp4');

  const datasaver = selectBestYouTubeAudioFormat(formats, 'datasaver');
  assert.equal(datasaver?.itag, 139);

  const range = parseHttpRangeHeader('bytes=0-1023', 3400000);
  assert.deepEqual(range, { start: 0, end: 1023, headerValue: 'bytes=0-1023' });
  assert.equal(parseHttpRangeHeader('bytes=9999999-', 3400000), null);
});

test('Playback snapshot persistence round-trips active song, queue, timestamp, and rejects expired/invalid payloads', () => {
  const trackA = youtubeItemToTrackDTO({
    videoId: 'dQw4w9WgXcQ',
    title: 'Never Gonna Give You Up',
    artistName: 'Rick Astley',
    channelTitle: 'Rick Astley',
    thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    durationSec: 213,
  });
  const trackB = youtubeItemToTrackDTO({
    videoId: 'kJQP7kiw5Fk',
    title: 'Despacito',
    artistName: 'Luis Fonsi',
    channelTitle: 'Luis Fonsi',
    thumbnailUrl: 'https://i.ytimg.com/vi/kJQP7kiw5Fk/hqdefault.jpg',
    durationSec: 282,
  });

  const snap = buildPlaybackSnapshot({
    currentTrack: trackA,
    catalog: [trackA, trackB],
    queue: [trackA.id, trackB.id],
    currentTimeSec: 84.5,
    durationSec: 213,
    shuffle: true,
    repeatMode: 'one',
    activeView: 'lyrics',
    nowMs: 1_000_000,
  });
  assert.ok(snap);
  const raw = serializePlaybackSnapshot(snap);
  const restored = deserializePlaybackSnapshot(raw, 1_005_000);
  assert.ok(restored);
  assert.equal(restored.currentTrack.youtubeVideoId, 'dQw4w9WgXcQ');
  assert.equal(restored.queueTracks.length, 2);
  assert.equal(restored.currentTimeSec, 84.5);
  assert.equal(restored.shuffle, true);
  assert.equal(restored.repeatMode, 'one');
  assert.equal(restored.activeView, 'lyrics');

  // Expired (> 7 days) returns null
  const expired = deserializePlaybackSnapshot(raw, 1_000_000 + 8 * 24 * 60 * 60 * 1000);
  assert.equal(expired, null);

  // Corrupted JSON returns null
  assert.equal(deserializePlaybackSnapshot('{bad json'), null);
});

test('Word-synced TTML parser handles BetterLyrics/Unison timestamps, syllables, and instrumental gaps', () => {
  assert.equal(parseTtmlTimestampSec('27.395'), 27.395);
  assert.equal(parseTtmlTimestampSec('0:27.440'), 27.44);
  assert.equal(parseTtmlTimestampSec('1:02:03.400'), 3723.4);

  const sampleTtml = `
    <tt xmlns="http://www.w3.org/ns/ttml" xmlns:ttm="http://www.w3.org/ns/ttml#metadata">
      <body>
        <div>
          <p begin="30.189" end="32.529">
            <span begin="30.189" end="30.396">long</span> <span begin="31.839" end="31.996">e</span><span begin="31.996" end="32.529">nough</span>
          </p>
          <p begin="42.000" end="44.500">
            <span begin="42.000" end="43.000">Wake</span> <span begin="43.100" end="44.500">up</span>
          </p>
        </div>
      </body>
    </tt>
  `;

  const parsed = parseWordSyncedTtml(sampleTtml);
  assert.equal(parsed.synced, true);
  assert.equal(parsed.wordSynced, true);
  assert.equal(parsed.lines.length, 3); // line 1 + auto instrumental cue (>6s gap) + line 2
  assert.equal(parsed.lines[0].text, 'long enough');
  assert.equal(parsed.lines[0].words?.length, 3);
  assert.equal(parsed.lines[0].words?.[1].spaceAfter, false);

  const groups = groupWordTokensForDisplay(parsed.lines[0].words!);
  assert.equal(groups.length, 2); // ["long"], ["e", "nough"]
  assert.equal(groups[1].tokens.length, 2);

  assert.equal(parsed.lines[1].isInstrumental, true);
  assert.equal(parsed.lines[2].text, 'Wake up');

  const tokenMid = computeWordTokenProgress(parsed.lines[0].words![2], 32.25);
  assert.equal(tokenMid.status, 'active');
  assert.ok(tokenMid.progress > 0.3 && tokenMid.progress < 0.7);
});

test('YouLy+ JSON parser converts millisecond syllabus arrays into word-synced lines', () => {
  const payload = {
    type: 'Word',
    lyrics: [
      {
        time: 27395,
        duration: 1565,
        text: 'I been tryna call',
        syllabus: [
          { time: 27395, duration: 154, text: 'I ' },
          { time: 27549, duration: 191, text: 'been ' },
          { time: 27740, duration: 337, text: 'tryna ' },
          { time: 28077, duration: 883, text: 'call' },
        ],
      },
    ],
  };

  const parsed = parseYouLyPlusResponse(payload);
  assert.equal(parsed.synced, true);
  assert.equal(parsed.wordSynced, true);
  assert.equal(parsed.lines.length, 1);
  assert.equal(parsed.lines[0].words?.length, 4);
  assert.equal(parsed.lines[0].words?.[0].startSec, 27.395);
  assert.equal(parsed.lines[0].words?.[0].spaceAfter, true);
});

test('Cover palette extractor selects vibrant non-brown artwork hue with WCAG contrast foreground', () => {
  // Bright ocean blue cover art pixels
  const bluePixels = [
    40, 140, 245, 255,
    45, 148, 250, 255,
    38, 132, 240, 255,
    18, 45, 95, 255,
  ];
  const palette = extractDominantColorsFromRgba(bluePixels);
  assert.notEqual(palette.dominantColor.toUpperCase(), '#D99B52');
  assert.notEqual(palette.dominantColor.toUpperCase(), '#E5A95E');
  assert.match(palette.dominantColor, /^#[0-9a-f]{6}$/i);

  assert.equal(getContrastForegroundHex('#FFFFFF'), '#080A0F');
  assert.equal(getContrastForegroundHex('#1A2B5E'), '#FFFFFF');
});

test('findFocusedLyricIndex advances immediately when a line ends and LRCLIB forces row sync', () => {
  const timedLines = [
    {
      timeSec: 27.395,
      endSec: 28.96,
      text: 'I been tryna call',
      words: [
        { text: 'I', startSec: 27.395, endSec: 27.549, spaceAfter: true },
        { text: 'call', startSec: 28.077, endSec: 28.96, spaceAfter: false },
      ],
    },
    {
      timeSec: 30.189,
      endSec: 32.529,
      text: "I've been on my own",
      words: [
        { text: "I've", startSec: 30.189, endSec: 30.5, spaceAfter: true },
      ],
    },
  ];

  // While line 0 is still being sung
  assert.equal(findFocusedLyricIndex(timedLines, 28.2), 0);
  // Immediately after line 0 ends (28.96), focus moves to line 1 even before 30.189
  assert.equal(findFocusedLyricIndex(timedLines, 29.1), 1);
  // Words in line 1 remain upcoming until line 1 starts
  assert.equal(computeWordTokenProgress(timedLines[1].words![0], 29.1).status, 'upcoming');

  // LRCLIB fast songs must still use row-only sync (never sub-word/char)
  assert.equal(
    shouldUseLineByLineSync({
      lines: [
        { timeSec: 10, text: 'Fast line one' },
        { timeSec: 12, text: 'Fast line two' },
      ],
      bpm: 145,
      sourceId: 'lrclib',
      explicitMode: 'auto',
    }),
    true
  );
});

test('resolveLyricSyncIndices turns all lines gray during inter-line waiting gaps while keeping focus on upcoming row', () => {
  const timedLines = [
    {
      timeSec: 27.395,
      endSec: 28.96,
      text: 'I been tryna call',
      words: [
        { text: 'I', startSec: 27.395, endSec: 27.549, spaceAfter: true },
        { text: 'call', startSec: 28.077, endSec: 28.96, spaceAfter: false },
      ],
    },
    {
      timeSec: 30.189,
      endSec: 32.529,
      text: "I've been on my own",
      words: [
        { text: "I've", startSec: 30.189, endSec: 30.5, spaceAfter: true },
      ],
    },
  ];

  // While line 0 is actively sung
  assert.deepEqual(resolveLyricSyncIndices(timedLines, 28.2), {
    activeIndex: 0,
    scrollTargetIndex: 0,
  });

  // Waiting gap after line 0 ended (28.96s) and before line 1 starts (30.189s):
  // scroll moves to line 1, and activeIndex becomes -1 so line 0 turns gray too
  const gapState = resolveLyricSyncIndices(timedLines, 29.3);
  assert.deepEqual(gapState, { activeIndex: -1, scrollTargetIndex: 1 });

  const prevLineVisual = getLyricLineVisualParams(0, gapState.activeIndex, true, gapState.scrollTargetIndex);
  const nextLineVisual = getLyricLineVisualParams(1, gapState.activeIndex, true, gapState.scrollTargetIndex);
  const activeNeighborVisual = getLyricLineVisualParams(1, 0, true);
  const nextLineUnblurred = getLyricLineVisualParams(1, gapState.activeIndex, false, gapState.scrollTargetIndex);
  assert.equal(prevLineVisual.isActive, false);
  assert.equal(nextLineVisual.isActive, false);
  assert.equal(nextLineVisual.blurPx, LYRIC_UNLIT_BLUR_PX);
  assert.equal(prevLineVisual.blurPx, LYRIC_UNLIT_BLUR_PX);
  assert.equal(activeNeighborVisual.blurPx, LYRIC_UNLIT_BLUR_PX);
  assert.equal(nextLineVisual.opacity, LYRIC_UNLIT_OPACITY);
  assert.equal(nextLineUnblurred.blurPx, 0);

  // When line 1 starts singing
  assert.deepEqual(resolveLyricSyncIndices(timedLines, 30.3), {
    activeIndex: 1,
    scrollTargetIndex: 1,
  });

  // After the very last line ends
  assert.deepEqual(resolveLyricSyncIndices(timedLines, 33.0), {
    activeIndex: -1,
    scrollTargetIndex: 1,
  });
});


