const canvas = document.getElementById("visualizer");
const ctx = canvas.getContext("2d");
const fileInput = document.getElementById("fileInput");
const uploadButton = document.getElementById("uploadButton");
const playButton = document.getElementById("playButton");
const progress = document.getElementById("progress");
const volumeSlider = document.getElementById("volume");
const muteButton = document.getElementById("muteButton");
const currentTimeEl = document.getElementById("currentTime");
const durationEl = document.getElementById("duration");
const idleState = document.getElementById("idleState");
const idleMessage = document.getElementById("idleMessage");
const idleSubtext = document.getElementById("idleSubtext");
const statusBanner = document.getElementById("statusBanner");
const trackTitle = document.getElementById("trackTitle");
const trackArtist = document.getElementById("trackArtist");
const cover = document.getElementById("cover");
const trackCopy = document.querySelector(".track-copy");
const youtubeDialog = document.getElementById("youtubeDialog");
const youtubeForm = document.getElementById("youtubeForm");
const youtubeUrl = document.getElementById("youtubeUrl");
const audioUrl = document.getElementById("audioUrl");
const youtubePlayerEl = document.getElementById("youtubePlayer");
const youtubeFallback = document.getElementById("youtubeFallback");
const fallbackThumbnail = document.getElementById("fallbackThumbnail");
const fallbackTitle = document.getElementById("fallbackTitle");
const fallbackAuthor = document.getElementById("fallbackAuthor");
const fallbackReason = document.getElementById("fallbackReason");
const shuffleButton = document.getElementById("shuffleButton");
const repeatButton = document.getElementById("repeatButton");
const modeTabs = document.querySelectorAll(".mode-tab");
const installButton = document.getElementById("installButton");
const queueButton = document.getElementById("queueButton");
const queuePanel = document.getElementById("queuePanel");
const queueList = document.getElementById("queueList");
const themeMeta = document.querySelector('meta[name="theme-color"]');

const localAudio = new Audio();
const remoteAudio = new Audio();
localAudio.preload = "metadata";
remoteAudio.preload = "metadata";
remoteAudio.crossOrigin = "anonymous";

let audioContext;
let analyser;
let localSource;
let remoteSource;
let frequencyData = new Uint8Array(128);
let activeAudio = localAudio;
let tracks = [];
let trackIndex = -1;
let activeSource = "local";
let youtubePlayer;
let youtubeApiReady = Boolean(window.YT && window.YT.Player);
let pendingYoutubeVideoId = null;
let youtubeErrorHandled = false;
let lastYoutubeErrorTime = 0;
let currentYoutubeVideoId = null;
let youtubeMeta = null;
let isDraggingProgress = false;
let statusTimer;
let trackChangeTimer;
let shuffledOrder = [];
let installPrompt = null;
let libraryQuery = "";
let favoritesOnly = false;
const favoritesKey = "pulse.favorites";
let favorites = new Set();
try { favorites = new Set(JSON.parse(localStorage.getItem(favoritesKey) || "[]")); } catch (_) {}
const favoriteId = track => `${track.file.name}|${track.file.size}`;
function toggleFavorite(track) {
  const id = favoriteId(track);
  if (favorites.has(id)) favorites.delete(id); else favorites.add(id);
  try { localStorage.setItem(favoritesKey, JSON.stringify([...favorites])); } catch (_) {}
}

const settingsKey = "pulse.settings.v1";

function loadSettings() {
  try {
    const parsed = JSON.parse(localStorage.getItem(settingsKey) || "{}");
    const savedVolume = Number(parsed.volume);
    return {
      volume: Number.isFinite(savedVolume) ? Math.max(0, Math.min(1, savedVolume)) : Number(volumeSlider.value) / 100,
      muted: Boolean(parsed.muted),
      shuffle: Boolean(parsed.shuffle),
      repeat: Boolean(parsed.repeat),
    };
  } catch (_) {
    return { volume: Number(volumeSlider.value) / 100, muted: false, shuffle: false, repeat: false };
  }
}

function saveSettings() {
  try {
    localStorage.setItem(settingsKey, JSON.stringify({
      volume: Number(volumeSlider.value) / 100,
      muted: activeSource === "youtube" ? Boolean(youtubePlayer?.isMuted?.()) : Boolean(localAudio.muted || remoteAudio.muted),
      shuffle: shuffleButton.classList.contains("active-control"),
      repeat: repeatButton.classList.contains("active-control"),
    }));
  } catch (_) {}
}

function applyTheme() {
  document.body.dataset.theme = "hybrid";
  themeMeta?.setAttribute("content", "#08090b");
}

const savedSettings = loadSettings();
const initialVolume = savedSettings.volume;
volumeSlider.value = String(Math.round(initialVolume * 100));
localAudio.volume = initialVolume;
remoteAudio.volume = initialVolume;
localAudio.muted = savedSettings.muted;
remoteAudio.muted = savedSettings.muted;
if (savedSettings.shuffle) shuffleButton.classList.add("active-control");
if (savedSettings.repeat) repeatButton.classList.add("active-control");
applyTheme();

function resizeCanvas() {
  const rect = canvas.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  canvas.width = Math.max(1, Math.round(rect.width * dpr));
  canvas.height = Math.max(1, Math.round(rect.height * dpr));
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}

function setupAudioAnalysis(audioElement) {
  const AudioContextClass = window.AudioContext || window.webkitAudioContext;
  if (AudioContextClass && !audioContext) {
    audioContext = new AudioContextClass();
    analyser = audioContext.createAnalyser();
    analyser.fftSize = 256;
    analyser.smoothingTimeConstant = 0.82;
    frequencyData = new Uint8Array(analyser.frequencyBinCount);
    analyser.connect(audioContext.destination);
  }
  if (!audioContext || !analyser) return;
  if (audioElement === localAudio && !localSource) {
    localSource = audioContext.createMediaElementSource(localAudio);
    localSource.connect(analyser);
  }
  if (audioElement === remoteAudio && !remoteSource) {
    try {
      remoteSource = audioContext.createMediaElementSource(remoteAudio);
      remoteSource.connect(analyser);
    } catch (error) {
      console.warn("Remote audio visual analysis unavailable:", error);
    }
  }
  if (audioContext.state === "suspended") audioContext.resume().catch(() => {});
}

