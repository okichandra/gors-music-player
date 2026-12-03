import React, { useRef, useState } from 'react';
import {
  Compass,
  Disc,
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
  onSelectPlaylist: (id: number | null) => void;
  onRefreshPlaylists: () => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  playlists,
  selectedPlaylistId,
  onSelectPlaylist,
  onRefreshPlaylists,
  collapsed,
  onToggleCollapse,
  mobileOpen,
  onCloseMobile,
}) => {
  const dispatch = useAppDispatch();
  const activeView = useAppSelector((s) => s.player.activeView);
  const [newPlaylistTitle, setNewPlaylistTitle] = useState('');
  const [playlistFeedback, setPlaylistFeedback] = useState<string | null>(null);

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
          description: 'Custom GORS playlist',
          trackIds: [],
        }),
      });
      setNewPlaylistTitle('');
      setPlaylistFeedback('Created');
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

      const resp = await gorsFetch<{ upload: { title: string; mimeType: string; isrc: string } }>(
        '/api/uploads',
        {
          method: 'POST',
          body: JSON.stringify({
            title,
            artistName: artist,
            mimeType: file.type,
            base64Data,
          }),
        }
      );
      setUploadTitle('');
      setUploadArtist('');
      setImportStatus(`Verified ${resp.upload.mimeType} · ${resp.upload.isrc}`);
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
      const res = await gorsFetch<{ playlist: { title: string; trackIds: number[] } }>(
        '/api/import-playlist',
        {
          method: 'POST',
          body: JSON.stringify({ input: urlInput }),
        }
      );
      setUrlInput('');
      setImportStatus(`Imported "${res.playlist.title}" (${res.playlist.trackIds.length})`);
      onRefreshPlaylists();
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setUploading(false);
    }
  };

  const renderSidebarBody = (isCollapsed: boolean) => (
    <div className="flex h-full flex-col justify-between overflow-y-auto px-3 py-4">
      <div className="space-y-6">
        {/* Sidebar Header */}
        <div
          className={`flex items-center ${
            isCollapsed ? 'justify-center' : 'justify-between px-1'
          }`}
        >
          {!isCollapsed && (
            <span className="text-xs font-medium text-[#939BA6]">Library</span>
          )}
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label={isCollapsed ? 'Expand sidebar' : 'Minimize sidebar'}
            title={isCollapsed ? 'Expand sidebar' : 'Minimize sidebar'}
            className="hidden md:inline-flex h-8 w-8 items-center justify-center rounded-md text-[#939BA6] hover:bg-white/[0.04] hover:text-[#F1F3F5]"
          >
            {isCollapsed ? (
              <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
            ) : (
              <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Primary View Navigation (Discover & Search Tab) */}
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
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
              isCollapsed ? 'justify-center' : 'justify-start'
            } ${
              activeView === 'discover'
                ? 'bg-white/[0.06] text-[#F1F3F5]'
                : 'text-[#939BA6] hover:bg-white/[0.03] hover:text-[#F1F3F5]'
            }`}
          >
            <Compass
              className="h-4 w-4 shrink-0"
              style={
                activeView === 'discover'
                  ? { color: 'var(--gors-accent)' }
                  : undefined
              }
              aria-hidden="true"
            />
            {!isCollapsed && <span className="truncate">Discover</span>}
          </button>

          <button
            type="button"
            onClick={() => {
              dispatch(navigateView('search'));
              onCloseMobile();
            }}
            aria-label="Search Tab"
            title="Search YouTube Music"
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
              isCollapsed ? 'justify-center' : 'justify-start'
            } ${
              activeView === 'search'
                ? 'bg-white/[0.06] text-[#F1F3F5]'
                : 'text-[#939BA6] hover:bg-white/[0.03] hover:text-[#F1F3F5]'
            }`}
          >
            <Search
              className="h-4 w-4 shrink-0"
              style={
                activeView === 'search'
                  ? { color: 'var(--gors-accent)' }
                  : undefined
              }
              aria-hidden="true"
            />
            {!isCollapsed && <span className="truncate">Search</span>}
          </button>
        </nav>

        {/* Playlists Section */}
        <div className="space-y-1">
          {!isCollapsed && (
            <div className="flex items-center justify-between px-2 pb-1">
              <span className="text-xs font-medium text-[#939BA6]">Playlists</span>
              <span className="text-[11px] font-mono-tabular text-[#939BA6]">
                {playlists.length}
              </span>
            </div>
          )}

          <button
            type="button"
            onClick={() => handleSelectPlaylist(null)}
            aria-label="YouTube Charts"
            title="YouTube Charts"
            className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors ${
              isCollapsed ? 'justify-center' : 'justify-start'
            } ${
              selectedPlaylistId === null && activeView === 'discover'
                ? 'bg-white/[0.06] text-[#F1F3F5]'
                : 'text-[#939BA6] hover:bg-white/[0.03] hover:text-[#F1F3F5]'
            }`}
          >
            <Disc
              className="h-4 w-4 shrink-0"
              style={
                selectedPlaylistId === null && activeView === 'discover'
                  ? { color: 'var(--gors-accent)' }
                  : undefined
              }
              aria-hidden="true"
            />
            {!isCollapsed && <span className="truncate">YouTube Charts</span>}
          </button>

          {playlists.map((pl) => {
            const active = selectedPlaylistId === pl.id;
            return (
              <button
                key={pl.id}
                type="button"
                onClick={() => handleSelectPlaylist(active ? null : pl.id)}
                aria-label={`Playlist ${pl.title}`}
                title={`${pl.title} (${pl.trackIds.length})`}
                className={`flex w-full items-center gap-3 rounded-lg px-2.5 py-2 text-xs transition-colors ${
                  isCollapsed ? 'justify-center' : 'justify-between'
                } ${
                  active
                    ? 'bg-white/[0.06] text-[#F1F3F5]'
                    : 'text-[#939BA6] hover:bg-white/[0.03] hover:text-[#F1F3F5]'
                }`}
              >
                <span className="flex min-w-0 items-center gap-3">
                  <ListMusic
                    className="h-4 w-4 shrink-0"
                    style={active ? { color: 'var(--gors-accent)' } : undefined}
                    aria-hidden="true"
                  />
                  {!isCollapsed && (
                    <span className="truncate font-medium">{pl.title}</span>
                  )}
                </span>
                {!isCollapsed && (
                  <span className="text-[11px] font-mono-tabular shrink-0">
                    {pl.trackIds.length}
                  </span>
                )}
              </button>
            );
          })}

          {isCollapsed ? (
            <button
              type="button"
              onClick={() => {
                onToggleCollapse();
                window.setTimeout(() => playlistInputRef.current?.focus(), 120);
              }}
              aria-label="New playlist"
              title="New playlist"
              className="flex w-full items-center justify-center rounded-lg py-2 text-[#939BA6] hover:bg-white/[0.03] hover:text-[#F1F3F5]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          ) : (
            <form onSubmit={handleCreatePlaylist} className="pt-2 flex gap-1.5 px-1">
              <input
                ref={playlistInputRef}
                type="text"
                aria-label="New playlist name"
                value={newPlaylistTitle}
                onChange={(e) => setNewPlaylistTitle(e.target.value)}
                placeholder="New playlist..."
                className="min-w-0 flex-1 rounded-md border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5] placeholder:text-[#939BA6]/70 focus:outline-none focus:border-white/25"
              />
              <button
                type="submit"
                aria-label="Create playlist"
                className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-white/10 bg-white/[0.04] text-[#F1F3F5] hover:bg-white/[0.08]"
              >
                <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              </button>
            </form>
          )}
          {!isCollapsed && playlistFeedback && (
            <p className="px-2 text-[11px] text-[#939BA6]">{playlistFeedback}</p>
          )}
        </div>
      </div>

      {/* Manual Song Import */}
      <div className="border-t border-white/[0.07] pt-4 mt-6">
        {isCollapsed ? (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-label="Manual song import"
            title="Manual song import"
            className="flex w-full items-center justify-center rounded-lg py-2 text-[#939BA6] hover:bg-white/[0.03] hover:text-[#F1F3F5]"
          >
            <Upload className="h-4 w-4" aria-hidden="true" />
          </button>
        ) : (
          <div className="space-y-3 px-1">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-[#F1F3F5]">
                Manual Song Import
              </span>
              <div className="flex items-center gap-1 text-[11px]">
                <button
                  type="button"
                  onClick={() => setImportMode('file')}
                  className={`px-1.5 py-0.5 rounded ${
                    importMode === 'file' ? 'text-[#F1F3F5] bg-white/[0.08]' : 'text-[#939BA6]'
                  }`}
                >
                  File
                </button>
                <button
                  type="button"
                  onClick={() => setImportMode('url')}
                  className={`px-1.5 py-0.5 rounded ${
                    importMode === 'url' ? 'text-[#F1F3F5] bg-white/[0.08]' : 'text-[#939BA6]'
                  }`}
                >
                  URL
                </button>
              </div>
            </div>

            {importMode === 'file' ? (
              <div className="space-y-2">
                <input
                  type="text"
                  aria-label="Track title"
                  value={uploadTitle}
                  onChange={(e) => setUploadTitle(e.target.value)}
                  placeholder="Title (optional)"
                  className="w-full rounded-md border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5] placeholder:text-[#939BA6]/70"
                />
                <input
                  type="text"
                  aria-label="Artist name"
                  value={uploadArtist}
                  onChange={(e) => setUploadArtist(e.target.value)}
                  placeholder="Artist (optional)"
                  className="w-full rounded-md border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5] placeholder:text-[#939BA6]/70"
                />
                <label className="flex w-full cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-white/15 px-3 py-2 text-xs text-[#F1F3F5] hover:border-white/30">
                  <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{uploading ? 'Scanning...' : 'Import audio file'}</span>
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
                  aria-label="Spotify or YT Music URL or track list"
                  value={urlInput}
                  onChange={(e) => setUrlInput(e.target.value)}
                  placeholder="Spotify / YT Music URL or Artist - Track"
                  className="w-full rounded-md border border-white/10 bg-[#0B0D10] px-2.5 py-1.5 text-xs text-[#F1F3F5] placeholder:text-[#939BA6]/70"
                />
                <button
                  type="submit"
                  disabled={uploading}
                  className="w-full rounded-md border border-white/12 bg-white/[0.04] py-1.5 text-xs font-medium text-[#F1F3F5] hover:bg-white/[0.08]"
                >
                  {uploading ? 'Importing...' : 'Import to Playlists'}
                </button>
              </form>
            )}

            {importStatus && (
              <p className="text-[11px] leading-snug text-[#939BA6]">{importStatus}</p>
            )}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {/* Desktop persistent collapsible left sidebar */}
      <aside
        aria-label="Playlist and Import Sidebar"
        className={`hidden md:block shrink-0 border-r border-white/[0.07] bg-[#0B0D10] transition-[width] duration-200 ${
          collapsed ? 'w-16' : 'w-64'
        }`}
      >
        <div className="sticky top-16 h-[calc(100vh-136px)]">
          {renderSidebarBody(collapsed)}
        </div>
      </aside>

      {/* Mobile slide-over drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/70"
            onClick={onCloseMobile}
            aria-hidden="true"
          />
          <aside className="relative z-10 h-full w-72 border-r border-white/10 bg-[#0B0D10]">
            {renderSidebarBody(false)}
          </aside>
        </div>
      )}
    </>
  );
};
