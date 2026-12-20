const canvas = document.getElementById("visualizer");
const ctx = canvas.getContext("2d");
const fileInput = document.getElementById("fileInput");
const uploadButton = document.getElementById("uploadButton");
const playButton = document.getElementById("playButton");
const progress = document.getElementById("progress");
const currentTimeEl = document.getElementById("currentTime");
const durationEl = document.getElementById("duration");
const idleState = document.getElementById("idleState");
const trackTitle = document.getElementById("trackTitle");
const trackArtist = document.getElementById("trackArtist");
const youtubeDialog = document.getElementById("youtubeDialog");
const youtubeUrl = document.getElementById("youtubeUrl");
const youtubePlayerEl = document.getElementById("youtubePlayer");

let audioContext;
let analyser;
let source;
let audio = new Audio();
let frequencyData = new Uint8Array(128);
let tracks = [];
let trackIndex = -1;
let activeSource = "local";
let youtubePlayer;
let isDraggingProgress = false;

audio.preload = "metadata";

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setupAudioAnalysis() {
  if (!audioContext) {
    audioContext = new (window.AudioContext || window.webkitAudioContext)();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    source = audioContext.createMediaElementSource(audio);
    source.connect(analyser);
    analyser.connect(audioContext.destination);
  }
  if (audioContext.state === "suspended") audioContext.resume();
  frequencyData = new Uint8Array(analyser.frequencyBinCount);
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds)) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

function setProgress(value) {
  progress.value = value;
  progress.style.setProperty("--progress", `${value}%`);
}

function cleanTrackName(name) {
  return name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim();
}

function loadTrack(index, autoplay = true) {
  if (!tracks.length) return;
  trackIndex = (index + tracks.length) % tracks.length;
  const track = tracks[trackIndex];
  setupAudioAnalysis();
  audio.src = track.url;
  trackTitle.textContent = cleanTrackName(track.file.name);
  trackArtist.textContent = "Local audio";
  idleState.classList.add("hidden");
  youtubePlayerEl.hidden = true;
  canvas.hidden = false;
  if (autoplay) playAudio();
}

async function playAudio() {
  setupAudioAnalysis();
  try {
    await audio.play();
  } catch (error) {
    console.warn("Playback could not start:", error);
  }
}

function stopLocal() {
  audio.pause();
  playButton.classList.remove("playing");
}

uploadButton.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  const selected = Array.from(fileInput.files).filter(file => file.type.startsWith("audio/"));
  if (!selected.length) return;
  tracks.forEach(track => URL.revokeObjectURL(track.url));
  tracks = selected.map(file => ({ file, url: URL.createObjectURL(file) }));
  activeSource = "local";
  document.querySelectorAll(".mode-tab").forEach(tab => tab.classList.toggle("active", tab.dataset.mode === "local"));
  loadTrack(0);
});

playButton.addEventListener("click", () => {
  if (activeSource === "youtube" && youtubePlayer) {
    if (window.YT && youtubePlayer.getPlayerState() === YT.PlayerState.PLAYING) youtubePlayer.pauseVideo();
    else youtubePlayer.playVideo();
  } else if (tracks.length) {
    if (audio.paused) playAudio();
    else stopLocal();
  }
});

audio.addEventListener("play", () => playButton.classList.add("playing"));
audio.addEventListener("pause", () => playButton.classList.remove("playing"));
audio.addEventListener("ended", () => {
  if (document.getElementById("repeatButton").classList.contains("active-control")) {
    audio.currentTime = 0;
    playAudio();
  } else {
    loadTrack(trackIndex + 1);
  }
});
audio.addEventListener("loadedmetadata", () => durationEl.textContent = formatTime(audio.duration));
audio.addEventListener("timeupdate", () => {
  if (isDraggingProgress) return;
  currentTimeEl.textContent = formatTime(audio.currentTime);
  setProgress(audio.duration ? (audio.currentTime / audio.duration) * 100 : 0);
});

progress.addEventListener("pointerdown", () => isDraggingProgress = true);
progress.addEventListener("input", () => {
  if (activeSource === "local" && audio.duration) {
    const time = (progress.value / 100) * audio.duration;
    currentTimeEl.textContent = formatTime(time);
  }
  progress.style.setProperty("--progress", `${progress.value}%`);
});
progress.addEventListener("change", () => {
  if (activeSource === "local" && audio.duration) audio.currentTime = (progress.value / 100) * audio.duration;
  else if (activeSource === "youtube" && youtubePlayer?.getDuration) {
    youtubePlayer.seekTo((progress.value / 100) * youtubePlayer.getDuration(), true);
  }
  isDraggingProgress = false;
});

document.getElementById("previousButton").addEventListener("click", () => {
  if (activeSource === "local" && tracks.length) loadTrack(trackIndex - 1);
});
document.getElementById("nextButton").addEventListener("click", () => {
  if (activeSource === "local" && tracks.length) loadTrack(trackIndex + 1);
});
document.getElementById("shuffleButton").addEventListener("click", event => event.currentTarget.classList.toggle("active-control"));
document.getElementById("repeatButton").addEventListener("click", event => event.currentTarget.classList.toggle("active-control"));
document.getElementById("muteButton").addEventListener("click", event => {
  if (activeSource === "youtube" && youtubePlayer) {
    if (youtubePlayer.isMuted()) youtubePlayer.unMute();
    else youtubePlayer.mute();
  } else {
    audio.muted = !audio.muted;
  }
  event.currentTarget.classList.toggle("active-control", activeSource === "local" ? audio.muted : youtubePlayer?.isMuted());
});