function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const minutes = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  return `${minutes}:${secs.toString().padStart(2, "0")}`;
}

function setProgress(value) {
  const safeValue = Math.max(0, Math.min(100, Number.isFinite(value) ? value : 0));
  progress.value = String(safeValue);
  progress.style.setProperty("--progress", `${safeValue}%`);
}

function showStatus(message, tone = "info", duration = 0) {
  clearTimeout(statusTimer);
  statusBanner.textContent = message;
  statusBanner.dataset.tone = tone;
  statusBanner.hidden = false;
  if (duration) statusTimer = setTimeout(() => { statusBanner.hidden = true; }, duration);
}

function hideStatus() {
  clearTimeout(statusTimer);
  statusBanner.hidden = true;
}

window.PulseStatus = { show: showStatus, hide: hideStatus };

function showIdle(message, subtext) {
  idleMessage.textContent = message;
  idleSubtext.textContent = subtext;
  idleState.classList.remove("hidden");
}

function hideIdle() {
  idleState.classList.add("hidden");
}

function setModeTab(mode) {
  modeTabs.forEach(tab => tab.classList.toggle("active", tab.dataset.mode === mode));
}

function renderQueue() {
  queueList.replaceChildren();
  if (!tracks.length) {
    const empty = document.createElement("p");
    empty.className = "queue-empty";
    empty.textContent = "Add local audio files to build a queue.";
    queueList.append(empty);
    return;
  }

  const order = shuffleButton.classList.contains("active-control")
    ? ensureShuffleOrder()
    : tracks.map((_, index) => index);

  const visible = order.filter(number => {
    const track = tracks[number];
    if (favoritesOnly && !favorites.has(favoriteId(track))) return false;
    return !libraryQuery || cleanTrackName(track.file.name).toLowerCase().includes(libraryQuery);
  });
  if (!visible.length) {
    const none = document.createElement("p");
    none.className = "queue-empty";
    none.textContent = favoritesOnly ? "No favorites yet. Tap the heart on a song." : "No songs match your search.";
    queueList.append(none);
    return;
  }

  visible.forEach(trackNumber => {
    const position = order.indexOf(trackNumber);
    const item = document.createElement("button");
    item.type = "button";
    item.className = `queue-item${trackNumber === trackIndex ? " active" : ""}`;
    const index = document.createElement("span");
    index.className = "queue-index";
    index.textContent = String(position + 1).padStart(2, "0");
    const name = document.createElement("span");
    name.className = "queue-name";
    name.textContent = cleanTrackName(tracks[trackNumber].file.name);
    const badge = document.createElement("span");
    badge.className = "queue-badge";
    badge.textContent = trackNumber === trackIndex ? "Playing" : "";
    const heart = document.createElement("span");
    heart.className = `queue-heart${favorites.has(favoriteId(tracks[trackNumber])) ? " on" : ""}`;
    heart.setAttribute("role", "button");
    heart.setAttribute("aria-label", "Favorite");
    heart.textContent = "♥";
    heart.addEventListener("click", event => {
      event.stopPropagation();
      toggleFavorite(tracks[trackNumber]);
      renderQueue();
    });
    item.append(index, name, badge, heart);
    item.addEventListener("click", () => {
      loadTrack(trackNumber);
      setQueueOpen(false);
    });
    queueList.append(item);
  });
}

function setQueueOpen(open) {
  queuePanel.hidden = !open;
  queueButton.setAttribute("aria-expanded", String(open));
  if (open) renderQueue();
}

function setCoverVisibility(visible) {
  cover.style.visibility = visible ? "visible" : "hidden";
}

function setDock(title, artist, playing = false) {
  trackTitle.textContent = title;
  trackArtist.textContent = artist;
  setPlayingState(playing);
}

window.PulseMedia = {
  setDock,
  setPlayingState,
  updateMediaSession,
};

function animateTrackChange(hue = 95) {
  cover.style.setProperty("--cover-hue", String(hue));
  [cover, trackCopy].forEach(element => {
    element.classList.remove("track-change");
    void element.offsetWidth;
    element.classList.add("track-change");
  });
  clearTimeout(trackChangeTimer);
  trackChangeTimer = setTimeout(() => {
    [cover, trackCopy].forEach(element => element.classList.remove("track-change"));
  }, 500);
}

function updateMediaSession(playing) {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = new MediaMetadata({
      title: trackTitle.textContent,
      artist: trackArtist.textContent,
      album: "Pulse",
    });
    navigator.mediaSession.playbackState = playing ? "playing" : "paused";
  } catch (error) {
    console.warn("Media Session metadata unavailable:", error);
  }
}

function setPlayingState(playing) {
  playButton.classList.toggle("playing", playing);
  document.body.classList.toggle("is-playing", playing);
  updateMediaSession(playing);
}

function seekBy(seconds) {
  if (activeSource === "youtube") {
    const current = youtubePlayer?.getCurrentTime?.() || 0;
    const duration = youtubeDuration() || current + seconds;
    youtubePlayer?.seekTo?.(Math.max(0, Math.min(duration, current + seconds)), true);
    return;
  }
  if (!activeAudio || !Number.isFinite(activeAudio.duration)) return;
  activeAudio.currentTime = Math.max(0, Math.min(activeAudio.duration, activeAudio.currentTime + seconds));
}

function changeVolumeBy(delta) {
  applyVolume(Number(volumeSlider.value) / 100 + delta);
}

function stopLocal() {
  localAudio.pause();
  remoteAudio.pause();
  setPlayingState(false);
}

function secondsFromProgress(duration) {
  return (Number(progress.value) / 100) * duration;
}

