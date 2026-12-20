const http = require("http");
const fs = require("fs");
const path = require("path");

const host = "127.0.0.1";
const preferredPort = 4173;
const maximumPort = preferredPort + 20;
const root = __dirname;

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
};

function createServer() {
  return http.createServer((request, response) => {
    const requestPath = decodeURIComponent((request.url || "/").split("?")[0]);
    const relativePath = requestPath === "/" ? "index.html" : requestPath.replace(/^\/+/, "");
    const filePath = path.resolve(root, relativePath);

    if (filePath !== root && !filePath.startsWith(`${root}${path.sep}`)) {
      response.writeHead(403);
      response.end("Forbidden");
      return;
    }

    fs.readFile(filePath, (error, content) => {
      if (error) {
        response.writeHead(error.code === "ENOENT" ? 404 : 500);
        response.end(error.code === "ENOENT" ? "Not found" : "Server error");
        return;
      }

      response.writeHead(200, {
        "Content-Type": mimeTypes[path.extname(filePath).toLowerCase()] || "application/octet-stream",
      });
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
