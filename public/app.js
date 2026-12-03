const $ = (id) => document.getElementById(id);

const searchForm = $("search-form");
const searchInput = $("search-input");
const statusNote = $("status-note");

const hudWpm = $("hud-wpm");
const hudAcc = $("hud-acc");
const hudLine = $("hud-line");
const hudPace = $("hud-pace");
const restartBtn = $("restart-btn");
const passageBox = $("passage-box");
const nextPreview = $("next-preview");

const keyboardMap = $("keyboard-map");
const fingerPrompt = $("finger-prompt");

// 1. Finger Positioning Map & Keyboard Renderer
const KEYBOARD_ROWS = [
  [
    { key: "1", finger: "pinky", hand: "Left Pinky" },
    { key: "2", finger: "ring", hand: "Left Ring" },
    { key: "3", finger: "middle", hand: "Left Middle" },
    { key: "4", finger: "index", hand: "Left Index" },
    { key: "5", finger: "index", hand: "Left Index" },
    { key: "6", finger: "index", hand: "Right Index" },
    { key: "7", finger: "index", hand: "Right Index" },
    { key: "8", finger: "middle", hand: "Right Middle" },
    { key: "9", finger: "ring", hand: "Right Ring" },
    { key: "0", finger: "pinky", hand: "Right Pinky" }
  ],
  [
    { key: "q", finger: "pinky", hand: "Left Pinky" },
    { key: "w", finger: "ring", hand: "Left Ring" },
    { key: "e", finger: "middle", hand: "Left Middle" },
    { key: "r", finger: "index", hand: "Left Index" },
    { key: "t", finger: "index", hand: "Left Index" },
    { key: "y", finger: "index", hand: "Right Index" },
    { key: "u", finger: "index", hand: "Right Index" },
    { key: "i", finger: "middle", hand: "Right Middle" },
    { key: "o", finger: "ring", hand: "Right Ring" },
    { key: "p", finger: "pinky", hand: "Right Pinky" }
  ],
  [
    { key: "a", finger: "pinky", hand: "Left Pinky" },
    { key: "s", finger: "ring", hand: "Left Ring" },
    { key: "d", finger: "middle", hand: "Left Middle" },
    { key: "f", finger: "index", hand: "Left Index", home: true },
    { key: "g", finger: "index", hand: "Left Index" },
    { key: "h", finger: "index", hand: "Right Index" },
    { key: "j", finger: "index", hand: "Right Index", home: true },
    { key: "k", finger: "middle", hand: "Right Middle" },
    { key: "l", finger: "ring", hand: "Right Ring" },
    { key: ";", finger: "pinky", hand: "Right Pinky" },
    { key: "'", finger: "pinky", hand: "Right Pinky" }
  ],
  [
    { key: "z", finger: "pinky", hand: "Left Pinky" },
    { key: "x", finger: "ring", hand: "Left Ring" },
    { key: "c", finger: "middle", hand: "Left Middle" },
    { key: "v", finger: "index", hand: "Left Index" },
    { key: "b", finger: "index", hand: "Left Index" },
    { key: "n", finger: "index", hand: "Right Index" },
    { key: "m", finger: "index", hand: "Right Index" },
    { key: ",", finger: "middle", hand: "Right Middle" },
    { key: ".", finger: "ring", hand: "Right Ring" },
    { key: "/", finger: "pinky", hand: "Right Pinky" }
  ],
  [{ key: " ", label: "SPACE", finger: "thumb", hand: "Either Thumb", space: true }]
];

const FINGER_LOOKUP = {};
KEYBOARD_ROWS.flat().forEach((item) => { FINGER_LOOKUP[item.key] = item; });

function renderKeyboardInto(containerEl) {
  if (!containerEl) return;
  containerEl.innerHTML = "";
  KEYBOARD_ROWS.forEach((row) => {
    const rowEl = document.createElement("div");
    rowEl.className = "kb-row";
    row.forEach((item) => {
      const cap = document.createElement("div");
      cap.className = "key-cap";
      if (item.home) cap.classList.add("home-bump");
      if (item.space) cap.classList.add("space-key");
      cap.dataset.key = item.key;
      cap.dataset.finger = item.finger;
      cap.textContent = item.label || item.key.toUpperCase();
      rowEl.appendChild(cap);
    });
    containerEl.appendChild(rowEl);
  });
}