function ensureShuffleOrder() {
  if (!shuffledOrder.length || shuffledOrder.length !== tracks.length) {
    shuffledOrder = tracks.map((_, index) => index);
    for (let i = shuffledOrder.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [shuffledOrder[i], shuffledOrder[j]] = [shuffledOrder[j], shuffledOrder[i]];
    }
  }
  return shuffledOrder;
}

function cleanTrackName(name) {
  return name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim();
}

function prettifyUrlName(urlString) {
  try {
    const url = new URL(urlString);
    const name = decodeURIComponent(url.pathname.split("/").filter(Boolean).pop() || url.hostname);
    return name.replace(/\.[^/.]+$/, "").replace(/[_-]+/g, " ").trim() || "Audio stream";
  } catch (_) {
    return "Audio stream";
  }
}

function isAudioFile(file) {
  const extension = (file.name.split(".").pop() || "").toLowerCase();
  return file.type.startsWith("audio/") || ["mp3", "wav", "flac", "m4a", "aac", "ogg", "oga", "opus", "webm"].includes(extension);
}

function loadTrack(index, autoplay = true) {
  if (!tracks.length) return;
  trackIndex = (index + tracks.length) % tracks.length;
  const track = tracks[trackIndex];
  activeSource = "local";
  activeAudio = localAudio;
  setModeTab("local");
  stopLocal();
  setupAudioAnalysis(localAudio);
  localAudio.src = track.url;
  localAudio.load();
  trackTitle.textContent = cleanTrackName(track.file.name);
  trackArtist.textContent = "Local audio";
  animateTrackChange(90 + ((trackIndex * 47) % 180));
  updateMediaSession(false);
  setCoverVisibility(true);
  hideIdle();
  hideStatus();
  hideYoutubePlayer();
  setProgress(0);
  currentTimeEl.textContent = "0:00";
  durationEl.textContent = "0:00";
  renderQueue();
  if (autoplay) playActiveAudio();
}

function loadRemoteAudio(urlString) {
  let parsed;
  try {
    parsed = new URL(urlString);
  } catch (_) {
    showStatus("Enter a valid direct audio URL, such as https://example.com/song.mp3.", "error", 6000);
    return;
  }
  if (!/^https?:$/.test(parsed.protocol)) {
    showStatus("Only http and https audio URLs are supported.", "error", 6000);
    return;
  }

  activeSource = "remote";
  activeAudio = remoteAudio;
  setModeTab("youtube");
  stopLocal();
  destroyYoutubePlayer();
  hideYoutubePlayer();
  setupAudioAnalysis(remoteAudio);
  remoteAudio.src = parsed.href;
  remoteAudio.load();
  trackTitle.textContent = prettifyUrlName(parsed.href);
  trackArtist.textContent = `Direct audio · ${parsed.hostname}`;
  animateTrackChange(195);
  updateMediaSession(false);
  setCoverVisibility(true);
  hideIdle();
  setProgress(0);
  currentTimeEl.textContent = "0:00";
  durationEl.textContent = "0:00";
  showStatus("Loading direct audio URL. If it fails, check the URL and whether the site allows cross-origin playback.", "info", 6000);
  playActiveAudio();
}

async function playActiveAudio() {
  if (activeSource === "youtube") {
    playYoutube();
    return;
  }
  const audioElement = activeAudio;
  setupAudioAnalysis(audioElement);
  try {
    await audioElement.play();
    hideStatus();
  } catch (error) {
    console.warn("Playback could not start:", error);
    if (activeSource === "remote") {
      showStatus("This audio URL could not be played. It may require CORS permission or a direct media file.", "error", 8000);
    }
  }
}

function togglePlayback() {
  if (activeSource === "youtube") {
    if (youtubeIsPlaying()) pauseYoutube();
    else playYoutube();
    return;
  }
  if (!activeAudio.src) return;
  if (activeAudio.paused) playActiveAudio();
  else activeAudio.pause();
}

function pausePlayback() {
  if (activeSource === "youtube") {
    pauseYoutube();
    return;
  }
  activeAudio.pause();
}

function addFiles(fileList) {
  const selected = Array.from(fileList).filter(isAudioFile);
  if (!selected.length) return;
  const firstNew = tracks.length;
  tracks = tracks.concat(selected.map(file => ({ file, url: URL.createObjectURL(file) })));
  shuffledOrder = [];
  destroyYoutubePlayer();
  loadTrack(firstNew);
}

function nextTrack() {
  if (activeSource !== "local" || !tracks.length) return;
  const index = trackIndex + 1;
  if (shuffleButton.classList.contains("active-control")) {
    const order = ensureShuffleOrder();
    const position = order.indexOf(trackIndex);
    const next = order[(position + 1) % order.length];
    loadTrack(next);
    return;
  }
  loadTrack(index);
}

function previousTrack() {
  if (activeSource !== "local" || !tracks.length) return;
  if (activeAudio.currentTime > 3) {
    activeAudio.currentTime = 0;
    return;
  }
  if (shuffleButton.classList.contains("active-control")) {
    const order = ensureShuffleOrder();
    const position = order.indexOf(trackIndex);
    loadTrack(order[(position - 1 + order.length) % order.length]);
    return;
  }
  loadTrack(trackIndex - 1);
}

function resetPlaybackUi() {
  stopLocal();
  destroyYoutubePlayer();
  activeSource = "local";
  activeAudio = localAudio;
  trackIndex = -1;
  setModeTab("local");
  setCoverVisibility(true);
  showIdle("Drop a song here or choose a track", "Local files and direct audio URLs drive the visualizer. YouTube playback depends on embed permissions.");
  setProgress(0);
  currentTimeEl.textContent = "0:00";
  durationEl.textContent = "0:00";
  trackTitle.textContent = "No track selected";
  trackArtist.textContent = "Add a song to begin";
  setQueueOpen(false);
  renderQueue();
  hideStatus();
}