document.getElementById("fullscreenButton").addEventListener("click", () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
});
document.getElementById("brandButton").addEventListener("click", () => {
  stopLocal();
  youtubePlayer?.stopVideo();
  idleState.classList.remove("hidden");
  trackTitle.textContent = "No track selected";
  trackArtist.textContent = "Add a song to begin";
  setProgress(0);
});

document.querySelectorAll(".mode-tab").forEach(tab => {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".mode-tab").forEach(item => item.classList.toggle("active", item === tab));
    if (tab.dataset.mode === "youtube") {
      youtubeDialog.showModal();
      stopLocal();
      activeSource = "youtube";
    } else {
      activeSource = "local";
      if (tracks.length) {
        youtubePlayerEl.hidden = true;
        canvas.hidden = false;
      }
    }
  });
});

document.getElementById("youtubeForm").addEventListener("submit", event => {
  event.preventDefault();
  const input = youtubeUrl.value.trim();
  if (!input) return;
  const videoId = extractYouTubeId(input);
  if (!videoId) {
    youtubeUrl.setCustomValidity("Enter a valid YouTube URL or 11-character video ID.");
    youtubeUrl.reportValidity();
    return;
  }
  youtubeUrl.setCustomValidity("");
  stopLocal();
  activeSource = "youtube";
  idleState.classList.add("hidden");
  canvas.hidden = false;
  youtubePlayerEl.hidden = false;
  trackTitle.textContent = "YouTube video";
  trackArtist.textContent = "YouTube";
  loadYouTubeVideo(videoId);
  youtubeDialog.close();
});

youtubeUrl.addEventListener("input", () => youtubeUrl.setCustomValidity(""));

function extractYouTubeId(input) {
  if (/^[a-zA-Z0-9_-]{11}$/.test(input)) return input;
  try {
    const url = new URL(input);
    if (url.hostname.includes("youtu.be")) return url.pathname.slice(1).split("/")[0];
    if (url.hostname.includes("youtube.com")) return url.searchParams.get("v");
  } catch (_) {}
  return null;
}

window.onYouTubeIframeAPIReady = () => {
  // The player is created only after a video is requested.
};

function loadYouTubeVideo(videoId) {
  if (youtubePlayer) {
    youtubePlayer.loadVideoById(videoId);
  } else {
    youtubePlayer = new YT.Player("youtubePlayer", {
      videoId,
      playerVars: { autoplay: 1, controls: 1, modestbranding: 1, rel: 0 },
      events: {
        onReady: event => event.target.playVideo(),
        onStateChange: event => {
          playButton.classList.toggle("playing", window.YT && event.data === YT.PlayerState.PLAYING);
        }
      }
    });
  }
}

setInterval(() => {
  if (activeSource === "youtube" && youtubePlayer?.getDuration) {
    const duration = youtubePlayer.getDuration();
    const time = youtubePlayer.getCurrentTime();
    if (duration) {
      durationEl.textContent = formatTime(duration);
      currentTimeEl.textContent = formatTime(time);
      if (!isDraggingProgress) setProgress((time / duration) * 100);
    }
  }
}, 250);

function drawVisualizer(timestamp = 0) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  ctx.clearRect(0, 0, width, height);

  let levels;
  if (activeSource === "local" && analyser && !audio.paused) {
    analyser.getByteFrequencyData(frequencyData);
    levels = frequencyData;
  } else {
    levels = null;
  }

  const centerY = height * 0.52;
  const barCount = Math.max(42, Math.min(100, Math.floor(width / 12)));
  const gap = 5;
  const barWidth = Math.max(2, (width * 0.7) / barCount - gap);
  const startX = (width - barCount * (barWidth + gap) + gap) / 2;

  ctx.save();
  ctx.shadowColor = "rgba(156, 255, 87, 0.7)";
  ctx.shadowBlur = 8;
  ctx.fillStyle = "#9cff57";

  for (let i = 0; i < barCount; i++) {
    let level;
    if (levels) {
      const index = Math.floor(i * levels.length / barCount);
      level = levels[index] / 255;
    } else if (activeSource === "youtube" && window.YT && youtubePlayer?.getPlayerState?.() === YT.PlayerState.PLAYING) {
      level = 0.12 + (Math.sin(timestamp * 0.004 + i * 0.55) * 0.5 + 0.5) * 0.18;
    } else {
      level = 0.025;
    }
    const barHeight = 8 + level * Math.min(height * 0.25, 180);
    const x = startX + i * (barWidth + gap);
    ctx.globalAlpha = 0.25 + level * 0.75;
    ctx.fillRect(x, centerY - barHeight / 2, barWidth, barHeight);
  }
  ctx.restore();

  requestAnimationFrame(drawVisualizer);
}

window.addEventListener("resize", resizeCanvas);
window.addEventListener("beforeunload", () => tracks.forEach(track => URL.revokeObjectURL(track.url)));

["dragenter", "dragover"].forEach(name => document.body.addEventListener(name, event => {
  event.preventDefault();
  document.body.classList.add("dragging");
}));
["dragleave", "drop"].forEach(name => document.body.addEventListener(name, event => {
  event.preventDefault();
  document.body.classList.remove("dragging");
}));
document.body.addEventListener("drop", event => {
  const files = Array.from(event.dataTransfer.files).filter(file => file.type.startsWith("audio/"));
  if (!files.length) return;
  tracks.forEach(track => URL.revokeObjectURL(track.url));
  tracks = files.map(file => ({ file, url: URL.createObjectURL(file) }));
  activeSource = "local";
  document.querySelectorAll(".mode-tab").forEach(tab => tab.classList.toggle("active", tab.dataset.mode === "local"));
  loadTrack(0);
});

resizeCanvas();
drawVisualizer();
