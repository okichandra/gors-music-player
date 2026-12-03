import React, { useEffect, useState } from 'react';
import { ArrowUp, Database, Radio, Save } from 'lucide-react';
import { gorsFetch } from '../lib/apiClient';
import {
  BACKGROUND_STYLE_NAMES,
  moveProviderUp,
  PLAYER_STYLE_NAMES,
  setAnimationSpeed,
  setBackgroundStyle,
  setCompactDensity,
  setDoubleTapSeekSec,
  setDynamicColorEnabled,
  setDynamicColorIntensity,
  setHideVideoPlayer,
  setLenisLerp,
  setLenisSmoothScroll,
  setLyricsMovingBlur,
  setPlayerStyle,
  setSwipeSeekGesture,
  setYoutubeAudioQuality,
  setYoutubeStreamingEnabled,
  toggleSimulatedBlockedProvider,
  type BackgroundStyleId,
  type PlayerStyleId,
} from '../store/customizationSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

interface YouTubeStatusResponse {
  apiKeyConfigured: boolean;
  streamingProvider: string;
  hideVideoPlayerDefault: boolean;
  fallbackEngine: string;
}

interface LocalDbInfoResponse {
  engine: string;
  driver: string;
  mode: string;
  dbPath: string;
  registeredAccounts: number;
  catalogTracks: number;
  playlists: number;
  tables: string[];
}

