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

  // Global Ctrl+K / Cmd+K shortcut to focus middle search bar and open Search tab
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

  return (
    <>
      <header className="sticky top-0 z-40 border-b border-white/[0.07] bg-[#0B0D10]/95 backdrop-blur-md">
        <div className="flex h-16 items-center justify-between gap-2 sm:gap-4 px-3 sm:px-6">
          {/* Left: Mobile drawer trigger + GORS Brand */}
          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            <button
              type="button"
              onClick={onToggleMobileSidebar}
              aria-label="Open playlists sidebar"
              className="inline-flex h-9 w-9 items-center justify-center rounded-md text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5] md:hidden"
            >
              <Menu className="h-4 w-4" aria-hidden="true" />
            </button>
            <button
              type="button"
              onClick={() => dispatch(navigateView('discover'))}
              className="font-display text-lg font-semibold tracking-tight text-[#F1F3F5] whitespace-nowrap shrink-0"
            >
              GORS
            </button>
          </div>

          {/* Middle: Centered Search Bar (Ctrl+K) routes to Search tab */}
          <div className="flex-1 min-w-0 max-w-xl">
            <div className="relative">
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#939BA6]"
                aria-hidden="true"
              />
              <input
                ref={searchInputRef}
                type="text"
                aria-label="Search songs or artists (Ctrl+K)"
                value={searchQuery}
                onFocus={() => {
                  if (activeView !== 'search') {
                    dispatch(navigateView('search'));
                  }
                }}
                onChange={(e) => handleSearchInput(e.target.value)}
                placeholder="Search songs or artists via YouTube..."
                className="w-full rounded-lg border border-white/[0.09] bg-white/[0.03] py-2 pl-9 pr-3 sm:pr-16 text-sm text-[#F1F3F5] placeholder:text-[#939BA6]/70 focus:outline-none focus:border-white/25"
              />
              <kbd className="pointer-events-none hidden sm:inline-block absolute right-3 top-1/2 -translate-y-1/2 text-[11px] font-mono-tabular text-[#939BA6]">
                Ctrl+K
              </kbd>
            </div>
          </div>

          {/* Right: Stats Icon, Settings Icon, Install (if applicable), Sign in / Logout */}
          <div className="flex items-center gap-1 sm:gap-2 shrink-0">
            {!isOnline && (
              <span
                title="Offline Mode"
                className="hidden sm:inline-flex items-center gap-1 text-xs text-amber-400 mr-1"
              >
                <WifiOff className="h-3.5 w-3.5" aria-hidden="true" />
              </span>
            )}

            <button
              type="button"
              onClick={() =>
                dispatch(navigateView(activeView === 'search' ? 'discover' : 'search'))
              }
              aria-label="Open search view"
              title="Search"
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5] transition-colors"
              style={activeView === 'search' ? { color: 'var(--gors-accent)' } : undefined}
            >
              <Search className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={() =>
                dispatch(navigateView(activeView === 'stats' ? 'discover' : 'stats'))
              }
              aria-label="Listening Statistics & Sync"
              title="Statistics & Sync"
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5] transition-colors"
              style={activeView === 'stats' ? { color: 'var(--gors-accent)' } : undefined}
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
              className="hidden md:inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5] transition-colors"
              style={activeView === 'settings' ? { color: 'var(--gors-accent)' } : undefined}
            >
              <Settings className="h-4 w-4" aria-hidden="true" />
            </button>

            {!isInstalled && isInstallable && (
              <button
                type="button"
                onClick={() => void install()}
                aria-label="Install GORS App"
                title="Install App"
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5]"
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
                className="inline-flex h-9 w-9 items-center justify-center rounded-lg text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5]"
              >
                <Download className="h-4 w-4" aria-hidden="true" />
              </button>
            )}

            {userEmail ? (
              <button
                type="button"
                onClick={onSignOut}
                aria-label={`Sign out ${userEmail}`}
                title={`Signed in as ${userEmail} — Click to logout`}
                data-testid="topbar-logout-button"
                className="inline-flex items-center gap-2 rounded-lg border border-white/10 px-2.5 sm:px-3 py-1.5 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.04] whitespace-nowrap shrink-0"
              >
                <span className="max-w-[110px] truncate hidden sm:inline">
                  {userLabel}
                </span>
                <LogOut className="h-3.5 w-3.5 text-[#939BA6]" aria-hidden="true" />
              </button>
            ) : (
              <button
                type="button"
                onClick={onSignIn}
                data-testid="topbar-signin-button"
                className="inline-flex items-center gap-1.5 rounded-lg px-2.5 sm:px-3.5 py-1.5 text-xs font-semibold text-[#0B0D10] transition-opacity hover:opacity-90 whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--gors-accent)' }}
              >
                <LogIn className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Sign in</span>
              </button>
            )}
          </div>
        </div>
      </header>

      {/* Mobile bottom bar (Discover, Search, Playlists Drawer, Stats, Settings) */}
      <nav
        aria-label="Mobile Navigation"
        className="fixed bottom-0 inset-x-0 z-40 grid grid-cols-5 border-t border-white/[0.07] bg-[#0B0D10]/95 backdrop-blur-md md:hidden"
      >
        <button
          type="button"
          onClick={() => dispatch(navigateView('discover'))}
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium"
          style={
            activeView === 'discover'
              ? { color: 'var(--gors-accent)' }
              : { color: '#939BA6' }
          }
        >
          <Compass className="h-4 w-4" aria-hidden="true" />
          <span>Discover</span>
        </button>

        <button
          type="button"
          onClick={() => dispatch(navigateView('search'))}
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium"
          style={
            activeView === 'search'
              ? { color: 'var(--gors-accent)' }
              : { color: '#939BA6' }
          }
        >
          <Search className="h-4 w-4" aria-hidden="true" />
          <span>Search</span>
        </button>

        <button
          type="button"
          onClick={onToggleMobileSidebar}
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium text-[#939BA6]"
        >
          <ListMusic className="h-4 w-4" aria-hidden="true" />
          <span>Playlists</span>
        </button>

        <button
          type="button"
          onClick={() => dispatch(navigateView('stats'))}
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium"
          style={
            activeView === 'stats'
              ? { color: 'var(--gors-accent)' }
              : { color: '#939BA6' }
          }
        >
          <BarChart3 className="h-4 w-4" aria-hidden="true" />
          <span>Stats</span>
        </button>

        <button
          type="button"
          onClick={() => dispatch(navigateView('settings'))}
          className="flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-1 text-[11px] font-medium"
          style={
            activeView === 'settings'
              ? { color: 'var(--gors-accent)' }
              : { color: '#939BA6' }
          }
        >
          <Settings className="h-4 w-4" aria-hidden="true" />
          <span>Settings</span>
        </button>
      </nav>

      {showIOSGuide && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4">
          <div className="w-full max-w-sm rounded-xl border border-white/10 bg-[#12151B] p-6">
            <h3 className="font-display text-lg font-semibold text-[#F1F3F5]">
              Install GORS on iOS
            </h3>
            <p className="mt-2 text-sm text-[#939BA6] leading-relaxed">
              Tap the Share icon in Safari, then choose Add to Home Screen for standalone offline playback.
            </p>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="mt-4 w-full rounded-lg border border-white/10 bg-white/[0.05] py-2.5 text-sm font-medium text-[#F1F3F5]"
            >
              Close
            </button>
          </div>
        </div>
      )}
    </>
  );
};
