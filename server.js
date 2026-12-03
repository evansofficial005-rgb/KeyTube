require("dotenv").config();
const express = require("express");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const PUBLIC_DIR = path.join(__dirname, "public");

const SUPADATA_API_KEY = (process.env.SUPADATA_API_KEY || "").trim();
const TRANSCRIPT_API_KEY = (process.env.TRANSCRIPT_API_KEY || "").trim();

const cueCache = new Map();

app.use(express.static(PUBLIC_DIR));

function cleanCaptionText(raw) {
  return String(raw || "")
    .replace(/<[^>]*>/g, " ")
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

function buildCues(segments, maxChars = 72) {
  const cues = [];
  let parts = [];
  let cueStart = null;
  let cueEnd = 0;

  for (const seg of segments) {
    const txt = cleanCaptionText(seg.text);
    if (!txt) continue;

    const start = Number(seg.start || 0);
    const duration = Math.max(0.5, Number(seg.duration || 2));
    const end = start + duration;

    if (cueStart === null) cueStart = start;

    const merged = [...parts, txt].join(" ").trim();
    if (parts.length > 0 && merged.length > maxChars) {
      cues.push({
        start: Number(cueStart.toFixed(2)),
        end: Number(Math.max(cueStart + 1.5, cueEnd).toFixed(2)),
        text: parts.join(" ")
      });
      parts = [txt];
      cueStart = start;
      cueEnd = end;
    } else {
      parts.push(txt);
      cueEnd = end;
    }
  }

  if (parts.length > 0 && cueStart !== null) {
    cues.push({
      start: Number(cueStart.toFixed(2)),
      end: Number(Math.max(cueStart + 1.5, cueEnd).toFixed(2)),
      text: parts.join(" ")
    });
  }

  return cues;
}

function isEnglishLang(lang) {
  return !lang || String(lang).trim().toLowerCase().startsWith("en");
}

async function fetchFromSupadata(videoId) {
  const youtubeUrl = `https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`;
  const endpoint = `https://api.supadata.ai/v1/transcript?url=${encodeURIComponent(youtubeUrl)}&lang=en&text=false&mode=native`;

  const res = await fetch(endpoint, {
    headers: { "x-api-key": SUPADATA_API_KEY },
    signal: AbortSignal.timeout(25000)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || data.error || `Supadata HTTP ${res.status}`);
  }

  if (data.lang && !isEnglishLang(data.lang)) {
    throw new Error(`No English captions available (received "${data.lang}")`);
  }

  const list = Array.isArray(data.content)
    ? data.content
    : Array.isArray(data.transcript)
      ? data.transcript
      : [];

  if (list.length === 0) {
    throw new Error("Supadata returned no English caption segments for this video");
  }

  const segments = list.map((item) => ({
    start: Number(item.offset ?? item.start ?? 0) / (item.offset !== undefined ? 1000 : 1),
    duration: Math.max(
      0.5,
      Number(item.duration ?? 2000) / (item.offset !== undefined ? 1000 : 1)
    ),
    text: item.text || ""
  }));

  return buildCues(segments);
}

async function fetchFromTranscriptApi(videoId) {
  const endpoint = `https://transcriptapi.com/api/v2/youtube/transcript?video_url=${encodeURIComponent(videoId)}&lang=en&format=json`;

  const res = await fetch(endpoint, {
    headers: { Authorization: `Bearer ${TRANSCRIPT_API_KEY}` },
    signal: AbortSignal.timeout(25000)
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.detail || data.error || `TranscriptAPI HTTP ${res.status}`);
  }

  if (data.lang && !isEnglishLang(data.lang)) {
    throw new Error(`No English captions available (received "${data.lang}")`);
  }

  if (!Array.isArray(data.transcript) || data.transcript.length === 0) {
    throw new Error("TranscriptAPI returned no English caption segments for this video");
  }

  const segments = data.transcript.map((item) => ({
    start: Number(item.start || 0),
    duration: Math.max(0.5, Number(item.duration || 2)),
    text: item.text || ""
  }));

  return buildCues(segments);
}

app.get("/api/transcript", async (req, res) => {
  const videoId = String(req.query.videoId || "").trim();
  if (!/^[a-zA-Z0-9_-]{11}$/.test(videoId)) {
    return res.status(400).json({ error: "Invalid YouTube video ID" });
  }

  if (cueCache.has(videoId)) {
    return res.json({ videoId, cues: cueCache.get(videoId), cached: true });
  }

  if (!SUPADATA_API_KEY && !TRANSCRIPT_API_KEY) {
    return res.status(500).json({
      error: "Missing API key — set SUPADATA_API_KEY or TRANSCRIPT_API_KEY in .env"
    });
  }

  try {
    const cues = SUPADATA_API_KEY
      ? await fetchFromSupadata(videoId)
      : await fetchFromTranscriptApi(videoId);

    if (!cues.length) {
      return res.status(404).json({ error: "No English caption lines found for this video" });
    }

    cueCache.set(videoId, cues);
    return res.json({ videoId, cues });
  } catch (err) {
    console.error(`[transcript error for ${videoId}]:`, err.message);
    return res.status(404).json({ error: err.message || "English captions unavailable" });
  }
});

app.get("/", (req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "index.html"));
});

app.listen(PORT, "127.0.0.1", () => {
  console.log(`KeyTube server running at http://127.0.0.1:${PORT}`);
});