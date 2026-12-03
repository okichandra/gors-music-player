import React, { useCallback, useEffect, useState } from 'react';
import Lenis from 'lenis';
import { AnimatePresence, motion } from 'motion/react';
import { gorsFetch, setLocalAuthToken } from './lib/apiClient';
import { usePlaybackController } from './hooks/usePlaybackController';
import { TopBar } from './components/TopBar';
import { Sidebar } from './components/Sidebar';
import { PersistentPlayerBar } from './components/PersistentPlayerBar';
import { DiscoverView, type PlaylistDTO } from './components/DiscoverView';
import { SearchView } from './components/SearchView';
import { StandalonePlayerView } from './components/StandalonePlayerView';
import { LyricsView } from './components/LyricsView';
import { AlbumView, ArtistView } from './components/ArtistAndAlbumViews';
import { StatsAndSyncView } from './components/StatsAndSyncView';
import { SettingsView } from './components/SettingsView';
import { AuthModal, type AuthUserDTO } from './components/AuthModal';
import { HiddenYouTubePlayer } from './components/HiddenYouTubePlayer';
import {
  setCatalog,
  setCatalogError,
  setCatalogLoading,
  type TrackDTO,
} from './store/playerSlice';
import { hydrateCustomization } from './store/customizationSlice';
import { useAppDispatch, useAppSelector } from './store/store';

function blendAccentHex(hex: string, intensity: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return '#D99B52';
  const r = parseInt(clean.slice(0, 2), 16);
  const g = parseInt(clean.slice(2, 4), 16);
  const b = parseInt(clean.slice(4, 6), 16);
  const neutral = 175;
  const nr = Math.round(neutral + (r - neutral) * intensity);
  const ng = Math.round(neutral + (g - neutral) * intensity);
  const nb = Math.round(neutral + (b - neutral) * intensity);
  return `#${nr.toString(16).padStart(2, '0')}${ng.toString(16).padStart(2, '0')}${nb.toString(16).padStart(2, '0')}`;
}

export default function App() {
  const dispatch = useAppDispatch();
  const activeView = useAppSelector((s) => s.player.activeView);
  const custom = useAppSelector((s) => s.customization);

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
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);

  const loadPlaylists = useCallback(async () => {
    try {
      const res = await gorsFetch<{ playlists: PlaylistDTO[] }>('/api/playlists');
      setPlaylists(res.playlists);
    } catch {
      // Playlists will hydrate when backend responds
    }
  }, []);

  const loadPreferences = useCallback(async () => {
    try {
      const res = await gorsFetch<{ preferences: Record<string, unknown> }>('/api/preferences');
      if (res.preferences && Object.keys(res.preferences).length > 0) {
        dispatch(hydrateCustomization(res.preferences));
      }
    } catch {
      // Ignore if preferences not yet saved
    }
  }, [dispatch]);

  // Initial catalog, local auth session hydration, playlists & preferences fetch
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
          void loadPreferences();
        }
      });

    return () => {
      mounted = false;
    };
  }, [dispatch, loadPlaylists, loadPreferences]);

  // Album-art powered dynamic accent color
  useEffect(() => {
    const root = document.documentElement;
    if (custom.dynamicColorEnabled && currentTrack?.album.dominantColor) {
      const accent = blendAccentHex(
        currentTrack.album.dominantColor,
        custom.dynamicColorIntensity
      );
      root.style.setProperty('--gors-accent', accent);
    } else {
      root.style.setProperty('--gors-accent', '#D99B52');
    }
  }, [
    currentTrack?.album.dominantColor,
    custom.dynamicColorEnabled,
    custom.dynamicColorIntensity,
  ]);

  // Lenis smooth scrolling integration
  useEffect(() => {
    if (!custom.lenisSmoothScroll) return;
    const lenis = new Lenis({
      lerp: custom.lenisLerp,
      smoothWheel: true,
    });
    let rafId = 0;
    const raf = (time: number) => {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    };
    rafId = requestAnimationFrame(raf);
    return () => {
      cancelAnimationFrame(rafId);
      lenis.destroy();
    };
  }, [custom.lenisSmoothScroll, custom.lenisLerp]);

  const handleAuthenticated = (user: AuthUserDTO) => {
    setAuthError(null);
    setUserEmail(user.email);
    setUserDisplayName(user.displayName);
    setSelectedPlaylistId(null);
    void loadPlaylists();
    void loadPreferences();
  };

  const handleSignOut = async () => {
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
      void loadPlaylists();
      void loadPreferences();
    }
  };

  const motionDuration =
    custom.animationSpeed === 'reduced'
      ? 0
      : custom.animationSpeed === 'snappy'
      ? 0.12
      : 0.2;

  return (
    <div className="min-h-screen bg-[#0B0D10] text-[#F1F3F5] pb-32 md:pb-24">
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
        <div className="mx-auto max-w-7xl px-4 pt-3 sm:px-6">
          <div className="flex items-center justify-between rounded-lg border border-amber-500/30 bg-[#12151B] px-4 py-2 text-xs text-amber-200">
            <span>{authError}</span>
            <button
              type="button"
              onClick={() => setAuthError(null)}
              className="underline"
            >
              Dismiss
            </button>
          </div>
        </div>
      )}

      <div className="flex min-h-[calc(100vh-140px)]">
        <Sidebar
          playlists={playlists}
          selectedPlaylistId={selectedPlaylistId}
          onSelectPlaylist={setSelectedPlaylistId}
          onRefreshPlaylists={() => void loadPlaylists()}
          collapsed={sidebarCollapsed}
          onToggleCollapse={() => setSidebarCollapsed((v) => !v)}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <main className="min-w-0 flex-1">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeView}
              initial={{ opacity: 0, y: motionDuration === 0 ? 0 : 6 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: motionDuration === 0 ? 0 : -4 }}
              transition={{ duration: motionDuration, ease: [0.16, 1, 0.3, 1] }}
            >
              {activeView === 'discover' && (
                <DiscoverView
                  playlists={playlists}
                  selectedPlaylistId={selectedPlaylistId}
                  onClearPlaylistFilter={() => setSelectedPlaylistId(null)}
                  onRefreshPlaylists={() => void loadPlaylists()}
                  onPlayTrack={(track) => void playTrack(track)}
                  onTogglePlay={() => void togglePlayPause()}
                  onToggleOffline={(id) => void toggleOfflineDownload(id)}
                  searchQuery={searchQuery}
                  onSearchChange={setSearchQuery}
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
                  onPlayTrack={(id) => void playTrackById(id)}
                  onToggleOffline={(id) => void toggleOfflineDownload(id)}
                />
              )}

              {activeView === 'album' && (
                <AlbumView
                  onPlayTrack={(id) => void playTrackById(id)}
                  onToggleOffline={(id) => void toggleOfflineDownload(id)}
                />
              )}

              {activeView === 'stats' && (
                <StatsAndSyncView onRefreshPlaylists={() => void loadPlaylists()} />
              )}

              {activeView === 'settings' && <SettingsView />}
            </motion.div>
          </AnimatePresence>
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
