import React, { useRef, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Disc,
  Heart,
  ListMusic,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Upload,
} from 'lucide-react';
import { gorsFetch } from '../lib/apiClient';
import { navigateView } from '../store/playerSlice';
import { useAppDispatch, useAppSelector } from '../store/store';
import type { PlaylistDTO } from './DiscoverView';

interface SidebarProps {
  playlists: PlaylistDTO[];
  selectedPlaylistId: number | null;
  selectedLikedSongs: boolean;
  onSelectPlaylist: (id: number | null) => void;
  onSelectLikedSongs: () => void;
  onRefreshPlaylists: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  playlists,
  selectedPlaylistId,
  selectedLikedSongs,
  onSelectPlaylist,
  onSelectLikedSongs,
  onRefreshPlaylists,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const dispatch = useAppDispatch();
  const activeView = useAppSelector((s) => s.player.activeView);
  const likedCount = useAppSelector((s) => s.player.likedTrackIds.length);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [playlistFeedback, setPlaylistFeedback] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [importMode, setImportMode] = useState<'file' | 'url'>('file');
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadArtist, setUploadArtist] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);

  const [urlInput, setUrlInput] = useState('');
  const playlistInputRef = useRef<HTMLInputElement | null>(null);

  const handleSelectPlaylist = (id: number | null) => {
    onSelectPlaylist(id);
    dispatch(navigateView('discover'));
    onCloseMobile();
  };

  const handleCreatePlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPlaylistTitle.trim()) return;
    try {
      await gorsFetch('/api/playlists', {
        method: 'POST',
        body: JSON.stringify({
          title: newPlaylistTitle.trim(),
          description: 'GORS playlist',
          trackIds: [],
        }),
      });
      setNewPlaylistTitle('');
      setPlaylistFeedback('Created');
      window.setTimeout(() => setPlaylistFeedback(null), 1800);
      onRefreshPlaylists();
    } catch (err) {
      setPlaylistFeedback(err instanceof Error ? err.message : 'Failed');
    }
  };

  const handleAudioUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const title = uploadTitle.trim() || file.name.replace(/\.[^.]+$/, '');
    const artist = uploadArtist.trim() || 'Independent Artist';

    setUploading(true);
    setImportStatus(null);
    try {
      const base64Data = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ''));
        reader.onerror = () => reject(new Error('Failed to read file'));
        reader.readAsDataURL(file);
      });

      await gorsFetch<{ upload: { title: string } }>('/api/uploads', {
        method: 'POST',
        body: JSON.stringify({
          title,
          artistName: artist,
          mimeType: file.type,
          base64Data,
        }),
      });
      setUploadTitle('');
      setUploadArtist('');
      setImportStatus('Added to library');
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Upload rejected');
    } finally {
      setUploading(false);
      e.target.value = '';
    }
  };

  const handleManualUrlImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!urlInput.trim()) return;
    setUploading(true);
    setImportStatus(null);
    try {
      const res = await gorsFetch<{ playlist: { title: string } }>('/api/import-playlist', {
        method: 'POST',
        body: JSON.stringify({ input: urlInput }),
      });
      setUrlInput('');
      setImportStatus(`Imported "${res.playlist.title}"`);
      onRefreshPlaylists();
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setUploading(false);
    }
  };

  const renderSidebarBody = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col justify-between overflow-y-auto p-3">
      <div className="space-y-6">
        <div
          className={`flex items-center ${
            isCollapsed ? 'justify-center' : 'justify-between px-2'
          }`}
        >
          {!isCollapsed && (
            <span className="text-xs font-medium tracking-wide text-white/50">
              Library
            </span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Minimize sidebar'}
            title={isCollapsed ? 'Expand sidebar' : 'Minimize sidebar'}
            className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-full text-white/55 hover:bg-white/[0.08] hover:text-white transition-colors"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Clean Borderless Navigation Pills */}
        <nav aria-label="Primary library navigation" className="space-y-1">
          <button
            type="button"
            onClick={() => {
              onSelectPlaylist(null);
              dispatch(navigateView('discover'));
              onCloseMobile();
            }}
            aria-label="Discover"
            title="Discover"
            className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2.5 text-xs font-medium transition-colors ${
              isCollapsed ? 'justify-center px-0' : 'justify-start'
            } ${
              activeView === 'discover' && selectedPlaylistId === null && !selectedLikedSongs
                ? 'bg-white/12 text-white'
                : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Compass className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!isCollapsed && <span className="truncate">Discover</span>}
          </button>

          <button
            type="button"
            onClick={() => {
              dispatch(navigateView('search'));
              onCloseMobile();
            }}
            aria-label="Search"
            title="Search"
            className={`flex w-full items-center gap-3 rounded-full px-3.5 py-2.5 text-xs font-medium transition-colors ${
              isCollapsed ? 'justify-center px-0' : 'justify-start'
            } ${
              activeView === 'search'
                ? 'bg-white/12 text-white'
                : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
            }`}
          >
            <Search className="h-4 w-4 shrink-0" aria-hidden="true" />
            {!isCollapsed && <span className="truncate">Search</span>}
          </button>
        </nav>

        {/* Playlists Section */}
        <div className="space-y-2">
          {!isCollapsed && (
            <div className="flex items-center justify-between px-3">
              <span className="text-xs font-medium text-white/50">Playlists</span>
              <span className="text-[11px] font-mono-tabular text-white/40">
                {playlists.length}
              </span>
            </div>
          )}

          <div className="space-y-1.5">
            <button
              type="button"
              onClick={() => handleSelectPlaylist(null)}
              aria-label="Top Charts"
              title="Top Charts"
              className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-xs font-medium transition-colors ${
                isCollapsed ? 'justify-center px-0' : 'justify-start'
              } ${
                selectedPlaylistId === null && !selectedLikedSongs && activeView === 'discover'
                  ? 'bg-white/10 text-white'
                  : 'text-white/60 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-white/80">
                <Disc className="h-4 w-4" aria-hidden="true" />
              </span>
              {!isCollapsed && <span className="truncate">Charts</span>}
            </button>

            <button
              type="button"
              onClick={() => {
                onSelectLikedSongs();
                dispatch(navigateView('discover'));
                onCloseMobile();
              }}
              aria-label="Liked Songs"
              title="Liked Songs"
              className={`flex w-full items-center gap-3 rounded-2xl px-3 py-2 text-xs font-medium transition-colors ${
                isCollapsed ? 'justify-center px-0' : 'justify-between'
              } ${
                selectedLikedSongs && activeView === 'discover'
                  ? 'bg-white/12 text-white'
                  : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
              }`}
            >
              <span className="flex min-w-0 items-center gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-rose-500/70 to-amber-500/60 text-white">
                  <Heart className="h-4 w-4 fill-current" aria-hidden="true" />
                </span>
                {!isCollapsed && <span className="truncate">Liked Songs</span>}
              </span>
              {!isCollapsed && (
                <span className="text-[11px] font-mono-tabular text-white/45 shrink-0">
                  {likedCount}
                </span>
              )}
            </button>

            {playlists.map((pl) => {
              const active = selectedPlaylistId === pl.id && !selectedLikedSongs;
              const cover = pl.tracks?.[0]?.album.coverUrl || pl.coverUrl || '';
              return (
                <button
                  key={pl.id}
                  type="button"
                  onClick={() => handleSelectPlaylist(active ? null : pl.id)}
                  aria-label={`Playlist ${pl.title}`}
                  title={pl.title}
                  className={`flex w-full items-center gap-3 rounded-2xl px-3 py-1.5 text-xs transition-colors ${
                    isCollapsed ? 'justify-center px-0' : 'justify-between'
                  } ${
                    active
                      ? 'bg-white/12 text-white'
                      : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
                  }`}
                >
                  <span className="flex min-w-0 items-center gap-3">
                    {cover ? (
                      <img
                        src={cover}
                        alt={pl.title}
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 shrink-0 rounded-lg object-cover bg-white/10"
                      />
                    ) : (
                      <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-white/[0.08] text-white/60">
                        <ListMusic className="h-4 w-4" aria-hidden="true" />
                      </span>
                    )}
                    {!isCollapsed && (
                      <span className="min-w-0 text-left">
                        <span className="block truncate font-medium text-white">
                          {pl.title}
                        </span>
                        <span className="block truncate text-[10px] text-white/45">
                          {pl.trackIds.length} {pl.trackIds.length === 1 ? 'song' : 'songs'}
                        </span>
                      </span>
                    )}
                  </span>
                </button>
              );
            })}
          </div>

          {isCollapsed ? (
            <button
              type="button"
              onClick={() => {
                onToggleCollapse();
                window.setTimeout(() => playlistInputRef.current?.focus(), 120);
              }}
              aria-label="New playlist"
              title="New playlist"
              className="flex w-full items-center justify-center rounded-full py-2 text-white/60 hover:bg-white/[0.08] hover:text-white"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <form onSubmit={handleCreatePlaylist} className="pt-2 flex gap-2">
              <input
                ref={playlistInputRef}
                type="text"
                aria-label="New playlist name"
                value={newPlaylistTitle}
                onChange={(e) => setNewPlaylistTitle(e.target.value)}
                placeholder="New playlist..."
                className="min-w-0 flex-1 rounded-full border border-white/12 bg-white/[0.04] px-3.5 py-1.5 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/30"
              />
              <button
                type="submit"
                aria-label="Create playlist"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/15 bg-white/[0.08] text-white hover:bg-white/15 transition-colors"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          )}
          {!isCollapsed && playlistFeedback && (
            <p className="px-3 text-[11px] text-white/65">{playlistFeedback}</p>
          )}
        </div>
      </div>

      {/* Collapsible Import Section */}
      <div className="border-t border-white/10 pt-3 mt-6">
        {isCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Import"
            title="Import audio or playlist"
            className="flex w-full items-center justify-center rounded-full py-2 text-white/55 hover:bg-white/[0.08] hover:text-white"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => setImportOpen((v) => !v)}
              aria-expanded={importOpen}
              className="flex w-full items-center justify-between rounded-full px-3 py-2 text-xs font-medium text-white/70 hover:bg-white/[0.06] transition-colors"
            >
              <span className="flex items-center gap-2">
                <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Import</span>
              </span>
              <ChevronDown
                className={`h-3.5 w-3.5 transition-transform ${importOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>

            {importOpen && (
              <div className="space-y-2.5 rounded-2xl border border-white/10 p-3">
                <div className="grid grid-cols-2 gap-1 rounded-full bg-white/[0.05] p-1 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setImportMode('file')}
                    className={`rounded-full py-1 font-medium transition-colors ${
                      importMode === 'file' ? 'bg-white/15 text-white' : 'text-white/55'
                    }`}
                  >
                    File
                  </button>
                  <button
                    type="button"
                    onClick={() => setImportMode('url')}
                    className={`rounded-full py-1 font-medium transition-colors ${
                      importMode === 'url' ? 'bg-white/15 text-white' : 'text-white/55'
                    }`}
                  >
                    URL
                  </button>
                </div>

                {importMode === 'file' ? (
                  <div className="space-y-2">
                    <input
                      type="text"
                      aria-label="Track title"
                      value={uploadTitle}
                      onChange={(e) => setUploadTitle(e.target.value)}
                      placeholder="Title (optional)"
                      className="w-full rounded-full border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder:text-white/40 focus:outline-none"
                    />
                    <input
                      type="text"
                      aria-label="Artist name"
                      value={uploadArtist}
                      onChange={(e) => setUploadArtist(e.target.value)}
                      placeholder="Artist (optional)"
                      className="w-full rounded-full border border-white/12 bg-white/[0.04] px-3 py-1.5 text-xs text-white placeholder:text-white/40 focus:outline-none"
                    />
                    <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-full border border-white/15 bg-white/[0.08] px-3 py-2 text-xs text-white hover:bg-white/15">
                      <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>{uploading ? 'Scanning...' : 'Choose audio file'}</span>
                      <input
                        type="file"
                        accept="audio/*"
                        onChange={handleAudioUpload}
                        className="sr-only"
                      />
                    </label>
                  </div>
                ) : (
                  <form onSubmit={handleManualUrlImport} className="space-y-2">
                    <textarea
                      rows={2}
                      aria-label="Playlist URL or track list"
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="Playlist URL or Artist - Track"
                      className="w-full rounded-2xl border border-white/12 bg-white/[0.04] px-3 py-2 text-xs text-white placeholder:text-white/40 focus:outline-none"
                    />
                    <button
                      type="submit"
                      disabled={uploading}
                      className="w-full rounded-full border border-white/15 bg-white/12 py-1.5 text-xs font-medium text-white hover:bg-white/20"
                    >
                      {uploading ? 'Importing...' : 'Import'}
                    </button>
                  </form>
                )}

                {importStatus && (
                  <p className="text-[11px] leading-snug text-white/70">{importStatus}</p>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      <aside
        aria-label="Playlist Sidebar"
        className={`hidden md:block shrink-0 transition-[width] duration-200 ${
          collapsed ? 'w-16' : 'w-60'
        }`}
      >
        <div className="sticky top-20 h-[calc(100vh-192px)] border-r border-white/[0.08] pr-2">
          {renderSidebarBody(collapsed)}
        </div>
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 m-3 h-[calc(100%-24px)] w-72 rounded-3xl border border-white/15 bg-[#0E121B]">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}
    </>
  );
};
