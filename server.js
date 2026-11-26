const express = require("express");
const http = require("http");
const path = require("path");
const helmet = require("helmet");
const compression = require("compression");
const { Server } = require("socket.io");
const rateLimit = require("express-rate-limit");
const { v4: uuidv4 } = require("uuid");

const { createConfig } = require("./src/config");
const {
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
} = require("./src/security");
const { RoomStore } = require("./src/store");

function createApp(configOverrides = {}) {
  const config = createConfig(configOverrides);
  const store = new RoomStore(config);
  const rateLimiter = new SocketRateLimiter();

  const app = express();
  const server = http.createServer(app);

  const corsOrigin =
    config.CORS_ORIGIN === "*"
      ? "*"
      : config.CORS_ORIGIN.split(",").map((s) => s.trim()).filter(Boolean);

  const io = new Server(server, {
    cors: {
      origin: corsOrigin,
      methods: ["GET", "POST"]
    },
    transports: ["websocket", "polling"],
    maxHttpBufferSize: Math.max(config.MAX_IMAGE_BYTES * 2, 3_000_000),
    pingTimeout: 20000,
    pingInterval: 25000
  });

  app.set("trust proxy", config.TRUST_PROXY);

  app.use(
    helmet({
      crossOriginEmbedderPolicy: false,
      contentSecurityPolicy: {
        directives: {
          defaultSrc: ["'self'"],
          scriptSrc: ["'self'", "https://aio-analytics-server.wasmer.app"],
          styleSrc: ["'self'", "'unsafe-inline'"],
          imgSrc: ["'self'", "data:", "blob:"],
          mediaSrc: ["'self'", "blob:"],
          connectSrc: ["'self'", "ws:", "wss:", "https://aio-analytics-server.wasmer.app"],
          fontSrc: ["'self'", "data:"],
          objectSrc: ["'none'"],
          frameAncestors: ["'none'"],
          upgradeInsecureRequests: null
        }
      }
    })
  );

  app.use(compression());
  app.use(express.json({ limit: "32kb" }));
  app.use(express.urlencoded({ extended: true, limit: "32kb" }));

  const publicDir = path.join(__dirname, "public");
  app.use(
    express.static(publicDir, {
      maxAge: config.NODE_ENV === "production" ? "1h" : 0,
      setHeaders: (res, filePath) => {
        if (filePath.endsWith(".html")) {
          res.setHeader("Cache-Control", "no-cache");
        }
      }
    })
  );

  const roomCreationLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many room creation requests. Try again shortly." }
  });

  const apiReadLimiter = rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: "Too many requests. Try again shortly." }
  });

  app.get("/health", (_req, res) => {
    const stats = store.getStats();
    res.json({
      status: "ok",
      uptime: Math.floor(process.uptime()),
      timestamp: Date.now(),
      ...stats,
      connections: io.engine.clientsCount
    });
  });

  app.get("/api/config", apiReadLimiter, (_req, res) => {
    res.json({
      maxMessageLength: config.MAX_MESSAGE_LENGTH,
      maxImageBytes: config.MAX_IMAGE_BYTES,
      maxUsersPerRoom: config.MAX_USERS_PER_ROOM,
      iceServers: config.ICE_SERVERS
    });
  });

  app.get("/api/rooms/:roomId/info", apiReadLimiter, async (req, res) => {
    const roomId = normalizeRoomId(req.params.roomId);
    if (!isValidRoomId(roomId)) {
      res.status(400).json({ error: "Invalid room ID." });
      return;
    }

    const room = await store.getRoom(roomId);
    const participants = store.getParticipants(roomId);
    res.json({
      exists: Boolean(room),
      roomId,
      hasPassword: Boolean(room?.passwordHash),
      participantCount: participants.length
    });
  });

  app.post("/api/rooms", roomCreationLimiter, async (req, res) => {
    let roomId = normalizeRoomId(req.body?.roomId || "");

    if (!roomId) {
      let attempts = 0;
      do {
        roomId = generateRoomId();
        attempts += 1;
      } while ((await store.roomExists(roomId)) && attempts < 5);
    }

    if (!isValidRoomId(roomId)) {
      res.status(400).json({
        error: "Invalid room ID. Use 3-32 characters: letters, numbers, '_' or '-'."
      });
      return;
    }

    const rawPassword = typeof req.body?.password === "string" ? req.body.password : "";
    if (rawPassword.length > 64) {
      res.status(400).json({ error: "Room password must be 64 characters or fewer." });
      return;
    }

    const passwordHash = rawPassword ? hashPassword(rawPassword) : null;

    try {
      await store.createRoom(roomId, { passwordHash });
      res.status(201).json({
        roomId,
        hasPassword: Boolean(passwordHash)
      });
    } catch (err) {
      if (err.code === "ROOM_EXISTS") {
        res.status(409).json({
          error: "Room ID already exists. Please choose another one."
        });
        return;
      }
      if (err.code === "MAX_ROOMS_REACHED") {
        res.status(503).json({
          error: "Server room capacity reached. Please try again later."
        });
        return;
      }
      console.error("[API] Create room error:", err);
      res.status(500).json({ error: "Internal server error." });
    }
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "API endpoint not found." });
  });

  app.get("/room/:roomId", (_req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });

  app.get("*", (_req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
  });

  function broadcastParticipants(roomId) {
    io.to(roomId).emit("participants_updated", store.getParticipants(roomId));
  }

  function leaveVoiceChannel(socket) {
    const roomId = socket.data.roomId;
    if (!roomId || !socket.data.inVoice) {
      return;
    }

    socket.leave(`voice_${roomId}`);
    socket.data.inVoice = false;
    socket.data.muted = false;
    socket.data.deafened = false;
    socket.data.speaking = false;

    store.updateParticipant(roomId, socket.id, {
      inVoice: false,
      muted: false,
      deafened: false,
      speaking: false
    });

    socket.to(`voice_${roomId}`).emit("voice_user_left", {
      peerId: socket.id
    });
    broadcastParticipants(roomId);
  }

  function leaveCurrentRoom(socket, { notify = true } = {}) {
    const roomId = socket.data.roomId;
    if (!roomId) {
      return;
    }

    leaveVoiceChannel(socket);
    socket.leave(roomId);

    const removed = store.removeParticipant(roomId, socket.id);
    socket.data.roomId = null;

    if (notify && removed) {
      socket.to(roomId).emit("system_message", {
        type: "leave",
        nickname: removed.nickname,
        text: `${removed.nickname} left the room.`,
        timestamp: new Date().toISOString()
      });
    }

    broadcastParticipants(roomId);
  }

  io.on("connection", (socket) => {
    socket.data.nickname = "Guest";
    socket.data.color = getUserColor(socket.id);
    socket.data.roomId = null;
    socket.data.lastMessageAt = 0;
    socket.data.inVoice = false;
    socket.data.muted = false;
    socket.data.deafened = false;
    socket.data.speaking = false;

    socket.on("join_room", async (payload, ack = () => {}) => {
      if (!rateLimiter.allow(socket.id, "join", 15, 30_000)) {
        ack({ ok: false, error: "Too many join attempts. Please wait." });
        return;
      }

      const normalizedRoomId = normalizeRoomId(payload?.roomId);
      if (!isValidRoomId(normalizedRoomId)) {
        ack({ ok: false, error: "Invalid room ID." });
        return;
      }

      const existingRoom = await store.getRoom(normalizedRoomId);
      if (existingRoom?.passwordHash) {
        const providedPassword = typeof payload?.password === "string" ? payload.password : "";
        if (!providedPassword) {
          ack({
            ok: false,
            code: "PASSWORD_REQUIRED",
            error: "This room requires a password."
          });
          return;
        }
        if (!verifyPassword(providedPassword, existingRoom.passwordHash)) {
          ack({
            ok: false,
            code: "INVALID_PASSWORD",
            error: "Incorrect room password."
          });
          return;
        }
      }

      const currentParticipants = store.getParticipants(normalizedRoomId);
      const alreadyInRoom = socket.data.roomId === normalizedRoomId;
      if (!alreadyInRoom && currentParticipants.length >= config.MAX_USERS_PER_ROOM) {
        ack({ ok: false, code: "ROOM_FULL", error: "Room is full." });
        return;
      }

      let room;
      try {
        room = await store.getOrCreateRoom(normalizedRoomId);
      } catch (err) {
        if (err.code === "MAX_ROOMS_REACHED") {
          ack({ ok: false, error: "Server room capacity reached." });
          return;
        }
        ack({ ok: false, error: "Unable to join room." });
        return;
      }

      if (socket.data.roomId && socket.data.roomId !== normalizedRoomId) {
        leaveCurrentRoom(socket, { notify: true });
      }

      const cleanName = sanitizeNickname(payload?.nickname);
      const color = getUserColor(`${socket.id}:${cleanName}`);

      socket.join(normalizedRoomId);
      socket.data.nickname = cleanName;
      socket.data.color = color;
      socket.data.roomId = normalizedRoomId;

      const participant = {
        id: socket.id,
        nickname: cleanName,
        color,
        inVoice: socket.data.inVoice,
        muted: socket.data.muted,
        deafened: socket.data.deafened,
        speaking: socket.data.speaking,
        joinedAt: new Date().toISOString()
      };
      store.addParticipant(normalizedRoomId, participant);

      socket.emit("room_history", room.messages);
      socket.emit("room_state", {
        roomId: normalizedRoomId,
        hasPassword: Boolean(room.passwordHash),
        selfId: socket.id,
        participants: store.getParticipants(normalizedRoomId)
      });

      if (!alreadyInRoom) {
        socket.to(normalizedRoomId).emit("system_message", {
          type: "join",
          nickname: cleanName,
          text: `${cleanName} joined the room.`,
          timestamp: new Date().toISOString()
        });
      }

      broadcastParticipants(normalizedRoomId);
      ack({
        ok: true,
        roomId: normalizedRoomId,
        hasPassword: Boolean(room.passwordHash),
        selfId: socket.id
      });
    });

    socket.on("leave_room", (ack = () => {}) => {
      leaveCurrentRoom(socket, { notify: true });
      ack({ ok: true });
    });

    socket.on("update_nickname", (payload, ack = () => {}) => {
      const roomId = socket.data.roomId;
      if (!roomId) {
        ack({ ok: false, error: "Join a room first." });
        return;
      }

      if (!rateLimiter.allow(socket.id, "nickname", 6, 30_000)) {
        ack({ ok: false, error: "Changing nickname too quickly." });
        return;
      }

      const oldName = socket.data.nickname;
      const newName = sanitizeNickname(payload?.nickname);
      if (newName === oldName) {
        ack({ ok: true, nickname: newName });
        return;
      }

      const newColor = getUserColor(`${socket.id}:${newName}`);
      socket.data.nickname = newName;
      socket.data.color = newColor;

      store.updateParticipant(roomId, socket.id, {
        nickname: newName,
        color: newColor
      });

      broadcastParticipants(roomId);
      io.to(roomId).emit("system_message", {
        type: "rename",
        oldName,
        nickname: newName,
        text: `${oldName} changed nickname to ${newName}.`,
        timestamp: new Date().toISOString()
      });

      ack({ ok: true, nickname: newName });
    });

    socket.on("send_message", async (payload, ack = () => {}) => {
      const roomId = socket.data.roomId;
      if (!roomId) {
        ack({ ok: false, error: "Join a room first." });
        return;
      }

      const now = Date.now();
      if (now - socket.data.lastMessageAt < config.MESSAGE_COOLDOWN_MS) {
        ack({ ok: false, error: "You are sending too fast. Slow down." });
        return;
      }

      if (!rateLimiter.allow(socket.id, "message", 25, 15_000)) {
        ack({ ok: false, error: "Rate limit exceeded. Please wait a few seconds." });
        return;
      }

      const text = sanitizeText(payload?.message || "", config.MAX_MESSAGE_LENGTH);

      let validImage = null;
      if (payload?.image) {
        validImage = validateImageDataUrl(payload.image, config.MAX_IMAGE_BYTES);
        if (!validImage) {
          ack({ ok: false, error: "Invalid or oversized image (PNG, JPEG, WebP, GIF only)." });
          return;
        }
      }

      if (!text && !validImage) {
        ack({ ok: false, error: "Message cannot be empty." });
        return;
      }

      let cleanReplyTo = null;
      if (payload?.replyTo && typeof payload.replyTo === "object") {
        const replyId = typeof payload.replyTo.id === "string" ? payload.replyTo.id.slice(0, 64) : "";
        if (replyId) {
          cleanReplyTo = {
            id: replyId,
            nickname: sanitizeNickname(payload.replyTo.nickname),
            text: sanitizeText(payload.replyTo.text || "", 140),
            hasImage: Boolean(payload.replyTo.hasImage)
          };
        }
      }

      socket.data.lastMessageAt = now;

      const message = {
        id: uuidv4(),
        roomId,
        senderId: socket.id,
        nickname: socket.data.nickname,
        color: socket.data.color,
        text,
        image: validImage,
        replyTo: cleanReplyTo,
        reactions: {},
        timestamp: new Date().toISOString()
      };

      await store.appendMessage(roomId, message);
      io.to(roomId).emit("receive_message", message);
      ack({ ok: true, id: message.id });
    });

    socket.on("toggle_reaction", async (payload, ack = () => {}) => {
      const roomId = socket.data.roomId;
      if (!roomId) {
        ack({ ok: false, error: "Join a room first." });
        return;
      }

      if (!rateLimiter.allow(socket.id, "reaction", 30, 10_000)) {
        ack({ ok: false, error: "Too many reactions." });
        return;
      }

      const messageId = typeof payload?.messageId === "string" ? payload.messageId : "";
      const emoji = typeof payload?.emoji === "string" ? payload.emoji.trim() : "";

      if (!messageId || !emoji || emoji.length > 8) {
        ack({ ok: false, error: "Invalid reaction." });
        return;
      }

      const reactions = await store.toggleReaction(roomId, messageId, emoji, socket.id);
      if (!reactions) {
        ack({ ok: false, error: "Message not found or reaction limit reached." });
        return;
      }

      io.to(roomId).emit("message_reaction_updated", {
        messageId,
        reactions
      });
      ack({ ok: true });
    });

    socket.on("typing", (payload) => {
      const roomId = socket.data.roomId;
      if (!roomId) return;

      if (!rateLimiter.allow(socket.id, "typing", 20, 10_000)) {
        return;
      }

      socket.to(roomId).emit("user_typing", {
        id: socket.id,
        nickname: socket.data.nickname,
        isTyping: Boolean(payload?.isTyping)
      });
    });

    socket.on("voice_join", (payload, ack = () => {}) => {
      const normalizedRoomId = normalizeRoomId(payload?.roomId || socket.data.roomId);
      if (!isValidRoomId(normalizedRoomId) || socket.data.roomId !== normalizedRoomId) {
        ack({ ok: false, error: "Join the chat room before starting voice." });
        return;
      }

      socket.join(`voice_${normalizedRoomId}`);
      socket.data.inVoice = true;
      socket.data.muted = Boolean(payload?.muted);
      socket.data.deafened = Boolean(payload?.deafened);
      socket.data.speaking = false;

      store.updateParticipant(normalizedRoomId, socket.id, {
        inVoice: true,
        muted: socket.data.muted,
        deafened: socket.data.deafened,
        speaking: false
      });

      const existingPeers = store.getVoicePeers(normalizedRoomId, socket.id);

      socket.to(`voice_${normalizedRoomId}`).emit("voice_user_joined", {
        peerId: socket.id,
        nickname: socket.data.nickname,
        color: socket.data.color,
        muted: socket.data.muted,
        deafened: socket.data.deafened
      });

      broadcastParticipants(normalizedRoomId);
      ack({
        ok: true,
        peerId: socket.id,
        peers: existingPeers
      });
    });

    socket.on("voice_state", (payload) => {
      const roomId = socket.data.roomId;
      if (!roomId || !socket.data.inVoice) return;

      if (!rateLimiter.allow(socket.id, "voice_state", 40, 5_000)) {
        return;
      }

      const patch = {};
      if (typeof payload?.muted === "boolean") {
        socket.data.muted = payload.muted;
        patch.muted = payload.muted;
      }
      if (typeof payload?.deafened === "boolean") {
        socket.data.deafened = payload.deafened;
        patch.deafened = payload.deafened;
      }
      if (typeof payload?.speaking === "boolean") {
        socket.data.speaking = payload.speaking;
        patch.speaking = payload.speaking;
      }

      store.updateParticipant(roomId, socket.id, patch);

      io.to(`voice_${roomId}`).emit("voice_state_updated", {
        peerId: socket.id,
        ...patch
      });
      broadcastParticipants(roomId);
    });

    function relayVoiceSignal(eventName, targetId, data) {
      const roomId = socket.data.roomId;
      if (!roomId || !socket.data.inVoice || typeof targetId !== "string") {
        return;
      }

      const targetSocket = io.sockets.sockets.get(targetId);
      if (
        !targetSocket ||
        targetSocket.data.roomId !== roomId ||
        !targetSocket.data.inVoice
      ) {
        return;
      }

      targetSocket.emit(eventName, {
        from: socket.id,
        nickname: socket.data.nickname,
        color: socket.data.color,
        ...data
      });
    }

    socket.on("voice_offer", (payload) => {
      if (!payload || typeof payload.offer !== "object") return;
      relayVoiceSignal("voice_offer", payload.to, { offer: payload.offer });
    });

    socket.on("voice_answer", (payload) => {
      if (!payload || typeof payload.answer !== "object") return;
      relayVoiceSignal("voice_answer", payload.to, { answer: payload.answer });
    });

    socket.on("voice_ice_candidate", (payload) => {
      if (!payload || typeof payload.candidate !== "object") return;
      relayVoiceSignal("voice_ice_candidate", payload.to, { candidate: payload.candidate });
    });

    socket.on("voice_leave", (_payload, ack) => {
      leaveVoiceChannel(socket);
      if (typeof ack === "function") {
        ack({ ok: true });
      }
    });

    socket.on("disconnect", () => {
      rateLimiter.clear(socket.id);
      leaveCurrentRoom(socket, { notify: true });
    });
  });

  const cleanupInterval = setInterval(() => {
    store.cleanupExpiredRooms().catch((err) => {
      console.warn("[RoomStore] Cleanup error:", err.message);
    });
  }, 5 * 60 * 1000);
  cleanupInterval.unref();

  async function start() {
    await store.init();
    await new Promise((resolve) => {
      server.listen(config.PORT, () => {
        console.log(
          `SwiftTalk server v2.0 running on port ${config.PORT} [${config.NODE_ENV}] (storage: ${store.getStorageMode()})`
        );
        resolve();
      });
    });
  }

  async function shutdown() {
    clearInterval(cleanupInterval);
    io.close();
    await store.close();
    await new Promise((resolve) => server.close(() => resolve()));
  }

  return { app, server, io, store, config, start, shutdown };
}

if (require.main === module) {
  const instance = createApp();
  instance.start().catch((err) => {
    console.error("Failed to start SwiftTalk server:", err);
    process.exit(1);
  });

  const handleSignal = (signal) => {
    console.log(`Received ${signal}. Shutting down gracefully...`);
    instance
      .shutdown()
      .then(() => process.exit(0))
      .catch(() => process.exit(1));
  };

  process.on("SIGTERM", () => handleSignal("SIGTERM"));
  process.on("SIGINT", () => handleSignal("SIGINT"));
}

module.exports = { createApp };
