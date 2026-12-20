const http = require("http");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

const envPath = path.join(__dirname, ".env");
if (fs.existsSync(envPath)) {
  for (const line of fs.readFileSync(envPath, "utf8").split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!match || Object.prototype.hasOwnProperty.call(process.env, match[1])) continue;
    const value = match[2].replace(/^(['"])(.*)\1$/, "$2");
    process.env[match[1]] = value;
  }
}

const host = "127.0.0.1";
const configuredPort = Number.parseInt(process.env.PORT, 10);
const preferredPort = Number.isInteger(configuredPort) && configuredPort > 0 && configuredPort < 65536 ? configuredPort : 4173;
const maximumPort = preferredPort + 20;
const root = __dirname;
const youtubeIdPattern = /^[A-Za-z0-9_-]{11}$/;

const spotifyClientId = process.env.SPOTIFY_CLIENT_ID || "";
const spotifyRedirectUri = process.env.SPOTIFY_REDIRECT_URI || `http://${host}:${preferredPort}/api/spotify/callback`;
const spotifyScopes = [
  "user-read-private",
  "user-read-email",
  "user-read-playback-state",
  "user-modify-playback-state",
  "user-read-currently-playing",
  "playlist-read-private",
  "playlist-read-collaborative",
  "user-library-read",
  "user-read-recently-played",
].join(" ");

const spotifySessions = new Map();
const pendingSpotifyAuth = new Map();
const spotifySessionMaxAge = 30 * 24 * 60 * 60;
const spotifyStateMaxAge = 10 * 60;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".ico": "image/x-icon",
  ".webmanifest": "application/manifest+json",
  ".mp3": "audio/mpeg",
  ".wav": "audio/wav",
  ".flac": "audio/flac",
  ".m4a": "audio/mp4",
  ".aac": "audio/aac",
  ".ogg": "audio/ogg",
  ".webm": "audio/webm",
  ".mp4": "video/mp4",
  ".m4v": "video/mp4",
};

function sendJson(response, statusCode, payload, headers = {}) {
  const body = JSON.stringify(payload);
  response.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...headers,
  });
  response.end(body);
}

function parseCookies(header = "") {
  return header.split(";").reduce((cookies, part) => {
    const index = part.indexOf("=");
    if (index > -1) {
      const name = part.slice(0, index).trim();
      const value = part.slice(index + 1).trim();
      if (name) cookies[name] = decodeURIComponent(value);
    }
    return cookies;
  }, {});
}

