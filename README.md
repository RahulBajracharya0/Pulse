# Pulse — Audio Visualizer

Pulse is a polished local-first audio visualizer with live frequency bars, a queue, keyboard/media controls, official YouTube playback.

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

## YouTube playback

Pulse only uses YouTube's official IFrame API and official oEmbed API. Some videos cannot be embedded because the owner disabled embedding or the video is unavailable in the current region. Pulse detects those errors and shows a fallback card with:

- **Open on YouTube** — watch the video on youtube.com
- **Use direct audio URL** — play an audio file URL you have permission to use
- **Try another video** — choose a different YouTube video

Pulse does not bypass YouTube restrictions and does not use unofficial download methods.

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

Runs syntax checks for `server.js` and `app.js`.