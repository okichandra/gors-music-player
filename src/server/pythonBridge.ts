import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

export interface ExternalProviderTrack {
  provider: 'spotify' | 'ytmusic';
  externalId: string;
  uri?: string;
  title: string;
  artistName: string;
  albumTitle: string;
  durationSec: number;
  isrc?: string | null;
}

export interface PythonCapabilities {
  pythonVersion: string;
  spotapi: boolean;
  ytmusicapi: boolean;
  notes: {
    spotapi: string;
    ytmusicapi: string;
  };
}

function resolvePythonExecutable(): string {
  const venvUnix = path.resolve(process.cwd(), '.venv', 'bin', 'python');
  const venvWin = path.resolve(process.cwd(), '.venv', 'Scripts', 'python.exe');
  if (fs.existsSync(venvUnix)) return venvUnix;
  if (fs.existsSync(venvWin)) return venvWin;
  return process.env.PYTHON_BIN || 'python3';
}

async function runBridge(args: string[], timeoutMs: number = 15_000): Promise<unknown> {
  const pythonBin = resolvePythonExecutable();
  const scriptPath = path.resolve(process.cwd(), 'scripts', 'music_api.py');
  const { stdout } = await execFileAsync(pythonBin, [scriptPath, ...args], {
    timeout: timeoutMs,
    maxBuffer: 2 * 1024 * 1024,
  });
  return JSON.parse(stdout.trim());
}

export async function getPythonProviderCapabilities(): Promise<PythonCapabilities> {
  try {
    return (await runBridge(['capabilities'], 5000)) as PythonCapabilities;
  } catch (err) {
    return {
      pythonVersion: 'unavailable',
      spotapi: false,
      ytmusicapi: false,
      notes: {
        spotapi: err instanceof Error ? err.message : 'Python unavailable',
        ytmusicapi: err instanceof Error ? err.message : 'Python unavailable',
      },
    };
  }
}

export async function searchExternalProviders(
  query: string,
  source: 'all' | 'spotify' | 'ytmusic' = 'all',
  limit: number = 6
): Promise<{
  tracks: ExternalProviderTrack[];
  errors: Record<string, string>;
  capabilities: PythonCapabilities;
}> {
  try {
    return (await runBridge([
      'search',
      '--query',
      query,
      '--source',
      source,
      '--limit',
      String(limit),
    ])) as {
      tracks: ExternalProviderTrack[];
      errors: Record<string, string>;
      capabilities: PythonCapabilities;
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Python bridge execution failed';
    return {
      tracks: [],
      errors: { bridge: msg },
      capabilities: {
        pythonVersion: 'unavailable',
        spotapi: false,
        ytmusicapi: false,
        notes: { spotapi: msg, ytmusicapi: msg },
      },
    };
  }
}

export async function fetchYtMusicPlaylistLive(playlistId: string): Promise<{
  title?: string;
  tracks?: Array<{ title: string; artistName: string; durationSec?: number; externalId?: string }>;
  error?: string;
}> {
  try {
    return (await runBridge([
      'playlist',
      '--source',
      'ytmusic',
      '--playlist-id',
      playlistId,
    ])) as {
      title?: string;
      tracks?: Array<{ title: string; artistName: string; durationSec?: number; externalId?: string }>;
      error?: string;
    };
  } catch (err) {
    return { error: err instanceof Error ? err.message : 'ytmusicapi execution failed' };
  }
}