function cookieString(name, value, maxAge) {
  const secure = process.env.SPOTIFY_COOKIE_SECURE === "true" ? "; Secure" : "";
  const clearing = maxAge <= 0 ? "; Expires=Thu, 01 Jan 1970 00:00:00 GMT" : "";
  const age = maxAge > 0 ? `; Max-Age=${maxAge}` : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax${secure}${age}${clearing}`;
}

function randomToken() {
  return crypto.randomBytes(32).toString("base64url");
}

function redirectTo(response, location, headers = {}) {
  response.writeHead(302, { Location: location, "Cache-Control": "no-store", ...headers });
  response.end();
}

function spotifyConfigured() {
  return Boolean(spotifyClientId);
}

function getSpotifySession(request) {
  const cookies = parseCookies(request.headers.cookie);
  const id = cookies.pulse_spotify_session;
  if (!id) return null;
  const session = spotifySessions.get(id);
  if (!session) return null;
  return { id, session };
}

function clearSpotifySession(response, sessionId = null) {
  if (sessionId) spotifySessions.delete(sessionId);
  const body = JSON.stringify({ ok: true });
  response.writeHead(200, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Set-Cookie": cookieString("pulse_spotify_session", "", 0),
  });
  response.end(body);
}

async function refreshSpotifyToken(session) {
  const body = new URLSearchParams({
    grant_type: "refresh_token",
    refresh_token: session.refreshToken,
    client_id: spotifyClientId,
  });
  const response = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: body.toString(),
  });
  if (!response.ok) throw new Error(`Spotify token refresh failed (${response.status})`);
  const data = await response.json();
  session.accessToken = data.access_token;
  session.expiresAt = Date.now() + (Math.max(60, Number(data.expires_in) || 3600) - 60) * 1000;
  if (data.refresh_token) session.refreshToken = data.refresh_token;
  return session.accessToken;
}

async function ensureSpotifyToken(session) {
  if (Date.now() < session.expiresAt) return session.accessToken;
  return refreshSpotifyToken(session);
}

function spotifyTarget(path) {
  if (typeof path !== "string" || !path.startsWith("/")) {
    const error = new Error("A Spotify API path starting with /v1/ is required.");
    error.status = 400;
    throw error;
  }
  const target = new URL(path, "https://api.spotify.com");
  if (target.origin !== "https://api.spotify.com" || !target.pathname.startsWith("/v1/")) {
    const error = new Error("Only official Spotify Web API endpoints are allowed.");
    error.status = 400;
    throw error;
  }
  return target;
}

async function spotifyFetch(session, path, options = {}) {
  const target = spotifyTarget(path);
  const method = options.method || "GET";
  const bodyText = options.body ? JSON.stringify(options.body) : undefined;

  const send = token => fetch(target, {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(bodyText ? { "Content-Type": "application/json" } : {}),
    },
    body: bodyText,
  });

  const token = await ensureSpotifyToken(session);
  let response = await send(token);
  if (response.status === 401) {
    await refreshSpotifyToken(session);
    response = await send(session.accessToken);
  }
  return response;
}

async function readJsonResponse(response) {
  const text = await response.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch (_) {
    return { error: text || "Spotify returned an invalid response." };
  }
}

async function handleSpotifyRoute(request, response, requestPath, requestUrl) {
  if (requestPath === "/api/spotify/config") {
    sendJson(response, 200, { configured: spotifyConfigured() });
    return;
  }

  if (requestPath === "/api/spotify/login") {
    if (!spotifyConfigured()) {
      redirectTo(response, "/?spotify=unconfigured");
      return;
    }
    const state = randomToken();
    const verifier = randomToken();
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    pendingSpotifyAuth.set(state, { verifier, expiresAt: Date.now() + spotifyStateMaxAge * 1000 });

    const authorize = new URL("https://accounts.spotify.com/authorize");
    authorize.searchParams.set("client_id", spotifyClientId);
    authorize.searchParams.set("response_type", "code");
    authorize.searchParams.set("redirect_uri", spotifyRedirectUri);
    authorize.searchParams.set("state", state);
    authorize.searchParams.set("scope", spotifyScopes);
    authorize.searchParams.set("code_challenge_method", "S256");
    authorize.searchParams.set("code_challenge", challenge);

    redirectTo(response, authorize.toString(), {
      "Set-Cookie": cookieString("pulse_spotify_state", state, spotifyStateMaxAge),
    });
    return;
  }

  if (requestPath === "/api/spotify/callback") {
    const cookies = parseCookies(request.headers.cookie);
    const state = requestUrl.searchParams.get("state") || "";
    const code = requestUrl.searchParams.get("code") || "";
    const pending = pendingSpotifyAuth.get(state);
    pendingSpotifyAuth.delete(state);

    if (!code || !state || cookies.pulse_spotify_state !== state || !pending || pending.expiresAt < Date.now()) {
      redirectTo(response, "/?spotify=error", { "Set-Cookie": cookieString("pulse_spotify_state", "", 0) });
      return;
    }

    try {
      const body = new URLSearchParams({
        grant_type: "authorization_code",
        code,
        redirect_uri: spotifyRedirectUri,
        client_id: spotifyClientId,
        code_verifier: pending.verifier,
      });
      const tokenResponse = await fetch("https://accounts.spotify.com/api/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
      });
      if (!tokenResponse.ok) throw new Error(`Token exchange failed (${tokenResponse.status})`);
      const tokens = await tokenResponse.json();
      const sessionId = randomToken();
      spotifySessions.set(sessionId, {
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token || "",
        expiresAt: Date.now() + (Math.max(60, Number(tokens.expires_in) || 3600) - 60) * 1000,
      });
      redirectTo(response, "/?spotify=connected", {
        "Set-Cookie": [
          cookieString("pulse_spotify_session", sessionId, spotifySessionMaxAge),
          cookieString("pulse_spotify_state", "", 0),
        ],
      });
    } catch (error) {
      console.warn(`Spotify callback failed: ${error.message}`);
      redirectTo(response, "/?spotify=error", { "Set-Cookie": cookieString("pulse_spotify_state", "", 0) });
    }
    return;
  }

  if (requestPath === "/api/spotify/status") {
    const found = getSpotifySession(request);
    if (!found) {
      sendJson(response, 200, { connected: false });
      return;
    }
    try {
      const token = await ensureSpotifyToken(found.session);
      const profileResponse = await fetch("https://api.spotify.com/v1/me", {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (profileResponse.status === 401) {
        spotifySessions.delete(found.id);
        sendJson(response, 200, { connected: false, reason: "Spotify session expired." });
        return;
      }
      const profile = await readJsonResponse(profileResponse);
      if (!profileResponse.ok) throw new Error(profile.error?.message || `Spotify profile request failed (${profileResponse.status})`);
      sendJson(response, 200, {
        connected: true,
        premium: profile.product === "premium",
        user: {
          id: profile.id,
          displayName: profile.display_name || "Spotify user",
          email: profile.email || null,
          image: profile.images?.[0]?.url || null,
          product: profile.product || null,
        },
      });
    } catch (error) {
      sendJson(response, 502, { connected: true, error: error.message });
    }
    return;
  }

  if (requestPath === "/api/spotify/token") {
    const found = getSpotifySession(request);
    if (!found) {
      sendJson(response, 401, { error: "Connect Spotify first." });
      return;
    }
    try {
      const token = await ensureSpotifyToken(found.session);
      sendJson(response, 200, {
        access_token: token,
        expires_in: Math.max(0, Math.floor((found.session.expiresAt - Date.now()) / 1000)),
      });
    } catch (error) {
      spotifySessions.delete(found.id);
      sendJson(response, 401, { error: "Spotify session expired. Connect again." });
    }
    return;
  }

  if (requestPath === "/api/spotify/logout") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Use POST to disconnect Spotify." });
      return;
    }
    const found = getSpotifySession(request);
    clearSpotifySession(response, found?.id);
    return;
  }

  if (requestPath === "/api/spotify/request") {
    if (request.method !== "POST") {
      sendJson(response, 405, { error: "Use POST for Spotify API requests." });
      return;
    }
    let raw = "";
    request.on("data", chunk => {
      raw += chunk;
      if (raw.length > 1024 * 1024) request.destroy();
    });
    request.on("end", async () => {
      let payload;
      try {
        payload = raw ? JSON.parse(raw) : {};
      } catch (_) {
        sendJson(response, 400, { error: "Invalid JSON body." });
        return;
      }
      const method = String(payload.method || "GET").toUpperCase();
      if (!["GET", "POST", "PUT", "DELETE"].includes(method)) {
        sendJson(response, 400, { error: "Unsupported Spotify request method." });
        return;
      }
      const found = getSpotifySession(request);
      if (!found) {
        sendJson(response, 401, { error: "Connect Spotify first." });
        return;
      }
      try {
        const upstream = await spotifyFetch(found.session, payload.path, { method, body: payload.body });
        const data = await readJsonResponse(upstream);
        if (upstream.status === 401) spotifySessions.delete(found.id);
        sendJson(response, upstream.status, data);
      } catch (error) {
        sendJson(response, error.status || 502, { error: error.message });
      }
    });
    return;
  }

  sendJson(response, 404, { error: "Unknown Spotify endpoint." });
}

function createServer() {
  return http.createServer((request, response) => {
    const requestPath = decodeURIComponent((request.url || "/").split("?")[0]);
    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || host}`);

    if (requestPath.startsWith("/api/spotify/")) {
      handleSpotifyRoute(request, response, requestPath, requestUrl).catch(error => {
        console.warn(`Spotify route failed: ${error.message}`);
        sendJson(response, 500, { error: "Spotify request failed." });
      });
      return;
    }

    if (requestPath === "/api/youtube-meta") {
      const videoId = requestUrl.searchParams.get("id") || "";
      if (!youtubeIdPattern.test(videoId)) {
        sendJson(response, 400, { error: "A valid 11-character YouTube video ID is required." });
        return;
      }

      fetch(`https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v=${videoId}&format=json`, {
        headers: { "User-Agent": "Pulse-Audio-Visualizer/1.2" },
      })
        .then(async upstream => {
          if (!upstream.ok) throw new Error(`YouTube oEmbed returned ${upstream.status}`);
          const data = await upstream.json();
          sendJson(response, 200, {
            id: videoId,
            title: typeof data.title === "string" ? data.title : "YouTube video",
            author: typeof data.author_name === "string" ? data.author_name : "Unknown creator",
            thumbnail: typeof data.thumbnail_url === "string" ? data.thumbnail_url : null,
          });
        })
        .catch(error => {
          console.warn(`YouTube metadata lookup failed for ${videoId}: ${error.message}`);
          sendJson(response, 502, { error: "YouTube video metadata is unavailable right now." });
        });
      return;
    }

    const relativePath = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
    const filePath = path.resolve(root, relativePath);

    if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    fs.readFile(filePath, (error, content) => {
      if (error) {
        response.writeHead(error.code === "ENOENT" ? 404 : 500, { "Content-Type": "text/plain; charset=utf-8" });
        response.end(error.code === "ENOENT" ? "Not found" : "Server error");
        return;
      }

      const contentType = mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream";
      response.writeHead(200, {
        "Content-Type": contentType,
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      if (request.method === "HEAD") {
        response.end();
        return;
      }
      response.end(content);
    });
  });
}

function startServer(port) {
  const server = createServer();
  server.once("error", error => {
    if (error.code === "EADDRINUSE" && port < maximumPort) {
      console.log(`Port ${port} is busy. Trying ${port + 1}...`);
      startServer(port + 1);
    } else {
      console.error(`Unable to start the server: ${error.message}`);
      process.exitCode = 1;
    }
  });

  server.listen(port, host, () => {
    server.removeAllListeners("error");
    console.log(`Pulse is running at http://${host}:${port}`);
  });
}

startServer(preferredPort);
