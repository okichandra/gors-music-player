import type { TrackDTO } from '../store/playerSlice';

export interface YouTubeTrackInput {
  videoId: string;
  title: string;
  artistName: string;
  channelTitle: string;
  thumbnailUrl: string;
  durationSec: number;
  catalogTrackId?: number;
}

export function hashVideoIdToTrackId(videoId: string): number {
  let hash = 0;
  for (let i = 0; i < videoId.length; i++) {
    hash = (hash * 31 + videoId.charCodeAt(i)) % 900000;
  }
  return 10000 + Math.abs(hash);
}

export function youtubeItemToTrackDTO(item: YouTubeTrackInput): TrackDTO {
  const cleanVideoId = (item.videoId || '').trim();
  const mappedId = item.catalogTrackId ?? hashVideoIdToTrackId(cleanVideoId || item.title);
  const cover =
    item.thumbnailUrl && item.thumbnailUrl.trim()
      ? item.thumbnailUrl
      : cleanVideoId
      ? `https://i.ytimg.com/vi/${cleanVideoId}/hqdefault.jpg`
      : '/src/assets/images/album_nocturne_amber_1794838682251.jpg';

  return {
    id: mappedId,
    isrc: cleanVideoId ? `YT:${cleanVideoId}` : `YT${mappedId}`,
    trackNumber: 1,
    title: item.title,
    durationSec: item.durationSec || 180,
    lufsIntegrated: -14.0,
    truePeakDb: -1.0,
    bpm: 100,
    musicalKey: 'Stereo',
    sampleRateHz: 48000,
    bitDepth: 24,
    explicit: false,
    youtubeVideoId: cleanVideoId,
    youtubeChannelTitle: item.channelTitle || item.artistName,
    sourceProviders: [
      {
        provider: 'ytmusic',
        externalId: cleanVideoId,
        available: true,
        bitrateKbps: 256,
        format: 'OPUS',
      },
    ],
    audioParams: {
      baseFreqHz: 146.83,
      chordProgression: [0, 3, 7, 10],
      tempoBpm: 100,
      waveform: 'electric_keys',
      harmonicProfile: [1, 0.4, 0.2, 0.08],
    },
    album: {
      id: mappedId,
      slug: `yt-release-${cleanVideoId || mappedId}`,
      title: item.channelTitle || 'YouTube Audio Stream',
      releaseYear: new Date().getFullYear(),
      coverUrl: cover,
      dominantColor: '#D99B52',
      secondaryColor: '#1B2029',
      genre: 'YouTube Music',
      label: 'YouTube Data API',
      upc: cleanVideoId || String(mappedId),
    },
    artist: {
      id: mappedId,
      slug: `yt-artist-${cleanVideoId || mappedId}`,
      name: item.artistName || item.channelTitle || 'YouTube Artist',
      bio: `Audio stream sourced via YouTube Data API (${item.channelTitle || item.artistName}).`,
      country: 'Global',
      imageUrl: cover,
      genres: ['YouTube Music'],
      monthlyListeners: 0,
    },
  };
}
