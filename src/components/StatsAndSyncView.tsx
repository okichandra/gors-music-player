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
        matchLog: Array<{ query: string; matchedTitle: string | null; matchedBy: string }>;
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
        `Imported "${res.playlist.title}" (${res.playlist.trackIds.length} tracks matched via ISRC/fuzzy resolver).`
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
      setSyncNotice(`Sync job queued for ${targetService}.`);
      window.setTimeout(() => void loadStats(), 450);
    } catch (err) {
      setSyncNotice(err instanceof Error ? err.message : 'Failed to enqueue sync');
    }
  };

  return (
    <div className="mx-auto max-w-7xl px-4 py-8 sm:px-6 space-y-10">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
        <div>
          <h1 className="font-display text-2xl font-semibold text-[#F1F3F5]">
            Listening Statistics & External Sync
          </h1>
          <p className="mt-1 text-xs text-[#939BA6]">
            Asynchronous play telemetry, ISRC playlist import, Last.fm scrobbling, and ListenBrainz sync.
          </p>
        </div>

        <button
          type="button"
          onClick={() => void loadStats()}
          className="inline-flex items-center gap-2 rounded-lg border border-white/12 bg-[#14181F] px-3.5 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-[#1B2029]"
        >
          <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
          Refresh Stats
        </button>
      </div>

      {/* KPI Strip */}
      <section className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-white/8 bg-[#14181F] p-5">
          <p className="text-xs text-[#939BA6]">Recorded Plays</p>
          <p className="mt-2 font-display text-2xl font-semibold font-mono-tabular text-[#F1F3F5]">
            {stats?.totalPlays ?? 0}
          </p>
        </div>
        <div className="rounded-xl border border-white/8 bg-[#14181F] p-5">
          <p className="text-xs text-[#939BA6]">Listening Time</p>
          <p className="mt-2 font-display text-2xl font-semibold font-mono-tabular text-[#F1F3F5]">
            {stats?.totalMinutes ?? 0} min
          </p>
        </div>
        <div className="rounded-xl border border-white/8 bg-[#14181F] p-5">
          <p className="text-xs text-[#939BA6]">Top Artist</p>
          <p className="mt-2 truncate font-display text-xl font-semibold text-[#F1F3F5]">
            {stats?.topArtists[0]?.name || 'No plays yet'}
          </p>
        </div>
        <div className="rounded-xl border border-white/8 bg-[#14181F] p-5">
          <p className="text-xs text-[#939BA6]">Sync Jobs Logged</p>
          <p className="mt-2 font-display text-2xl font-semibold font-mono-tabular text-[#F1F3F5]">
            {stats?.syncJobs.length ?? 0}
          </p>
        </div>
      </section>

      {/* Import & Scrobble Sync Grid */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <div className="lg:col-span-6 rounded-xl border border-white/8 bg-[#14181F] p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
            Import Playlist (Spotify / YouTube Music / M3U)
          </h2>
          <p className="text-xs leading-relaxed text-[#939BA6]">
            Paste a Spotify playlist URL, YouTube Music playlist URL, JSON array, or line-separated &quot;Artist - Title&quot; list. Tracks resolve automatically via ISRC or fuzzy title matching.
          </p>
          <form onSubmit={handleImportPlaylist} className="space-y-3">
            <input
              type="text"
              aria-label="Custom imported playlist title"
              value={importTitle}
              onChange={(e) => setImportTitle(e.target.value)}
              placeholder="Playlist title (optional)"
              className="w-full rounded-lg border border-white/10 bg-[#0B0D10] px-3 py-2 text-xs text-[#F1F3F5]"
            />
            <textarea
              aria-label="Playlist URL or tracklist"
              rows={4}
              value={importInput}
              onChange={(e) => setImportInput(e.target.value)}
              placeholder="https://open.spotify.com/playlist/... or Kaelen Voss - Amber Glass"
              className="w-full rounded-lg border border-white/10 bg-[#0B0D10] px-3 py-2 text-xs text-[#F1F3F5]"
            />
            <div className="flex items-center justify-between gap-3">
              <button
                type="submit"
                disabled={importing}
                className="inline-flex items-center gap-2 rounded-lg px-4 py-2 text-xs font-semibold text-[#0B0D10]"
                style={{ backgroundColor: 'var(--gors-accent)' }}
              >
                <UploadCloud className="h-3.5 w-3.5" aria-hidden="true" />
                {importing ? 'Resolving ISRCs...' : 'Import Playlist'}
              </button>
              <button
                type="button"
                onClick={() => dispatch(navigateView('discover'))}
                className="text-xs text-[#939BA6] hover:text-[#F1F3F5]"
              >
                View in Discover
              </button>
            </div>
            {importStatus && <p className="text-xs text-[#F1F3F5]">{importStatus}</p>}
          </form>
        </div>

        <div className="lg:col-span-6 rounded-xl border border-white/8 bg-[#14181F] p-6 space-y-4">
          <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
            Scrobbling & Account Sync
          </h2>
          <p className="text-xs leading-relaxed text-[#939BA6]">
            Queue asynchronous scrobble batches to Last.fm or ListenBrainz and synchronize YouTube Music library metadata.
          </p>

          <div className="flex flex-wrap gap-2.5 pt-1">
            <button
              type="button"
              onClick={() => void handleDispatchSync('lastfm')}
              className="rounded-lg border border-white/12 bg-[#1B2029] px-3.5 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-[#232A36]"
            >
              Scrobble to Last.fm
            </button>
            <button
              type="button"
              onClick={() => void handleDispatchSync('listenbrainz')}
              className="rounded-lg border border-white/12 bg-[#1B2029] px-3.5 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-[#232A36]"
            >
              Sync ListenBrainz History
            </button>
            <button
              type="button"
              onClick={() => void handleDispatchSync('ytmusic')}
              className="rounded-lg border border-white/12 bg-[#1B2029] px-3.5 py-2 text-xs font-medium text-[#F1F3F5] hover:bg-[#232A36]"
            >
              Sync YouTube Music
            </button>
          </div>
          {syncNotice && <p className="text-xs text-[#F1F3F5]">{syncNotice}</p>}

          <div className="border-t border-white/8 pt-4">
            <h3 className="text-xs font-medium text-[#939BA6]">Recent Sync Queue</h3>
            <div className="mt-2 divide-y divide-white/6">
              {stats?.syncJobs.length ? (
                stats.syncJobs.slice(0, 5).map((job) => (
                  <div key={job.id} className="flex items-center justify-between py-2 text-xs">
                    <span className="text-[#F1F3F5]">
                      {job.targetService} · {job.jobType}
                    </span>
                    <span className="font-mono-tabular text-[#939BA6]">{job.status}</span>
                  </div>
                ))
              ) : (
                <p className="py-2 text-xs text-[#939BA6]">No sync jobs dispatched yet.</p>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* Play History Table */}
      <section className="rounded-xl border border-white/8 bg-[#14181F] p-6">
        <h2 className="font-display text-lg font-semibold text-[#F1F3F5]">
          Recent Play Log
        </h2>
        {loading ? (
          <p className="mt-4 text-xs text-[#939BA6]">Loading play history...</p>
        ) : error ? (
          <p className="mt-4 text-xs text-red-300">{error}</p>
        ) : !stats?.recentHistory.length ? (
          <p className="mt-4 text-xs text-[#939BA6]">
            Play any track for at least 5 seconds to record statistics and scrobble state.
          </p>
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-white/10 text-[#939BA6]">
                <tr>
                  <th className="py-2 pr-4 font-medium">Track</th>
                  <th className="py-2 pr-4 font-medium">Artist</th>
                  <th className="py-2 pr-4 font-medium">ISRC</th>
                  <th className="py-2 pr-4 font-medium">Provider</th>
                  <th className="py-2 pr-4 font-medium text-right">Duration</th>
                  <th className="py-2 font-medium text-right">Scrobble</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/6">
                {stats.recentHistory.map((row) => (
                  <tr key={row.id}>
                    <td className="py-2.5 pr-4 font-medium text-[#F1F3F5]">{row.title}</td>
                    <td className="py-2.5 pr-4 text-[#939BA6]">{row.artist}</td>
                    <td className="py-2.5 pr-4 font-mono-tabular text-[#939BA6]">{row.isrc}</td>
                    <td className="py-2.5 pr-4 text-[#939BA6]">{row.sourceProvider}</td>
                    <td className="py-2.5 pr-4 text-right font-mono-tabular text-[#939BA6]">
                      {row.durationListenedSec}s
                    </td>
                    <td className="py-2.5 text-right font-mono-tabular text-[#939BA6]">
                      {row.scrobbleStatus}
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