function updateFingerHighlight(containerEl, badgeEl, char) {
  if (!containerEl || !badgeEl) return;
  containerEl.querySelectorAll(".key-cap.active-key").forEach((el) => el.classList.remove("active-key"));
  if (!char) {
    badgeEl.textContent = "Complete!";
    return;
  }
  const normalized = char.toLowerCase();
  const shiftNeeded = char !== normalized && /[A-Z]/.test(char);
  const info = FINGER_LOOKUP[normalized];
  const keyEl = containerEl.querySelector(`.key-cap[data-key="${CSS.escape(normalized)}"]`);
  if (keyEl) keyEl.classList.add("active-key");

  const label = char === " " ? "SPACE" : char;
  badgeEl.textContent = `"${label}" → ${info ? info.hand : "Standard Finger"}${shiftNeeded ? " + Shift" : ""}`;
}

renderKeyboardInto(keyboardMap);

// 2. YouTube Trainer (Automatic Cues + Pause Until Line Done -> Advance Next)
let activeVideo = {
  id: "NV3sBlRgzTI",
  title: "First Principles Thinking",
  videoId: "NV3sBlRgzTI",
  cues: [
    { start: 0, end: 8, text: "I think it is important to reason from first principles" },
    { start: 8, end: 16, text: "rather than by analogy in everything you build." },
    { start: 16, end: 24, text: "Boil things down to their most fundamental truths." }
  ]
};

let cues = activeVideo.cues;
let cueIndex = 0;
let targetChars = [];
let cursorIndex = 0;
let correctCount = 0;
let totalTyped = 0;
let startTime = null;
let lastPlayCommandTime = 0;
let waitingForLineCompletion = false;

let ytPlayer = null;
let isPlayerReady = false;
let paceTimer = null;
let apiScriptInjected = false;

function extractVideoId(input) {
  const trimmed = input.trim();
  if (/^[a-zA-Z0-9_-]{11}$/.test(trimmed)) return trimmed;
  const match = trimmed.match(
    /(?:youtube\.com\/(?:watch\?v=|embed\/|shorts\/|live\/)|youtu\.be\/)([a-zA-Z0-9_-]{11})/
  );
  return match ? match[1] : null;
}

function ensureYouTubeApiLoaded() {
  if (window.YT && typeof window.YT.Player === "function") return;
  if (apiScriptInjected) return;
  apiScriptInjected = true;
  const tag = document.createElement("script");
  tag.src = "https://www.youtube.com/iframe_api";
  document.head.appendChild(tag);
}

function createOrUpdatePlayer(videoId, startSeconds = 0) {
  ensureYouTubeApiLoaded();

  if (isPlayerReady && ytPlayer && typeof ytPlayer.cueVideoById === "function") {
    ytPlayer.cueVideoById({ videoId, startSeconds });
    return;
  }

  if (window.YT && typeof window.YT.Player === "function") {
    if (ytPlayer && typeof ytPlayer.destroy === "function") {
      ytPlayer.destroy();
      ytPlayer = null;
      isPlayerReady = false;
    }
    const vault = document.querySelector(".player-vault");
    if (vault && !$("yt-player")) {
      const div = document.createElement("div");
      div.id = "yt-player";
      vault.appendChild(div);
    }
    ytPlayer = new YT.Player("yt-player", {
      videoId,
      playerVars: {
        start: Math.floor(startSeconds),
        cc_load_policy: 1,
        rel: 0,
        modestbranding: 1
      },
      events: {
        onReady: () => {
          isPlayerReady = true;
          ytPlayer.cueVideoById({ videoId, startSeconds });
        }
      }
    });
  } else {
    setTimeout(() => createOrUpdatePlayer(videoId, startSeconds), 300);
  }
}

window.onYouTubeIframeAPIReady = () => {
  createOrUpdatePlayer(activeVideo.videoId, activeVideo.cues?.[0]?.start || 0);
};

