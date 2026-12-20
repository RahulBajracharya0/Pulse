# Pulse — Audio Visualizer

Pulse is a polished local-first audio visualizer with live frequency bars, a queue, keyboard/media controls, official YouTube playback, and a Spotify library/player panel.

## Run locally

```bash
npm start
```

The server picks the first free port starting at `4173` (or `PORT` when set) and prints the final URL.

For local configuration, copy `.env.example` to `.env` and fill in your values. The server loads `.env` automatically; `.env` is git-ignored.

## Features

- Local audio playback for MP3, WAV, FLAC, M4A, AAC, OGG, and WebM
- Live Web Audio API frequency visualization
- Drag-and-drop audio import
- Track queue with shuffle and repeat
- Play, pause, seek, previous, next, mute, volume, and fullscreen controls
- Keyboard shortcuts and OS media-key support
- Switchable Pulse and Hybrid themes (black/red industrial styling)
- Persistent volume, mute, shuffle, repeat, and theme settings
- Direct audio URL fallback
- Installable PWA shell with an offline app shell
- Official YouTube IFrame API playback
- Spotify connect/disconnect, profile, library, search, recently played, and player controls
- Modular visualizer sources; Spotify audio is never analyzed or synchronized with visuals

## YouTube playback

Pulse only uses YouTube's official IFrame API and official oEmbed API. Some videos cannot be embedded because the owner disabled embedding or the video is unavailable in the current region. Pulse detects those errors and shows a fallback card with:

- **Open on YouTube** — watch the video on youtube.com
- **Use direct audio URL** — play an audio file URL you have permission to use
- **Try another video** — choose a different YouTube video

Pulse does not bypass YouTube restrictions and does not use unofficial download methods.

## Spotify setup

Pulse uses Spotify’s official Authorization Code with PKCE flow. No Spotify client secret is needed or stored in the browser. Tokens remain server-side behind an HTTP-only cookie.

1. Open the [Spotify Developer Dashboard](https://developer.spotify.com/dashboard) and create an app.
2. In **Settings**, add a redirect URI. It must match the server’s redirect URI exactly:
   - Local default: `http://127.0.0.1:4173/api/spotify/callback`
   - If `PORT=4174`, use `http://127.0.0.1:4174/api/spotify/callback`
   - If you set `SPOTIFY_REDIRECT_URI`, that exact value must also be registered in Spotify’s dashboard.
3. Copy the app’s **Client ID**.
4. Start Pulse with environment variables:

```bash
$env:SPOTIFY_CLIENT_ID="your-client-id"
$env:SPOTIFY_REDIRECT_URI="http://127.0.0.1:4173/api/spotify/callback"
npm start
```

On macOS/Linux:

```bash
SPOTIFY_CLIENT_ID=your-client-id \
SPOTIFY_REDIRECT_URI=http://127.0.0.1:4173/api/spotify/callback \
npm start
```

### Environment variables

| Variable | Required | Description |
| --- | --- | --- |
| `SPOTIFY_CLIENT_ID` | Yes | Client ID from the Spotify Developer Dashboard. Without it, Spotify shows a setup notice. |
| `SPOTIFY_REDIRECT_URI` | Recommended | Must exactly match a registered redirect URI. Defaults to `http://127.0.0.1:<PORT>/api/spotify/callback`. |
| `PORT` | Optional | Fixes the server port so the redirect URI stays stable. Defaults to `4173`. |
| `SPOTIFY_COOKIE_SECURE` | Optional | Set to `true` when serving over HTTPS so the session cookie is marked `Secure`. Leave unset for local HTTP. |

Spotify playback through the Web Playback SDK requires an eligible **Spotify Premium** account. Free accounts can still connect, browse playlists/albums/tracks, search, and view recently played items; playback controls show a clear Premium notice.

Pulse never extracts Spotify audio, routes it into the Web Audio analyser, or records/synchronizes it with visuals. Spotify playback stays in Spotify’s official player, while the visualizer remains powered by local files, direct audio URLs, and ambient visual sources for other permitted modes.

## Keyboard shortcuts

| Key | Action |
| --- | --- |
| `Space` / `K` | Play or pause |
| `←` / `→` | Seek backward or forward 5 seconds |
| `↑` / `↓` | Volume down or up |
| `N` | Next track |
| `P` | Previous track |
| `M` | Mute or unmute |
| `Q` | Toggle queue |
| `T` | Toggle Pulse / Hybrid theme |
| `F` | Toggle fullscreen |
| `Esc` | Close the queue |

## Scripts

```bash
npm run check
```

Runs syntax checks for `server.js`, `app.js`, and `spotify.js`.