uploadButton.addEventListener("click", () => fileInput.click());

fileInput.addEventListener("change", () => {
  addFiles(fileInput.files);
  fileInput.value = "";
});

playButton.addEventListener("click", togglePlayback);

for (const element of [localAudio, remoteAudio]) {
  element.addEventListener("play", () => setPlayingState(true));
  element.addEventListener("pause", () => setPlayingState(false));
  element.addEventListener("ended", () => {
    if (element !== activeAudio) return;
    if (repeatButton.classList.contains("active-control")) {
      element.currentTime = 0;
      playActiveAudio();
    } else if (activeSource === "local") {
      nextTrack();
    } else {
      setProgress(100);
    }
  });
  element.addEventListener("loadedmetadata", () => {
    if (element === activeAudio) durationEl.textContent = formatTime(element.duration);
  });
  element.addEventListener("durationchange", () => {
    if (element === activeAudio) durationEl.textContent = formatTime(element.duration);
  });
  element.addEventListener("timeupdate", () => {
    if (element !== activeAudio || isDraggingProgress) return;
    currentTimeEl.textContent = formatTime(element.currentTime);
    setProgress(element.duration ? (element.currentTime / element.duration) * 100 : 0);
  });
}

localAudio.addEventListener("error", () => {
  if (activeAudio === localAudio && localAudio.src) showStatus("A local audio file could not be decoded by this browser. Try MP3, WAV, M4A, OGG, or WebM.", "error", 7000);
});
remoteAudio.addEventListener("error", () => {
  if (activeAudio === remoteAudio && remoteAudio.src) showStatus("This direct audio URL failed to load. Make sure it points to a media file and allows cross-origin use.", "error", 8000);
});

progress.addEventListener("pointerdown", () => { isDraggingProgress = true; });
progress.addEventListener("input", () => {
  let duration = 0;
  if (activeSource === "youtube") duration = youtubeDuration();
  else if (activeAudio && Number.isFinite(activeAudio.duration)) duration = activeAudio.duration;
  if (duration) currentTimeEl.textContent = formatTime(secondsFromProgress(duration));
  progress.style.setProperty("--progress", `${progress.value}%`);
});
progress.addEventListener("change", () => {
  if (activeSource === "youtube") {
    const duration = youtubeDuration();
    if (duration) youtubePlayer?.seekTo(secondsFromProgress(duration), true);
  } else if (activeAudio && Number.isFinite(activeAudio.duration)) {
    activeAudio.currentTime = secondsFromProgress(activeAudio.duration);
  }
  isDraggingProgress = false;
});

function applyVolume(value, muted = null) {
  const nextVolume = Math.max(0, Math.min(1, Number(value)));
  const nextMuted = muted === null ? nextVolume === 0 : muted;
  localAudio.volume = nextVolume;
  remoteAudio.volume = nextVolume;
  localAudio.muted = nextMuted;
  remoteAudio.muted = nextMuted;
  volumeSlider.value = String(Math.round(nextVolume * 100));
  volumeSlider.style.setProperty("--progress", `${nextVolume * 100}%`);
  if (youtubePlayer?.setVolume) youtubePlayer.setVolume(Math.round(nextVolume * 100));
  if (nextVolume > 0 && !nextMuted && youtubePlayer?.isMuted?.()) youtubePlayer.unMute();
  if (nextMuted && youtubePlayer?.mute) youtubePlayer.mute();
  updateMuteButton();
  saveSettings();
}

window.PulseVolumeSync = value => {
  const nextVolume = Math.max(0, Math.min(1, Number(value) || 0));
  volumeSlider.value = String(Math.round(nextVolume * 100));
  volumeSlider.style.setProperty("--progress", `${nextVolume * 100}%`);
  localAudio.volume = nextVolume;
  remoteAudio.volume = nextVolume;
  localAudio.muted = nextVolume === 0;
  remoteAudio.muted = nextVolume === 0;
  if (youtubePlayer?.setVolume) youtubePlayer.setVolume(Math.round(nextVolume * 100));
  if (nextVolume > 0 && youtubePlayer?.isMuted?.()) youtubePlayer.unMute();
  if (nextVolume === 0 && youtubePlayer?.mute) youtubePlayer.mute();
  updateMuteButton();
  saveSettings();
};

function updateMuteButton() {
  if (activeSource === "youtube") {
    muteButton.classList.toggle("active-control", Boolean(youtubePlayer?.isMuted?.()) || Number(volumeSlider.value) === 0);
  } else {
    muteButton.classList.toggle("active-control", activeAudio.muted || Number(volumeSlider.value) === 0);
  }
}

volumeSlider.addEventListener("input", event => applyVolume(Number(event.target.value) / 100));

muteButton.addEventListener("click", () => {
  if (activeSource === "youtube" && youtubePlayer?.mute) {
    if (youtubePlayer.isMuted() || Number(volumeSlider.value) === 0) {
      if (Number(volumeSlider.value) === 0) applyVolume(0.5);
      else youtubePlayer.unMute();
    } else {
      youtubePlayer.mute();
    }
  } else {
    const shouldMute = !activeAudio.muted && Number(volumeSlider.value) > 0;
    activeAudio.muted = shouldMute;
    if (!shouldMute && Number(volumeSlider.value) === 0) applyVolume(0.5);
  }
  updateMuteButton();
  saveSettings();
});

document.getElementById("previousButton").addEventListener("click", previousTrack);
document.getElementById("nextButton").addEventListener("click", nextTrack);
shuffleButton.addEventListener("click", event => {
  const active = event.currentTarget.classList.toggle("active-control");
  if (active) ensureShuffleOrder();
  renderQueue();
  saveSettings();
});
repeatButton.addEventListener("click", event => {
  event.currentTarget.classList.toggle("active-control");
  saveSettings();
});

queueButton.addEventListener("click", () => setQueueOpen(queuePanel.hidden));
document.getElementById("closeQueue").addEventListener("click", () => setQueueOpen(false));

