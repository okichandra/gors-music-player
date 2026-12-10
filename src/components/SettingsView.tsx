import React, { useEffect, useState } from 'react';
import { ArrowUp, Database, Radio, Save } from 'lucide-react';
import type { LyricSyncMode } from '../core/audioMath';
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
  setLyricsSyncMode,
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
}

interface LocalDbInfoResponse {
  engine: string;
  driver: string;
  mode: string;
  dbPath: string;
  registeredAccounts: number;
  catalogTracks: number;
  playlists: number;
}

export const SettingsView: React.FC = () => {
  const dispatch = useAppDispatch();
  const custom = useAppSelector((s) => s.customization);
  const volume = useAppSelector((s) => s.player.volume);
  const eqBandsDb = useAppSelector((s) => s.player.eqBandsDb);
  const eqPreset = useAppSelector((s) => s.player.eqPreset);
  const r128Enabled = useAppSelector((s) => s.player.r128Enabled);
  const targetLufs = useAppSelector((s) => s.player.targetLufs);
  const speed = useAppSelector((s) => s.player.speed);
  const pitchSemitones = useAppSelector((s) => s.player.pitchSemitones);
  const preservePitch = useAppSelector((s) => s.player.preservePitch);
  const crossfadeSec = useAppSelector((s) => s.player.crossfadeSec);
  const spatialWidth = useAppSelector((s) => s.player.spatialWidth);
  const streamMode = useAppSelector((s) => s.player.streamMode);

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
        body: JSON.stringify({
          preferences: {
            ...custom,
            audioSettings: {
              volume,
              eqBandsDb,
              eqPreset,
              r128Enabled,
              targetLufs,
              speed,
              pitchSemitones,
              preservePitch,
              crossfadeSec,
              spatialWidth,
              streamMode,
            },
          },
        }),
      });
      setStatus('Settings saved.');
      window.setTimeout(() => setStatus(null), 2400);
    } catch (err) {
      setStatus(err instanceof Error ? err.message : 'Unable to save settings');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="mx-auto max-w-5xl space-y-10 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5 px-1">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Settings
          </h1>
          <p className="mt-1 text-xs text-white/55">
            Playback, appearance, gestures, and personal library storage.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void handleSavePreferences()}
          disabled={saving}
          className="inline-flex h-10 items-center gap-2 rounded-full bg-white/95 px-5 text-xs font-semibold text-[#080A0F] hover:bg-white transition-colors"
        >
          <Save className="h-3.5 w-3.5" aria-hidden="true" />
          {saving ? 'Saving...' : 'Save'}
        </button>
      </div>

      {status && <p className="px-2 text-xs text-white/85">{status}</p>}

      <div className="grid grid-cols-1 md:grid-cols-2 gap-10 px-1">
        {/* Streaming & Audio */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Radio className="h-4 w-4 text-white/70" aria-hidden="true" />
              <span>Playback & Streaming</span>
            </h2>
            <span className="text-xs text-white/55">
              {ytStatus?.apiKeyConfigured ? 'Connected' : 'Setup Needed'}
            </span>
          </div>

          <label className="flex items-center justify-between text-xs text-white/90">
            <span>YouTube audio streaming</span>
            <input
              type="checkbox"
              aria-label="Use YouTube Data API for streaming"
              checked={custom.youtubeStreamingEnabled}
              onChange={(e) => dispatch(setYoutubeStreamingEnabled(e.target.checked))}
            />
          </label>

          <label className="flex items-center justify-between text-xs text-white/90">
            <span>Hide video player</span>
            <input
              type="checkbox"
              aria-label="Hide video player (audio-only mode)"
              checked={custom.hideVideoPlayer}
              onChange={(e) => dispatch(setHideVideoPlayer(e.target.checked))}
            />
          </label>

          <label className="flex items-center justify-between text-xs text-white/75">
            <span>Audio quality</span>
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
              className="rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs text-white"
            >
              <option value="bestaudio" className="bg-[#121620]">High</option>
              <option value="balanced" className="bg-[#121620]">Balanced</option>
              <option value="datasaver" className="bg-[#121620]">Data Saver</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-white/90">
            <span>Synced lyrics blur effect</span>
            <input
              type="checkbox"
              aria-label="Moving blur and character-follow lyrics"
              checked={custom.lyricsMovingBlur}
              onChange={(e) => dispatch(setLyricsMovingBlur(e.target.checked))}
            />
          </label>

          <label className="flex items-center justify-between text-xs text-white/75">
            <span>Lyrics sync mode</span>
            <select
              aria-label="Lyrics sync mode"
              value={custom.lyricsSyncMode}
              onChange={(e) => dispatch(setLyricsSyncMode(e.target.value as LyricSyncMode))}
              className="rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs text-white"
            >
              <option value="auto" className="bg-[#121620]">Auto (Line for low tempo)</option>
              <option value="line" className="bg-[#121620]">Line-by-Line</option>
              <option value="char" className="bg-[#121620]">Character-by-Character</option>
            </select>
          </label>
        </section>

        {/* Local Personal Database */}
        <section className="space-y-4">
          <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2.5">
            <h2 className="font-display text-base font-semibold text-white flex items-center gap-2">
              <Database className="h-4 w-4 text-white/70" aria-hidden="true" />
              <span>Personal Database</span>
            </h2>
            <span className="text-xs text-white/55">
              {dbInfo?.mode === 'local' ? 'Local Active' : 'Ready'}
            </span>
          </div>

          <div className="divide-y divide-white/[0.06] text-xs">
            <div className="flex items-center justify-between py-2.5">
              <span className="text-white/55">Engine</span>
              <span className="font-medium text-white">
                {dbInfo?.engine ?? 'SQLite 3'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5 gap-3">
              <span className="text-white/55 shrink-0">File</span>
              <span className="font-mono-tabular text-white/80 truncate">
                {dbInfo?.dbPath ?? './data/gors-local.db'}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-white/55">Accounts</span>
              <span className="font-mono-tabular text-white">
                {dbInfo?.registeredAccounts ?? 0}
              </span>
            </div>
            <div className="flex items-center justify-between py-2.5">
              <span className="text-white/55">Playlists</span>
              <span className="font-mono-tabular text-white">
                {dbInfo?.playlists ?? 0}
              </span>
            </div>
          </div>
        </section>

        {/* Appearance & Theme */}
        <section className="space-y-4">
          <h2 className="font-display text-base font-semibold text-white border-b border-white/10 pb-2.5">
            Appearance
          </h2>

          <label className="flex items-center justify-between text-xs text-white/90">
            <span>Dynamic album colors</span>
            <input
              type="checkbox"
              checked={custom.dynamicColorEnabled}
              onChange={(e) => dispatch(setDynamicColorEnabled(e.target.checked))}
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex justify-between text-xs text-white/65">
              <span>Color intensity</span>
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

          <label className="flex items-center justify-between text-xs text-white/75">
            <span>Player style</span>
            <select
              value={custom.playerStyle}
              onChange={(e) => dispatch(setPlayerStyle(Number(e.target.value) as PlayerStyleId))}
              className="rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs text-white"
            >
              {(Object.keys(PLAYER_STYLE_NAMES) as unknown as PlayerStyleId[]).map((id) => (
                <option key={id} value={id} className="bg-[#121620]">
                  {PLAYER_STYLE_NAMES[id]}
                </option>
              ))}
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-white/75">
            <span>Background style</span>
            <select
              value={custom.backgroundStyle}
              onChange={(e) =>
                dispatch(setBackgroundStyle(Number(e.target.value) as BackgroundStyleId))
              }
              className="rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs text-white"
            >
              {(Object.keys(BACKGROUND_STYLE_NAMES) as unknown as BackgroundStyleId[]).map(
                (id) => (
                  <option key={id} value={id} className="bg-[#121620]">
                    {BACKGROUND_STYLE_NAMES[id]}
                  </option>
                )
              )}
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-white/90">
            <span>Compact track rows</span>
            <input
              type="checkbox"
              checked={custom.compactDensity}
              onChange={(e) => dispatch(setCompactDensity(e.target.checked))}
            />
          </label>
        </section>

        {/* Gestures & Motion */}
        <section className="space-y-4">
          <h2 className="font-display text-base font-semibold text-white border-b border-white/10 pb-2.5">
            Gestures & Motion
          </h2>

          <label className="flex items-center justify-between text-xs text-white/90">
            <span>Swipe deck to seek</span>
            <input
              type="checkbox"
              checked={custom.swipeSeekGesture}
              onChange={(e) => dispatch(setSwipeSeekGesture(e.target.checked))}
            />
          </label>

          <label className="flex items-center justify-between text-xs text-white/75">
            <span>Seek step</span>
            <select
              value={custom.doubleTapSeekSec}
              onChange={(e) => dispatch(setDoubleTapSeekSec(Number(e.target.value)))}
              className="rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs text-white"
            >
              <option value={5} className="bg-[#121620]">5 seconds</option>
              <option value={10} className="bg-[#121620]">10 seconds</option>
              <option value={15} className="bg-[#121620]">15 seconds</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-white/75">
            <span>Animations</span>
            <select
              value={custom.animationSpeed}
              onChange={(e) =>
                dispatch(setAnimationSpeed(e.target.value as 'snappy' | 'balanced' | 'reduced'))
              }
              className="rounded-full border border-white/15 bg-white/[0.06] px-3.5 py-1.5 text-xs text-white"
            >
              <option value="snappy" className="bg-[#121620]">Snappy</option>
              <option value="balanced" className="bg-[#121620]">Balanced</option>
              <option value="reduced" className="bg-[#121620]">Reduced</option>
            </select>
          </label>

          <label className="flex items-center justify-between text-xs text-white/90">
            <span>Smooth scrolling (Lenis)</span>
            <input
              type="checkbox"
              checked={custom.lenisSmoothScroll}
              onChange={(e) => dispatch(setLenisSmoothScroll(e.target.checked))}
            />
          </label>

          {custom.lenisSmoothScroll && (
            <div className="space-y-1.5">
              <div className="flex justify-between text-xs text-white/65">
                <span>Scroll smoothness</span>
                <span className="font-mono-tabular">{custom.lenisLerp.toFixed(2)}</span>
              </div>
              <input
                type="range"
                aria-label="Scroll smoothness"
                min={0.05}
                max={0.25}
                step={0.01}
                value={custom.lenisLerp}
                onChange={(e) => dispatch(setLenisLerp(Number(e.target.value)))}
                className="gors-slider w-full"
              />
            </div>
          )}
        </section>

        {/* Source Priority */}
        <section className="md:col-span-2 space-y-4">
          <h2 className="font-display text-base font-semibold text-white border-b border-white/10 pb-2.5">
            Source Priority
          </h2>

          <div className="divide-y divide-white/[0.06]">
            {custom.providerPriority.map((provider, idx) => {
              const isBlocked = custom.simulatedBlockedProviders.includes(provider);
              return (
                <div
                  key={provider}
                  className="flex items-center justify-between py-2.5 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-5 font-mono-tabular text-white/45">{idx + 1}.</span>
                    <span className="font-medium uppercase tracking-wide text-white">
                      {provider}
                    </span>
                  </div>

                  <div className="flex items-center gap-4">
                    <label className="flex items-center gap-2 text-white/60">
                      <input
                        type="checkbox"
                        checked={isBlocked}
                        onChange={() => dispatch(toggleSimulatedBlockedProvider(provider))}
                      />
                      Skip
                    </label>
                    <button
                      type="button"
                      disabled={idx === 0}
                      onClick={() => dispatch(moveProviderUp(provider))}
                      aria-label={`Move ${provider} up`}
                      className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-white/75 hover:text-white disabled:opacity-30"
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
