import type {
  AudioSynthesisParams,
  LyricLineRecord,
  SourceProviderRef,
} from '../db/schema.ts';

export interface SeedArtist {
  slug: string;
  name: string;
  bio: string;
  country: string;
  imageUrl: string;
  genres: string[];
  monthlyListeners: number;
}

export interface SeedAlbum {
  slug: string;
  title: string;
  artistSlug: string;
  releaseYear: number;
  coverUrl: string;
  dominantColor: string;
  secondaryColor: string;
  genre: string;
  label: string;
  upc: string;
}

export interface SeedTrack {
  isrc: string;
  albumSlug: string;
  artistSlug: string;
  trackNumber: number;
  title: string;
  durationSec: number;
  lufsIntegrated: number;
  truePeakDb: number;
  bpm: number;
  musicalKey: string;
  sampleRateHz: number;
  bitDepth: number;
  sourceProviders: SourceProviderRef[];
  audioParams: AudioSynthesisParams;
  explicit: boolean;
  lyrics: LyricLineRecord[];
}

export const STUDIO_HERO_IMAGE = '/src/assets/images/gors_studio_hero_1794838683777.jpg';

export const SEED_ARTISTS: SeedArtist[] = [
  {
    slug: 'kaelen-voss',
    name: 'Kaelen Voss',
    bio: 'Berlin-based electro-acoustic composer working with tape loops, Fender Rhodes, and architectural room resonance.',
    country: 'Germany',
    imageUrl: '/src/assets/images/album_nocturne_amber_1794838682251.jpg',
    genres: ['Ambient Jazz', 'Electro-Acoustic'],
    monthlyListeners: 418200,
  },
  {
    slug: 'soren-lindqvist',
    name: 'Soren Lindqvist',
    bio: 'Stockholm minimalist producer crafting sub-arctic synthesizer textures and slow-moving polyrhythms.',
    country: 'Sweden',
    imageUrl: '/src/assets/images/album_nordic_cobalt_1794838682411.jpg',
    genres: ['Nordic Electronic', 'Downtempo'],
    monthlyListeners: 629400,
  },
  {
    slug: 'aki-takahashi',
    name: 'Aki Takahashi',
    bio: 'Kyoto field recordist and acoustic guitarist blending damp cedar resonances with intimate fingerpicked patterns.',
    country: 'Japan',
    imageUrl: '/src/assets/images/album_moss_acoustic_1794838682632.jpg',
    genres: ['Modern Folk', 'Soundscape'],
    monthlyListeners: 312900,
  },
  {
    slug: 'maren-solberg',
    name: 'Maren Solberg',
    bio: 'Oslo vocalist and chamber soul arranger pairing warm contralto phrasing with upright bass and brushed percussion.',
    country: 'Norway',
    imageUrl: '/src/assets/images/album_velvet_crimson_1794838684068.jpg',
    genres: ['Chamber Soul', 'Nu-Jazz'],
    monthlyListeners: 540100,
  },
  {
    slug: 'clara-vance',
    name: 'Clara Vance',
    bio: 'Zurich pianist and sound sculptor exploring prepared piano harmonics and pure sine interference.',
    country: 'Switzerland',
    imageUrl: '/src/assets/images/album_monolith_silver_1794838683233.jpg',
    genres: ['Modern Classical', 'Minimalism'],
    monthlyListeners: 289500,
  },
];

export const SEED_ALBUMS: SeedAlbum[] = [
  {
    slug: 'nocturne-in-amber',
    title: 'Nocturne in Amber',
    artistSlug: 'kaelen-voss',
    releaseYear: 2026,
    coverUrl: '/src/assets/images/album_nocturne_amber_1794838682251.jpg',
    dominantColor: '#D99B52',
    secondaryColor: '#2B2219',
    genre: 'Electro-Acoustic',
    label: 'Klangwerk Editions',
    upc: '4059281001014',
  },
  {
    slug: 'cobalt-horizon',
    title: 'Cobalt Horizon',
    artistSlug: 'soren-lindqvist',
    releaseYear: 2025,
    coverUrl: '/src/assets/images/album_nordic_cobalt_1794838682411.jpg',
    dominantColor: '#5B82B8',
    secondaryColor: '#162133',
    genre: 'Nordic Electronic',
    label: 'Skagerak Tapes',
    upc: '7320471002029',
  },
  {
    slug: 'basalt-and-moss',
    title: 'Basalt & Moss',
    artistSlug: 'aki-takahashi',
    releaseYear: 2026,
    coverUrl: '/src/assets/images/album_moss_acoustic_1794838682632.jpg',
    dominantColor: '#6E9C7B',
    secondaryColor: '#18241D',
    genre: 'Acoustic Soundscape',
    label: 'Kamo River Press',
    upc: '4988001003037',
  },
  {
    slug: 'velvet-interlude',
    title: 'Velvet Interlude',
    artistSlug: 'maren-solberg',
    releaseYear: 2025,
    coverUrl: '/src/assets/images/album_velvet_crimson_1794838684068.jpg',
    dominantColor: '#B85A56',
    secondaryColor: '#291719',
    genre: 'Chamber Soul',
    label: 'Fjord Note',
    upc: '7041881004042',
  },
  {
    slug: 'anodized-studies',
    title: 'Anodized Studies',
    artistSlug: 'clara-vance',
    releaseYear: 2026,
    coverUrl: '/src/assets/images/album_monolith_silver_1794838683233.jpg',
    dominantColor: '#A6B1BD',
    secondaryColor: '#1D2126',
    genre: 'Modern Classical',
    label: 'Helvetia Acoustics',
    upc: '7612341005058',
  },
];

