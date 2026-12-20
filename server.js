const http = require("http");
const fs = require("fs");
const path = require("path");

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

function createServer() {
  return http.createServer((request, response) => {
    const requestPath = decodeURIComponent((request.url || "/").split("?")[0]);
    const requestUrl = new URL(request.url || "/", `http://${request.headers.host || host}`);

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