export const SettingsView: React.FC = () => {
  const dispatch = useAppDispatch();
  const custom = useAppSelector((s) => s.customization);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [ytStatus, setYtStatus] = useState<YouTubeStatusResponse | null>(null);
  const [dbInfo, setDbInfo] = useState<LocalDbInfoResponse | null>(null);

  useEffect(() => {
    let active = true;
    gorsFetch<YouTubeStatusResponse>('/api/youtube/status')
      .then((res) => {
        if (active) setYtStatus(res);
      })
      .catch(() => {});

    gorsFetch<LocalDbInfoResponse>('/api/system/db-info')
      .then((res) => {
        if (active) setDbInfo(res);
      })
      .catch(() => {});

    return () => {
      active = false;
    };
  }, []);

  const handleSavePreferences = async () => {
    setSaving(true);
    setStatus(null);
    try {
      await gorsFetch('/api/preferences', {
        method: 'PUT',
        body: JSON.stringify({ preferences: custom }),
      });
      setStatus('Preferences saved to local SQLite database.');
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Unable to save preferences');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#F1F3F5]">
            Customization & Engine Settings
          </h1>
          <p className="mt-1 text-xs text-[#939BA6]">
            Configure YouTube Data API audio streaming, local database persistence, appearance, gestures, and ISRC routing.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSavePreferences()}
          disabled={saving}
          className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-[#0B0D10]"
          style={{ backgroundColor: 'var(--gors-accent)' }}
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          {saving ? 'Saving...' : 'Save Preferences'}
        </button>
      </div>

      {status && <p className="text-xs text-[#F1F3F5]">{status}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
        {/* YouTube Data API Streaming Configuration (server-side key only, hidden video mode) */}
        <section className="rounded-xl border border-white/8 bg-[#14181F] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F3F5] flex items-center gap-2">
              <Radio className="h-4 w-4 text-[#939BA6]" aria-hidden="true" />
              <span>YouTube Data API Streaming</span>
            </h2>
            <span className="text-[11px] font-mono-tabular text-[#939BA6]">
              {ytStatus?.apiKeyConfigured ? 'API Key Ready' : 'API Key Required'}
            </span>
          </div>

          <p className="text-xs leading-relaxed text-[#939BA6]">
            Streams search results through the YouTube Data API v3 server proxy while keeping the video frame hidden for distraction-free audio playback.
          </p>

          <label className="flex items-center justify-between text-xs text-[#F1F3F5]">
            <span>Use YouTube Data API for streaming</span>
            <input
              type="checkbox"
              aria-label="Use YouTube Data API for streaming"
              checked={custom.youtubeStreamingEnabled}
              onChange={(e) => dispatch(setYoutubeStreamingEnabled(e.target.checked))}
            />
          </label>

          <label className="flex items-center justify-between text-xs text-[#F1F3F5]">
            <span>Hide video player (audio-only mode)</span>
            <input
              type="checkbox"
              aria-label="Hide video player (audio-only mode)"
              checked={custom.hideVideoPlayer}
              onChange={(e) => dispatch(setHideVideoPlayer(e.target.checked))}
            />
          </label>

          <label className="flex items-center justify-between text-xs text-[#939BA6]">
            <span>Stream audio profile</span>
            <select
              aria-label="YouTube audio stream profile"
              value={custom.youtubeAudioQuality}
              onChange={(e) =>
                dispatch(
                  setYoutubeAudioQuality(
                    e.target.value as 'bestaudio' | 'balanced' | 'datasaver'
                  )
                )
              }
              className="rounded-lg border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5]"
            >
              <option value="bestaudio">Best Audio (Opus / 256 kbps)</option>
              <option value="balanced">Balanced (160 kbps)</option>
              <option value="datasaver">Data Saver (96 kbps)</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-[#F1F3F5]">
            <span>Moving blur &amp; character-follow lyrics</span>
            <input
              type="checkbox"
              aria-label="Moving blur and character-follow lyrics"
              checked={custom.lyricsMovingBlur}
              onChange={(e) => dispatch(setLyricsMovingBlur(e.target.checked))}
            />
          </label>
        </section>

        {/* Local Personal Database Configuration */}
        <section className="rounded-xl border border-white/8 bg-[#14181F] p-6 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-[#F1F3F5] flex items-center gap-2">
              <Database className="h-4 w-4 text-[#939BA6]" aria-hidden="true" />
              <span>Local Personal Database</span>
            </h2>
            <span className="text-[11px] font-mono-tabular text-[#939BA6]">
              {dbInfo?.mode === 'local' ? 'Active Local' : 'Local Ready'}
            </span>
          </div>

          <div className="divide-y divide-white/[0.06] text-xs">
            <div className="flex items-center justify-between py-2">
              <span className="text-[#939BA6]">Database Type</span>
              <span className="font-medium text-[#F1F3F5]">
                {dbInfo?.engine ?? 'SQLite 3 (Embedded Local)'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#939BA6]">Driver</span>
              <span className="font-mono-tabular text-[#F1F3F5]">
                {dbInfo?.driver ?? 'Node.js node:sqlite'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2 gap-3">
              <span className="text-[#939BA6] shrink-0">Storage File</span>
              <span className="font-mono-tabular text-[#F1F3F5] truncate">
                {dbInfo?.dbPath ?? './data/gors-local.db'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#939BA6]">Registered Accounts</span>
              <span className="font-mono-tabular text-[#F1F3F5]">
                {dbInfo?.registeredAccounts ?? 0}
              </span>
            </div>
            <div className="flex items-center justify-between py-2">
              <span className="text-[#939BA6]">Playlists / Tracks</span>
              <span className="font-mono-tabular text-[#F1F3F5]">
                {dbInfo ? `${dbInfo.playlists} playlists · ${dbInfo.catalogTracks} tracks` : 'Local'}
              </span>
            </div>
          </div>

          {dbInfo?.tables && (
            <p className="text-[11px] leading-relaxed text-[#939BA6]">
              Tables: {dbInfo.tables.join(', ')}
            </p>
          )}
        </section>

        {/* Dynamic Color & Theme */}
        <section className="rounded-xl border border-white/8 bg-[#14181F] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Interface &amp; Dynamic Colors
          </h2>

          <label className="flex items-center justify-between text-xs text-[#F1F3F5]">
            <span>Album-art dynamic accent color</span>
            <input
              type="checkbox"
              checked={custom.dynamicColorEnabled}
              onChange={(e) => dispatch(setDynamicColorEnabled(e.target.checked))}
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[#939BA6]">
              <span>Dynamic color intensity</span>
              <span className="font-mono-tabular">
                {Math.round(custom.dynamicColorIntensity * 100)}%
              </span>
            </div>
            <input
              type="range"
              aria-label="Dynamic color intensity"
              min={0.2}
              max={1}
              step={0.05}
              value={custom.dynamicColorIntensity}
              onChange={(e) => dispatch(setDynamicColorIntensity(Number(e.target.value)))}
              className="gors-slider w-full"
            />
          </div>

          <label className="flex items-center justify-between text-xs text-[#939BA6]">
            <span>Default player style</span>
            <select
              value={custom.playerStyle}
              onChange={(e) => dispatch(setPlayerStyle(Number(e.target.value) as PlayerStyleId))}
              className="rounded-lg border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5]"
            >
              {(Object.keys(PLAYER_STYLE_NAMES) as unknown as PlayerStyleId[]).map((id) => (
                <option key={id} value={id}>
                  {id}. {PLAYER_STYLE_NAMES[id]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-[#939BA6]">
            <span>Default background style</span>
            <select
              value={custom.backgroundStyle}
              onChange={(e) =>
                dispatch(setBackgroundStyle(Number(e.target.value) as BackgroundStyleId))
              }
              className="rounded-lg border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5]"
            >
              {(Object.keys(BACKGROUND_STYLE_NAMES) as unknown as BackgroundStyleId[]).map(
                (id) => (
                  <option key={id} value={id}>
                    {id}. {BACKGROUND_STYLE_NAMES[id]}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-[#F1F3F5]">
            <span>Compact list density</span>
            <input
              type="checkbox"
              checked={custom.compactDensity}
              onChange={(e) => dispatch(setCompactDensity(e.target.checked))}
            />
          </label>
        </section>

        {/* Gestures & Motion */}
        <section className="rounded-xl border border-white/8 bg-[#14181F] p-6 space-y-4">
          <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
            Gestures, Animation &amp; Lenis Scroll
          </h2>

          <label className="flex items-center justify-between text-xs text-[#F1F3F5]">
            <span>Swipe left/right on player deck to seek</span>
            <input
              type="checkbox"
              checked={custom.swipeSeekGesture}
              onChange={(e) => dispatch(setSwipeSeekGesture(e.target.checked))}
            />
          </label>

          <label className="flex items-center justify-between text-xs text-[#939BA6]">
            <span>Double-tap / swipe seek step</span>
            <select
              value={custom.doubleTapSeekSec}
              onChange={(e) => dispatch(setDoubleTapSeekSec(Number(e.target.value)))}
              className="rounded-lg border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5]"
            >
              <option value={5}>5 seconds</option>
              <option value={10}>10 seconds</option>
              <option value={15}>15 seconds</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-[#939BA6]">
            <span>GSAP &amp; UI motion profile</span>
            <select
              value={custom.animationSpeed}
              onChange={(e) =>
                dispatch(setAnimationSpeed(e.target.value as 'snappy' | 'balanced' | 'reduced'))
              }
              className="rounded-lg border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5]"
            >
              <option value="snappy">Snappy</option>
              <option value="balanced">Balanced</option>
              <option value="reduced">Reduced Motion</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-[#F1F3F5]">
            <span>Lenis smooth scroll</span>
            <input
              type="checkbox"
              checked={custom.lenisSmoothScroll}
              onChange={(e) => dispatch(setLenisSmoothScroll(e.target.checked))}
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-[#939BA6]">
              <span>Lenis scroll damping</span>
              <span className="font-mono-tabular">{custom.lenisLerp.toFixed(2)}</span>
            </div>
            <input
              type="range"
              aria-label="Lenis scroll damping"
              min={0.05}
              max={0.25}
              step={0.01}
              value={custom.lenisLerp}
              onChange={(e) => dispatch(setLenisLerp(Number(e.target.value)))}
              className="gors-slider w-full"
            />
          </div>
        </section>

        {/* ISRC Multi-Source Priority & Fallback Simulation */}
        <section className="md:col-span-2 rounded-xl border border-white/8 bg-[#14181F] p-6 space-y-4">
          <div>
            <h2 className="font-display text-base font-semibold text-[#F1F3F5]">
              ISRC Provider Priority &amp; Region-Block Fallback
            </h2>
            <p className="mt-1 text-xs text-[#939BA6]">
              If a track fails or is region-blocked on the top provider, GORS automatically resolves the exact recording via ISRC on the next available service.
            </p>
          </div>

          <div className="divide-y divide-white/6 border-y border-white/8">
            {custom.providerPriority.map((provider, idx) => {
              const isBlocked = custom.simulatedBlockedProviders.includes(provider);
              return (
                <div
                  key={provider}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-5 font-mono-tabular text-[#939BA6]">{idx + 1}.</span>
                    <span className="font-medium uppercase tracking-wide text-[#F1F3F5]">
                      {provider}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 text-[#939BA6]">
                      <input
                        type="checkbox"
                        checked={isBlocked}
                        onChange={() => dispatch(toggleSimulatedBlockedProvider(provider))}
                      />
                      Simulate region block
                    </label>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => dispatch(moveProviderUp(provider))}
                      aria-label={`Move ${provider} up in priority`}
                      className="inline-flex h-7 w-7 items-center justify-center rounded border border-white/10 text-[#939BA6] hover:text-[#F1F3F5] disabled:opacity-30"
                    >
                      <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      </div>
    </div>
  );
};
