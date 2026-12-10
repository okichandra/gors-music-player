import React, { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { gorsFetch, setLocalAuthToken } from './lib/apiClient';
import { getContrastForegroundHex } from './core/coverPalette';
import { useCoverPalette } from './hooks/useCoverPalette';
import { usePlaybackController } from './hooks/usePlaybackController';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { PersistentPlayerBar } from './components/PersistentPlayerBar';
import { AuthModal, type AuthUserDTO } from './components/AuthModal';
import { HiddenYouTubePlayer } from './components/HiddenYouTubePlayer';
import type { PlaylistDTO } from './components/DiscoverView';
import {
  hydrateAudioSettings,
  setCatalog,
  setCatalogError,
  setCatalogLoading,
  setLikedSongs,
  type TrackDTO,
} from './store/playerSlice';
import { hydrateCustomization } from './store/customizationSlice';
import { useAppDispatch, useAppSelector } from './store/store';

// Route-level code splitting via React.lazy + Suspense
const DiscoverView = lazy(() =>
  import('./components/DiscoverView').then((m) => ({ default: m.DiscoverView }))
);
const SearchView = lazy(() =>
  import('./components/SearchView').then((m) => ({ default: m.SearchView }))
);
const StandalonePlayerView = lazy(() =>
  import('./components/StandalonePlayerView').then((m) => ({
    default: m.StandalonePlayerView,
  }))
);
const LyricsView = lazy(() =>
  import('./components/LyricsView').then((m) => ({ default: m.LyricsView }))
);
const ArtistView = lazy(() =>
  import('./components/ArtistAndAlbumViews').then((m) => ({ default: m.ArtistView }))
);
const AlbumView = lazy(() =>
  import('./components/ArtistAndAlbumViews').then((m) => ({ default: m.AlbumView }))
);
const StatsAndSyncView = lazy(() =>
  import('./components/StatsAndSyncView').then((m) => ({ default: m.StatsAndSyncView }))
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView }))
);

