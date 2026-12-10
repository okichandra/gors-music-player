export type ContinentId =
  | 'north-america'
  | 'south-america'
  | 'europe'
  | 'africa'
  | 'asia'
  | 'oceania';

export interface ContinentRegion {
  id: ContinentId;
  name: string;
  viewBox: [number, number, number, number];
  labelPos: [number, number];
  /** Stylized multi-polygon SVG landmass paths inside 1000x500 Equirectangular space */
  paths: string[];
}

export interface CountryNode {
  code: string;
  name: string;
  continentId: ContinentId;
  x: number;
  y: number;
  seedQuery: string;
}

export const WORLD_VIEWBOX: [number, number, number, number] = [0, 0, 1000, 500];

export const CONTINENTS: ContinentRegion[] = [
  {
    id: 'north-america',
    name: 'North America',
    viewBox: [40, 28, 340, 250],
    labelPos: [195, 138],
    paths: [
      // Mainland North & Central America
      'M86,78 L140,62 L212,52 L288,58 L322,92 L300,126 L278,154 L256,178 L234,198 L224,228 L244,244 L256,256 L240,262 L214,242 L192,216 L176,192 L144,174 L124,148 L96,120 Z',
      // Alaska & Arctic islands accent
      'M62,72 L96,60 L108,82 L74,94 Z',
      'M260,34 L318,28 L338,48 L292,56 Z',
    ],
  },
  {
    id: 'south-america',
    name: 'South America',
    viewBox: [215, 238, 175, 240],
    labelPos: [298, 345],
    paths: [
      'M256,256 L296,262 L338,288 L358,318 L344,358 L318,396 L296,434 L276,466 L262,462 L254,420 L248,368 L238,318 L242,276 Z',
    ],
  },
  {
    id: 'europe',
    name: 'Europe',
    viewBox: [418, 40, 210, 165],
    labelPos: [518, 125],
    paths: [
      // Continental Europe + Scandinavia + UK
      'M452,162 L446,136 L472,118 L496,110 L516,84 L548,66 L584,74 L596,102 L584,132 L592,158 L566,172 L538,166 L516,174 L488,168 L466,174 Z',
      // UK & Ireland
      'M444,108 L462,100 L468,124 L448,128 Z',
      // Iberia
      'M442,148 L470,146 L468,172 L442,170 Z',
    ],
  },
  {
    id: 'africa',
    name: 'Africa',
    viewBox: [422, 176, 200, 250],
    labelPos: [524, 286],
    paths: [
      'M448,192 L506,184 L558,194 L584,228 L602,268 L588,304 L574,342 L552,388 L528,412 L506,396 L496,356 L486,314 L462,292 L434,274 L428,236 Z',
      // Madagascar
      'M584,354 L598,350 L592,384 L578,382 Z',
    ],
  },
  {
    id: 'asia',
    name: 'Asia',
    viewBox: [565, 38, 360, 285],
    labelPos: [740, 152],
    paths: [
      // Main Eurasian Asian landmass
      'M592,76 L678,56 L776,58 L874,76 L908,104 L882,134 L848,158 L832,192 L808,218 L774,234 L748,258 L718,242 L696,262 L666,232 L642,216 L608,218 L586,186 L588,142 Z',
      // Japan
      'M858,144 L874,134 L882,162 L864,174 Z',
      // Maritime Southeast Asia (Indonesia & Philippines)
      'M768,266 L812,268 L826,284 L774,284 Z',
      'M832,226 L846,222 L848,250 L834,248 Z',
    ],
  },
  {
    id: 'oceania',
    name: 'Oceania',
    viewBox: [740, 290, 225, 175],
    labelPos: [842, 368],
    paths: [
      // Australia
      'M768,334 L824,316 L868,334 L878,376 L848,408 L792,402 L762,374 Z',
      // New Zealand
      'M906,396 L924,386 L928,422 L908,430 Z',
    ],
  },
];

