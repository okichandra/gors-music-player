import crypto from 'node:crypto';

const DEFAULT_DEV_SECRET = crypto.randomBytes(32).toString('hex');

function getSigningSecret(): string {
  return process.env.STREAM_SIGNING_SECRET || DEFAULT_DEV_SECRET;
}

export interface StreamTokenPayload {
  trackId: number;
  isrc: string;
  provider: string;
  uid: string;
  exp: number;
}

export function signStreamToken(
  payload: Omit<StreamTokenPayload, 'exp'>,
  ttlSeconds: number = 300
): string {
  const fullPayload: StreamTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(fullPayload)).toString('base64url');
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyStreamToken(
  token: string,
  nowEpochSec: number = Math.floor(Date.now() / 1000)
): { valid: true; payload: StreamTokenPayload } | { valid: false; reason: string } {
  const parts = token.split('.');
  if (parts.length !== 2) {
    return { valid: false, reason: 'Malformed stream token' };
  }
  const [encoded, providedSig] = parts;
  const expectedSig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(encoded)
    .digest('base64url');

  const bufProvided = Buffer.from(providedSig);
  const bufExpected = Buffer.from(expectedSig);
  if (
    bufProvided.length !== bufExpected.length ||
    !crypto.timingSafeEqual(bufProvided, bufExpected)
  ) {
    return { valid: false, reason: 'Invalid stream signature' };
  }

  try {
    const parsed = JSON.parse(
      Buffer.from(encoded, 'base64url').toString('utf8')
    ) as StreamTokenPayload;
    if (!parsed.exp || parsed.exp < nowEpochSec) {
      return { valid: false, reason: 'Stream URL expired' };
    }
    return { valid: true, payload: parsed };
  } catch {
    return { valid: false, reason: 'Corrupt stream payload' };
  }
}

export interface UploadValidationResult {
  valid: boolean;
  detectedMime: string | null;
  reason?: string;
}

/**
 * Server-side magic-byte file type verification and heuristic malware/script signature scan.
 */
export function validateAudioUploadSignature(
  buffer: Uint8Array,
  declaredMime: string,
  maxBytes: number = 25 * 1024 * 1024
): UploadValidationResult {
  if (buffer.byteLength < 12) {
    return { valid: false, detectedMime: null, reason: 'File too small to be valid audio' };
  }
  if (buffer.byteLength > maxBytes) {
    return { valid: false, detectedMime: null, reason: 'File exceeds maximum upload size' };
  }

  // Reject executable or script headers (PE MZ, ELF, shebang, HTML/script injection)
  const headAscii = Buffer.from(buffer.slice(0, Math.min(256, buffer.byteLength))).toString('utf8');
  if (
    (buffer[0] === 0x4d && buffer[1] === 0x5a) || // MZ
    (buffer[0] === 0x7f && buffer[1] === 0x45 && buffer[2] === 0x4c && buffer[3] === 0x46) || // ELF
    headAscii.includes('<script') ||
    headAscii.startsWith('#!')
  ) {
    return {
      valid: false,
      detectedMime: null,
      reason: 'Upload blocked by security scan: executable or script payload detected',
    };
  }

  let detectedMime: string | null = null;

  // WAV: RIFF....WAVE
  if (
    buffer[0] === 0x52 &&
    buffer[1] === 0x49 &&
    buffer[2] === 0x46 &&
    buffer[3] === 0x46 &&
    buffer[8] === 0x57 &&
    buffer[9] === 0x41 &&
    buffer[10] === 0x56 &&
    buffer[11] === 0x45
  ) {
    detectedMime = 'audio/wav';
  }
  // FLAC: fLaC
  else if (buffer[0] === 0x66 && buffer[1] === 0x4c && buffer[2] === 0x61 && buffer[3] === 0x43) {
    detectedMime = 'audio/flac';
  }
  // OGG: OggS
  else if (buffer[0] === 0x4f && buffer[1] === 0x67 && buffer[2] === 0x67 && buffer[3] === 0x53) {
    detectedMime = 'audio/ogg';
  }
  // MP3: ID3 tag or MPEG sync frame (0xFF 0xFB / 0xFF 0xF3 / 0xFF 0xF2)
  else if (
    (buffer[0] === 0x49 && buffer[1] === 0x44 && buffer[2] === 0x33) ||
    (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0)
  ) {
    detectedMime = 'audio/mpeg';
  }
  // M4A / MP4 audio: ....ftyp
  else if (buffer[4] === 0x66 && buffer[5] === 0x74 && buffer[6] === 0x79 && buffer[7] === 0x70) {
    detectedMime = 'audio/mp4';
  }

  if (!detectedMime) {
    return {
      valid: false,
      detectedMime: null,
      reason: `Unsupported or unrecognized audio file signature (${declaredMime || 'unknown'})`,
    };
  }

  return { valid: true, detectedMime };
}

export class RateLimiter {
  private buckets = new Map<string, { count: number; resetAt: number }>();

  constructor(
    private readonly maxRequests: number,
    private readonly windowMs: number
  ) {}

  consume(key: string, nowMs: number = Date.now()): {
    allowed: boolean;
    remaining: number;
    retryAfterSec: number;
  } {
    const existing = this.buckets.get(key);
    if (!existing || existing.resetAt <= nowMs) {
      this.buckets.set(key, { count: 1, resetAt: nowMs + this.windowMs });
      return {
        allowed: true,
        remaining: Math.max(0, this.maxRequests - 1),
        retryAfterSec: Math.ceil(this.windowMs / 1000),
      };
    }

    if (existing.count >= this.maxRequests) {
      return {
        allowed: false,
        remaining: 0,
        retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
      };
    }

    existing.count += 1;
    return {
      allowed: true,
      remaining: Math.max(0, this.maxRequests - existing.count),
      retryAfterSec: Math.max(1, Math.ceil((existing.resetAt - nowMs) / 1000)),
    };
  }
}

export function computeETag(data: unknown): string {
  const hash = crypto
    .createHash('sha1')
    .update(typeof data === 'string' ? data : JSON.stringify(data))
    .digest('base64url');
  return `"gors-${hash}"`;
}