function blendAccentHex(hex: string, intensity: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#7C9CF5';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const neutral = 195;
  const nr = Math.round(neutral + (r - neutral) * intensity);
  const ng = Math.round(neutral + (g - neutral) * intensity);
  const nb = Math.round(neutral + (b - neutral) * intensity);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

const ViewSuspenseFallback: React.FC = () => (
  <div className="mx-auto max-w-5xl py-6 space-y-4">
    <div className="h-9 w-40 rounded-full bg-white/[0.06] animate-pulse" />
    <div className="h-44 rounded-3xl bg-white/[0.04] animate-pulse" />
    <div className="space-y-2.5">
      {[1, 2, 3].map((n) => (
        <div key={n} className="h-14 rounded-2xl bg-white/[0.04] animate-pulse" />
      ))}
    </div>
  </div>
);

export default function App() {
  const dispatch = useAppDispatch();
  const activeView = useAppSelector((s) => s.player.activeView);
  const customization = useAppSelector((s) => s.customization);
  const dynamicColorEnabled = customization.dynamicColorEnabled;
  const dynamicColorIntensity = customization.dynamicColorIntensity;
  const lenisSmoothScroll = customization.lenisSmoothScroll;
  const lenisLerp = customization.lenisLerp;
  const animationSpeed = customization.animationSpeed;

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

  const {
    currentTrack,
    playTrack,
    playTrackById,
    togglePlayPause,
    playNext,
    playPrev,
    seekTo,
    toggleOfflineDownload,
  } = usePlaybackController();

  const [userEmail, setUserEmail] = useState<string | null>(null);
  const [userDisplayName, setUserDisplayName] = useState<string | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [playlists, setPlaylists] = useState<PlaylistDTO[]>([]);
  const [selectedPlaylistId, setSelectedPlaylistId] = useState<number | null>(null);
  const [selectedLikedSongs, setSelectedLikedSongs] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const prefsHydratedRef = useRef(false);

  const handleSelectPlaylist = useCallback((id: number | null) => {
    setSelectedPlaylistId(id);
    setSelectedLikedSongs(false);
  }, []);

  const handleSelectLikedSongs = useCallback((open: boolean) => {
    setSelectedLikedSongs(open);
    if (open) setSelectedPlaylistId(null);
  }, []);

  const handleClearPlaylistFilter = useCallback(() => {
    setSelectedPlaylistId(null);
    setSelectedLikedSongs(false);
  }, []);

  const loadPlaylists = useCallback(async () => {
    try {
      const res = await gorsFetch<{ playlists: PlaylistDTO[] }>('/api/playlists');
      setPlaylists(res.playlists);
    } catch {
      // Playlists will hydrate when backend responds
    }
  }, []);

  const loadLikedSongs = useCallback(async () => {
    try {
      const res = await gorsFetch<{ trackIds: number[]; tracks: TrackDTO[] }>(
        '/api/liked-songs'
      );
      dispatch(setLikedSongs(res));
    } catch {
      // Ignore if liked songs endpoint is temporarily unavailable
    }
  }, [dispatch]);

  const loadPreferences = useCallback(async () => {
    try {
      const res = await gorsFetch<{ preferences: Record<string, unknown> }>('/api/preferences');
      if (res.preferences && Object.keys(res.preferences).length > 0) {
        const { audioSettings, ...customFields } = res.preferences as Record<string, unknown> & {
          audioSettings?: Record<string, unknown>;
        };
        if (Object.keys(customFields).length > 0) {
          dispatch(hydrateCustomization(customFields));
        }
        if (audioSettings && typeof audioSettings === 'object') {
          dispatch(hydrateAudioSettings(audioSettings));
        }
      }
    } catch {
      // Ignore if preferences not yet saved
    } finally {
      prefsHydratedRef.current = true;
    }
  }, [dispatch]);

  // Initial catalog, local auth session hydration, playlists, liked songs & preferences fetch
  useEffect(() => {
    let mounted = true;
    dispatch(setCatalogLoading(true));
    gorsFetch<{ tracks: TrackDTO[] }>('/api/catalog')
      .then((res) => {
        if (mounted) dispatch(setCatalog(res.tracks));
      })
      .catch((err) => {
        if (mounted) {
          dispatch(
            setCatalogError(err instanceof Error ? err.message : 'Failed to load catalog')
          );
        }
      });

    gorsFetch<{ user: AuthUserDTO | null }>('/api/auth/me')
      .then((res) => {
        if (!mounted) return;
        if (res.user) {
          setUserEmail(res.user.email);
          setUserDisplayName(res.user.displayName);
        } else {
          setUserEmail(null);
          setUserDisplayName(null);
        }
      })
      .catch(() => {})
      .finally(() => {
        if (mounted) {
          void loadPlaylists();
          void loadLikedSongs();
          void loadPreferences();
        }
      });

    return () => {
      mounted = false;
    };
  }, [dispatch, loadLikedSongs, loadPlaylists, loadPreferences]);

  // Debounced persistence of customization + audio DSP preferences for active user/session
  useEffect(() => {
    if (!prefsHydratedRef.current) return;
    const timer = window.setTimeout(() => {
      void gorsFetch('/api/preferences', {
        method: 'PUT',
        body: JSON.stringify({
          preferences: {
            ...customization,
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
      }).catch(() => {});
    }, 800);
    return () => window.clearTimeout(timer);
  }, [
    customization,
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
  ]);

  // Scroll cleanly to top on view navigation
  useEffect(() => {
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, [activeView]);

  const coverPalette = useCoverPalette(currentTrack?.album.coverUrl);
  const resolvedPrimaryColor =
    currentTrack?.album.dominantColor && currentTrack.album.dominantColor !== '#7C9CF5'
      ? currentTrack.album.dominantColor
      : coverPalette.dominantColor;
  const resolvedSecondaryColor =
    currentTrack?.album.secondaryColor && currentTrack.album.secondaryColor !== '#1B2029'
      ? currentTrack.album.secondaryColor
      : coverPalette.secondaryColor;

  // Album-art powered dynamic accent color
  useEffect(() => {
    const root = document.documentElement;
    if (dynamicColorEnabled && resolvedPrimaryColor) {
      const accent = blendAccentHex(resolvedPrimaryColor, dynamicColorIntensity);
      root.style.setProperty('--gors-accent', accent);
      root.style.setProperty('--gors-accent-fg', getContrastForegroundHex(accent));
    } else {
      root.style.setProperty('--gors-accent', '#F5F7FA');
      root.style.setProperty('--gors-accent-fg', '#080A0F');
    }
  }, [resolvedPrimaryColor, dynamicColorEnabled, dynamicColorIntensity]);

  // Lazy-load Lenis smooth scrolling only when explicitly enabled in Settings
  useEffect(() => {
    if (!lenisSmoothScroll) return;
    let cancelled = false;
    let rafId = 0;
    let instance: { raf: (t: number) => void; destroy: () => void } | null = null;

    void import('lenis').then(({ default: Lenis }) => {
      if (cancelled) return;
      const lenis = new Lenis({
        lerp: lenisLerp,
        smoothWheel: true,
      });
      instance = lenis;
      const raf = (time: number) => {
        lenis.raf(time);
        rafId = requestAnimationFrame(raf);
      };
      rafId = requestAnimationFrame(raf);
    });

    return () => {
      cancelled = true;
      if (rafId) cancelAnimationFrame(rafId);
      instance?.destroy();
    };
  }, [lenisSmoothScroll, lenisLerp]);

  const handleAuthenticated = useCallback(
    (user: AuthUserDTO) => {
      setAuthError(null);
      setUserEmail(user.email);
      setUserDisplayName(user.displayName);
      setSelectedPlaylistId(null);
      setSelectedLikedSongs(false);
      prefsHydratedRef.current = false;
      void loadPlaylists();
      void loadLikedSongs();
      void loadPreferences();
    },
    [loadLikedSongs, loadPlaylists, loadPreferences]
  );

  const handleSignOut = useCallback(async () => {
    setAuthError(null);
    try {
      await gorsFetch('/api/auth/logout', { method: 'POST' });
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Logout failed');
    } finally {
      setLocalAuthToken(null);
      setUserEmail(null);
      setUserDisplayName(null);
      setSelectedPlaylistId(null);
      setSelectedLikedSongs(false);
      prefsHydratedRef.current = false;
      void loadPlaylists();
      void loadLikedSongs();
      void loadPreferences();
    }
  }, [loadLikedSongs, loadPlaylists, loadPreferences]);

  const motionDuration =
    animationSpeed === 'reduced'
      ? 0
      : animationSpeed === 'snappy'
      ? 0.1
      : 0.16;

  const ambientPrimary = resolvedPrimaryColor || '#4C6EF5';
  const ambientSecondary = resolvedSecondaryColor || '#1C2E4A';
  const showFullCoverBackdrop =
    (activeView === 'player' || activeView === 'lyrics') &&
    Boolean(currentTrack?.album.coverUrl);

  return (
    <div className="relative isolate min-h-screen text-[#F5F7FA] pb-40 md:pb-28">
      {/* Dynamic Cover Backdrop for Player & Lyrics Views; Ambient Gradient Elsewhere */}
      {showFullCoverBackdrop && currentTrack?.album.coverUrl ? (
        <div
          aria-hidden="true"
          data-testid="full-blurred-cover-backdrop"
          className="fixed inset-0 z-0 pointer-events-none overflow-hidden bg-[#080A0F]"
        >
          <img
            src={currentTrack.album.coverUrl}
            alt=""
            referrerPolicy="no-referrer"
            className="h-full w-full object-cover scale-[1.45] blur-[58px] saturate-[1.85] brightness-[0.78] opacity-90 transition-all duration-700"
          />
          <div
            className="absolute inset-0"
            style={{
              background: `radial-gradient(circle at 30% 28%, ${ambientPrimary}44 0%, transparent 62%), radial-gradient(circle at 75% 70%, ${ambientSecondary}55 0%, transparent 65%), linear-gradient(180deg, rgba(8,10,15,0.22) 0%, rgba(8,10,15,0.40) 52%, rgba(8,10,15,0.74) 100%)`,
            }}
          />
        </div>
      ) : (
        <div
          aria-hidden="true"
          className="fixed inset-0 z-0 pointer-events-none bg-[#080A0F] transition-[background-image] duration-700"
          style={{
            backgroundImage: `radial-gradient(65% 55% at 12% 0%, ${ambientPrimary}36 0%, transparent 70%), radial-gradient(55% 50% at 88% 18%, ${ambientSecondary}3a 0%, transparent 72%)`,
          }}
        />
      )}

      <TopBar
        userEmail={userEmail}
        userDisplayName={userDisplayName}
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        onSignIn={() => setAuthModalOpen(true)}
        onSignOut={() => void handleSignOut()}
        onToggleMobileSidebar={() => setMobileSidebarOpen((v) => !v)}
      />

      {authError && (
        <div className="relative z-10 mx-auto max-w-7xl px-4 pt-4 sm:px-8">
          <div className="flex items-center justify-between rounded-full border border-amber-400/30 bg-white/10 px-4 py-2 text-xs text-amber-100">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="rounded-full px-3 py-1 bg-white/10 hover:bg-white/20"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="relative z-10 mx-auto flex max-w-[1440px] gap-6 px-3 pt-4 sm:px-6 lg:px-8 min-h-[calc(100vh-140px)]">
        <Sidebar
          playlists={playlists}
          selectedPlaylistId={selectedPlaylistId}
          selectedLikedSongs={selectedLikedSongs}
          onSelectPlaylist={handleSelectPlaylist}
          onSelectLikedSongs={() => handleSelectLikedSongs(true)}
          onRefreshPlaylists={() => void loadPlaylists()}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <main className="min-w-0 flex-1">
          <Suspense fallback={<ViewSuspenseFallback />}>
            <AnimatePresence mode="wait">
              <motion.div
                key={activeView}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: motionDuration, ease: 'easeOut' }}
              >
                {activeView === 'discover' && (
                  <DiscoverView
                    playlists={playlists}
                    selectedPlaylistId={selectedPlaylistId}
                    selectedLikedSongs={selectedLikedSongs}
                    onSelectPlaylist={handleSelectPlaylist}
                    onSelectLikedSongs={handleSelectLikedSongs}
                    onClearPlaylistFilter={handleClearPlaylistFilter}
                    onRefreshPlaylists={() => void loadPlaylists()}
                    onPlayTrack={(track) => void playTrack(track)}
                    onTogglePlay={() => void togglePlayPause()}
                    onToggleOffline={(id) => void toggleOfflineDownload(id)}
                  />
                )}

                {activeView === 'search' && (
                  <SearchView
                    searchQuery={searchQuery}
                    onSearchChange={setSearchQuery}
                    onPlayTrack={(track) => void playTrack(track)}
                    onTogglePlay={() => void togglePlayPause()}
                    playlists={playlists}
                    onRefreshPlaylists={() => void loadPlaylists()}
                  />
                )}

                {activeView === 'player' && (
                  <StandalonePlayerView
                    currentTrack={currentTrack}
                    playlists={playlists}
                    onRefreshPlaylists={() => void loadPlaylists()}
                    onPlayTrack={(id) => void playTrackById(id)}
                    onTogglePlay={() => void togglePlayPause()}
                    onPrev={() => void playPrev()}
                    onNext={() => void playNext()}
                    onSeek={seekTo}
                    onToggleOffline={(id) => void toggleOfflineDownload(id)}
                  />
                )}

                {activeView === 'lyrics' && (
                  <LyricsView currentTrack={currentTrack} onSeek={seekTo} />
                )}

                {activeView === 'artist' && (
                  <ArtistView
                    playlists={playlists}
                    onRefreshPlaylists={() => void loadPlaylists()}
                    onPlayTrack={(track) => void playTrack(track)}
                    onTogglePlay={() => void togglePlayPause()}
                    onToggleOffline={(id) => void toggleOfflineDownload(id)}
                  />
                )}

                {activeView === 'album' && (
                  <AlbumView
                    playlists={playlists}
                    onRefreshPlaylists={() => void loadPlaylists()}
                    onPlayTrack={(track) => void playTrack(track)}
                    onTogglePlay={() => void togglePlayPause()}
                    onToggleOffline={(id) => void toggleOfflineDownload(id)}
                  />
                )}

                {activeView === 'stats' && (
                  <StatsAndSyncView onRefreshPlaylists={() => void loadPlaylists()} />
                )}

                {activeView === 'settings' && <SettingsView />}
              </motion.div>
            </AnimatePresence>
          </Suspense>
        </main>
      </div>

      <HiddenYouTubePlayer
        currentTrack={currentTrack}
        onEnded={() => void playNext()}
      />

      <AuthModal
        open={authModalOpen}
        onClose={() => setAuthModalOpen(false)}
        onAuthenticated={handleAuthenticated}
      />

      <PersistentPlayerBar
        currentTrack={currentTrack}
        onTogglePlay={() => void togglePlayPause()}
        onPrev={() => void playPrev()}
        onNext={() => void playNext()}
        onSeek={seekTo}
        onToggleOffline={(id) => void toggleOfflineDownload(id)}
      />
    </div>
  );
}
