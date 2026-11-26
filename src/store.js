const Redis = require("ioredis");

const REDIS_ROOM_PREFIX = "swifttalk:room:";
const MAX_DISTINCT_REACTIONS = 12;

class RoomStore {
  constructor(config) {
    this.config = config;
    this.rooms = new Map();
    this.participants = new Map();
    this.redis = null;
    this.storageMode = "memory";
  }

  async init() {
    if (!this.config.REDIS_URL) {
      this.storageMode = "memory";
      return;
    }

    const client = new Redis(this.config.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      connectTimeout: 3000,
      retryStrategy: null
    });

    client.on("error", (err) => {
      if (this.storageMode === "redis") {
        console.warn("[RoomStore] Redis error:", err.message);
      }
    });

    try {
      await client.connect();
      await client.ping();
      this.redis = client;
      this.storageMode = "redis";
      console.log("[RoomStore] Connected to Redis persistence.");
    } catch (err) {
      console.warn(`[RoomStore] Redis unavailable (${err.message}). Falling back to in-memory store.`);
      try {
        client.disconnect();
      } catch {
        // ignore disconnect errors
      }
      this.redis = null;
      this.storageMode = "memory";
    }
  }

  async close() {
    if (this.redis) {
      try {
        await this.redis.quit();
      } catch {
        try {
          this.redis.disconnect();
        } catch {
          // ignore
        }
      }
      this.redis = null;
    }
  }

  getStorageMode() {
    return this.storageMode;
  }

  _redisKey(roomId) {
    return `${REDIS_ROOM_PREFIX}${roomId}`;
  }

  async _loadRoom(roomId) {
    const cached = this.rooms.get(roomId);
    if (cached) {
      return cached;
    }

    if (this.redis) {
      try {
        const raw = await this.redis.get(this._redisKey(roomId));
        if (raw) {
          const parsed = JSON.parse(raw);
          this.rooms.set(roomId, parsed);
          return parsed;
        }
      } catch (err) {
        console.warn(`[RoomStore] Failed reading room ${roomId} from Redis:`, err.message);
      }
    }

    return null;
  }

  async _saveRoom(roomId, roomState) {
    this.rooms.set(roomId, roomState);

    if (this.redis) {
      try {
        await this.redis.set(
          this._redisKey(roomId),
          JSON.stringify(roomState),
          "PX",
          this.config.ROOM_TTL_MS
        );
      } catch (err) {
        console.warn(`[RoomStore] Failed saving room ${roomId} to Redis:`, err.message);
      }
    }
  }

  async roomExists(roomId) {
    const existing = await this._loadRoom(roomId);
    return existing !== null;
  }

  async getRoom(roomId) {
    return this._loadRoom(roomId);
  }

  async createRoom(roomId, { passwordHash = null } = {}) {
    const existing = await this._loadRoom(roomId);
    if (existing) {
      const err = new Error("Room already exists");
      err.code = "ROOM_EXISTS";
      throw err;
    }

    if (this.rooms.size >= this.config.MAX_ROOMS) {
      await this.cleanupExpiredRooms();
      if (this.rooms.size >= this.config.MAX_ROOMS) {
        const err = new Error("Server room capacity reached");
        err.code = "MAX_ROOMS_REACHED";
        throw err;
      }
    }

    const now = Date.now();
    const roomState = {
      roomId,
      passwordHash: passwordHash || null,
      messages: [],
      createdAt: now,
      lastActivity: now
    };

    await this._saveRoom(roomId, roomState);
    return roomState;
  }

  async getOrCreateRoom(roomId) {
    const existing = await this._loadRoom(roomId);
    if (existing) {
      existing.lastActivity = Date.now();
      await this._saveRoom(roomId, existing);
      return existing;
    }

    return this.createRoom(roomId, { passwordHash: null });
  }

  async appendMessage(roomId, message) {
    const room = await this.getOrCreateRoom(roomId);
    room.lastActivity = Date.now();
    room.messages.push(message);

    while (room.messages.length > this.config.MAX_MESSAGES_PER_ROOM) {
      room.messages.shift();
    }

    await this._saveRoom(roomId, room);
    return message;
  }

  async toggleReaction(roomId, messageId, emoji, socketId) {
    const room = await this._loadRoom(roomId);
    if (!room) {
      return null;
    }

    const msg = room.messages.find((m) => m.id === messageId);
    if (!msg) {
      return null;
    }

    if (!msg.reactions || typeof msg.reactions !== "object") {
      msg.reactions = {};
    }

    if (!msg.reactions[emoji]) {
      if (Object.keys(msg.reactions).length >= MAX_DISTINCT_REACTIONS) {
        return null;
      }
      msg.reactions[emoji] = [];
    }

    const list = msg.reactions[emoji];
    const idx = list.indexOf(socketId);
    if (idx >= 0) {
      list.splice(idx, 1);
      if (list.length === 0) {
        delete msg.reactions[emoji];
      }
    } else {
      list.push(socketId);
    }

    room.lastActivity = Date.now();
    await this._saveRoom(roomId, room);
    return msg.reactions;
  }

  addParticipant(roomId, participant) {
    let map = this.participants.get(roomId);
    if (!map) {
      map = new Map();
      this.participants.set(roomId, map);
    }
    map.set(participant.id, participant);
  }

  updateParticipant(roomId, socketId, patch) {
    const map = this.participants.get(roomId);
    if (!map) return null;
    const current = map.get(socketId);
    if (!current) return null;
    const updated = { ...current, ...patch };
    map.set(socketId, updated);
    return updated;
  }

  removeParticipant(roomId, socketId) {
    const map = this.participants.get(roomId);
    if (!map) return null;
    const removed = map.get(socketId) || null;
    map.delete(socketId);
    if (map.size === 0) {
      this.participants.delete(roomId);
    }
    return removed;
  }

  getParticipants(roomId) {
    const map = this.participants.get(roomId);
    if (!map) return [];
    return Array.from(map.values());
  }

  getVoicePeers(roomId, excludeSocketId = null) {
    return this.getParticipants(roomId).filter(
      (p) => p.inVoice && p.id !== excludeSocketId
    );
  }

  async cleanupExpiredRooms() {
    const now = Date.now();
    let removed = 0;

    for (const [roomId, roomState] of this.rooms.entries()) {
      const activeCount = this.participants.get(roomId)?.size || 0;
      if (activeCount > 0) {
        roomState.lastActivity = now;
        continue;
      }

      if (now - roomState.lastActivity > this.config.ROOM_TTL_MS) {
        this.rooms.delete(roomId);
        removed += 1;
      }
    }

    return removed;
  }

  getStats() {
    let totalParticipants = 0;
    for (const map of this.participants.values()) {
      totalParticipants += map.size;
    }
    return {
      storage: this.storageMode,
      rooms: this.rooms.size,
      activeRooms: this.participants.size,
      participants: totalParticipants
    };
  }
}

module.exports = {
  RoomStore
};