export const COUNTRIES: CountryNode[] = [
  // North America
  { code: 'US', name: 'United States', continentId: 'north-america', x: 185, y: 148, seedQuery: 'top US pop indie artists hits' },
  { code: 'CA', name: 'Canada', continentId: 'north-america', x: 196, y: 96, seedQuery: 'top Canadian music artists hits' },
  { code: 'MX', name: 'Mexico', continentId: 'north-america', x: 184, y: 204, seedQuery: 'top Mexico Latin music artists hits' },

  // South America
  { code: 'BR', name: 'Brazil', continentId: 'south-america', x: 318, y: 326, seedQuery: 'top Brazil MPB funk pop artists hits' },
  { code: 'AR', name: 'Argentina', continentId: 'south-america', x: 280, y: 404, seedQuery: 'top Argentina rock pop urbano hits' },
  { code: 'CO', name: 'Colombia', continentId: 'south-america', x: 258, y: 274, seedQuery: 'top Colombia reggaeton Latin pop hits' },

  // Europe
  { code: 'GB', name: 'United Kingdom', continentId: 'europe', x: 456, y: 116, seedQuery: 'top UK British music artists hits' },
  { code: 'FR', name: 'France', continentId: 'europe', x: 482, y: 138, seedQuery: 'top French pop electro artists hits' },
  { code: 'DE', name: 'Germany', continentId: 'europe', x: 512, y: 126, seedQuery: 'top German music artists hits' },
  { code: 'ES', name: 'Spain', continentId: 'europe', x: 456, y: 160, seedQuery: 'top Spanish music artists hits' },
  { code: 'SE', name: 'Sweden', continentId: 'europe', x: 534, y: 88, seedQuery: 'top Swedish pop electronic artists hits' },

  // Africa
  { code: 'NG', name: 'Nigeria', continentId: 'africa', x: 484, y: 268, seedQuery: 'top Nigerian Afrobeats artists hits' },
  { code: 'ZA', name: 'South Africa', continentId: 'africa', x: 536, y: 382, seedQuery: 'top South Africa amapiano artists hits' },
  { code: 'EG', name: 'Egypt', continentId: 'africa', x: 556, y: 212, seedQuery: 'top Egyptian Arabic pop artists hits' },
  { code: 'KE', name: 'Kenya', continentId: 'africa', x: 572, y: 292, seedQuery: 'top Kenyan music artists hits' },

  // Asia
  { code: 'JP', name: 'Japan', continentId: 'asia', x: 874, y: 155, seedQuery: 'top Japanese J-Pop city pop artists hits' },
  { code: 'KR', name: 'South Korea', continentId: 'asia', x: 816, y: 164, seedQuery: 'top Korean K-Pop R&B artists hits' },
  { code: 'ID', name: 'Indonesia', continentId: 'asia', x: 794, y: 274, seedQuery: 'top Indonesian pop indie music hits' },
  { code: 'IN', name: 'India', continentId: 'asia', x: 702, y: 216, seedQuery: 'top Indian indie pop Bollywood artists hits' },
  { code: 'PH', name: 'Philippines', continentId: 'asia', x: 838, y: 236, seedQuery: 'top OPM Philippines music artists hits' },

  // Oceania
  { code: 'AU', name: 'Australia', continentId: 'oceania', x: 822, y: 364, seedQuery: 'top Australian indie electronic pop hits' },
  { code: 'NZ', name: 'New Zealand', continentId: 'oceania', x: 916, y: 408, seedQuery: 'top New Zealand music artists hits' },
];

export function findContinent(id: ContinentId | null): ContinentRegion | null {
  if (!id) return null;
  return CONTINENTS.find((c) => c.id === id) ?? null;
}

export function getCountriesByContinent(continentId: ContinentId): CountryNode[] {
  return COUNTRIES.filter((c) => c.continentId === continentId);
}

export function findCountry(code: string | null): CountryNode | null {
  if (!code) return null;
  return COUNTRIES.find((c) => c.code === code.toUpperCase()) ?? null;
}