document.addEventListener("keydown", event => {
  if (event.key === "Escape" && document.body.classList.contains("focus-mode")) {
    toggleFocus();
    return;
  }
  if (event.key === "Escape" && !queuePanel.hidden) {
    setQueueOpen(false);
    return;
  }
  if (youtubeDialog.open || event.metaKey || event.ctrlKey || event.altKey) return;

  const target = event.target;
  if (target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))) return;

  const actions = {
    " ": togglePlayback,
    k: togglePlayback,
    arrowright: () => seekBy(5),
    arrowleft: () => seekBy(-5),
    arrowup: () => changeVolumeBy(0.05),
    arrowdown: () => changeVolumeBy(-0.05),
    n: nextTrack,
    p: previousTrack,
    m: () => muteButton.click(),
    f: () => document.getElementById("fullscreenButton").click(),
    q: () => setQueueOpen(queuePanel.hidden),
    v: cycleVizStyle,
    z: toggleFocus,
  };
  const action = actions[event.key.toLowerCase()];
  if (!action) return;
  event.preventDefault();
  action();
});

if ("mediaSession" in navigator && typeof navigator.mediaSession.setActionHandler === "function") {
  const mediaActions = {
    play: () => playActiveAudio(),
    pause: pausePlayback,
    previoustrack: previousTrack,
    nexttrack: nextTrack,
    seekbackward: () => seekBy(-10),
    seekforward: () => seekBy(10),
    seekto: details => {
      const time = details.seekTime;
      if (!Number.isFinite(time)) return;
      else if (activeSource === "youtube") youtubePlayer?.seekTo?.(time, true);
      else if (Number.isFinite(activeAudio.duration)) activeAudio.currentTime = Math.max(0, Math.min(activeAudio.duration, time));
    },
    stop: resetPlaybackUi,
  };
  Object.entries(mediaActions).forEach(([action, handler]) => {
    try {
      navigator.mediaSession.setActionHandler(action, handler);
    } catch (error) {
      console.warn(`Media Session action "${action}" is unavailable:`, error);
    }
  });
}

document.getElementById("fullscreenButton").addEventListener("click", () => {
  if (!document.fullscreenElement) document.documentElement.requestFullscreen?.();
  else document.exitFullscreen?.();
});

window.addEventListener("beforeinstallprompt", event => {
  event.preventDefault();
  installPrompt = event;
  installButton.hidden = false;
});

installButton.addEventListener("click", async () => {
  if (!installPrompt) return;
  installPrompt.prompt();
  const choice = await installPrompt.userChoice;
  installPrompt = null;
  installButton.hidden = true;
  if (choice.outcome === "accepted") showStatus("Pulse is being installed.", "success", 5000);
});

window.addEventListener("appinstalled", () => {
  installPrompt = null;
  installButton.hidden = true;
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(error => {
      console.warn("Service worker registration failed:", error);
    });
  });
}

document.getElementById("brandButton").addEventListener("click", resetPlaybackUi);

modeTabs.forEach(tab => {
  tab.addEventListener("click", () => {
    if (tab.dataset.mode === "youtube") {
      openYoutubeDialog(null);
      return;
    }

    youtubeDialog.close();
    activeSource = "local";
    activeAudio = localAudio;
    setModeTab("local");
    hideYoutubePlayer();
    if (tracks.length) {
      hideIdle();
      setCoverVisibility(true);
    } else {
      showIdle("Drop a song here or choose a track", "Local files and direct audio URLs drive the visualizer. YouTube playback depends on embed permissions.");
    }
  });
});

function closeDialogToPreviousSource(previousSource) {
  setModeTab(previousSource === "youtube" ? "youtube" : "local");
  activeSource = previousSource === "remote" ? "remote" : previousSource;
  activeAudio = previousSource === "remote" ? remoteAudio : localAudio;
  if (previousSource === "youtube") hideYoutubePlayer();
}

let sourceBeforeDialog = "local";

function openYoutubeDialog(videoId, focus = "youtube") {
  sourceBeforeDialog = activeSource;
  if (videoId && /^[a-zA-Z0-9_-]{11}$/.test(videoId)) youtubeUrl.value = `https://www.youtube.com/watch?v=${videoId}`;
  audioUrl.value = "";
  youtubeUrl.setCustomValidity("");
  audioUrl.setCustomValidity("");
  stopLocal();
  if (!youtubeDialog.open) youtubeDialog.showModal();
  setTimeout(() => (focus === "audio" ? audioUrl : youtubeUrl).focus(), 0);
}

youtubeDialog.addEventListener("close", () => {
  if (youtubeDialog.returnValue === "load" || youtubeDialog.returnValue === "audio") return;
  closeDialogToPreviousSource(sourceBeforeDialog);
});

document.getElementById("closeYoutubeDialog").addEventListener("click", () => {
  youtubeDialog.returnValue = "cancel";
  youtubeDialog.close();
});

function extractYouTubeId(input) {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(raw)) return raw;
  if (!raw.includes("://")) {
    const withProtocol = `https://${raw}`;
    if (withProtocol.includes("youtu.be/") || withProtocol.includes("youtube.com/")) {
      return extractYouTubeId(withProtocol);
    }
  }
  try {
    const url = new URL(raw);
    const host = url.hostname.toLowerCase().replace(/^www\./, "").replace(/^m\./, "");
    const segments = url.pathname.split("/").filter(Boolean);
    if (host === "youtu.be") {
      const id = segments[0] || "";
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
    if (host === "youtube.com" || host === "youtube-nocookie.com") {
      if (segments[0] === "shorts" || segments[0] === "embed" || segments[0] === "live" || segments[0] === "v") {
        const id = segments[1] || "";
        return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
      }
      const id = url.searchParams.get("v") || "";
      return /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : null;
    }
  } catch (_) {}
  return null;
}

