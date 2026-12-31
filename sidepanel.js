// Side panel UI & jargon detection/explanation logic for PodPlain

const COMMON_WORDS = new Set([
  "about", "above", "after", "again", "against", "almost", "alone", "along", "already", "also",
  "although", "always", "among", "another", "answer", "anyone", "anything", "around", "asked",
  "because", "become", "before", "began", "begin", "behind", "being", "believe", "below", "between",
  "beyond", "bring", "built", "called", "cannot", "cause", "certain", "change", "clear", "close",
  "comes", "coming", "could", "course", "create", "doing", "during", "early", "either", "enough",
  "every", "everyone", "everything", "example", "family", "feeling", "first", "found", "friend",
  "getting", "given", "gives", "going", "great", "group", "happens", "having", "heard", "hello",
  "helpful", "herself", "himself", "however", "human", "important", "include", "inside", "instead",
  "interest", "itself", "known", "large", "later", "learn", "least", "leave", "little", "living",
  "looking", "makes", "making", "maybe", "meaning", "means", "might", "minute", "money", "month",
  "morning", "mostly", "mother", "moving", "myself", "nearly", "never", "night", "nothing", "number",
  "often", "other", "others", "outside", "people", "person", "place", "please", "point", "possible",
  "pretty", "probably", "problem", "question", "quite", "rather", "really", "reason", "remember",
  "right", "saying", "second", "seems", "sense", "several", "should", "since", "small", "someone",
  "something", "sometimes", "sorry", "sound", "start", "state", "still", "story", "study", "stuff",
  "such", "sure", "system", "taking", "talking", "thank", "thanks", "their", "there", "these",
  "thing", "things", "think", "thinking", "those", "though", "thought", "three", "through", "today",
  "together", "trying", "under", "understand", "until", "using", "usually", "various", "video",
  "wanted", "wants", "watch", "watching", "water", "where", "which", "while", "whole", "whose",
  "within", "without", "woman", "women", "words", "working", "works", "world", "would", "write",
  "wrong", "years", "yesterday", "youre", "podcast", "listen", "listening"
]);

let cues = [];
let activeCueIndex = -1;
let currentSentence = "";
let explainedCache = new Map();
let historyItems = [];
let settings = {
  provider: "free",
  geminiKey: "",
  openaiKey: "",
  level: "simple",
  autoExplain: true,
  pauseOnClick: false
};

// DOM Elements
const videoTitleEl = document.getElementById("videoTitle");
const statusBadgeEl = document.getElementById("statusBadge");
const explainBodyEl = document.getElementById("explainBody");
const explainSentenceBtn = document.getElementById("explainSentenceBtn");
const manualInputEl = document.getElementById("manualInput");
const manualAskBtn = document.getElementById("manualAskBtn");
const transcriptListEl = document.getElementById("transcriptList");
const autoScrollCheck = document.getElementById("autoScrollCheck");
const historyListEl = document.getElementById("historyList");
const historyCountEl = document.getElementById("historyCount");
const clearHistoryBtn = document.getElementById("clearHistoryBtn");

// Settings Elements
const providerSelect = document.getElementById("providerSelect");
const geminiKeyField = document.getElementById("geminiKeyField");
const openaiKeyField = document.getElementById("openaiKeyField");
const geminiKeyInput = document.getElementById("geminiKeyInput");
const openaiKeyInput = document.getElementById("openaiKeyInput");
const levelSelect = document.getElementById("levelSelect");
const autoExplainCheck = document.getElementById("autoExplainCheck");
const pauseOnClickCheck = document.getElementById("pauseOnClickCheck");
const saveSettingsBtn = document.getElementById("saveSettingsBtn");
const saveStatusEl = document.getElementById("saveStatus");

// Tab switching
document.querySelectorAll(".tab").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.remove("active"));
    document.querySelectorAll(".tab-content").forEach((c) => c.classList.remove("active"));
    btn.classList.add("active");
    document.getElementById(`tab-${btn.dataset.tab}`).classList.add("active");
  });
});