export const SEED_TRACKS: SeedTrack[] = [
  {
    isrc: 'USGRS2600101',
    albumSlug: 'nocturne-in-amber',
    artistSlug: 'kaelen-voss',
    trackNumber: 1,
    title: 'Amber Glass',
    durationSec: 45,
    lufsIntegrated: -16.2,
    truePeakDb: -1.4,
    bpm: 78,
    musicalKey: 'D minor',
    sampleRateHz: 96000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-amber-01', available: true, bitrateKbps: 2304, format: 'FLAC' },
      { provider: 'tidal', externalId: 'td-amber-01', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'spotify', externalId: 'sp-amber-01', available: true, bitrateKbps: 320, format: 'HLS_AAC' },
      { provider: 'ytmusic', externalId: 'yt-amber-01', available: true, bitrateKbps: 256, format: 'OPUS' },
    ],
    audioParams: {
      baseFreqHz: 146.83,
      chordProgression: [0, 3, 7, 10, 5, 8, 12, 7],
      tempoBpm: 78,
      waveform: 'electric_keys',
      harmonicProfile: [1, 0.45, 0.18, 0.08],
    },
    lyrics: [
      {
        timeSec: 0,
        text: 'Late light crosses the concrete wall',
        translations: {
          es: 'La luz tardia cruza el muro de hormigon',
          ja: '遅い光がコンクリートの壁を横切る',
          de: 'Spates Licht kreuzt die Betonwand',
        },
      },
      {
        timeSec: 6,
        text: 'Warm dust settles where the shadows fall',
        translations: {
          es: 'El polvo calido se posa donde caen las sombras',
          ja: '影が落ちる場所に温かい埃が積もる',
          de: 'Warmer Staub legt sich dorthin, wo die Schatten fallen',
        },
      },
      {
        timeSec: 12,
        text: 'Needle drops on a quiet groove',
        translations: {
          es: 'La aguja cae sobre un surco tranquilo',
          ja: '針が静かな溝に降りる',
          de: 'Die Nadel senkt sich auf eine ruhige Rille',
        },
      },
      {
        timeSec: 18,
        text: 'No static left for the room to prove',
        translations: {
          es: 'No queda estatica que la habitacion deba probar',
          ja: '部屋が証明すべき雑音はもう残っていない',
          de: 'Kein Rauschen mehr, das der Raum beweisen muss',
        },
      },
      {
        timeSec: 25,
        text: 'Hold the chord through the amber pane',
        translations: {
          es: 'Sosten el acorde a traves del cristal ambar',
          ja: '琥珀の窓越しに和音を保つ',
          de: 'Halte den Akkord durch die bernsteinfarbene Scheibe',
        },
      },
      {
        timeSec: 33,
        text: 'Silence keeps what the echoes gain',
        translations: {
          es: 'El silencio guarda lo que ganan los ecos',
          ja: '静寂は残響が得たものを守り続ける',
          de: 'Die Stille bewahrt, was die Echos gewinnen',
        },
      },
    ],
  },
  {
    isrc: 'USGRS2600102',
    albumSlug: 'nocturne-in-amber',
    artistSlug: 'kaelen-voss',
    trackNumber: 2,
    title: 'Concrete Sun',
    durationSec: 42,
    lufsIntegrated: -13.4,
    truePeakDb: -0.9,
    bpm: 84,
    musicalKey: 'F major',
    sampleRateHz: 96000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-amber-02', available: false, regionBlocked: true, bitrateKbps: 2304, format: 'FLAC' },
      { provider: 'tidal', externalId: 'td-amber-02', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'deezer', externalId: 'dz-amber-02', available: true, bitrateKbps: 1411, format: 'FLAC' },
    ],
    audioParams: {
      baseFreqHz: 174.61,
      chordProgression: [0, 4, 7, 11, 2, 5, 9, 12],
      tempoBpm: 84,
      waveform: 'warm_pad',
      harmonicProfile: [1, 0.35, 0.2, 0.05],
    },
    lyrics: [
      { timeSec: 0, text: 'Morning angles through steel and pine', translations: { es: 'Angulos matutinos entre acero y pino', ja: '朝日が鉄と松の間を差し込む' } },
      { timeSec: 8, text: 'Measured pulse on a steady line', translations: { es: 'Pulso medido en una linea estable', ja: '安定した線の上の測られた鼓動' } },
      { timeSec: 16, text: 'Every room has a resonant hum', translations: { es: 'Cada sala tiene un zumbido resonante', ja: 'すべての部屋に共鳴する響きがある' } },
      { timeSec: 25, text: 'Wait until the low strings come', translations: { es: 'Espera hasta que lleguen las cuerdas graves', ja: '低い弦が響くまで待って' } },
    ],
  },
  {
    isrc: 'SEGRS2600201',
    albumSlug: 'cobalt-horizon',
    artistSlug: 'soren-lindqvist',
    trackNumber: 1,
    title: 'Fjord Drift',
    durationSec: 48,
    lufsIntegrated: -15.6,
    truePeakDb: -1.2,
    bpm: 92,
    musicalKey: 'A minor',
    sampleRateHz: 48000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-fjord-01', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'spotify', externalId: 'sp-fjord-01', available: true, bitrateKbps: 320, format: 'HLS_AAC' },
      { provider: 'ytmusic', externalId: 'yt-fjord-01', available: true, bitrateKbps: 256, format: 'OPUS' },
    ],
    audioParams: {
      baseFreqHz: 110.0,
      chordProgression: [0, 3, 7, 12, 7, 5, 3, 0],
      tempoBpm: 92,
      waveform: 'warm_pad',
      harmonicProfile: [1, 0.5, 0.25, 0.12],
    },
    lyrics: [
      { timeSec: 0, text: 'Cold horizon meets the ink-blue tide', translations: { es: 'El horizonte frio se une a la marea azul', ja: '冷たい水平線が藍色の潮と出会う' } },
      { timeSec: 9, text: 'Signals travel where the currents glide', translations: { es: 'Las senales viajan donde fluyen las corrientes', ja: '海流が滑る場所を信号が旅する' } },
      { timeSec: 19, text: 'Distant beacon in the northern mist', translations: { es: 'Faro distante en la niebla del norte', ja: '北の霧の中の遠い灯台' } },
      { timeSec: 30, text: 'Nothing hurried, nothing missed', translations: { es: 'Nada apresurado, nada perdido', ja: '急ぐものも、見落とすものもない' } },
    ],
  },
  {
    isrc: 'SEGRS2600202',
    albumSlug: 'cobalt-horizon',
    artistSlug: 'soren-lindqvist',
    trackNumber: 2,
    title: 'Subzero Telemetry',
    durationSec: 44,
    lufsIntegrated: -12.1,
    truePeakDb: -0.6,
    bpm: 108,
    musicalKey: 'E minor',
    sampleRateHz: 48000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'tidal', externalId: 'td-fjord-02', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'deezer', externalId: 'dz-fjord-02', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'jiosaavn', externalId: 'js-fjord-02', available: true, bitrateKbps: 320, format: 'HLS_AAC' },
    ],
    audioParams: {
      baseFreqHz: 164.81,
      chordProgression: [0, 3, 7, 10, 12, 10, 7, 3],
      tempoBpm: 108,
      waveform: 'triangle',
      harmonicProfile: [1, 0.3, 0.15, 0.05],
    },
    lyrics: [
      { timeSec: 0, text: 'Ice settles on the glass array', translations: { es: 'El hielo se posa sobre el cristal', ja: '氷がガラスの列に降りる' } },
      { timeSec: 10, text: 'Fourteen hours to the break of day', translations: { es: 'Catorce horas hasta el amanecer', ja: '夜明けまで十四時間' } },
      { timeSec: 22, text: 'Clear reception across open sea', translations: { es: 'Recepcion clara sobre mar abierto', ja: '外洋を越える澄んだ受信' } },
    ],
  },
  {
    isrc: 'JPGRS2600301',
    albumSlug: 'basalt-and-moss',
    artistSlug: 'aki-takahashi',
    trackNumber: 1,
    title: 'Basalt Rain',
    durationSec: 46,
    lufsIntegrated: -17.5,
    truePeakDb: -2.1,
    bpm: 72,
    musicalKey: 'G major',
    sampleRateHz: 96000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-moss-01', available: true, bitrateKbps: 2304, format: 'FLAC' },
      { provider: 'tidal', externalId: 'td-moss-01', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'spotify', externalId: 'sp-moss-01', available: false, regionBlocked: true, bitrateKbps: 320, format: 'HLS_AAC' },
    ],
    audioParams: {
      baseFreqHz: 196.0,
      chordProgression: [0, 4, 7, 11, 7, 4, 2, 0],
      tempoBpm: 72,
      waveform: 'acoustic_pluck',
      harmonicProfile: [1, 0.6, 0.25, 0.1],
    },
    lyrics: [
      { timeSec: 0, text: 'Rain gathers in the dark stone seam', translations: { es: 'La lluvia se reune en la piedra oscura', ja: '雨が黒い石の隙間に集まる' } },
      { timeSec: 9, text: 'Cedar needles drifting down the stream', translations: { es: 'Agujas de cedro bajando por el arroyo', ja: '杉の葉が小川を流れていく' } },
      { timeSec: 19, text: 'Soft percussion on the garden slate', translations: { es: 'Percusion suave sobre la pizarra del jardin', ja: '庭の石畳に落ちる柔らかな雨音' } },
      { timeSec: 29, text: 'Quiet hours never come too late', translations: { es: 'Las horas tranquilas nunca llegan tarde', ja: '静かな時間は決して遅すぎない' } },
    ],
  },
  {
    isrc: 'JPGRS2600302',
    albumSlug: 'basalt-and-moss',
    artistSlug: 'aki-takahashi',
    trackNumber: 2,
    title: 'Cedar Resonator',
    durationSec: 40,
    lufsIntegrated: -16.8,
    truePeakDb: -1.8,
    bpm: 68,
    musicalKey: 'C major',
    sampleRateHz: 96000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-moss-02', available: true, bitrateKbps: 2304, format: 'FLAC' },
      { provider: 'ytmusic', externalId: 'yt-moss-02', available: true, bitrateKbps: 256, format: 'OPUS' },
    ],
    audioParams: {
      baseFreqHz: 130.81,
      chordProgression: [0, 4, 7, 9, 12, 9, 7, 4],
      tempoBpm: 68,
      waveform: 'acoustic_pluck',
      harmonicProfile: [1, 0.5, 0.2, 0.08],
    },
    lyrics: [
      { timeSec: 0, text: 'Wood remembers every season passed', translations: { ja: '木は過ぎたすべての季節を覚えている' } },
      { timeSec: 12, text: 'Open strings that hold the breath at last', translations: { ja: 'ついに息を留める開放弦' } },
      { timeSec: 24, text: 'Moss turns greener after heavy rain', translations: { ja: '大雨のあと苔はいっそう緑になる' } },
    ],
  },
  {
    isrc: 'NOGRS2600401',
    albumSlug: 'velvet-interlude',
    artistSlug: 'maren-solberg',
    trackNumber: 1,
    title: 'Velvet Room',
    durationSec: 46,
    lufsIntegrated: -11.8,
    truePeakDb: -0.7,
    bpm: 76,
    musicalKey: 'Eb major',
    sampleRateHz: 48000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'spotify', externalId: 'sp-velvet-01', available: true, bitrateKbps: 320, format: 'HLS_AAC' },
      { provider: 'tidal', externalId: 'td-velvet-01', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'deezer', externalId: 'dz-velvet-01', available: true, bitrateKbps: 1411, format: 'FLAC' },
    ],
    audioParams: {
      baseFreqHz: 155.56,
      chordProgression: [0, 4, 7, 10, 5, 9, 12, 7],
      tempoBpm: 76,
      waveform: 'electric_keys',
      harmonicProfile: [1, 0.4, 0.2, 0.1],
    },
    lyrics: [
      { timeSec: 0, text: 'Curtain drawn against the city glare', translations: { es: 'Cortina cerrada frente al brillo urbano', ja: '街の光を遮る厚いカーテン' } },
      { timeSec: 10, text: 'Upright bass hangs heavy in the air', translations: { es: 'El contrabajo flota denso en el aire', ja: 'ウッドベースが空気の中に重く響く' } },
      { timeSec: 20, text: 'Turn the dial down to a midnight glow', translations: { es: 'Baja el dial hasta un brillo de medianoche', ja: 'ダイヤルを真夜中の灯りまで落とす' } },
      { timeSec: 31, text: 'Only music knows the way to go', translations: { es: 'Solo la musica sabe el camino', ja: '音楽だけが行く道を知っている' } },
    ],
  },
  {
    isrc: 'NOGRS2600402',
    albumSlug: 'velvet-interlude',
    artistSlug: 'maren-solberg',
    trackNumber: 2,
    title: 'Tungsten Brass',
    durationSec: 43,
    lufsIntegrated: -13.9,
    truePeakDb: -1.1,
    bpm: 82,
    musicalKey: 'Bb minor',
    sampleRateHz: 48000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-velvet-02', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'jiosaavn', externalId: 'js-velvet-02', available: true, bitrateKbps: 320, format: 'HLS_AAC' },
    ],
    audioParams: {
      baseFreqHz: 116.54,
      chordProgression: [0, 3, 7, 10, 8, 5, 3, 0],
      tempoBpm: 82,
      waveform: 'warm_pad',
      harmonicProfile: [1, 0.45, 0.25, 0.1],
    },
    lyrics: [
      { timeSec: 0, text: 'Single lamp beside the upright frame', translations: { es: 'Una sola lampara junto al marco vertical' } },
      { timeSec: 12, text: 'Every evening sounds a little changed', translations: { es: 'Cada noche suena un poco distinta' } },
      { timeSec: 25, text: 'Hold the cadence until morning breaks', translations: { es: 'Manten la cadencia hasta el alba' } },
    ],
  },
  {
    isrc: 'DEGRS2600501',
    albumSlug: 'anodized-studies',
    artistSlug: 'clara-vance',
    trackNumber: 1,
    title: 'Anodized Etude',
    durationSec: 44,
    lufsIntegrated: -18.4,
    truePeakDb: -2.4,
    bpm: 64,
    musicalKey: 'C minor',
    sampleRateHz: 192000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'qobuz', externalId: 'qb-mono-01', available: true, bitrateKbps: 4608, format: 'FLAC' },
      { provider: 'tidal', externalId: 'td-mono-01', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'ytmusic', externalId: 'yt-mono-01', available: true, bitrateKbps: 256, format: 'OPUS' },
    ],
    audioParams: {
      baseFreqHz: 130.81,
      chordProgression: [0, 3, 7, 11, 12, 7, 3, 0],
      tempoBpm: 64,
      waveform: 'sine',
      harmonicProfile: [1, 0.25, 0.1, 0.03],
    },
    lyrics: [
      { timeSec: 0, text: 'Pure harmonics in brushed aluminum', translations: { es: 'Armonicos puros en aluminio cepillado', ja: 'ヘアライン加工のアルミに響く倍音' } },
      { timeSec: 11, text: 'Measured silence between hammer strokes', translations: { es: 'Silencio medido entre golpes de martillo', ja: 'ハンマーの打鍵の間の測られた静寂' } },
      { timeSec: 22, text: 'Every overtone decays in time', translations: { es: 'Cada sobretono decae a tiempo', ja: 'すべての倍音が時間とともに減衰する' } },
    ],
  },
  {
    isrc: 'DEGRS2600502',
    albumSlug: 'anodized-studies',
    artistSlug: 'clara-vance',
    trackNumber: 2,
    title: 'Diffuser No. 4',
    durationSec: 41,
    lufsIntegrated: -16.9,
    truePeakDb: -1.6,
    bpm: 70,
    musicalKey: 'E flat major',
    sampleRateHz: 192000,
    bitDepth: 24,
    explicit: false,
    sourceProviders: [
      { provider: 'tidal', externalId: 'td-mono-02', available: true, bitrateKbps: 1411, format: 'FLAC' },
      { provider: 'spotify', externalId: 'sp-mono-02', available: true, bitrateKbps: 320, format: 'HLS_AAC' },
    ],
    audioParams: {
      baseFreqHz: 155.56,
      chordProgression: [0, 4, 7, 12, 9, 7, 4, 0],
      tempoBpm: 70,
      waveform: 'sine',
      harmonicProfile: [1, 0.3, 0.12, 0.04],
    },
    lyrics: [
      { timeSec: 0, text: 'Angles scatter what the room reflects', translations: { de: 'Winkel streuen, was der Raum reflektiert' } },
      { timeSec: 14, text: 'Stillness balanced on a hairline edge', translations: { de: 'Stille auf einer haarscharfen Kante' } },
      { timeSec: 27, text: 'Fade to zero without clipping noise', translations: { de: 'Ausblenden auf Null ohne Verzerrung' } },
    ],
  },
];
