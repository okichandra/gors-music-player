#!/usr/bin/env python3
"""
GORS Unofficial Provider Bridge
- Spotify: spotapi (requires Python >= 3.11, no key/login required via spotapi.Public)
- YouTube Music: ytmusicapi (unauthenticated YTMusic() or authenticated browser.json / oauth.json)
"""

import argparse
import asyncio
import json
import os
import sys
from typing import Any, Dict, List


def check_capabilities() -> Dict[str, Any]:
    py_ver = f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
    has_spotapi = False
    has_ytmusicapi = False
    spotapi_note = ""
    yt_note = ""

    if sys.version_info < (3, 11):
        spotapi_note = f"spotapi requires Python >= 3.11 (current {py_ver})"
    else:
        try:
            import spotapi  # noqa: F401
            has_spotapi = True
        except Exception as exc:
            spotapi_note = str(exc)

    try:
        import ytmusicapi  # noqa: F401
        has_ytmusicapi = True
    except Exception as exc:
        yt_note = str(exc)

    return {
        "pythonVersion": py_ver,
        "spotapi": has_spotapi,
        "ytmusicapi": has_ytmusicapi,
        "notes": {
            "spotapi": spotapi_note or "ready",
            "ytmusicapi": yt_note or "ready",
        },
    }


async def search_spotify(query: str, limit: int = 5) -> List[Dict[str, Any]]:
    from spotapi import Public

    results = await Public.search(query, limit=limit)
    tracks: List[Dict[str, Any]] = []
    for item in getattr(results, "tracks", []) or []:
        artists = getattr(item, "artists", None) or []
        artist_name = ", ".join(
            getattr(a, "name", str(a)) for a in artists
        ) if artists else getattr(item, "artist", "Unknown Artist")
        uri = getattr(item, "uri", "")
        track_id = uri.split(":")[-1] if uri else ""
        duration_ms = getattr(item, "duration_ms", 0) or 0
        tracks.append({
            "provider": "spotify",
            "externalId": track_id or uri,
            "uri": uri,
            "title": getattr(item, "name", "Untitled"),
            "artistName": artist_name,
            "albumTitle": getattr(getattr(item, "album", None), "name", "Spotify"),
            "durationSec": int(round(duration_ms / 1000)) if duration_ms else 180,
            "isrc": getattr(item, "isrc", None),
        })
    return tracks


def get_ytmusic_client():
    from ytmusicapi import OAuthCredentials, YTMusic

    browser_path = os.environ.get("YTMUSIC_BROWSER_JSON", "browser.json")
    oauth_path = os.environ.get("YTMUSIC_OAUTH_JSON", "oauth.json")
    client_id = os.environ.get("YTMUSIC_CLIENT_ID", "")
    client_secret = os.environ.get("YTMUSIC_CLIENT_SECRET", "")

    if os.path.exists(browser_path):
        return YTMusic(browser_path)
    if os.path.exists(oauth_path) and client_id and client_secret:
        return YTMusic(
            oauth_path,
            oauth_credentials=OAuthCredentials(
                client_id=client_id,
                client_secret=client_secret,
            ),
        )
    return YTMusic()


def search_ytmusic(query: str, limit: int = 5) -> List[Dict[str, Any]]:
    ytmusic = get_ytmusic_client()
    raw = ytmusic.search(query, filter="songs", limit=limit)
    tracks: List[Dict[str, Any]] = []
    for item in raw or []:
        artists = item.get("artists") or []
        artist_name = ", ".join(a.get("name", "") for a in artists if a.get("name")) or "Unknown Artist"
        album_obj = item.get("album") or {}
        tracks.append({
            "provider": "ytmusic",
            "externalId": item.get("videoId", ""),
            "title": item.get("title", "Untitled"),
            "artistName": artist_name,
            "albumTitle": album_obj.get("name", "YouTube Music"),
            "durationSec": int(item.get("duration_seconds") or 180),
            "isrc": None,
        })
    return tracks


def fetch_ytmusic_playlist(playlist_id: str, limit: int = 25) -> Dict[str, Any]:
    ytmusic = get_ytmusic_client()
    pl = ytmusic.get_playlist(playlist_id, limit=limit)
    items = []
    for item in pl.get("tracks") or []:
        artists = item.get("artists") or []
        artist_name = ", ".join(a.get("name", "") for a in artists if a.get("name")) or "Unknown Artist"
        items.append({
            "title": item.get("title", "Untitled"),
            "artistName": artist_name,
            "durationSec": int(item.get("duration_seconds") or 180),
            "externalId": item.get("videoId", ""),
        })
    return {
        "title": pl.get("title", f"YT Music {playlist_id}"),
        "tracks": items,
    }


async def run_command(args: argparse.Namespace) -> Dict[str, Any]:
    if args.command == "capabilities":
        return check_capabilities()

    if args.command == "search":
        caps = check_capabilities()
        tracks: List[Dict[str, Any]] = []
        errors: Dict[str, str] = {}

        if args.source in ("all", "spotify"):
            if caps["spotapi"]:
                try:
                    tracks.extend(await search_spotify(args.query, args.limit))
                except Exception as exc:
                    errors["spotify"] = str(exc)
            else:
                errors["spotify"] = caps["notes"]["spotapi"]

        if args.source in ("all", "ytmusic"):
            if caps["ytmusicapi"]:
                try:
                    tracks.extend(search_ytmusic(args.query, args.limit))
                except Exception as exc:
                    errors["ytmusic"] = str(exc)
            else:
                errors["ytmusic"] = caps["notes"]["ytmusicapi"]

        return {"tracks": tracks, "errors": errors, "capabilities": caps}

    if args.command == "playlist":
        caps = check_capabilities()
        if args.source == "ytmusic" and caps["ytmusicapi"]:
            return fetch_ytmusic_playlist(args.playlist_id, args.limit)
        return {"error": "Provider unavailable in current Python environment", "capabilities": caps}

    return {"error": f"Unknown command: {args.command}"}


def main() -> None:
    parser = argparse.ArgumentParser(description="GORS Python Music API Bridge")
    sub = parser.add_subparsers(dest="command", required=True)

    sub.add_parser("capabilities")

    p_search = sub.add_parser("search")
    p_search.add_argument("--query", required=True)
    p_search.add_argument("--source", default="all", choices=["all", "spotify", "ytmusic"])
    p_search.add_argument("--limit", type=int, default=5)

    p_pl = sub.add_parser("playlist")
    p_pl.add_argument("--source", required=True, choices=["spotify", "ytmusic"])
    p_pl.add_argument("--playlist-id", required=True)
    p_pl.add_argument("--limit", type=int, default=25)

    args = parser.parse_args()
    result = asyncio.run(run_command(args))
    print(json.dumps(result))


if __name__ == "__main__":
    main()