function playVideoNow() {
  if (!isPlayerReady || !ytPlayer || typeof ytPlayer.playVideo !== "function") return;
  const now = performance.now();
  if (now - lastPlayCommandTime < 250) return;
  lastPlayCommandTime = now;
  try {
    ytPlayer.playVideo();
  } catch {}
}

function pauseVideoNow() {
  if (!isPlayerReady || !ytPlayer || typeof ytPlayer.pauseVideo !== "function") return;
  try {
    if (typeof ytPlayer.getPlayerState === "function" && ytPlayer.getPlayerState() === 1) {
      ytPlayer.pauseVideo();
    }
  } catch {}
}

function setPaceStatus(text, isOk) {
  if (!hudPace) return;
  hudPace.textContent = text;
  hudPace.className = isOk ? "pace-ok" : "pace-behind";
}

function startCaptionGateLoop() {
  clearInterval(paceTimer);
  paceTimer = setInterval(() => {
    updateStats();

    if (!isPlayerReady || !ytPlayer || typeof ytPlayer.getCurrentTime !== "function") return;
    const currentCue = cues[cueIndex];
    if (!currentCue) return;

    const now = ytPlayer.getCurrentTime();
    const lineFinished = cursorIndex >= targetChars.length;

    if (!lineFinished && now >= currentCue.end) {
      waitingForLineCompletion = true;
      pauseVideoNow();
      setPaceStatus("PAUSED — FINISH THIS LINE TO GO NEXT", false);
      return;
    }

    if (!waitingForLineCompletion) {
      setPaceStatus(lineFinished ? "LINE DONE — NEXT READY" : "TYPE LINE — PAUSES AT END", true);
    }
  }, 120);
}

function loadSession(videoId, newCues, mountPlayer = true) {
  cues = newCues && newCues.length ? newCues : [{ start: 0, end: 15, text: "Type this line to advance." }];
  cueIndex = 0;
  correctCount = 0;
  totalTyped = 0;
  startTime = null;
  waitingForLineCompletion = false;

  setPaceStatus("TYPE LINE — PAUSES AT END", true);
  loadCueLine(0, false);
  if (mountPlayer) {
    createOrUpdatePlayer(videoId, cues[0].start || 0);
  }
  startCaptionGateLoop();
}

function loadCueLine(index, shouldSeekToStart = false) {
  cueIndex = index;
  const currentCue = cues[cueIndex];
  if (!currentCue) return;

  targetChars = currentCue.text.split("");
  cursorIndex = 0;
  waitingForLineCompletion = false;

  if (hudLine) hudLine.textContent = `${cueIndex + 1} / ${cues.length}`;
  if (nextPreview) {
    nextPreview.textContent = cues[cueIndex + 1] ? `Next: ${cues[cueIndex + 1].text}` : "Final caption line";
  }

  renderPassage();
  updateFingerHighlight(keyboardMap, fingerPrompt, targetChars[0]);

  if (shouldSeekToStart && isPlayerReady && ytPlayer && typeof ytPlayer.seekTo === "function") {
    try {
      ytPlayer.seekTo(currentCue.start || 0, true);
    } catch {}
  }
}

function renderPassage() {
  if (!passageBox) return;
  passageBox.innerHTML = "";
  targetChars.forEach((char, idx) => {
    const span = document.createElement("span");
    span.className = "char";
    if (idx === 0) span.classList.add("current");
    span.textContent = char;
    passageBox.appendChild(span);
  });
}

function updateStats() {
  const acc = totalTyped === 0 ? 100 : Math.round((correctCount / totalTyped) * 100);
  let wpm = 0;
  if (startTime && correctCount > 0) {
    const mins = (performance.now() - startTime) / 60000;
    if (mins > 0) wpm = Math.round(correctCount / 5 / mins);
  }
  if (hudWpm) hudWpm.textContent = wpm;
  if (hudAcc) hudAcc.textContent = `${acc}%`;
}