youtubeForm.addEventListener("submit", event => {
  event.preventDefault();
  const input = youtubeUrl.value.trim();
  const videoId = input ? extractYouTubeId(input) : null;
  if (!videoId) {
    youtubeUrl.setCustomValidity("Enter a valid YouTube watch link, youtu.be link, Shorts link, embed link, or 11-character video ID.");
    youtubeUrl.reportValidity();
    return;
  }
  youtubeUrl.setCustomValidity("");
  youtubeDialog.returnValue = "load";
  youtubeDialog.close();
  activeSource = "youtube";
  setModeTab("youtube");
  setCoverVisibility(false);
  hideIdle();
  youtubePlayerEl.hidden = false;
  trackTitle.textContent = "YouTube video";
  trackArtist.textContent = `Loading · ${videoId}`;
  updateMediaSession(false);
  setProgress(0);
  currentTimeEl.textContent = "0:00";
  durationEl.textContent = "0:00";
  showStatus("Loading YouTube video…", "info");
  loadYouTubeVideo(videoId);
});

document.getElementById("openYoutubeExternally").addEventListener("click", () => {
  openYoutubeVideoExternally(youtubeUrl.value.trim());
});

document.getElementById("loadAudioUrl").addEventListener("click", () => {
  const value = audioUrl.value.trim();
  if (!value) {
    audioUrl.setCustomValidity("Enter a direct audio URL.");
    audioUrl.reportValidity();
    return;
  }
  audioUrl.setCustomValidity("");
  youtubeDialog.returnValue = "audio";
  youtubeDialog.close();
  loadRemoteAudio(value);
});

document.getElementById("fallbackOpen").addEventListener("click", () => {
  openYoutubeVideoExternally(currentYoutubeVideoId);
});
document.getElementById("fallbackAudio").addEventListener("click", () => {
  openYoutubeDialog(null, "audio");
});
document.getElementById("fallbackTryAnother").addEventListener("click", () => {
  openYoutubeDialog(null, "youtube");
});

youtubeUrl.addEventListener("input", () => youtubeUrl.setCustomValidity(""));
audioUrl.addEventListener("input", () => audioUrl.setCustomValidity(""));

function youtubeIsReady() {
  return Boolean(window.YT && window.YT.Player && youtubePlayer && typeof youtubePlayer.getPlayerState === "function");
}

function youtubeIsPlaying() {
  return youtubeIsReady() && window.YT && youtubePlayer.getPlayerState() === YT.PlayerState.PLAYING;
}

function youtubeDuration() {
  if (!youtubeIsReady()) return 0;
  const duration = youtubePlayer.getDuration();
  return Number.isFinite(duration) && duration > 0 ? duration : 0;
}

function playYoutube() {
  if (!youtubeIsReady()) return;
  if (!youtubePlayer.isMuted && Number(volumeSlider.value) === 0) applyVolume(0.5);
  youtubePlayer.playVideo();
}

function pauseYoutube() {
  if (youtubeIsReady()) youtubePlayer.pauseVideo();
}

function hideYoutubePlayer() {
  youtubePlayerEl.hidden = true;
  youtubeFallback.hidden = true;
}

function destroyYoutubePlayer() {
  pendingYoutubeVideoId = null;
  if (!youtubePlayer) return;
  try {
    if (typeof youtubePlayer.stopVideo === "function") youtubePlayer.stopVideo();
    if (typeof youtubePlayer.destroy === "function") youtubePlayer.destroy();
  } catch (error) {
    console.warn("YouTube player cleanup failed:", error);
  }
  youtubePlayer = undefined;
  youtubePlayerEl.innerHTML = "";
  setPlayingState(false);
}

function showYoutubeError(message) {
  youtubeErrorHandled = true;
  setModeTab("youtube");
  activeSource = "youtube";
  hideYoutubePlayer();
  hideIdle();
  setCoverVisibility(true);
  fallbackReason.textContent = message;
  youtubeFallback.hidden = false;
  showStatus(message, "error", 7000);
}

function handleYoutubeError(error) {
  const code = Number(error && error.data);
  const messages = {
    2: "Invalid YouTube video ID.",
    5: "This video cannot be played in the HTML5 player.",
    100: "The video was not found or has been removed.",
    101: "The owner does not allow this video to be embedded.",
    150: "The owner does not allow this video to be embedded.",
  };
  showYoutubeError(messages[code] || "YouTube reported that this video could not be played here.");
}

async function loadYoutubeMetadata(videoId) {
  youtubeMeta = null;
  fallbackTitle.textContent = "This video can't play inside Pulse";
  fallbackAuthor.textContent = "YouTube";
  fallbackThumbnail.hidden = true;
  fallbackThumbnail.removeAttribute("src");

  try {
    const response = await fetch(`/api/youtube-meta?id=${encodeURIComponent(videoId)}`);
    if (!response.ok) throw new Error(`Metadata request failed with ${response.status}`);
    const data = await response.json();
    if (currentYoutubeVideoId !== videoId) return;
    youtubeMeta = data;
    fallbackTitle.textContent = data.title || fallbackTitle.textContent;
    fallbackAuthor.textContent = data.author ? `by ${data.author}` : "YouTube";
    trackTitle.textContent = data.title || "YouTube video";
    trackArtist.textContent = data.author ? `YouTube · ${data.author}` : "YouTube";
    animateTrackChange(120);
    updateMediaSession(youtubeIsPlaying());
    if (data.thumbnail) {
      fallbackThumbnail.src = data.thumbnail;
      fallbackThumbnail.hidden = false;
    }
  } catch (error) {
    console.warn("YouTube metadata could not be loaded:", error);
  }
}

function openYoutubeVideoExternally(value) {
  const videoId = extractYouTubeId(value || "");
  if (!videoId) {
    youtubeUrl.setCustomValidity("Enter a valid YouTube URL or video ID first.");
    youtubeUrl.reportValidity();
    return false;
  }
  youtubeUrl.setCustomValidity("");
  const opened = window.open(`https://www.youtube.com/watch?v=${videoId}`, "_blank", "noopener,noreferrer");
  if (!opened) showStatus("Your browser blocked the new tab. Copy the URL and open it manually.", "warning", 6000);
  return true;
}