function formatTime(sec) {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${m}:${s.toString().padStart(2, "0")}`;
}

function setStatus(state, text) {
  statusBadgeEl.className = `status-badge ${state}`;
  statusBadgeEl.textContent = text;
}

/**
 * Heuristic to detect likely heavy terminology / jargon / acronyms in a sentence.
 */
function isLikelyJargon(rawWord) {
  const clean = rawWord.replace(/[^a-zA-Z0-9-]/g, "");
  if (clean.length < 3) return false;

  // All-caps acronyms (e.g., LLM, API, GDP, mRNA, ROI)
  if (/^[A-Z]{2,}[0-9]*$/.test(clean)) return true;

  const lower = clean.toLowerCase();
  if (COMMON_WORDS.has(lower)) return false;

  // Technical suffixes or longer uncommon words
  const techSuffix = /(ology|ization|isation|metry|nomics|morphism|pathy|genesis|cracy|sphere|ware|chain|metric|thesis|quantum|crypto|neuro|bio)/i;
  if (techSuffix.test(lower)) return true;

  return lower.length >= 9;
}

function extractHeavyTerm(sentence) {
  const words = sentence.split(/\s+/);
  const candidates = words
    .map((w) => w.replace(/[^a-zA-Z0-9-]/g, ""))
    .filter((w) => isLikelyJargon(w));
  return candidates[0] || null;
}

function renderTranscript() {
  if (!cues.length) {
    transcriptListEl.innerHTML = `<div class="empty-transcript">No transcript loaded yet. Play a YouTube video with captions.</div>`;
    return;
  }

  transcriptListEl.innerHTML = "";
  cues.forEach((cue, idx) => {
    const row = document.createElement("div");
    row.className = "cue-row" + (idx === activeCueIndex ? " active" : "");
    row.dataset.index = idx;

    const timeEl = document.createElement("span");
    timeEl.className = "cue-time";
    timeEl.textContent = formatTime(cue.start);
    timeEl.title = "Jump to this moment";
    timeEl.addEventListener("click", () => seekYouTube(cue.start));

    const textEl = document.createElement("div");
    textEl.className = "cue-text";

    cue.text.split(/(\s+)/).forEach((part) => {
      if (/^\s+$/.test(part)) {
        textEl.appendChild(document.createTextNode(part));
      } else {
        const span = document.createElement("span");
        const clean = part.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9-]+$/g, "");
        span.className = "word-chip" + (isLikelyJargon(clean) ? " jargon" : "");
        span.textContent = part;
        span.addEventListener("click", () => {
          if (clean) {
            if (settings.pauseOnClick) sendToActiveTab({ type: "PAUSE_VIDEO" });
            requestExplanation(clean, cue.text);
          }
        });
        textEl.appendChild(span);
      }
    });

    row.appendChild(timeEl);
    row.appendChild(textEl);
    transcriptListEl.appendChild(row);
  });
}

function highlightActiveCue(index) {
  if (index === activeCueIndex) return;
  const prev = transcriptListEl.querySelector(`.cue-row[data-index="${activeCueIndex}"]`);
  if (prev) prev.classList.remove("active");

  activeCueIndex = index;
  const curr = transcriptListEl.querySelector(`.cue-row[data-index="${index}"]`);
  if (curr) {
    curr.classList.add("active");
    if (autoScrollCheck.checked) {
      curr.scrollIntoView({ behavior: "smooth", block: "center" });
    }
  }
}

async function requestExplanation(term, sentence, force = false) {
  const cacheKey = `${settings.provider}:${(term || "").toLowerCase()}:${sentence.slice(0, 60)}`;
  if (!force && explainedCache.has(cacheKey)) {
    renderExplanation(explainedCache.get(cacheKey));
    return;
  }

  explainBodyEl.innerHTML = `<p class="placeholder">Simplifying "${escapeHtml(term || "sentence")}"...</p>`;

  chrome.runtime.sendMessage(
    {
      type: "EXPLAIN_REQUEST",
      payload: { term, sentence, settings }
    },
    (res) => {
      if (chrome.runtime.lastError || !res?.ok) {
        explainBodyEl.innerHTML = `<p class="placeholder">Error: ${escapeHtml(
          res?.error || chrome.runtime.lastError?.message || "Could not explain."
        )}</p>`;
        return;
      }

      const data = res.data;
      explainedCache.set(cacheKey, data);
      renderExplanation(data);
      addToHistory(data);
    }
  );
}

function renderExplanation(data) {
  const term = escapeHtml(data.term || "Explanation");
  const simple = escapeHtml(data.simpleMeaning || "");
  const sentence = escapeHtml(data.sentenceMeaning || "");

  explainBodyEl.innerHTML = `
    <div class="term-title">${term}</div>
    <p class="simple-meaning">${simple}</p>
    ${sentence ? `<div class="sentence-meaning"><strong>In simple words:</strong> ${sentence}</div>` : ""}
  `;
}

function addToHistory(data) {
  if (!data?.term) return;
  const exists = historyItems.some((item) => item.term.toLowerCase() === data.term.toLowerCase());
  if (exists) return;

  historyItems.unshift(data);
  if (historyItems.length > 50) historyItems.pop();
  historyCountEl.textContent = historyItems.length;
  renderHistory();
}

function renderHistory() {
  if (!historyItems.length) {
    historyListEl.innerHTML = `<p class="placeholder">No terms explained yet.</p>`;
    return;
  }

  historyListEl.innerHTML = historyItems
    .map(
      (item) => `
      <div class="history-item">
        <div class="term-title">${escapeHtml(item.term)}</div>
        <p class="simple-meaning">${escapeHtml(item.simpleMeaning)}</p>
        ${item.sentenceMeaning ? `<div class="sentence-meaning">${escapeHtml(item.sentenceMeaning)}</div>` : ""}
      </div>
    `
    )
    .join("");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function sendToActiveTab(message, callback) {
  chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
    const tab = tabs[0];
    if (!tab?.id || !tab.url?.includes("youtube.com")) return;
    chrome.tabs.sendMessage(tab.id, message, (res) => {
      if (!chrome.runtime.lastError && callback) callback(res);
    });
  });
}

function seekYouTube(time) {
  sendToActiveTab({ type: "SEEK_VIDEO", time });
}

// Listen for live updates from YouTube content script
chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type === "VIDEO_CHANGED") {
    videoTitleEl.textContent = msg.title || "Loading video...";
    setStatus("loading", "Loading");
    cues = [];
    activeCueIndex = -1;
    renderTranscript();
  }

  if (msg.type === "TRANSCRIPT_LOADED") {
    videoTitleEl.textContent = msg.title || "YouTube Video";
    setStatus("live", "Listening");
    cues = msg.cues || [];
    renderTranscript();
  }

  if (msg.type === "TRANSCRIPT_STATUS") {
    videoTitleEl.textContent = msg.title || "YouTube Video";
    setStatus("idle", "CC Needed");
    transcriptListEl.innerHTML = `<div class="empty-transcript">${escapeHtml(msg.message)}</div>`;
  }

  if (msg.type === "LIVE_CUE") {
    setStatus("live", "Listening");
    currentSentence = msg.sentence || msg.text || "";
    highlightActiveCue(msg.index);

    if (settings.autoExplain && currentSentence) {
      const heavyTerm = extractHeavyTerm(msg.text || currentSentence);
      if (heavyTerm) {
        requestExplanation(heavyTerm, currentSentence);
      }
    }
  }

  if (msg.type === "LIVE_CAPTION_FALLBACK") {
    setStatus("live", "Live CC");
    currentSentence = msg.sentence || msg.text || "";
    if (settings.autoExplain && currentSentence) {
      const heavyTerm = extractHeavyTerm(currentSentence);
      if (heavyTerm) {
        requestExplanation(heavyTerm, currentSentence);
      }
    }
  }
});

// UI Event Listeners
explainSentenceBtn.addEventListener("click", () => {
  if (!currentSentence) {
    explainBodyEl.innerHTML = `<p class="placeholder">Play the video or type a sentence below to explain it.</p>`;
    return;
  }
  requestExplanation("", currentSentence, true);
});

manualAskBtn.addEventListener("click", () => {
  const val = manualInputEl.value.trim();
  if (!val) return;
  const isSentence = val.split(/\s+/).length > 3;
  requestExplanation(isSentence ? "" : val, isSentence ? val : currentSentence, true);
});

manualInputEl.addEventListener("keydown", (e) => {
  if (e.key === "Enter") manualAskBtn.click();
});

clearHistoryBtn.addEventListener("click", () => {
  historyItems = [];
  historyCountEl.textContent = "0";
  renderHistory();
});

// Settings logic
function updateProviderFields() {
  const p = providerSelect.value;
  geminiKeyField.classList.toggle("hidden", p !== "gemini");
  openaiKeyField.classList.toggle("hidden", p !== "openai");
}

providerSelect.addEventListener("change", updateProviderFields);

saveSettingsBtn.addEventListener("click", () => {
  settings = {
    provider: providerSelect.value,
    geminiKey: geminiKeyInput.value.trim(),
    openaiKey: openaiKeyInput.value.trim(),
    level: levelSelect.value,
    autoExplain: autoExplainCheck.checked,
    pauseOnClick: pauseOnClickCheck.checked
  };
  chrome.storage.local.set({ podplainSettings: settings }, () => {
    saveStatusEl.textContent = "Settings saved!";
    setTimeout(() => (saveStatusEl.textContent = ""), 2000);
  });
});

// Initialize on open
chrome.storage.local.get("podplainSettings", (res) => {
  if (res.podplainSettings) {
    settings = { ...settings, ...res.podplainSettings };
  }
  providerSelect.value = settings.provider;
  geminiKeyInput.value = settings.geminiKey;
  openaiKeyInput.value = settings.openaiKey;
  levelSelect.value = settings.level;
  autoExplainCheck.checked = settings.autoExplain;
  pauseOnClickCheck.checked = settings.pauseOnClick;
  updateProviderFields();
});

sendToActiveTab({ type: "GET_VIDEO_STATE" }, (state) => {
  if (!state) return;
  videoTitleEl.textContent = state.title || "YouTube Video";
  if (state.cues?.length) {
    cues = state.cues;
    setStatus("live", "Listening");
    renderTranscript();
  }
});
