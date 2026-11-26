const crypto = require("crypto");

const ROOM_ID_REGEX = /^[a-zA-Z0-9_-]{3,32}$/;
const IMAGE_DATA_URL_REGEX = /^data:image\/(png|jpeg|jpg|webp|gif);base64,([A-Za-z0-9+/=]+)$/;
const ROOM_ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789";

const AVATAR_COLORS = [
  "#2563eb",
  "#7c3aed",
  "#db2777",
  "#ea580c",
  "#059669",
  "#0891b2",
  "#4f46e5",
  "#ca8a04",
  "#dc2626",
  "#0d9488"
];

function normalizeRoomId(input) {
  if (typeof input !== "string") {
    return "";
  }
  return input.trim();
}

function isValidRoomId(roomId) {
  return typeof roomId === "string" && ROOM_ID_REGEX.test(roomId);
}

function generateRoomId(length = 8) {
  const bytes = crypto.randomBytes(length);
  let suffix = "";
  for (let i = 0; i < length; i++) {
    suffix += ROOM_ALPHABET[bytes[i] % ROOM_ALPHABET.length];
  }
  return `st-${suffix}`;
}

function sanitizeText(input, maxLen = 1000) {
  if (typeof input !== "string") {
    return "";
  }

  // Keep newlines for multi-line messages while stripping dangerous control chars
  const normalized = input
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, "")
    .replace(/\n{4,}/g, "\n\n\n")
    .trim();

  return normalized.slice(0, maxLen);
}

function sanitizeNickname(input) {
  if (typeof input !== "string") {
    return "Guest";
  }

  const cleaned = input
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 30);

  return cleaned || "Guest";
}

function hashPassword(password) {
  if (typeof password !== "string" || !password) {
    return null;
  }
  const salt = crypto.randomBytes(16).toString("hex");
  const derived = crypto.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${derived}`;
}

function verifyPassword(password, storedHash) {
  if (!storedHash) {
    return true;
  }
  if (typeof password !== "string" || typeof storedHash !== "string") {
    return false;
  }

  const parts = storedHash.split(":");
  if (parts.length !== 2) {
    return false;
  }

  const [salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }

  try {
    const expectedBuf = Buffer.from(expectedHex, "hex");
    const actualBuf = crypto.scryptSync(password, salt, 64);
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }
    return crypto.timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

function validateImageDataUrl(dataUrl, maxBytes) {
  if (typeof dataUrl !== "string" || !dataUrl) {
    return null;
  }

  const match = IMAGE_DATA_URL_REGEX.exec(dataUrl);
  if (!match) {
    return null;
  }

  const base64Data = match[2];
  let padding = 0;
  if (base64Data.endsWith("==")) padding = 2;
  else if (base64Data.endsWith("=")) padding = 1;

  const byteLength = Math.floor((base64Data.length * 3) / 4) - padding;
  if (byteLength <= 0 || byteLength > maxBytes) {
    return null;
  }

  return dataUrl;
}

function getUserColor(seed) {
  const str = String(seed || "Guest");
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_COLORS[hash % AVATAR_COLORS.length];
}

class SocketRateLimiter {
  constructor() {
    this.buckets = new Map();
  }

  allow(socketId, action, maxCount, windowMs) {
    const key = `${socketId}:${action}`;
    const now = Date.now();
    const cutoff = now - windowMs;

    let timestamps = this.buckets.get(key);
    if (!timestamps) {
      timestamps = [];
      this.buckets.set(key, timestamps);
    }

    while (timestamps.length > 0 && timestamps[0] <= cutoff) {
      timestamps.shift();
    }

    if (timestamps.length >= maxCount) {
      return false;
    }

    timestamps.push(now);
    return true;
  }

  clear(socketId) {
    const prefix = `${socketId}:`;
    for (const key of this.buckets.keys()) {
      if (key.startsWith(prefix)) {
        this.buckets.delete(key);
      }
    }
  }
}

module.exports = {
  ROOM_ID_REGEX,
  normalizeRoomId,
  isValidRoomId,
  generateRoomId,
  sanitizeText,
  sanitizeNickname,
  hashPassword,
  verifyPassword,
  validateImageDataUrl,
  getUserColor,
  SocketRateLimiter
};
