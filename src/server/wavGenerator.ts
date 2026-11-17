import type { AudioSynthesisParams } from '../db/schema.ts';

/**
 * Synthesizes a clean stereo 16-bit PCM WAV buffer from track harmonic & chord parameters.
 * Used for ad-free lossless playback, HLS segment delivery, and offline PWA caching.
 */
export function synthesizeTrackWav(
  params: AudioSynthesisParams,
  durationSec: number,
  sampleRate: number = 22050
): Buffer {
  const safeDuration = Math.min(Math.max(durationSec, 10), 60);
  const numChannels = 2;
  const bitsPerSample = 16;
  const numSamples = Math.floor(safeDuration * sampleRate);
  const blockAlign = numChannels * (bitsPerSample / 8);
  const byteRate = sampleRate * blockAlign;
  const dataSize = numSamples * blockAlign;
  const buffer = Buffer.alloc(44 + dataSize);

  // RIFF header
  buffer.write('RIFF', 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write('WAVE', 8);
  buffer.write('fmt ', 12);
  buffer.writeUInt32LE(16, 16); // PCM chunk size
  buffer.writeUInt16LE(1, 20); // PCM format
  buffer.writeUInt16LE(numChannels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  buffer.write('data', 36);
  buffer.writeUInt32LE(dataSize, 40);

  const chord = params.chordProgression.length ? params.chordProgression : [0, 4, 7, 11];
  const beatDuration = 60 / Math.max(40, params.tempoBpm || 80);
  const barDuration = beatDuration * 2;
  const harmonics = params.harmonicProfile.length ? params.harmonicProfile : [1, 0.3, 0.1];

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    const stepIdx = Math.floor(t / barDuration) % chord.length;
    const nextIdx = (stepIdx + 1) % chord.length;
    const stepPos = (t % barDuration) / barDuration;

    const semitoneA = chord[stepIdx];
    const semitoneB = chord[nextIdx];
    const freqA = params.baseFreqHz * Math.pow(2, semitoneA / 12);
    const freqB = params.baseFreqHz * Math.pow(2, semitoneB / 12);
    const freqFifth = freqA * 1.4983; // pure fifth pad

    // Smooth crossfade envelope inside each bar
    const env =
      params.waveform === 'acoustic_pluck'
        ? Math.exp(-stepPos * 3.2) * (1 - Math.exp(-stepPos * 45))
        : 0.65 + 0.35 * Math.sin(Math.PI * stepPos);

    // Master fade-in and fade-out
    const fadeIn = Math.min(1, t / 0.8);
    const fadeOut = Math.min(1, (safeDuration - t) / 1.5);
    const masterEnv = fadeIn * fadeOut;

    let sampleL = 0;
    let sampleR = 0;

    for (let h = 0; h < harmonics.length; h++) {
      const hWeight = harmonics[h];
      const hMult = h + 1;
      const phaseL = 2 * Math.PI * freqA * hMult * t;
      const phaseR = 2 * Math.PI * (freqA * 1.0025) * hMult * t;

      if (params.waveform === 'triangle') {
        sampleL += hWeight * (2 / Math.PI) * Math.asin(Math.sin(phaseL));
        sampleR += hWeight * (2 / Math.PI) * Math.asin(Math.sin(phaseR));
      } else {
        sampleL += hWeight * Math.sin(phaseL);
        sampleR += hWeight * Math.sin(phaseR);
      }
    }

    // Gentle stereo accompaniment voice
    const sub = 0.25 * Math.sin(2 * Math.PI * (params.baseFreqHz * 0.5) * t);
    const airL = 0.14 * Math.sin(2 * Math.PI * freqFifth * t);
    const airR = 0.14 * Math.sin(2 * Math.PI * freqB * 2 * t) * Math.sin(Math.PI * stepPos);

    const outL = Math.max(-0.92, Math.min(0.92, (sampleL * 0.22 * env + sub + airL) * masterEnv));
    const outR = Math.max(-0.92, Math.min(0.92, (sampleR * 0.22 * env + sub + airR) * masterEnv));

    const offset = 44 + i * 4;
    buffer.writeInt16LE(Math.round(outL * 32767), offset);
    buffer.writeInt16LE(Math.round(outR * 32767), offset + 2);
  }

  return buffer;
}
