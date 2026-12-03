import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, UploadCloud } from 'lucide-react';
import { gorsFetch } from '../lib/apiClient';
import { navigateView } from '../store/playerSlice';
import { useAppDispatch } from '../store/store';

interface StatsResponse {
  totalPlays: number;
  totalMinutes: number;
  topArtists: Array<{ name: string; plays: number }>;
  topTracks: Array<{ title: string; artist: string; count: number; isrc: string }>;
  providerBreakdown: Array<{ provider: string; count: number }>;
  recentHistory: Array<{
    id: number;
    trackId: number;
    title: string;
    artist: string;
    album: string;
    isrc: string;
    playedAt: string;
    durationListenedSec: number;
    sourceProvider: string;
    scrobbleStatus: string;
  }>;
  syncJobs: Array<{
    id: number;
    jobType: string;
    targetService: string;
    status: string;
    createdAt: string;
  }>;
}

interface StatsAndSyncViewProps {
  onRefreshPlaylists: () => void;
}

export const StatsAndSyncView: React.FC<StatsAndSyncViewProps> = ({
  onRefreshPlaylists,
}) => {
  const dispatch = useAppDispatch();
  const [stats, setStats] = useState<StatsResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [importInput, setImportInput] = useState('');
  const [importTitle, setImportTitle] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);

  const [syncNotice, setSyncNotice] = useState<string | null>(null);

  const loadStats = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await gorsFetch<StatsResponse>('/api/stats');
      setStats(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load statistics');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStats();
  }, [loadStats]);

  const handleImportPlaylist = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importInput.trim()) return;
    setImporting(true);
    setImportStatus(null);
    try {
      const res = await gorsFetch<{
        playlist: { title: string; trackIds: number[] };
      }>('/api/import-playlist', {
        method: 'POST',
        body: JSON.stringify({
          input: importInput,
          title: importTitle.trim() || undefined,
        }),
      });
      setImportInput('');
      setImportTitle('');
      setImportStatus(
        `Imported "${res.playlist.title}" (${res.playlist.trackIds.length} tracks)`
      );
      onRefreshPlaylists();
      void loadStats();
    } catch (err) {
      setImportStatus(err instanceof Error ? err.message : 'Import failed');
    } finally {
      setImporting(false);
    }
  };

  const handleDispatchSync = async (targetService: 'lastfm' | 'listenbrainz' | 'ytmusic') => {
    setSyncNotice(null);
    try {
      await gorsFetch('/api/sync/dispatch', {
        method: 'POST',
        body: JSON.stringify({
          targetService,
          jobType: targetService === 'ytmusic' ? 'account_library_sync' : 'scrobble_batch',
          payload: { requestedAt: new Date().toISOString() },
        }),
      });
      setSyncNotice(`Synced queue dispatched for ${targetService}.`);
      window.setTimeout(() => void loadStats(), 450);
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Sync failed');
    }
  };

  return (
    <div className="mx-auto max-w-6xl space-y-10 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-5 px-1">
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-tight text-white">
            Statistics & Sync
          </h1>
          <p className="mt-1 text-xs text-white/55">
            Listening history, playlist import, and scrobble sync.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadStats()}
          className="glass-pill inline-flex h-10 items-center gap-2 rounded-full px-4 text-xs font-medium text-white hover:bg-white/15 transition-colors"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh
        </button>
      </div>

      {/* KPI Strip directly on canvas with clean hairline divider */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-6 border-b border-white/10 pb-8 px-1">
        <div>
          <p className="text-xs text-white/55">Plays</p>
          <p className="mt-1.5 font-display text-3xl font-semibold font-mono-tabular text-white">
            {stats?.totalPlays ?? 0}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/55">Minutes</p>
          <p className="mt-1.5 font-display text-3xl font-semibold font-mono-tabular text-white">
            {stats?.totalMinutes ?? 0}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/55">Top Artist</p>
          <p className="mt-1.5 truncate font-display text-xl font-semibold text-white">
            {stats?.topArtists[0]?.name || '—'}
          </p>
        </div>
        <div>
          <p className="text-xs text-white/55">Sync Jobs</p>
          <p className="mt-1.5 font-display text-3xl font-semibold font-mono-tabular text-white">
            {stats?.syncJobs.length ?? 0}
          </p>
        </div>
      </section>

      {/* Import & Scrobble Sync Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-10 px-1">
        <div className="lg:col-span-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-white">
            Import Playlist
          </h2>
          <p className="text-xs leading-relaxed text-white/55">
            Paste a Spotify URL, YouTube Music playlist URL, or line-separated track list.
          </p>
          <form onSubmit={handleImportPlaylist} className="space-y-3">
            <input
              type="text"
              aria-label="Playlist title"
              value={importTitle}
              onChange={(e) => setImportTitle(e.target.value)}
              placeholder="Playlist title (optional)"
              className="w-full rounded-full border border-white/15 bg-white/[0.04] px-4 py-2.5 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
            />
            <textarea
              aria-label="Playlist URL or tracklist"
              rows={4}
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder="https://open.spotify.com/playlist/... or Artist - Song"
              className="w-full rounded-2xl border border-white/15 bg-white/[0.04] px-4 py-3 text-xs text-white placeholder:text-white/40 focus:outline-none focus:border-white/35"
            />
            <div className="flex items-center justify-between gap-3 pt-1">
              <button
                type="submit"
                disabled={importing}
                className="inline-flex items-center gap-2 rounded-full bg-white/95 px-5 py-2.5 text-xs font-semibold text-[#080A0F] hover:bg-white transition-colors"
              >
                <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                {importing ? 'Importing...' : 'Import'}
              </button>
              <button
                type="button"
                onClick={() => dispatch(navigateView('discover'))}
                className="rounded-full px-4 py-2 text-xs text-white/65 hover:bg-white/10 hover:text-white"
              >
                Discover
              </button>
            </div>
            {importStatus && <p className="text-xs text-white/85">{importStatus}</p>}
          </form>
        </div>

        <div className="lg:col-span-6 space-y-5">
          <h2 className="font-display text-lg font-semibold text-white">
            Scrobbling & Accounts
          </h2>
          <p className="text-xs leading-relaxed text-white/55">
            Synchronize your listening history with Last.fm, ListenBrainz, and YouTube Music.
          </p>

          <div className="flex flex-wrap gap-2.5">
            <button
              type="button"
              onClick={() => void handleDispatchSync('lastfm')}
              className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
            >
              Last.fm
            </button>
            <button
              type="button"
              onClick={() => void handleDispatchSync('listenbrainz')}
              className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
            >
              ListenBrainz
            </button>
            <button
              type="button"
              onClick={() => void handleDispatchSync('ytmusic')}
              className="glass-pill rounded-full px-4 py-2 text-xs font-medium text-white hover:bg-white/20 transition-colors"
            >
              YouTube Music
            </button>
          </div>
          {syncNotice && <p className="text-xs text-white/85">{syncNotice}</p>}

          <div className="border-t border-white/10 pt-4">
            <h3 className="text-xs font-medium text-white/55">Recent Activity</h3>
            <div className="mt-2 divide-y divide-white/[0.06]">
              {stats?.syncJobs.length ? (
                stats.syncJobs.slice(0, 5).map((job) => (
                  <div key={job.id} className="flex items-center justify-between py-2.5 text-xs">
                    <span className="text-white">{job.targetService}</span>
                    <span className="font-mono-tabular text-white/55">{job.status}</span>
                  </div>
                ))
              ) : (
                <p className="py-2 text-xs text-white/50">No sync history yet.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Play History */}
      <section className="px-1">
        <h2 className="font-display text-lg font-semibold text-white">Recent Plays</h2>
        {loading ? (
          <p className="mt-4 text-xs text-white/55">Loading...</p>
        ) : error ? (
          <p className="mt-4 text-xs text-red-200">{error}</p>
        ) : !stats?.recentHistory.length ? (
          <p className="mt-4 text-xs text-white/55">
            Play a song for a few seconds to record listening history.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/12 text-white/55">
                <tr>
                  <th className="py-2.5 pr-4 font-medium">Title</th>
                  <th className="py-2.5 pr-4 font-medium">Artist</th>
                  <th className="py-2.5 font-medium text-right">Listened</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06]">
                {stats.recentHistory.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 pr-4 font-medium text-white">{row.title}</td>
                    <td className="py-3 pr-4 text-white/60">{row.artist}</td>
                    <td className="py-3 text-right font-mono-tabular text-white/55">
                      {row.durationListenedSec}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
};
