# GORS — Standalone Ad-Free Web Music Player

GORS is a private, distraction-free standalone music player built with a restrained **6:3:1** dark interface (`#0B0D10` obsidian canvas, subtle hairline surfaces, and album-art dynamic accents).

## Architecture & Stack
- **Frontend**: React 19 + TypeScript + Vite + Tailwind CSS v4 + Redux Toolkit (`src/store/`) + GSAP + Motion + Lenis smooth scroll + `vite-plugin-pwa`
- **Backend**: Node.js + Express (`server.ts`) with security headers (`HSTS`, `CSP`, strict CORS), token-bucket rate limiting, HTTP `ETag` caching, async play-event logging queue, HMAC-SHA256 signed expiring stream URLs, and server-side magic-byte audio upload verification
- **Database**: Cloud SQL (PostgreSQL) via Drizzle ORM (`src/db/schema.ts`, `src/db/index.ts`)
- **Authentication**: Firebase Auth (Google Sign-In) with guest session isolation for immediate playback
- **Audio Engine**: Persistent dual-deck HTML5 Audio + `hls.js` + Web Audio API DSP (`src/audio/gorsAudioEngine.ts`) featuring:
  - EBU R128 loudness normalization (`-14 LUFS` target) + `-1.0 dBTP` true-peak limiter
  - 10-band graphic EQ with presets (`Flat`, `Warm Studio`, `Vocal Clarity`, `Acoustic Depth`, `Late Night`)
  - Playback speed (`0.5x–2.0x`), semitone pitch shift (`-12 to +12 st`), pitch preservation, equal-power crossfade (`0–12s`), and spatial balance
  - Media Session API hardware/lock-screen controls & Cache Storage offline audio persistence
  - ISRC cross-source fallback resolution (`src/core/isrcResolver.ts`)
- **Unofficial Python Provider Bridge (`scripts/music_api.py`)**:
  - **Spotify**: `spotapi` (`spotapi.Public.search`, requires Python 3.11+, no API key or login required)
  - **YouTube Music**: `ytmusicapi` (`YTMusic()` unauthenticated search/playlist retrieval, plus optional `browser.json` or `oauth.json` authenticated playlists)

## Single-Command Installation

### 1. Install Node.js & Frontend Dependencies
```bash
npm install
```

### 2. Install Python Provider Dependencies (`spotapi` + `ytmusicapi`)
Requires **Python 3.11+** for `spotapi`:

**Linux / macOS:**
```bash
npm run setup:python
```
*(Runs `python3 -m venv .venv && .venv/bin/python -m pip install -r requirements.txt`)*

**Windows (PowerShell):**
```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

### 3. Run Development Server (Port 3000)
```bash
npm run dev
```

### 4. Run Tests & Production Build
```bash
npm test
npm run build
npm start
```

## Interface Layout & Shortcuts
- **Top Bar**: `GORS` wordmark & sidebar toggle (left) · **Centered Search (`Ctrl + K`)** · **Stats** & **Settings** icon triggers + Account Sign-in (right)
- **Collapsible Left Sidebar**: Listed playlists (retains playlist icons when minimized) + **Manual Song Import** (local audio file upload with magic-byte scanning or playlist URL/tracklist import)
- **Bottom Persistent Player Bar**: Clicking the **currently playing track cover or title** opens the **Standalone Player** (9 player styles, 8 background styles, Audio DSP & EQ); **Lyrics** sits directly beside **Save** for instant timestamped lyrics & translation
