// Background service worker for PodPlain

chrome.sidePanel
  .setPanelBehavior({ openPanelOnActionClick: true })
  .catch((error) => console.error("SidePanel behavior error:", error));

// Relay messages between YouTube content script and Side Panel
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === "EXPLAIN_REQUEST") {
    handleExplainRequest(message.payload)
      .then((result) => sendResponse({ ok: true, data: result }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true; // keep channel open for async response
  }

  if (message.type === "FETCH_TRANSCRIPT") {
    fetchYouTubeTranscript(message.videoId)
      .then((cues) => sendResponse({ ok: true, cues }))
      .catch((err) => sendResponse({ ok: false, error: err.message }));
    return true;
  }
});

/**
 * Fetch YouTube caption tracks directly from the watch page HTML
 * so the extension works even when CC is turned off in the player.
 */
async function fetchYouTubeTranscript(videoId) {
  if (!videoId) throw new Error("Missing videoId");

  const res = await fetch(`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`);
  const html = await res.text();

  const match = html.match(/"captionTracks":(\[.*?\])/);
  if (!match) {
    throw new Error("No captions/subtitles found for this video.");
  }

  let tracks;
  try {
    tracks = JSON.parse(match[1]);
  } catch {
    throw new Error("Failed to parse caption tracks.");
  }

  if (!tracks || tracks.length === 0) {
    throw new Error("No caption tracks available.");
  }

  // Prefer manual English, then auto-generated English, then first available
  const track =
    tracks.find((t) => t.languageCode?.startsWith("en") && t.kind !== "asr") ||
    tracks.find((t) => t.languageCode?.startsWith("en")) ||
    tracks[0];

  const json3Url = `${track.baseUrl}&fmt=json3`;
  const capRes = await fetch(json3Url);
  const capData = await capRes.json();

  const cues = [];
  if (capData && Array.isArray(capData.events)) {
    for (const ev of capData.events) {
      if (!ev.segs) continue;
      const text = ev.segs
        .map((s) => s.utf8 || "")
        .join("")
        .replace(/\s+/g, " ")
        .trim();
      if (!text || text === "\n") continue;

      const startSec = (ev.tStartMs || 0) / 1000;
      const durationSec = (ev.dDurationMs || 3000) / 1000;
      cues.push({
        start: startSec,
        end: startSec + durationSec,
        text
      });
    }
  }

  return cues;
}

/**
 * Explain a term or sentence using configured provider:
 * - "gemini": Google Gemini API
 * - "openai": OpenAI-compatible API
 * - "free": Free built-in Dictionary + Wikipedia plain-English lookup
 */
async function handleExplainRequest({ term, sentence, settings }) {
  const provider = settings?.provider || "free";
  const level = settings?.level || "simple";

  if (provider === "gemini" && settings?.geminiKey) {
    return await explainWithGemini({ term, sentence, level, apiKey: settings.geminiKey });
  }

  if (provider === "openai" && settings?.openaiKey) {
    return await explainWithOpenAI({ term, sentence, level, apiKey: settings.openaiKey });
  }

  return await explainFreeFallback({ term, sentence });
}

function buildPrompt(term, sentence, level) {
  const styleGuide =
    level === "eli12"
      ? "Explain like I am 12 years old. Use everyday analogies and zero jargon."
      : level === "detailed"
      ? "Explain clearly in simple words, and include a brief real-world example."
      : "Explain in 1-2 short, super simple sentences anyone can understand.";

  if (term && sentence) {
    return `You are helping someone watching a podcast who got stuck on heavy terminology.
Sentence from podcast: "${sentence}"
Term to explain: "${term}"

${styleGuide}
Return ONLY valid JSON with this exact shape:
{
  "term": "${term}",
  "simpleMeaning": "Simple plain-English definition of the term",
  "sentenceMeaning": "What the whole sentence means in simple everyday words"
}`;
  }

  return `You are helping someone watching a podcast who got stuck on a complex sentence.
Sentence from podcast: "${sentence}"

${styleGuide}
Identify the 1-2 heaviest/most technical terms in the sentence (if any) and explain the whole sentence in simple words.
Return ONLY valid JSON with this exact shape:
{
  "term": "heaviest term or key phrase",
  "simpleMeaning": "Simple plain-English definition of that term",
  "sentenceMeaning": "What the whole sentence means in simple everyday words"
}`;
}

async function explainWithGemini({ term, sentence, level, apiKey }) {
  const prompt = buildPrompt(term, sentence, level);
  const url = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(
    apiKey
  )}`;

  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        temperature: 0.3,
        responseMimeType: "application/json"
      }
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 120)}`);
  }

  const data = await res.json();
  const raw = data?.candidates?.[0]?.content?.parts?.[0]?.text || "{}";
  return JSON.parse(raw);
}

async function explainWithOpenAI({ term, sentence, level, apiKey }) {
  const prompt = buildPrompt(term, sentence, level);
  const res = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${apiKey}`
    },
    body: JSON.stringify({
      model: "gpt-4o-mini",
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [{ role: "user", content: prompt }]
    })
  });

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`OpenAI API error (${res.status}): ${errText.slice(0, 120)}`);
  }

  const data = await res.json();
  const raw = data?.choices?.[0]?.message?.content || "{}";
  return JSON.parse(raw);
}

async function explainFreeFallback({ term, sentence }) {
  const target = (term || "").trim();
  if (!target) {
    return {
      term: "Sentence Context",
      simpleMeaning: "Add a free Gemini API key in Settings for full sentence-by-sentence AI translation.",
      sentenceMeaning: sentence || ""
    };
  }

  // Try Wikipedia summary first (great for technical terms, concepts, acronyms)
  try {
    const wikiUrl = `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(target)}`;
    const wikiRes = await fetch(wikiUrl);
    if (wikiRes.ok) {
      const wiki = await wikiRes.json();
      if (wiki.extract && wiki.type !== "disambiguation") {
        const shortExtract = wiki.extract.split(". ").slice(0, 2).join(". ") + ".";
        return {
          term: wiki.title || target,
          simpleMeaning: shortExtract,
          sentenceMeaning: sentence
            ? `In this part of the podcast: "${sentence}"`
            : "Looked up via Wikipedia."
        };
      }
    }
  } catch {
    // fall through to dictionary API
  }

  // Try Free Dictionary API
  try {
    const dictUrl = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(target)}`;
    const dictRes = await fetch(dictUrl);
    if (dictRes.ok) {
      const entries = await dictRes.json();
      const def = entries?.[0]?.meanings?.[0]?.definitions?.[0]?.definition;
      if (def) {
        return {
          term: target,
          simpleMeaning: def,
          sentenceMeaning: sentence
            ? `Heard in: "${sentence}"`
            : "Looked up via Free Dictionary."
        };
      }
    }
  } catch {
    // fall through
  }

  return {
    term: target,
    simpleMeaning: `Could not find a quick offline definition for "${target}". Try adding a free Gemini API key in Settings for AI-powered explanations.`,
    sentenceMeaning: sentence || ""
  };
}
