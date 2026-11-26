const URL_REGEX = /(https?:\/\/[^\s<>"'`]+)/gi;
const RECENT_ROOMS_KEY = "swifttalk_recent_rooms";
let audioNotifyCtx = null;

export function showToast(message, type = "info", duration = 3400) {
  const container = document.getElementById("toastContainer");
  if (!container) return;

  const toast = document.createElement("div");
  toast.className = `toast toast-${type}`;
  toast.setAttribute("role", "status");

  const textSpan = document.createElement("span");
  textSpan.className = "toast-msg";
  textSpan.textContent = message;

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "toast-close";
  closeBtn.textContent = "✕";
  closeBtn.addEventListener("click", () => removeToast());

  toast.append(textSpan, closeBtn);
  container.appendChild(toast);

  let dismissed = false;
  function removeToast() {
    if (dismissed) return;
    dismissed = true;
    toast.classList.add("toast-leave");
    setTimeout(() => toast.remove(), 200);
  }

  if (duration > 0) {
    setTimeout(removeToast, duration);
  }
}

export function renderTextWithLinks(container, text) {
  container.textContent = "";
  if (!text) return;

  let lastIndex = 0;
  const matches = text.matchAll(URL_REGEX);

  for (const match of matches) {
    const rawUrl = match[0];
    const start = match.index ?? 0;

    if (start > lastIndex) {
      container.appendChild(document.createTextNode(text.slice(lastIndex, start)));
    }

    let cleanUrl = rawUrl;
    let trailing = "";
    const trailMatch = /[.,!?;:)\]]+$/.exec(cleanUrl);
    if (trailMatch) {
      trailing = trailMatch[0];
      cleanUrl = cleanUrl.slice(0, -trailing.length);
    }

    if (cleanUrl) {
      const a = document.createElement("a");
      a.href = cleanUrl;
      a.textContent = cleanUrl;
      a.target = "_blank";
      a.rel = "noopener noreferrer";
      a.className = "chat-link";
      container.appendChild(a);
    }

    if (trailing) {
      container.appendChild(document.createTextNode(trailing));
    }

    lastIndex = start + rawUrl.length;
  }

  if (lastIndex < text.length) {
    container.appendChild(document.createTextNode(text.slice(lastIndex)));
  }
}

function estimateBase64Bytes(dataUrl) {
  const commaIdx = dataUrl.indexOf(",");
  if (commaIdx === -1) return Infinity;
  const b64 = dataUrl.slice(commaIdx + 1);
  let pad = 0;
  if (b64.endsWith("==")) pad = 2;
  else if (b64.endsWith("=")) pad = 1;
  return Math.floor((b64.length * 3) / 4) - pad;
}

export async function compressImageFile(file, maxDimension = 1280, maxBytes = 1_400_000) {
  if (!file || !file.type || !file.type.startsWith("image/")) {
    throw new Error("INVALID_IMAGE");
  }

  if (file.type === "image/svg+xml") {
    throw new Error("INVALID_IMAGE");
  }

  const rawDataUrl = await new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("INVALID_IMAGE"));
    reader.readAsDataURL(file);
  });

  // Preserve animated GIFs directly if already within size limit
  if (file.type === "image/gif" && estimateBase64Bytes(rawDataUrl) <= maxBytes) {
    return rawDataUrl;
  }

  const img = await new Promise((resolve, reject) => {
    const el = new Image();
    el.onload = () => resolve(el);
    el.onerror = () => reject(new Error("INVALID_IMAGE"));
    el.src = rawDataUrl;
  });

  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;

  if (width > maxDimension || height > maxDimension) {
    const scale = Math.min(maxDimension / width, maxDimension / height);
    width = Math.max(1, Math.round(width * scale));
    height = Math.max(1, Math.round(height * scale));
  }

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("INVALID_IMAGE");
  }

  ctx.drawImage(img, 0, 0, width, height);

  const mimeOut = file.type === "image/png" && estimateBase64Bytes(rawDataUrl) < 400_000
    ? "image/png"
    : "image/jpeg";

  let quality = 0.84;
  let result = mimeOut === "image/png"
    ? canvas.toDataURL("image/png")
    : canvas.toDataURL("image/jpeg", quality);

  while (estimateBase64Bytes(result) > maxBytes && quality > 0.35) {
    quality -= 0.12;
    result = canvas.toDataURL("image/jpeg", quality);
  }

  if (estimateBase64Bytes(result) > maxBytes) {
    throw new Error("IMAGE_TOO_LARGE");
  }

  return result;
}

export function playNotificationSound() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    if (!audioNotifyCtx) {
      audioNotifyCtx = new AudioCtx();
    }
    if (audioNotifyCtx.state === "suspended") {
      audioNotifyCtx.resume().catch(() => {});
    }

    const now = audioNotifyCtx.currentTime;
    const osc = audioNotifyCtx.createOscillator();
    const gain = audioNotifyCtx.createGain();

    osc.type = "sine";
    osc.frequency.setValueAtTime(587.33, now);
    osc.frequency.exponentialRampToValueAtTime(880, now + 0.08);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.06, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.18);

    osc.connect(gain);
    gain.connect(audioNotifyCtx.destination);
    osc.start(now);
    osc.stop(now + 0.2);
  } catch {
    // ignore audio notification errors
  }
}

export function getInitials(name) {
  const clean = String(name || "G").trim();
  if (!clean) return "G";
  const words = clean.split(/\s+/);
  if (words.length >= 2) {
    return (words[0][0] + words[1][0]).toUpperCase();
  }
  return clean.slice(0, 2).toUpperCase();
}

export function formatTime(iso) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}

export function extractRoomId(input) {
  const raw = String(input || "").trim();
  if (!raw) return "";

  try {
    if (/^https?:\/\//i.test(raw)) {
      const url = new URL(raw);
      const parts = url.pathname.split("/").filter(Boolean);
      if (parts[0] === "room" && parts[1]) {
        return parts[1].trim();
      }
      if (parts.length > 0) {
        return parts[parts.length - 1].trim();
      }
    }
  } catch {
    // treat as direct room code
  }

  if (raw.startsWith("/room/")) {
    return raw.slice(6).split("/")[0].trim();
  }
  return raw;
}

export function getRecentRooms() {
  try {
    const raw = localStorage.getItem(RECENT_ROOMS_KEY);
    const parsed = JSON.parse(raw || "[]");
    return Array.isArray(parsed) ? parsed.filter((x) => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function saveRecentRoom(roomId) {
  if (!roomId) return;
  try {
    const list = getRecentRooms().filter((r) => r !== roomId);
    list.unshift(roomId);
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(list.slice(0, 5)));
  } catch {
    // ignore
  }
}

export function removeRecentRoom(roomId) {
  try {
    const list = getRecentRooms().filter((r) => r !== roomId);
    localStorage.setItem(RECENT_ROOMS_KEY, JSON.stringify(list));
  } catch {
    // ignore
  }
}