window.onYouTubeIframeAPIReady = () => {
  youtubeApiReady = true;
  if (pendingYoutubeVideoId) {
    const videoId = pendingYoutubeVideoId;
    pendingYoutubeVideoId = null;
    createYoutubePlayer(videoId);
  }
};

function createYoutubePlayer(videoId) {
  youtubeErrorHandled = false;
  youtubePlayerEl.hidden = false;
  youtubePlayerEl.innerHTML = "";
  const mount = document.createElement("div");
  youtubePlayerEl.appendChild(mount);
  try {
    youtubePlayer = new window.YT.Player(mount, {
      videoId,
      playerVars: {
        autoplay: 1,
        controls: 1,
        modestbranding: 1,
        rel: 0,
        origin: window.location.origin,
        playsinline: 1,
      },
      events: {
        onReady: event => {
          if (activeSource !== "youtube") return;
          event.target.setVolume(Math.round(Number(volumeSlider.value)));
          event.target.playVideo();
        },
        onStateChange: event => {
          if (activeSource !== "youtube") return;
          const state = event.data;
          setPlayingState(state === YT.PlayerState.PLAYING);
          updateMuteButton();
          if (state === YT.PlayerState.PLAYING) {
            hideIdle();
            hideStatus();
            youtubeFallback.hidden = true;
          }
          if (state === YT.PlayerState.ENDED) setProgress(100);
          if (state === YT.PlayerState.UNSTARTED && Date.now() - lastYoutubeErrorTime < 4000 && youtubeErrorHandled) {
            showYoutubeError("YouTube could not start playback after loading this video.");
          }
        },
        onError: event => {
          lastYoutubeErrorTime = Date.now();
          handleYoutubeError(event);
        },
      },
    });
  } catch (error) {
    console.error("YouTube player creation failed:", error);
    showYoutubeError("The YouTube player could not be created in this browser.");
  }
}

function loadYouTubeVideo(videoId) {
  currentYoutubeVideoId = videoId;
  youtubeFallback.hidden = true;
  loadYoutubeMetadata(videoId);

  if (youtubePlayer && typeof youtubePlayer.loadVideoById === "function") {
    hideIdle();
    youtubePlayerEl.hidden = false;
    youtubeErrorHandled = false;
    youtubePlayer.loadVideoById(videoId);
    showStatus("Loading YouTube video…", "info");
    return;
  }
  if (youtubeApiReady && window.YT && window.YT.Player) {
    createYoutubePlayer(videoId);
  } else {
    pendingYoutubeVideoId = videoId;
    showStatus("Loading YouTube player…", "info");
    setTimeout(() => {
      if (pendingYoutubeVideoId && !youtubeApiReady) {
        showYoutubeError("YouTube's player API could not be loaded. Check your connection, or use a direct audio URL.");
      }
    }, 12000);
  }
}

setInterval(() => {
  if (activeSource !== "youtube" || !youtubeIsReady()) return;
  const duration = youtubeDuration();
  if (!duration) return;
  const time = youtubePlayer.getCurrentTime();
  durationEl.textContent = formatTime(duration);
  currentTimeEl.textContent = formatTime(time);
  if (!isDraggingProgress) setProgress((time / duration) * 100);
  updateMuteButton();
}, 250);

const visualizerSources = {
  local: {
    getLevels() {
      if (!analyser || localAudio.paused) return null;
      analyser.getByteFrequencyData(frequencyData);
      return frequencyData.some(value => value > 0) ? frequencyData : null;
    },
  },
  remote: {
    getLevels() {
      if (!analyser || remoteAudio.paused) return null;
      analyser.getByteFrequencyData(frequencyData);
      return frequencyData;
    },
  },
  youtube: {
    getAmbient(timestamp, index, hybrid) {
      if (!youtubeIsPlaying()) return null;
      const wave = Math.sin(timestamp * (hybrid ? 0.006 : 0.004) + index * (hybrid ? 0.75 : 0.55)) * 0.5 + 0.5;
      return hybrid ? 0.1 + wave * 0.22 : 0.12 + wave * 0.18;
    },
  },
};

const vizStyles = ["bars", "ring", "wave"];
let vizStyle = "bars";
try { const saved = localStorage.getItem("pulse.viz"); if (vizStyles.includes(saved)) vizStyle = saved; } catch (_) {}

function cycleVizStyle() {
  vizStyle = vizStyles[(vizStyles.indexOf(vizStyle) + 1) % vizStyles.length];
  try { localStorage.setItem("pulse.viz", vizStyle); } catch (_) {}
  window.PulseStatus?.show(`Visual style: ${vizStyle}`, "info", 1800);
}

function toggleFocus() {
  document.body.classList.toggle("focus-mode");
}

document.getElementById("styleButton").addEventListener("click", cycleVizStyle);
document.getElementById("focusButton").addEventListener("click", toggleFocus);
document.getElementById("librarySearch").addEventListener("input", event => {
  libraryQuery = event.target.value.trim().toLowerCase();
  renderQueue();
});
document.getElementById("favFilter").addEventListener("click", event => {
  favoritesOnly = !favoritesOnly;
  event.currentTarget.setAttribute("aria-pressed", String(favoritesOnly));
  renderQueue();
});

const smoothBars = [];
const peakBars = [];

