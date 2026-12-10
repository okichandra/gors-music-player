import React, { useEffect, useRef, useState } from 'react';
import {
  BarChart3,
  Compass,
  Download,
  ListMusic,
  LogIn,
  LogOut,
  Menu,
  Search,
  Settings,
  WifiOff,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';
import { navigateView } from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';

interface TopBarProps {
  userEmail: string | null;
  userDisplayName?: string | null;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  onSignIn: () => void;
  onSignOut: () => void;
  onToggleMobileSidebar: () => void;
}

export const TopBar: React.FC<TopBarProps> = ({
  userEmail,
  userDisplayName,
  searchQuery,
  onSearchChange,
  onSignIn,
  onSignOut,
  onToggleMobileSidebar,
}) => {
  const dispatch = useAppDispatch();
  const activeView = useAppSelector((s) => s.player.activeView);
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const isOnline = useOnlineStatus();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        dispatch(navigateView('search'));
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [dispatch]);

  const handleSearchInput = (val: string) => {
    onSearchChange(val);
    if (activeView !== 'search') {
      dispatch(navigateView('search'));
    }
  };

  const userLabel =
    userDisplayName?.trim() || (userEmail ? userEmail.split('@')[0] : '');

  const coverBgActive = activeView === 'player' || activeView === 'lyrics';

  return (
    <>
      <header
        className={`sticky top-0 z-40 border-b border-white/[0.08] backdrop-blur-xl transition-colors duration-500 ${
          coverBgActive ? 'bg-[#080A0F]/35' : 'bg-[#080A0F]/80'
        }`}
      >
        <div className="mx-auto flex h-16 max-w-[1440px] items-center justify-between gap-3 px-3 sm:px-6 lg:px-8">
          {/* Left: Mobile drawer trigger + GORS Brand */}
          <div className="flex items-center gap-2.5 shrink-0">
            <button
              type="button"
              onClick={onToggleMobileSidebar}
              aria-label="Open playlists"
              title="Playlists"
              className="glass-pill inline-flex h-10 w-10 items-center justify-center rounded-full text-[#F5F7FA]/80 hover:bg-white/15 hover:text-[#F5F7FA] md:hidden transition-colors"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => dispatch(navigateView('discover'))}
              className="font-display text-lg font-semibold tracking-tight text-[#F5F7FA] whitespace-nowrap shrink-0 px-2"
            >
              GORS
            </button>
          </div>

          {/* Middle: Centered Frosted Pill Search */}
          <div className="flex-1 min-w-0 max-w-lg">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/55"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                aria-label="Search music"
                value={searchQuery}
                onFocus={() => {
                  if (activeView !== 'search') {
                    dispatch(navigateView('search'));
                  }
                }}
                onChange={(e) => handleSearchInput(e.target.value)}
                placeholder="Search music..."
                className="glass-pill w-full rounded-full py-2 pl-9 sm:pl-10 pr-3 sm:pr-4 text-xs sm:text-sm text-[#F5F7FA] placeholder:text-white/50 focus:outline-none focus:bg-white/15 focus:border-white/35 transition-colors"
              />
            </div>
          </div>

          {/* Right: Frosted Icon Pills & Sign In */}
          <div className="flex items-center gap-2 shrink-0">
            {!isOnline && (
              <span
                title="Offline"
                aria-label="Offline"
                className="hidden sm:inline-flex h-9 w-9 items-center justify-center rounded-full bg-amber-500/15 border border-amber-400/30 text-amber-300"
              >
                <WifiOff className="h-4 w-4" aria-hidden="true" />
              </span>
            )}

            <button
              type="button"
              onClick={() =>
                dispatch(navigateView(activeView === 'search' ? 'discover' : 'search'))
              }
              aria-label="Search"
              title="Search"
              className={`hidden md:inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                activeView === 'search'
                  ? 'bg-white/20 border-white/35 text-white'
                  : 'bg-white/[0.07] border-white/15 text-white/70 hover:bg-white/15 hover:text-white'
              }`}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                dispatch(navigateView(activeView === 'stats' ? 'discover' : 'stats'))
              }
              aria-label="Listening statistics"
              title="Listening statistics"
              className={`hidden md:inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                activeView === 'stats'
                  ? 'bg-white/20 border-white/35 text-white'
                  : 'bg-white/[0.07] border-white/15 text-white/70 hover:bg-white/15 hover:text-white'
              }`}
            >
              <BarChart3 className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                dispatch(navigateView(activeView === 'settings' ? 'discover' : 'settings'))
              }
              aria-label="Settings"
              title="Settings"
              className={`hidden md:inline-flex h-10 w-10 items-center justify-center rounded-full border transition-colors ${
                activeView === 'settings'
                  ? 'bg-white/20 border-white/35 text-white'
                  : 'bg-white/[0.07] border-white/15 text-white/70 hover:bg-white/15 hover:text-white'
              }`}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>

            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                aria-label="Install app"
                title="Install app"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.07] text-white/75 hover:bg-white/15 hover:text-white"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {!isInstalled && !isInstallable && isIOS && (
              <button
                type="button"
                onClick={() => setShowIOSGuide(true)}
                aria-label="Install on iOS"
                title="Install on iOS"
                className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.07] text-white/75 hover:bg-white/15 hover:text-white"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {userEmail ? (
              <button
                type="button"
                onClick={onSignOut}
                aria-label={`Sign out ${userEmail}`}
                title={`Signed in as ${userEmail}`}
                data-testid="topbar-logout-button"
                className="glass-pill inline-flex h-10 items-center gap-2 rounded-full px-3.5 text-xs font-medium text-[#F5F7FA] hover:bg-white/15 whitespace-nowrap shrink-0 transition-colors"
              >
                <span className="max-w-[100px] truncate hidden sm:inline">
                  {userLabel}
                </span>
                <LogOut className="h-3.5 w-3.5 text-white/75" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                data-testid="topbar-signin-button"
                className="inline-flex h-10 items-center gap-1.5 rounded-full bg-white/95 px-4 text-xs font-semibold text-[#080A0F] transition-colors hover:bg-white whitespace-nowrap shrink-0"
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Floating Glass Bottom Dock */}
      <nav
        aria-label="Mobile Navigation"
        className="glass-pill fixed bottom-3 inset-x-4 z-40 grid grid-cols-5 rounded-full p-1 md:hidden"
      >
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          aria-label="Discover"
          title="Discover"
          className={`flex min-h-[44px] items-center justify-center rounded-full transition-colors ${
            activeView === 'discover'
              ? 'bg-white/20 text-white'
              : 'text-white/65 hover:text-white'
          }`}
        >
          <Compass className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => dispatch(navigateView('search'))}
          aria-label="Search"
          title="Search"
          className={`flex min-h-[44px] items-center justify-center rounded-full transition-colors ${
            activeView === 'search'
              ? 'bg-white/20 text-white'
              : 'text-white/65 hover:text-white'
          }`}
        >
          <Search className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onToggleMobileSidebar}
          aria-label="Playlists"
          title="Playlists"
          className="flex min-h-[44px] items-center justify-center rounded-full text-white/65 hover:text-white transition-colors"
        >
          <ListMusic className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => dispatch(navigateView('stats'))}
          aria-label="Listening statistics"
          title="Statistics"
          className={`flex min-h-[44px] items-center justify-center rounded-full transition-colors ${
            activeView === 'stats'
              ? 'bg-white/20 text-white'
              : 'text-white/65 hover:text-white'
          }`}
        >
          <BarChart3 className="h-5 w-5" aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={() => dispatch(navigateView('settings'))}
          aria-label="Settings"
          title="Settings"
          className={`flex min-h-[44px] items-center justify-center rounded-full transition-colors ${
            activeView === 'settings'
              ? 'bg-white/20 text-white'
              : 'text-white/65 hover:text-white'
          }`}
        >
          <Settings className="h-5 w-5" aria-hidden="true" />
        </button>
      </nav>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-3xl border border-white/15 bg-[#10141E] p-6">
            <h3 className="font-display text-lg font-semibold text-[#F5F7FA]">
              Add GORS to Home Screen
            </h3>
            <p className="mt-2 text-sm text-white/70 leading-relaxed">
              Tap Share in Safari and select Add to Home Screen for full-screen standalone playback.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-5 w-full rounded-full border border-white/20 bg-white/15 py-2.5 text-sm font-medium text-white hover:bg-white/20"
            >
              Done
            </button>
          </div>
        </div>
      )}
    </>
  );
};