function advanceToNextCaptionLine() {
  waitingForLineCompletion = false;
  if (cueIndex + 1 < cues.length) {
    const nextIdx = cueIndex + 1;
    const nextCue = cues[nextIdx];
    loadCueLine(nextIdx, false);
    if (isPlayerReady && ytPlayer && typeof ytPlayer.seekTo === "function" && typeof nextCue.start === "number") {
      try {
        ytPlayer.seekTo(nextCue.start, true);
      } catch {}
    }
    setPaceStatus("NEXT LINE — TYPE TO PLAY", true);
    playVideoNow();
  } else {
    updateFingerHighlight(keyboardMap, fingerPrompt, null);
    setPaceStatus("ALL CAPTIONS COMPLETE", true);
  }
}

function handleTrainerKey(key) {
  if (!passageBox) return;
  const spans = passageBox.querySelectorAll(".char");
  if (cursorIndex >= targetChars.length) return;

  if (key === "Backspace") {
    if (cursorIndex === 0) return;
    if (!startTime) startTime = performance.now();

    spans[cursorIndex]?.classList.remove("current");
    cursorIndex--;
    if (spans[cursorIndex]?.classList.contains("correct")) {
      correctCount = Math.max(0, correctCount - 1);
    }
    spans[cursorIndex]?.classList.remove("correct", "incorrect");
    spans[cursorIndex]?.classList.add("current");
    updateStats();
    updateFingerHighlight(keyboardMap, fingerPrompt, targetChars[cursorIndex]);
    return;
  }

  if (key.length !== 1) return;
  if (!startTime) startTime = performance.now();

  if (!waitingForLineCompletion) {
    playVideoNow();
  }

  totalTyped++;
  spans[cursorIndex]?.classList.remove("current");

  if (key === targetChars[cursorIndex]) {
    spans[cursorIndex]?.classList.add("correct");
    correctCount++;
  } else {
    spans[cursorIndex]?.classList.add("incorrect");
  }

  cursorIndex++;
  updateStats();

  if (cursorIndex < targetChars.length) {
    spans[cursorIndex]?.classList.add("current");
    updateFingerHighlight(keyboardMap, fingerPrompt, targetChars[cursorIndex]);
  } else {
    advanceToNextCaptionLine();
  }
}

async function autoFetchCues(videoId) {
  if (statusNote) statusNote.textContent = "Loading automatic cues...";
  try {
    const res = await fetch(`/api/transcript?videoId=${encodeURIComponent(videoId)}`);
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data.error || `HTTP ${res.status}`);
    }
    if (Array.isArray(data.cues) && data.cues.length > 0) {
      activeVideo = { ...activeVideo, cues: data.cues };
      loadSession(videoId, data.cues, false);
      if (statusNote) {
        statusNote.textContent = `Loaded ${data.cues.length} automatic cues — type each line to go next.`;
      }
      return;
    }
    throw new Error("No cues returned");
  } catch (err) {
    if (statusNote) {
      statusNote.textContent = `Automatic cues unavailable (${err.message}).`;
    }
  }
}

// Unified Keyboard Listener
document.addEventListener("keydown", (e) => {
  const tag = document.activeElement ? document.activeElement.tagName : "";
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
  if (e.ctrlKey || e.metaKey || e.altKey) return;

  if (e.key === "Backspace" || e.key.length === 1) {
    e.preventDefault();
    handleTrainerKey(e.key);
  }
});

restartBtn?.addEventListener("click", () => {
  loadSession(activeVideo.videoId, cues);
});

searchForm?.addEventListener("submit", (e) => {
  e.preventDefault();
  const input = searchInput?.value.trim();
  if (!input) return;
  const videoId = extractVideoId(input);

  if (!videoId) {
    window.open(`https://www.youtube.com/results?search_query=${encodeURIComponent(input)}`, "_blank");
    if (statusNote) statusNote.textContent = "Opened YouTube search — paste a video link here.";
    return;
  }

  activeVideo = {
    id: videoId,
    title: `YouTube (${videoId})`,
    videoId,
    cues: [{ start: 0, end: 15, text: "Loading cues..." }]
  };

  loadSession(videoId, activeVideo.cues, true);
  autoFetchCues(videoId);
});

// Initial render
ensureYouTubeApiLoaded();
loadCueLine(0, false);
startCaptionGateLoop();

const footerYear = $("footer-year");
if (footerYear) {
  footerYear.textContent = String(new Date().getFullYear());
}