function drawVisualizer(timestamp = 0) {
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  ctx.clearRect(0, 0, width, height);

  const visualSource = visualizerSources[activeSource] || visualizerSources.local;
  const levels = visualSource.getLevels ? visualSource.getLevels() : null;

  const barCount = Math.max(40, Math.min(96, Math.floor(width / 14)));
  const gap = 4;
  const barWidth = Math.max(3, (width * 0.78) / barCount - gap);
  const startX = (width - barCount * (barWidth + gap) + gap) / 2;
  const baseY = height * 0.58;
  const maxH = Math.min(height * 0.34, 220);

  let bass = 0;
  for (let i = 0; i < barCount; i++) {
    let target = null;
    if (levels) {
      const index = Math.floor(Math.pow(i / barCount, 1.3) * levels.length * 0.7);
      target = levels[index] / 255;
    } else if (visualSource.getAmbient) {
      target = visualSource.getAmbient(timestamp, i, true);
    }
    if (target === null) target = 0.025 + (Math.sin(timestamp * 0.0016 + i * 0.35) * 0.5 + 0.5) * 0.03;
    const previous = smoothBars[i] || 0;
    smoothBars[i] = previous + (target - previous) * (target > previous ? 0.55 : 0.16);
    peakBars[i] = Math.max(smoothBars[i], (peakBars[i] || 0) - 0.006);
    if (i < 6) bass += smoothBars[i] / 6;
  }

  const glow = ctx.createRadialGradient(width / 2, baseY, 0, width / 2, baseY, width * 0.5);
  glow.addColorStop(0, `rgba(156, 255, 87, ${0.05 + bass * 0.22})`);
  glow.addColorStop(1, "rgba(156, 255, 87, 0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);

  if (vizStyle === "ring") {
    const cx = width / 2;
    const cy = height * 0.5;
    const r = Math.min(width, height) * 0.2;
    ctx.save();
    ctx.lineCap = "round";
    ctx.shadowColor = "rgba(156, 255, 87, 0.7)";
    ctx.shadowBlur = 14;
    ctx.lineWidth = Math.max(3, barWidth * 0.8);
    for (let i = 0; i < barCount; i++) {
      const level = smoothBars[i];
      const angle = (i / barCount) * Math.PI * 2 - Math.PI / 2;
      const len = 6 + level * Math.min(width, height) * 0.22;
      ctx.strokeStyle = `rgba(156, 255, 87, ${0.35 + level * 0.65})`;
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(angle) * r, cy + Math.sin(angle) * r);
      ctx.lineTo(cx + Math.cos(angle) * (r + len), cy + Math.sin(angle) * (r + len));
      ctx.stroke();
    }
    ctx.shadowBlur = 0;
    ctx.strokeStyle = "rgba(232, 255, 208, 0.5)";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, r * (0.9 + bass * 0.18), 0, Math.PI * 2);
    ctx.stroke();
    ctx.restore();
    requestAnimationFrame(drawVisualizer);
    return;
  }

  if (vizStyle === "wave") {
    ctx.save();
    ctx.shadowColor = "rgba(156, 255, 87, 0.7)";
    ctx.shadowBlur = 16;
    ctx.lineWidth = 3;
    ctx.lineJoin = "round";
    const stepX = (width * 0.84) / (barCount - 1);
    const x0 = width * 0.08;
    [-1, 1].forEach(dir => {
      ctx.strokeStyle = dir < 0 ? "#9cff57" : "rgba(156, 255, 87, 0.35)";
      ctx.beginPath();
      for (let i = 0; i < barCount; i++) {
        const y = baseY + dir * (4 + smoothBars[i] * maxH);
        if (i === 0) ctx.moveTo(x0, y); else ctx.lineTo(x0 + i * stepX, y);
      }
      ctx.stroke();
    });
    ctx.restore();
    requestAnimationFrame(drawVisualizer);
    return;
  }

  ctx.fillStyle = "rgba(241, 237, 230, 0.14)";
  ctx.fillRect(startX, baseY, barCount * (barWidth + gap) - gap, 1);

  const bar = (x, y, w, h) => {
    ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, w, h, w / 2); else ctx.rect(x, y, w, h);
    ctx.fill();
  };

  const body = ctx.createLinearGradient(0, baseY - maxH, 0, baseY);
  body.addColorStop(0, "#e8ffd0");
  body.addColorStop(0.4, "#c2ff8f");
  body.addColorStop(1, "#9cff57");
  const mirror = ctx.createLinearGradient(0, baseY, 0, baseY + maxH * 0.45);
  mirror.addColorStop(0, "rgba(156, 255, 87, 0.32)");
  mirror.addColorStop(1, "rgba(156, 255, 87, 0)");

  for (let i = 0; i < barCount; i++) {
    const level = smoothBars[i];
    const h = 6 + level * maxH;
    const x = startX + i * (barWidth + gap);
    ctx.save();
    ctx.shadowColor = "rgba(156, 255, 87, 0.7)";
    ctx.shadowBlur = 14;
    ctx.fillStyle = body;
    ctx.globalAlpha = 0.35 + level * 0.65;
    bar(x, baseY - h, barWidth, h);
    ctx.restore();

    ctx.fillStyle = mirror;
    bar(x, baseY + 4, barWidth, h * 0.45);

    if (peakBars[i] > 0.08) {
      ctx.fillStyle = "rgba(241, 237, 230, 0.85)";
      ctx.fillRect(x, baseY - 6 - peakBars[i] * maxH - 6, barWidth, 2);
    }
  }

  requestAnimationFrame(drawVisualizer);
}

window.addEventListener("resize", resizeCanvas);
window.addEventListener("beforeunload", () => tracks.forEach(track => URL.revokeObjectURL(track.url)));

["dragenter", "dragover"].forEach(name => document.body.addEventListener(name, event => {
  if (!event.dataTransfer?.types?.includes("Files")) return;
  event.preventDefault();
  document.body.classList.add("dragging");
}));
["dragleave", "drop"].forEach(name => document.body.addEventListener(name, event => {
  event.preventDefault();
  document.body.classList.remove("dragging");
}));
document.body.addEventListener("drop", event => {
  const files = Array.from(event.dataTransfer?.files || []).filter(isAudioFile);
  if (!files.length) return;
  addFiles(files);
});

applyVolume(initialVolume, savedSettings.muted);
renderQueue();
resizeCanvas();
drawVisualizer();