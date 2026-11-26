function toPositiveInt(value, fallback) {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.floor(num) : fallback;
}

function toTrustProxy(value, fallback = 1) {
  if (value === undefined || value === null || value === "") {
    return fallback;
  }
  if (value === "true") return true;
  if (value === "false") return false;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.floor(num) : fallback;
}

function buildIceServers(env) {
  const servers = [
    { urls: "stun:stun.l.google.com:19302" },
    { urls: "stun:stun1.l.google.com:19302" }
  ];

  const turnUrlsRaw = (env.TURN_URLS || "").trim();
  if (turnUrlsRaw) {
    const urls = turnUrlsRaw
      .split(",")
      .map((u) => u.trim())
      .filter(Boolean);

    if (urls.length > 0) {
      const turnEntry = { urls };
      if (env.TURN_USERNAME) turnEntry.username = env.TURN_USERNAME;
      if (env.TURN_CREDENTIAL) turnEntry.credential = env.TURN_CREDENTIAL;
      servers.push(turnEntry);
    }
  }

  return servers;
}

function createConfig(overrides = {}) {
  const env = process.env;
  const base = {
    PORT: toPositiveInt(env.PORT, 3001),
    NODE_ENV: env.NODE_ENV || "development",
    CORS_ORIGIN: (env.CORS_ORIGIN || "*").trim() || "*",
    TRUST_PROXY: toTrustProxy(env.TRUST_PROXY, 1),
    ROOM_TTL_MS: toPositiveInt(env.ROOM_TTL_MS, 2 * 60 * 60 * 1000),
    MAX_ROOMS: toPositiveInt(env.MAX_ROOMS, 500),
    MAX_USERS_PER_ROOM: toPositiveInt(env.MAX_USERS_PER_ROOM, 50),
    MAX_MESSAGES_PER_ROOM: toPositiveInt(env.MAX_MESSAGES_PER_ROOM, 200),
    MAX_MESSAGE_LENGTH: toPositiveInt(env.MAX_MESSAGE_LENGTH, 1000),
    MAX_IMAGE_BYTES: toPositiveInt(env.MAX_IMAGE_BYTES, 1500000),
    MESSAGE_COOLDOWN_MS: toPositiveInt(env.MESSAGE_COOLDOWN_MS, 350),
    REDIS_URL: (env.REDIS_URL || "").trim(),
    ICE_SERVERS: buildIceServers(env)
  };

  return { ...base, ...overrides };
}

module.exports = {
  createConfig,
  config: createConfig()
};
