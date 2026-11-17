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
  formatTimecode,
} from './audioMath';
import {
  signStreamToken,
  verifyStreamToken,
  validateAudioUploadSignature,
  RateLimiter,
} from './security';
import { parsePlaylistImportInput } from './playlistParser';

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

test('Synced lyrics lookup and timecode formatting', () => {
  const lines = [
    { timeSec: 5, text: 'First line' },
    { timeSec: 12.5, text: 'Second line' },
    { timeSec: 24, text: 'Third line' },
  ];
  assert.equal(findActiveLyricIndex(lines, 2), -1);
  assert.equal(findActiveLyricIndex(lines, 13), 1);
  assert.equal(findActiveLyricIndex(lines, 30), 2);
  assert.equal(formatTimecode(125), '2:05');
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
