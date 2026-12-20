(function () {
  "use strict";

  const state = {
    configured: false,
    connected: false,
    premium: false,
    profile: null,
    active: false,
    player: null,
    deviceId: null,
    sdkLoading: false,
    playback: null,
    volume: 0.7,
    lastVolume: 0.7,
    muted: false,
    libraryTab: "playlists",
    detail: null,
    searchTerm: "",
  };

  const $ = id => document.getElementById(id);
  const els = {
    panel: $("spotifyPanel"),
    connect: $("spotifyConnect"),
    profile: $("spotifyProfile"),
    avatar: $("spotifyAvatar"),
    avatarFallback: $("spotifyAvatarFallback"),
    name: $("spotifyName"),
    plan: $("spotifyPlan"),
    disconnect: $("spotifyDisconnect"),
    notice: $("spotifyNotice"),
    art: $("spotifyArt"),
    artwork: $("spotifyArtwork"),
    status: $("spotifyStatus"),
    title: $("spotifyTitle"),
    artist: $("spotifyArtist"),
    current: $("spotifyCurrent"),
    duration: $("spotifyDuration"),
    progress: $("spotifyProgress"),
    previous: $("spotifyPrevious"),
    play: $("spotifyPlay"),
    next: $("spotifyNext"),
    mute: $("spotifyMute"),
    volume: $("spotifyVolume"),
    tabs: Array.from(document.querySelectorAll(".spotify-tab")),
    search: $("spotifySearch"),
    results: $("spotifyResults"),
  };

  function formatTime(valueMs) {
    if (!Number.isFinite(valueMs) || valueMs < 0) return "0:00";
    const total = Math.floor(valueMs / 1000);
    const minutes = Math.floor(total / 60);
    const seconds = total % 60;
    return `${minutes}:${String(seconds).padStart(2, "0")}`;
  }

  function clamp(value, min = 0, max = 1) {
    return Math.max(min, Math.min(max, Number(value) || 0));
  }

  function setNotice(message, tone = "info") {
    els.notice.textContent = message;
    els.notice.dataset.tone = tone;
    els.notice.hidden = !message;
  }

  function globalStatus(message, tone = "info", duration = 5000) {
    if (window.PulseStatus && typeof window.PulseStatus.show === "function") {
      window.PulseStatus.show(message, tone, duration);
    }
  }

  async function request(path, options = {}) {
    const response = await fetch("/api/spotify/request", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        path,
        method: options.method || "GET",
        body: options.body || null,
      }),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || `Spotify request failed (${response.status})`);
      error.status = response.status;
      throw error;
    }
    return data;
  }

  function handleApiError(error) {
    setNotice(error.message || "Spotify request failed.", "error");
    if (error.status === 401 || /expired|connect again/i.test(error.message || "")) {
      refreshStatus().catch(() => {});
    }
  }

  function availability() {
    return state.connected && state.premium;
  }

  function renderAvailability() {
    const enabled = availability();
    [els.previous, els.play, els.next, els.mute, els.progress, els.volume].forEach(control => {
      control.disabled = !enabled;
      control.classList.toggle("spotify-disabled", !enabled);
    });
    if (!state.connected) {
      els.connect.hidden = false;
      els.profile.hidden = true;
      els.status.textContent = "Not connected";
    } else {
      els.connect.hidden = true;
      els.profile.hidden = false;
      els.status.textContent = state.premium ? "Ready to play" : "Free account";
      if (!state.premium) setNotice("Spotify Premium is required for playback. Browsing and search still work.", "warning");
    }
  }

  function renderProfile() {
    if (!state.profile) {
      els.name.textContent = "";
      els.plan.textContent = "";
      els.avatar.hidden = true;
      els.avatarFallback.hidden = false;
      return;
    }
    els.name.textContent = state.profile.displayName;
    els.plan.textContent = state.profile.product ? `Spotify ${state.profile.product}` : "Spotify";
    if (state.profile.image) {
      els.avatar.src = state.profile.image;
      els.avatar.hidden = false;
      els.avatarFallback.hidden = true;
    } else {
      els.avatar.removeAttribute("src");
      els.avatar.hidden = true;
      els.avatarFallback.textContent = (state.profile.displayName || "S").slice(0, 1).toUpperCase();
      els.avatarFallback.hidden = false;
    }
  }

  function trackInfo() {
    const track = state.playback?.current_track || state.playback?.item || state.playback?.track || null;
    if (!track) return null;
    const artists = Array.isArray(track.artists)
      ? track.artists.map(artist => artist.name).filter(Boolean).join(", ")
      : track.artist?.name || "";
    const image = track.album?.images?.[0]?.url
      || track.album?.images?.[2]?.url
      || track.album?.thumbnail?.url
      || null;
    return {
      name: track.name || "Unknown track",
      artists: artists || "Unknown artist",
      image,
      uri: track.uri || null,
    };
  }

  function positionMs() {
    if (Number.isFinite(state.playback?.position)) return state.playback.position;
    if (Number.isFinite(state.playback?.progress_ms)) return state.playback.progress_ms;
    return 0;
  }

  function durationMs() {
    if (Number.isFinite(state.playback?.duration)) return state.playback.duration;
    if (Number.isFinite(state.playback?.item?.duration_ms)) return state.playback.item.duration_ms;
    if (Number.isFinite(state.playback?.track?.duration_ms)) return state.playback.track.duration_ms;
    return 0;
  }

  function renderPlayback() {
    const info = trackInfo();
    const paused = state.playback ? Boolean(state.playback.paused) : true;

    if (info) {
      els.title.textContent = info.name;
      els.artist.textContent = info.artists;
      if (info.image) {
        if (els.artwork.getAttribute("src") !== info.image) {
          els.artwork.src = info.image;
          els.art.classList.remove("swap");
          void els.art.offsetWidth;
          els.art.classList.add("swap");
        }
        els.artwork.hidden = false;
      } else {
        els.artwork.removeAttribute("src");
        els.artwork.hidden = true;
      }
      els.status.textContent = paused ? "Paused" : "Playing";
    } else {
      els.title.textContent = state.connected ? "Nothing playing" : "Connect Spotify to see your music";
      els.artist.textContent = state.connected ? "Choose a track from your library" : "Playback controls appear after connecting";
      els.artwork.removeAttribute("src");
      els.artwork.hidden = true;
      els.status.textContent = state.connected ? "Idle" : "Not connected";
    }

    const duration = durationMs();
    const position = Math.min(positionMs(), duration || Infinity);
    const percent = duration > 0 ? (position / duration) * 100 : 0;
    els.current.textContent = formatTime(position);
    els.duration.textContent = formatTime(duration);
    els.progress.value = String(Math.round(percent));
    els.progress.style.setProperty("--progress", `${percent}%`);
    els.play.classList.toggle("playing", !paused && Boolean(info));
    els.play.setAttribute("aria-label", paused ? "Play Spotify" : "Pause Spotify");

    if (window.PulseMedia && typeof window.PulseMedia.setDock === "function" && info) {
      window.PulseMedia.setDock(info.name, `Spotify · ${info.artists}`, !paused);
    }
  }

  function makeItem(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderResults(items) {
    els.results.replaceChildren();

    if (state.detail) {
      const back = makeItem("button", "spotify-back", `← Back to ${state.libraryTab}`);
      back.type = "button";
      back.addEventListener("click", () => {
        state.detail = null;
        loadLibrary(state.libraryTab);
      });
      els.results.append(back);
    }

    if (!items.length) {
      const message = !state.connected
        ? "Connect Spotify to browse your library."
        : state.libraryTab === "search"
          ? "Search for a song or artist."
          : "Nothing available here right now.";
      els.results.append(makeItem("p", "spotify-empty", message));
      return;
    }

    items.forEach(item => {
      const button = makeItem("button", "spotify-result");
      button.type = "button";

      let thumb;
      if (item.image) {
        thumb = makeItem("img");
        thumb.src = item.image;
        thumb.alt = "";
        thumb.loading = "lazy";
      } else {
        thumb = makeItem("span", "spotify-result-thumb", item.title.slice(0, 1).toUpperCase());
      }

      const copy = makeItem("span", "spotify-result-copy");
      copy.append(makeItem("strong", "", item.title), makeItem("span", "", item.subtitle || ""));
      const kind = makeItem("span", "spotify-result-kind", item.kind || "");
      button.append(thumb, copy, kind);
      button.addEventListener("click", item.action);
      els.results.append(button);
    });
  }

  function selectTab(tab) {
    state.libraryTab = tab;
    state.detail = null;
    els.tabs.forEach(button => {
      const active = button.dataset.library === tab;
      button.classList.toggle("active", active);
      button.setAttribute("aria-selected", String(active));
    });
    els.search.hidden = tab !== "search";
  }

  async function loadLibrary(tab = state.libraryTab) {
    if (!state.connected) {
      renderResults([]);
      return;
    }
    selectTab(tab);
    try {
      if (tab === "playlists") {
        const data = await request("/v1/me/playlists?limit=20");
        renderResults((data.items || []).map(playlist => ({
          title: playlist.name || "Untitled playlist",
          subtitle: `${playlist.tracks?.total ?? 0} tracks`,
          image: playlist.images?.[0]?.url || null,
          kind: "Playlist",
          action: () => loadPlaylist(playlist.id, playlist.name),
        })));
      } else if (tab === "albums") {
        const data = await request("/v1/me/albums?limit=20");
        renderResults((data.items || []).map(entry => ({
          title: entry.album?.name || "Untitled album",
          subtitle: (entry.album?.artists || []).map(artist => artist.name).join(", "),
          image: entry.album?.images?.[0]?.url || null,
          kind: "Album",
          action: () => loadAlbum(entry.album?.id, entry.album?.name),
        })));
      } else if (tab === "tracks") {
        const data = await request("/v1/me/tracks?limit=20");
        renderResults(trackItems(data.items || []));
      } else if (tab === "recent") {
        const data = await request("/v1/me/player/recently-played?limit=20");
        renderResults(trackItems((data.items || []).map(entry => entry.track).filter(Boolean)));
      } else if (tab === "search") {
        await loadSearch();
      }
    } catch (error) {
      handleApiError(error);
    }
  }

  function trackItems(tracks) {
    return tracks.filter(Boolean).map(track => ({
      title: track.name || "Unknown track",
      subtitle: (track.artists || []).map(artist => artist.name).join(", ") || "Unknown artist",
      image: track.album?.images?.[2]?.url || track.album?.images?.[0]?.url || null,
      kind: "Track",
      action: () => playUri(track.uri),
    }));
  }

  async function loadPlaylist(id, name) {
    if (!id) return;
    state.detail = { type: "playlist", id, name };
    try {
      const data = await request(`/v1/playlists/${encodeURIComponent(id)}/tracks?limit=50`);
      renderResults(trackItems((data.items || []).map(entry => entry.track).filter(Boolean)));
    } catch (error) {
      handleApiError(error);
    }
  }

  async function loadAlbum(id, name) {
    if (!id) return;
    state.detail = { type: "album", id, name };
    try {
      const data = await request(`/v1/albums/${encodeURIComponent(id)}/tracks?limit=50`);
      renderResults(trackItems((data.items || []).map(track => ({ ...track, album: { ...(track.album || {}), images: data.images } }))));
    } catch (error) {
      handleApiError(error);
    }
  }

  async function loadSearch() {
    const query = state.searchTerm.trim();
    if (!query) {
      renderResults([]);
      return;
    }
    try {
      const data = await request(`/v1/search?q=${encodeURIComponent(query)}&type=track,artist&limit=20`);
      const items = [
        ...trackItems(data.tracks?.items || []),
        ...(data.artists?.items || []).map(artist => ({
          title: artist.name || "Unknown artist",
          subtitle: `${artist.followers?.total?.toLocaleString() || "0"} followers`,
          image: artist.images?.[2]?.url || artist.images?.[0]?.url || null,
          kind: "Artist",
          action: () => {
            els.search.value = artist.name;
            state.searchTerm = artist.name;
            loadSearch();
          },
        })),
      ];
      renderResults(items);
    } catch (error) {
      handleApiError(error);
    }
  }

  async function ensureDevice() {
    if (state.deviceId) return true;
    if (!availability()) return false;
    ensureSdk();
    for (let attempt = 0; attempt < 40 && !state.deviceId; attempt++) {
      await new Promise(resolve => setTimeout(resolve, 250));
    }
    return Boolean(state.deviceId);
  }

  async function playUri(uri) {
    if (!uri) return;
    if (!availability()) {
      setNotice("Spotify Premium is required to play tracks.", "error");
      return;
    }
    try {
      if (!(await ensureDevice())) {
        setNotice("The Spotify player is still starting. Try again in a moment.", "warning");
        return;
      }
      await request(`/v1/me/player/play?device_id=${encodeURIComponent(state.deviceId)}`, {
        method: "PUT",
        body: { uris: [uri] },
      });
      setNotice("Playing on Pulse’s Spotify player.", "info");
      await pollPlayback();
    } catch (error) {
      handleApiError(error);
    }
  }

  async function togglePlay() {
    if (!availability()) {
      setNotice("Spotify Premium is required for playback.", "error");
      return;
    }
    if (!trackInfo()) {
      setNotice("Choose a track from your library first.", "warning");
      return;
    }
    try {
      if (!(await ensureDevice())) return;
      const paused = state.playback ? Boolean(state.playback.paused) : true;
      await request(paused
        ? `/v1/me/player/play?device_id=${encodeURIComponent(state.deviceId)}`
        : "/v1/me/player/pause", { method: "PUT", body: paused ? {} : undefined });
      await pollPlayback();
    } catch (error) {
      handleApiError(error);
    }
  }

  async function skip(direction) {
    if (!availability()) {
      setNotice("Spotify Premium is required for playback.", "error");
      return;
    }
    try {
      await request(`/v1/me/player/${direction}`, { method: "POST" });
      await pollPlayback();
    } catch (error) {
      handleApiError(error);
    }
  }

  async function setVolume(value, syncDock = false) {
    const next = clamp(value);
    state.volume = next;
    state.muted = next === 0;
    if (next > 0) state.lastVolume = next;
    els.volume.value = String(Math.round(next * 100));
    els.volume.style.setProperty("--progress", `${next * 100}%`);
    els.mute.classList.toggle("active-control", state.muted);
    if (syncDock && typeof window.PulseVolumeSync === "function") window.PulseVolumeSync(next);
    if (!availability()) return;
    try {
      if (state.player && typeof state.player.setVolume === "function") {
        await state.player.setVolume(next);
      } else {
        await request(`/v1/me/player/volume?volume_percent=${Math.round(next * 100)}`, { method: "PUT" });
      }
    } catch (error) {
      handleApiError(error);
    }
  }

  async function seekTo(position) {
    if (!availability()) return;
    try {
      await request(`/v1/me/player/seek?position_ms=${Math.max(0, Math.round(position))}`, { method: "PUT" });
      await pollPlayback();
    } catch (error) {
      handleApiError(error);
    }
  }

  function seekBy(seconds) {
    if (!availability()) return;
    seekTo(positionMs() + seconds * 1000);
  }

  function seekToPercent(percent) {
    const duration = durationMs();
    if (duration > 0) seekTo((clamp(percent, 0, 100) / 100) * duration);
  }

  async function pollPlayback() {
    if (!state.connected || !state.active) return;
    try {
      const data = await request("/v1/me/player");
      if (!data || !data.item) {
        if (!state.playback) renderPlayback();
        return;
      }
      state.playback = {
        paused: !data.is_playing,
        progress_ms: data.progress_ms || 0,
        item: data.item,
      };
      renderPlayback();
    } catch (error) {
      if (error.status !== 404) handleApiError(error);
    }
  }

  function onSdkReady() {
    if (state.player || !state.connected || !state.premium) return;
    state.player = new window.Spotify.Player({
      name: "Pulse Music Visualizer",
      getOAuthToken: async callback => {
        try {
          const response = await fetch("/api/spotify/token");
          const data = await response.json().catch(() => ({}));
          if (data.access_token) callback(data.access_token);
          else {
            callback("");
            setNotice("Spotify session expired. Connect again.", "error");
            refreshStatus().catch(() => {});
          }
        } catch (_) {
          callback("");
        }
      },
      volume: state.volume,
    });

    state.player.addListener("ready", async ({ device_id }) => {
      state.deviceId = device_id;
      try {
        await request("/v1/me/player", {
          method: "PUT",
          body: { device_ids: [device_id], play: false },
        });
      } catch (error) {
        handleApiError(error);
      }
    });
    state.player.addListener("player_state_changed", playback => {
      if (!playback) return;
      state.playback = playback;
      renderPlayback();
    });
    state.player.addListener("authentication_error", () => {
      state.deviceId = null;
      setNotice("Spotify authentication expired. Connect again.", "error");
      refreshStatus().catch(() => {});
    });
    state.player.addListener("account_error", ({ message }) => {
      setNotice(message || "Spotify Premium is required for playback.", "error");
    });
    state.player.addListener("initialization_error", ({ message }) => {
      setNotice(message || "Spotify player could not start.", "error");
    });
    state.player.addListener("playback_error", ({ message }) => {
      setNotice(message || "Spotify playback failed.", "error");
    });

    state.player.connect().then(success => {
      if (!success) setNotice("Spotify player could not connect.", "error");
    });
  }

  function ensureSdk() {
    if (!availability() || state.player || state.sdkLoading) return;
    if (window.Spotify && window.Spotify.Player) {
      onSdkReady();
      return;
    }
    state.sdkLoading = true;
    window.onSpotifyWebPlaybackSDKReady = onSdkReady;
    const script = document.createElement("script");
    script.src = "https://sdk.scdn.co/spotify-player.js";
    script.async = true;
    script.onerror = () => {
      state.sdkLoading = false;
      setNotice("Spotify Web Playback SDK could not be loaded.", "error");
    };
    document.body.append(script);
  }

  async function refreshStatus() {
    const response = await fetch("/api/spotify/status");
    const data = await response.json().catch(() => ({}));
    state.connected = Boolean(data.connected);
    state.premium = Boolean(data.premium);
    state.profile = data.user || null;
    if (!state.connected) {
      state.player = null;
      state.deviceId = null;
      state.playback = null;
    }
    renderProfile();
    renderAvailability();
    renderPlayback();
    if (state.connected) {
      if (state.premium && state.active) ensureSdk();
      await loadLibrary(state.libraryTab);
    } else {
      renderResults([]);
    }
    return data;
  }

  async function disconnect() {
    try {
      await fetch("/api/spotify/logout", { method: "POST" });
      state.connected = false;
      state.premium = false;
      state.profile = null;
      state.playback = null;
      state.deviceId = null;
      if (state.player && typeof state.player.disconnect === "function") state.player.disconnect();
      state.player = null;
      renderProfile();
      renderAvailability();
      renderPlayback();
      renderResults([]);
      setNotice("Spotify disconnected.", "info");
      globalStatus("Spotify disconnected.", "success");
    } catch (error) {
      setNotice("Could not disconnect Spotify.", "error");
    }
  }

  function activate() {
    state.active = true;
    els.panel.hidden = false;
    if (state.connected) {
      refreshStatus().catch(handleApiError);
      pollPlayback();
      if (state.premium) ensureSdk();
    } else {
      setNotice(state.configured
        ? "Connect Spotify to view your library and controls."
        : "Spotify is not configured yet. Set SPOTIFY_CLIENT_ID and SPOTIFY_REDIRECT_URI on the server.", "info");
    }
  }

  function deactivate() {
    state.active = false;
    els.panel.hidden = true;
    if (availability() && state.playback && !state.playback.paused) {
      request("/v1/me/player/pause", { method: "POST" }).catch(() => {});
    }
  }

  function init() {
    fetch("/api/spotify/config")
      .then(response => response.json())
      .then(data => { state.configured = Boolean(data.configured); })
      .catch(() => { state.configured = false; });

    refreshStatus().catch(() => {
      state.connected = false;
      renderAvailability();
    });

    els.connect.addEventListener("click", () => {
      window.location.href = "/api/spotify/login";
    });
    els.disconnect.addEventListener("click", disconnect);

    els.tabs.forEach(tab => {
      tab.addEventListener("click", () => loadLibrary(tab.dataset.library));
    });

    let searchTimer;
    els.search.addEventListener("input", () => {
      clearTimeout(searchTimer);
      searchTimer = setTimeout(() => {
        state.searchTerm = els.search.value;
        loadSearch();
      }, 300);
    });

    els.play.addEventListener("click", togglePlay);
    els.previous.addEventListener("click", () => skip("previous"));
    els.next.addEventListener("click", () => skip("next"));

    let volumeTimer;
    els.volume.addEventListener("input", () => {
      const value = Number(els.volume.value) / 100;
      state.volume = value;
      state.muted = value === 0;
      if (value > 0) state.lastVolume = value;
      els.volume.style.setProperty("--progress", `${value * 100}%`);
      els.mute.classList.toggle("active-control", state.muted);
      if (typeof window.PulseVolumeSync === "function") window.PulseVolumeSync(value);
      clearTimeout(volumeTimer);
      volumeTimer = setTimeout(() => {
        if (availability()) {
          if (state.player?.setVolume) state.player.setVolume(value).catch(handleApiError);
          else request(`/v1/me/player/volume?volume_percent=${Math.round(value * 100)}`, { method: "PUT" }).catch(handleApiError);
        }
      }, 160);
    });

    els.mute.addEventListener("click", () => {
      if (!availability()) return;
      if (state.muted || state.volume === 0) setVolume(state.lastVolume || 0.7, true);
      else setVolume(0, true);
    });

    els.progress.addEventListener("change", () => {
      const duration = durationMs();
      if (duration > 0) seekTo((Number(els.progress.value) / 100) * duration);
    });

    els.artwork.addEventListener("error", () => {
      els.artwork.hidden = true;
      els.artwork.removeAttribute("src");
    });

    setInterval(() => {
      if (state.active && state.connected) pollPlayback();
    }, 4000);

    const params = new URLSearchParams(window.location.search);
    const result = params.get("spotify");
    if (result === "connected") {
      setNotice("Spotify connected successfully.", "success");
      globalStatus("Spotify connected successfully.", "success");
    } else if (result === "error") {
      setNotice("Spotify authorization failed. Try connecting again.", "error");
    } else if (result === "unconfigured") {
      setNotice("Spotify is not configured on this server yet.", "error");
    }
    if (result) {
      params.delete("spotify");
      const query = params.toString();
      window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
    }

    renderAvailability();
    renderPlayback();
    setVolume(state.volume);
  }

  window.PulseSpotify = {
    init,
    activate,
    deactivate,
    togglePlay,
    pause: () => {
      if (!availability() || !trackInfo()) return;
      request("/v1/me/player/pause", { method: "PUT" })
        .then(() => pollPlayback())
        .catch(handleApiError);
    },
    next: () => skip("next"),
    previous: () => skip("previous"),
    setVolume,
    seekBy,
    seekTo,
    seekToPercent,
    duration: durationMs,
    isActive: () => state.active,
    isAvailable: availability,
    isMuted: () => state.muted,
    hasTrack: () => Boolean(trackInfo()),
  };

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", init);
  } else {
    init();
  }
})();
