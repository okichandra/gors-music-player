import React, { useEffect, useState } from 'react';
import {
  Globe2,
  Loader2,
  MapPin,
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  RotateCcw,
  User,
} from 'lucide-react';
import { formatTimecode } from '../core/audioMath';
import {
  CONTINENTS,
  findContinent,
  findCountry,
  getCountriesByContinent,
  WORLD_VIEWBOX,
  type ContinentId,
  type CountryNode,
} from '../core/worldMapData';
import { youtubeItemToTrackDTO } from '../core/youtubeTrack';
import { gorsFetch } from '../lib/apiClient';
import type {
  YouTubeArtistCard,
  YouTubeSearchResponse,
} from '../server/youtubeDataApi';
import { openYouTubeArtist, type TrackDTO } from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';
import { SongActionsMenu, type SongPlaylistSummary } from './SongActionsMenu';

interface DiscoverSongMapProps {
  playlists: SongPlaylistSummary[];
  onRefreshPlaylists: () => void;
  onPlayTrack: (track: TrackDTO) => void;
  onTogglePlay: () => void;
  onNotify?: (msg: string) => void;
}

export const DiscoverSongMap: React.FC<DiscoverSongMapProps> = ({
  playlists,
  onRefreshPlaylists,
  onPlayTrack,
  onTogglePlay,
  onNotify,
}) => {
  const dispatch = useAppDispatch();
  const currentTrackId = useAppSelector((s) => s.player.currentTrackId);
  const isPlaying = useAppSelector((s) => s.player.isPlaying);

  const [selectedContinentId, setSelectedContinentId] = useState<ContinentId | null>(null);
  const [selectedCountryCode, setSelectedCountryCode] = useState<string | null>(null);
  const [zoomScale, setZoomScale] = useState<number>(1);

  const [countryLoading, setCountryLoading] = useState(false);
  const [countryError, setCountryError] = useState<string | null>(null);
  const [countryArtists, setCountryArtists] = useState<YouTubeArtistCard[]>([]);
  const [countrySongs, setCountrySongs] = useState<TrackDTO[]>([]);

  const activeContinent = findContinent(selectedContinentId);
  const activeCountry = findCountry(selectedCountryCode);
  const visibleCountries = selectedContinentId
    ? getCountriesByContinent(selectedContinentId)
    : [];

  useEffect(() => {
    if (!activeCountry) return;
    let active = true;
    setCountryLoading(true);
    setCountryError(null);

    const params = new URLSearchParams({
      countryCode: activeCountry.code,
      countryName: activeCountry.name,
      seedQuery: activeCountry.seedQuery,
    });
    gorsFetch<YouTubeSearchResponse>(`/api/youtube/country-top?${params.toString()}`)
      .then((res) => {
        if (!active) return;
        if (res.error) {
          setCountryError(res.error);
          setCountryArtists([]);
          setCountrySongs([]);
        } else {
          setCountryArtists(res.artists ?? []);
          setCountrySongs((res.items ?? []).map((item) => youtubeItemToTrackDTO(item)));
        }
      })
      .catch((err) => {
        if (!active) return;
        setCountryError(
          err instanceof Error ? err.message : 'Unable to load country artists'
        );
        setCountryArtists([]);
        setCountrySongs([]);
      })
      .finally(() => {
        if (active) setCountryLoading(false);
      });

    return () => {
      active = false;
    };
  }, [activeCountry?.code]);

  const handleSelectContinent = (id: ContinentId) => {
    setSelectedContinentId(id);
    setSelectedCountryCode(null);
    setCountryArtists([]);
    setCountrySongs([]);
    setCountryError(null);
    setZoomScale(1);
  };

  const handleSelectCountry = (country: CountryNode) => {
    setSelectedContinentId(country.continentId);
    setSelectedCountryCode(country.code);
    setZoomScale(1.15);
  };

  const handleResetWorld = () => {
    setSelectedContinentId(null);
    setSelectedCountryCode(null);
    setCountryArtists([]);
    setCountrySongs([]);
    setCountryError(null);
    setZoomScale(1);
  };

  // Compute interactive SVG viewBox based on continent/country selection + zoom factor
  const baseBox = activeContinent ? activeContinent.viewBox : WORLD_VIEWBOX;
  const centerX = activeCountry
    ? activeCountry.x
    : baseBox[0] + baseBox[2] / 2;
  const centerY = activeCountry
    ? activeCountry.y
    : baseBox[1] + baseBox[3] / 2;
  const effectiveW = baseBox[2] / zoomScale;
  const effectiveH = baseBox[3] / zoomScale;
  const vx = Math.max(0, Math.min(1000 - effectiveW, centerX - effectiveW / 2));
  const vy = Math.max(0, Math.min(500 - effectiveH, centerY - effectiveH / 2));
  const computedViewBox = `${vx.toFixed(1)} ${vy.toFixed(1)} ${effectiveW.toFixed(1)} ${effectiveH.toFixed(1)}`;

  return (
    <section
      aria-labelledby="discover-map-heading"
      data-testid="discover-song-map"
      className="space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 px-1">
        <div>
          <h2
            id="discover-map-heading"
            className="font-display text-xl font-semibold text-white flex items-center gap-2"
          >
            <Globe2 className="h-5 w-5 text-white/75" aria-hidden="true" />
            <span>Song Map</span>
          </h2>
          <p className="text-xs text-white/55 mt-0.5">
            {activeCountry
              ? `${activeContinent?.name} · ${activeCountry.name}`
              : activeContinent
              ? `${activeContinent.name} — choose a country to explore top artists`
              : 'Click a continent, then select a country to explore popular artists and songs.'}
          </p>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setZoomScale((z) => Math.min(2.4, Number((z + 0.25).toFixed(2))))}
            aria-label="Zoom in map"
            title="Zoom in"
            className="glass-pill inline-flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:bg-white/20 hover:text-white transition-colors"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => setZoomScale((z) => Math.max(1, Number((z - 0.25).toFixed(2))))}
            aria-label="Zoom out map"
            title="Zoom out"
            className="glass-pill inline-flex h-8 w-8 items-center justify-center rounded-full text-white/80 hover:bg-white/20 hover:text-white transition-colors"
          >
            <Minus className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          {(selectedContinentId || zoomScale > 1) && (
            <button
              type="button"
              onClick={handleResetWorld}
              aria-label="Reset map to world view"
              className="glass-pill inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-white/85 hover:bg-white/20 transition-colors"
            >
              <RotateCcw className="h-3 w-3" aria-hidden="true" />
              <span>World</span>
            </button>
          )}
        </div>
      </div>

      {/* Interactive SVG World / Continent Map Canvas */}
      <div className="relative overflow-hidden rounded-3xl border border-white/15 bg-white/[0.04] p-3 sm:p-4">
        <svg
          viewBox={computedViewBox}
          role="img"
          aria-label="Interactive world music map"
          className="h-60 sm:h-72 w-full transition-[viewBox] duration-500 ease-out"
        >
          {/* Subtle latitude/longitude grid */}
          <g stroke="rgba(255,255,255,0.06)" strokeWidth="0.8">
            <line x1="0" y1="125" x2="1000" y2="125" />
            <line x1="0" y1="250" x2="1000" y2="250" />
            <line x1="0" y1="375" x2="1000" y2="375" />
            <line x1="250" y1="0" x2="250" y2="500" />
            <line x1="500" y1="0" x2="500" y2="500" />
            <line x1="750" y1="0" x2="750" y2="500" />
          </g>

          {/* Continents */}
          {CONTINENTS.map((cont) => {
            const isSelected = selectedContinentId === cont.id;
            return (
              <g
                key={cont.id}
                role="button"
                tabIndex={0}
                aria-label={`Explore ${cont.name}`}
                onClick={() => handleSelectContinent(cont.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectContinent(cont.id);
                  }
                }}
                className={
                  isSelected
                    ? 'pointer-events-none focus:outline-none'
                    : 'cursor-pointer focus:outline-none'
                }
              >
                {cont.paths.map((d, idx) => (
                  <path
                    key={idx}
                    d={d}
                    fill={
                      isSelected
                        ? 'rgba(229, 169, 94, 0.28)'
                        : 'rgba(255, 255, 255, 0.11)'
                    }
                    stroke={
                      isSelected
                        ? 'rgba(229, 169, 94, 0.85)'
                        : 'rgba(255, 255, 255, 0.24)'
                    }
                    strokeWidth={isSelected ? 1.8 : 1.1}
                    className={
                      isSelected
                        ? 'transition-colors duration-200'
                        : 'transition-colors duration-200 hover:fill-white/25'
                    }
                  />
                ))}

                {!selectedContinentId && (
                  <text
                    x={cont.labelPos[0]}
                    y={cont.labelPos[1]}
                    textAnchor="middle"
                    fill="rgba(255, 255, 255, 0.85)"
                    fontSize="13"
                    fontWeight="600"
                    className="pointer-events-none select-none"
                  >
                    {cont.name}
                  </text>
                )}
              </g>
            );
          })}

          {/* Country Markers shown when a continent is selected */}
          {visibleCountries.map((country) => {
            const isCountryActive = selectedCountryCode === country.code;
            const r = isCountryActive ? 6.5 : 4.5;
            return (
              <g
                key={country.code}
                role="button"
                tabIndex={0}
                aria-label={`Select ${country.name}`}
                onClick={(e) => {
                  e.stopPropagation();
                  handleSelectCountry(country);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    handleSelectCountry(country);
                  }
                }}
                className="cursor-pointer focus:outline-none"
              >
                {/* Invisible generous hit target covering pin + label gap */}
                <circle
                  cx={country.x}
                  cy={country.y - 3}
                  r={18}
                  fill="rgba(255, 255, 255, 0.001)"
                />
                {isCountryActive && (
                  <circle
                    cx={country.x}
                    cy={country.y}
                    r={12}
                    fill="rgba(229, 169, 94, 0.25)"
                  />
                )}
                <circle
                  cx={country.x}
                  cy={country.y}
                  r={r}
                  fill={isCountryActive ? '#FFFFFF' : 'var(--gors-accent, #E5A95E)'}
                  stroke="#080A0F"
                  strokeWidth="1.4"
                />
                <text
                  x={country.x}
                  y={country.y - 9}
                  textAnchor="middle"
                  fill="#FFFFFF"
                  fontSize="9.5"
                  fontWeight={isCountryActive ? '700' : '600'}
                  className="select-none"
                >
                  {country.name}
                </text>
              </g>
            );
          })}
        </svg>

        {/* Accessible Quick Continent / Country Pill Strip */}
        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-white/10 pt-3">
          {!selectedContinentId
            ? CONTINENTS.map((cont) => (
                <button
                  key={cont.id}
                  type="button"
                  onClick={() => handleSelectContinent(cont.id)}
                  className="glass-pill rounded-full px-3.5 py-1.5 text-xs font-medium text-white/85 hover:bg-white/20 hover:text-white transition-colors"
                >
                  {cont.name}
                </button>
              ))
            : visibleCountries.map((country) => {
                const active = selectedCountryCode === country.code;
                return (
                  <button
                    key={country.code}
                    type="button"
                    onClick={() => handleSelectCountry(country)}
                    aria-pressed={active}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors ${
                      active
                        ? 'bg-white text-[#080A0F]'
                        : 'glass-pill text-white/85 hover:bg-white/20'
                    }`}
                  >
                    <MapPin className="h-3 w-3" aria-hidden="true" />
                    <span>{country.name}</span>
                  </button>
                );
              })}
        </div>
      </div>

      {/* Selected Country Top Popular Artists & Songs */}
      {activeCountry && (
        <div
          data-testid="song-map-country-panel"
          className="rounded-3xl border border-white/15 bg-white/[0.04] p-5 space-y-5"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-base font-semibold text-white">
              Popular in {activeCountry.name}
            </h3>
            {countryLoading && (
              <Loader2 className="h-4 w-4 animate-spin text-white/70" aria-label="Loading country artists" />
            )}
          </div>

          {countryError ? (
            <p className="text-xs text-red-200">{countryError}</p>
          ) : countryLoading && countryArtists.length === 0 ? (
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
              {[1, 2, 3].map((n) => (
                <div key={n} className="h-16 rounded-2xl bg-white/[0.05] animate-pulse" />
              ))}
            </div>
          ) : (
            <>
              {countryArtists.length > 0 && (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5">
                  {countryArtists.slice(0, 6).map((artist) => (
                    <button
                      key={artist.id}
                      type="button"
                      onClick={() =>
                        dispatch(
                          openYouTubeArtist({
                            id: artist.id,
                            channelId: artist.channelId,
                            name: artist.name,
                            imageUrl: artist.imageUrl,
                          })
                        )
                      }
                      className="group flex flex-col items-center gap-2 rounded-2xl p-2.5 text-center hover:bg-white/[0.07] transition-colors"
                    >
                      {artist.imageUrl ? (
                        <img
                          src={artist.imageUrl}
                          alt={artist.name}
                          referrerPolicy="no-referrer"
                          className="h-16 w-16 rounded-full object-cover shadow"
                        />
                      ) : (
                        <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white/10 text-white/60">
                          <User className="h-6 w-6" aria-hidden="true" />
                        </div>
                      )}
                      <span className="w-full truncate text-xs font-semibold text-white">
                        {artist.name}
                      </span>
                    </button>
                  ))}
                </div>
              )}

              {countrySongs.length > 0 && (
                <div className="space-y-1 border-t border-white/10 pt-3">
                  {countrySongs.slice(0, 5).map((song, idx) => {
                    const isActive = currentTrackId === song.id;
                    return (
                      <div
                        key={`${song.id}-${idx}`}
                        className="flex items-center justify-between gap-3 rounded-xl px-2.5 py-2 hover:bg-white/[0.06] transition-colors"
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-3">
                          <button
                            type="button"
                            onClick={() => (isActive ? onTogglePlay() : onPlayTrack(song))}
                            aria-label={
                              isActive && isPlaying
                                ? `Pause ${song.title}`
                                : `Play ${song.title}`
                            }
                            className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full transition-colors ${
                              isActive
                                ? 'bg-white text-[#080A0F]'
                                : 'text-white/70 hover:bg-white/15 hover:text-white'
                            }`}
                          >
                            {isActive && isPlaying ? (
                              <Pause className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                            ) : (
                              <Play className="h-3.5 w-3.5 fill-current ml-0.5" aria-hidden="true" />
                            )}
                          </button>

                          {song.album.coverUrl ? (
                            <img
                              src={song.album.coverUrl}
                              alt={song.title}
                              referrerPolicy="no-referrer"
                              className="h-9 w-9 shrink-0 rounded-lg object-cover"
                            />
                          ) : (
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/10 text-white/50">
                              <Music2 className="h-4 w-4" aria-hidden="true" />
                            </div>
                          )}

                          <div className="min-w-0">
                            <button
                              type="button"
                              onClick={() => (isActive ? onTogglePlay() : onPlayTrack(song))}
                              className="block max-w-full truncate text-left text-xs font-medium text-white"
                              style={isActive ? { color: 'var(--gors-accent)' } : undefined}
                            >
                              {song.title}
                            </button>
                            <p className="truncate text-[11px] text-white/55">
                              {song.artist.name}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-[11px] font-mono-tabular text-white/50">
                            {formatTimecode(song.durationSec)}
                          </span>
                          <SongActionsMenu
                            track={song}
                            playlists={playlists}
                            onRefreshPlaylists={onRefreshPlaylists}
                            onNotify={onNotify}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}
    </section>
  );
};
