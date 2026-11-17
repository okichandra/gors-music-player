import type { SourceProviderRef } from '../db/schema.ts';

export type ProviderId =
  | 'qobuz'
  | 'tidal'
  | 'deezer'
  | 'spotify'
  | 'ytmusic'
  | 'jiosaavn'
  | 'gors_vault';

export interface TrackMatchCandidate {
  id: number;
  isrc: string;
  title: string;
  artistName: string;
  durationSec: number;
  sourceProviders: SourceProviderRef[];
}

export interface ResolutionResult {
  resolved: boolean;
  trackId: number;
  isrc: string;
  selectedProvider: ProviderId;
  fallbackUsed: boolean;
  reason: string;
  format: string;
  bitrateKbps: number;
}

export const DEFAULT_PROVIDER_PRIORITY: ProviderId[] = [
  'qobuz',
  'tidal',
  'deezer',
  'spotify',
  'ytmusic',
  'jiosaavn',
  'gors_vault',
];

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function tokenJaccardSimilarity(a: string, b: string): number {
  const tokensA = new Set(normalizeText(a).split(' ').filter(Boolean));
  const tokensB = new Set(normalizeText(b).split(' ').filter(Boolean));
  if (tokensA.size === 0 && tokensB.size === 0) return 1;
  if (tokensA.size === 0 || tokensB.size === 0) return 0;

  let intersection = 0;
  for (const t of tokensA) {
    if (tokensB.has(t)) intersection++;
  }
  const union = tokensA.size + tokensB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

export function resolveProviderForTrack(
  track: TrackMatchCandidate,
  options: {
    preferredOrder?: ProviderId[];
    blockedProviders?: ProviderId[];
  } = {}
): ResolutionResult {
  const order = options.preferredOrder?.length
    ? options.preferredOrder
    : DEFAULT_PROVIDER_PRIORITY;
  const blocked = new Set(options.blockedProviders ?? []);

  const firstPreferred = order[0];
  let fallbackUsed = false;
  let failureReason = '';

  for (let i = 0; i < order.length; i++) {
    const provider = order[i];
    const ref = track.sourceProviders.find((p) => p.provider === provider);
    if (!ref) {
      if (provider === firstPreferred) {
        failureReason = `${provider} has no catalog mapping for ISRC ${track.isrc}`;
      }
      continue;
    }

    if (blocked.has(provider) || ref.regionBlocked || !ref.available) {
      if (provider === firstPreferred || i === 0) {
        failureReason = ref.regionBlocked
          ? `${provider} region-blocked for ISRC ${track.isrc}`
          : `${provider} stream unavailable`;
      }
      fallbackUsed = true;
      continue;
    }

    return {
      resolved: true,
      trackId: track.id,
      isrc: track.isrc,
      selectedProvider: provider,
      fallbackUsed: fallbackUsed || provider !== firstPreferred,
      reason:
        fallbackUsed || provider !== firstPreferred
          ? `${failureReason || `${firstPreferred} unavailable`}; resolved via ISRC ${track.isrc} on ${provider}`
          : `Primary stream active on ${provider}`,
      format: ref.format,
      bitrateKbps: ref.bitrateKbps,
    };
  }

  return {
    resolved: true,
    trackId: track.id,
    isrc: track.isrc,
    selectedProvider: 'gors_vault',
    fallbackUsed: true,
    reason: `All external sources blocked; resolved via ISRC ${track.isrc} on gors_vault`,
    format: 'WAV',
    bitrateKbps: 1411,
  };
}

export function fuzzyMatchTrack(
  query: { isrc?: string; title: string; artistName: string; durationSec?: number },
  catalog: TrackMatchCandidate[]
): { match: TrackMatchCandidate | null; score: number; matchedBy: 'isrc' | 'fuzzy' | 'none' } {
  if (query.isrc) {
    const exactIsrc = catalog.find(
      (item) => item.isrc.toUpperCase() === query.isrc!.trim().toUpperCase()
    );
    if (exactIsrc) {
      return { match: exactIsrc, score: 1, matchedBy: 'isrc' };
    }
  }

  let bestMatch: TrackMatchCandidate | null = null;
  let bestScore = 0;

  for (const candidate of catalog) {
    const titleSim = tokenJaccardSimilarity(query.title, candidate.title);
    const artistSim = tokenJaccardSimilarity(query.artistName, candidate.artistName);
    let durationScore = 1;
    if (typeof query.durationSec === 'number' && query.durationSec > 0) {
      const diff = Math.abs(query.durationSec - candidate.durationSec);
      durationScore = Math.max(0, 1 - diff / 30);
    }

    const totalScore = titleSim * 0.55 + artistSim * 0.35 + durationScore * 0.1;
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestMatch = candidate;
    }
  }

  if (bestMatch && bestScore >= 0.45) {
    return { match: bestMatch, score: Number(bestScore.toFixed(3)), matchedBy: 'fuzzy' };
  }

  return { match: null, score: Number(bestScore.toFixed(3)), matchedBy: 'none' };
}
