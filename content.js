// Content script for YouTube: listens to video playback, captions, and transcript cues

(() => {
  let currentVideoId = null;
  let transcriptCues = [];
  let lastSentCueIndex = -1;
  let lastLiveCaption = "";
  let captionObserver = null;
  let videoElement = null;

  function getVideoId() {
    const url = new URL(window.location.href);
    if (url.searchParams.get("v")) return url.searchParams.get("v");
    const pathMatch = url.pathname.match(/^\/(?:live|shorts)\/([^/?]+)/);
    return pathMatch ? pathMatch[1] : null;
  }

  function getVideoTitle() {
    const titleEl =
      document.querySelector("h1.ytd-watch-metadata yt-formatted-string") ||
      document.querySelector("h1.title yt-formatted-string") ||
      document.querySelector("title");
    return titleEl ? titleEl.textContent.replace(" - YouTube", "").trim() : "YouTube Video";
  }

  function broadcastToExtension(payload) {
    try {
      chrome.runtime.sendMessage(payload).catch(() => {
        // Side panel might be closed; ignore silently
      });
    } catch {
      // Extension context invalidated on reload
    }
  }

  async function loadTranscriptForVideo(videoId) {
    transcriptCues = [];
    lastSentCueIndex = -1;

    if (!videoId) return;

    broadcastToExtension({
      type: "VIDEO_CHANGED",
      videoId,
      title: getVideoTitle(),
      status: "loading"
    });

    chrome.runtime.sendMessage({ type: "FETCH_TRANSCRIPT", videoId }, (response) => {
      if (chrome.runtime.lastError || !response?.ok) {
        broadcastToExtension({
          type: "TRANSCRIPT_STATUS",
          videoId,
          title: getVideoTitle(),
          hasTranscript: false,
          message: response?.error || "Turn on YouTube Captions (CC) for live listening."
        });
        return;
      }

      transcriptCues = response.cues || [];
      broadcastToExtension({
        type: "TRANSCRIPT_LOADED",
        videoId,
        title: getVideoTitle(),
        cues: transcriptCues
      });
    });
  }

  function findActiveCueIndex(timeSec) {
    if (!transcriptCues.length) return -1;
    for (let i = 0; i < transcriptCues.length; i++) {
      const cue = transcriptCues[i];
      if (timeSec >= cue.start && timeSec <= cue.end) {
        return i;
      }
      if (cue.start > timeSec) {
        return Math.max(0, i - 1);
      }
    }
    return transcriptCues.length - 1;
  }

  function buildSentenceContext(index) {
    if (index < 0 || index >= transcriptCues.length) return "";
    const start = Math.max(0, index - 1);
    const end = Math.min(transcriptCues.length - 1, index + 1);
    return transcriptCues
      .slice(start, end + 1)
      .map((c) => c.text)
      .join(" ")
      .replace(/\s+/g, " ")
      .trim();
  }

  function onTimeUpdate() {
    if (!videoElement || !transcriptCues.length) return;
    const idx = findActiveCueIndex(videoElement.currentTime);
    if (idx !== -1 && idx !== lastSentCueIndex) {
      lastSentCueIndex = idx;
      const cue = transcriptCues[idx];
      const sentence = buildSentenceContext(idx);
      broadcastToExtension({
        type: "LIVE_CUE",
        videoId: currentVideoId,
        index: idx,
        time: cue.start,
        text: cue.text,
        sentence
      });
    }
  }

  function attachVideoListener() {
    const vid = document.querySelector("video.html5-main-video");
    if (!vid) return;
    if (videoElement === vid) return;

    if (videoElement) {
      videoElement.removeEventListener("timeupdate", onTimeUpdate);
    }
    videoElement = vid;
    videoElement.addEventListener("timeupdate", onTimeUpdate);
  }

  // Fallback: observe live YouTube CC captions if timedtext transcript isn't available
  function attachLiveCaptionObserver() {
    if (captionObserver) captionObserver.disconnect();

    captionObserver = new MutationObserver(() => {
      if (transcriptCues.length > 0) return; // prefer full transcript when available

      const segments = document.querySelectorAll(".ytp-caption-segment");
      if (!segments.length) return;

      const text = Array.from(segments)
        .map((el) => el.textContent.trim())
        .filter(Boolean)
        .join(" ")
        .replace(/\s+/g, " ")
        .trim();

      if (text && text !== lastLiveCaption) {
        lastLiveCaption = text;
        const vid = document.querySelector("video.html5-main-video");
        broadcastToExtension({
          type: "LIVE_CAPTION_FALLBACK",
          videoId: currentVideoId,
          time: vid ? vid.currentTime : 0,
          text,
          sentence: text
        });
      }
    });

    captionObserver.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true
    });
  }

  function checkAndInitVideo() {
    attachVideoListener();
    const vidId = getVideoId();
    if (vidId && vidId !== currentVideoId) {
      currentVideoId = vidId;
      loadTranscriptForVideo(vidId);
    }
  }

  // Listen for commands from Side Panel
  chrome.runtime.onMessage.addListener((msg, _sender, sendResponse) => {
    if (msg.type === "GET_VIDEO_STATE") {
      attachVideoListener();
      const vidId = getVideoId();
      if (vidId && vidId !== currentVideoId) {
        currentVideoId = vidId;
        loadTranscriptForVideo(vidId);
      }
      sendResponse({
        videoId: currentVideoId,
        title: getVideoTitle(),
        cues: transcriptCues,
        currentTime: videoElement ? videoElement.currentTime : 0,
        paused: videoElement ? videoElement.paused : true
      });
      return true;
    }

    if (msg.type === "SEEK_VIDEO" && videoElement && typeof msg.time === "number") {
      videoElement.currentTime = msg.time;
      sendResponse({ ok: true });
      return true;
    }

    if (msg.type === "PAUSE_VIDEO" && videoElement) {
      videoElement.pause();
      sendResponse({ ok: true, paused: true });
      return true;
    }

    if (msg.type === "PLAY_VIDEO" && videoElement) {
      videoElement.play();
      sendResponse({ ok: true, paused: false });
      return true;
    }
  });

  // YouTube is a Single Page App; listen for navigation events
  window.addEventListener("yt-navigate-finish", () => {
    setTimeout(checkAndInitVideo, 500);
  });

  // Initial startup
  setTimeout(() => {
    checkAndInitVideo();
    attachLiveCaptionObserver();
  }, 1000);
})();
