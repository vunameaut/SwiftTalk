const { describe, it, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { io: Client } = require("socket.io-client");
const { createApp } = require("../server");

const VALID_PNG_DATA_URL =
  "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const SVG_DATA_URL =
  "data:image/svg+xml;base64,PHN2ZyB4bWxucz0iaHR0cDovL3d3dy53My5vcmcvMjAwMC9zdmciPjxzY3JpcHQ+YWxlcnQoMSk8L3NjcmlwdD48L3N2Zz4=";

function connectSocket(baseUrl) {
  return new Promise((resolve, reject) => {
    const socket = Client(baseUrl, {
      transports: ["websocket"],
      forceNew: true
    });
    socket.on("connect", () => resolve(socket));
    socket.on("connect_error", (err) => reject(err));
  });
}

function emitAck(socket, event, payload) {
  return new Promise((resolve) => {
    socket.emit(event, payload, (res) => resolve(res));
  });
}

function waitForEvent(socket, event, timeoutMs = 3000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off(event, handler);
      reject(new Error(`Timed out waiting for event "${event}"`));
    }, timeoutMs);

    function handler(data) {
      clearTimeout(timer);
      resolve(data);
    }

    socket.once(event, handler);
  });
}

describe("SwiftTalk Production Server", () => {
  let instance;
  let baseUrl;
  const openSockets = [];

  before(async () => {
    instance = createApp({
      PORT: 0,
      NODE_ENV: "test",
      MESSAGE_COOLDOWN_MS: 120,
      MAX_IMAGE_BYTES: 1024
    });
    await instance.start();
    const addr = instance.server.address();
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  after(async () => {
    for (const s of openSockets) {
      if (s.connected) s.disconnect();
    }
    await instance.shutdown();
  });

  async function makeClient() {
    const s = await connectSocket(baseUrl);
    openSockets.push(s);
    return s;
  }

  it("exposes /health, /api/config, Helmet headers, and JSON 404 for unknown API routes", async () => {
    const healthRes = await fetch(`${baseUrl}/health`);
    assert.equal(healthRes.status, 200);
    assert.ok(healthRes.headers.get("content-security-policy"));
    assert.equal(healthRes.headers.get("x-content-type-options"), "nosniff");

    const health = await healthRes.json();
    assert.equal(health.status, "ok");
    assert.equal(health.storage, "memory");

    const cfgRes = await fetch(`${baseUrl}/api/config`);
    assert.equal(cfgRes.status, 200);
    const cfg = await cfgRes.json();
    assert.equal(typeof cfg.maxMessageLength, "number");
    assert.ok(Array.isArray(cfg.iceServers));

    const htmlRes = await fetch(`${baseUrl}/room/demo-room`);
    assert.equal(htmlRes.status, 200);
    assert.match(htmlRes.headers.get("content-type") || "", /text\/html/);

    const jsRes = await fetch(`${baseUrl}/js/app.js`);
    assert.equal(jsRes.status, 200);
    assert.match(jsRes.headers.get("content-type") || "", /javascript/);

    const notFoundRes = await fetch(`${baseUrl}/api/does-not-exist`);
    assert.equal(notFoundRes.status, 404);
    const errJson = await notFoundRes.json();
    assert.ok(errJson.error);
  });

  it("supports auto-generated, custom, duplicate, invalid, and password-protected rooms", async () => {
    const autoRes = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({})
    });
    assert.equal(autoRes.status, 201);
    const autoData = await autoRes.json();
    assert.match(autoData.roomId, /^[a-zA-Z0-9_-]{3,32}$/);
    assert.equal(autoData.hasPassword, false);

    const customRes = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: "dev-room-1", password: "secret" })
    });
    assert.equal(customRes.status, 201);
    const customData = await customRes.json();
    assert.equal(customData.roomId, "dev-room-1");
    assert.equal(customData.hasPassword, true);

    const dupRes = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: "dev-room-1" })
    });
    assert.equal(dupRes.status, 409);

    const badRes = await fetch(`${baseUrl}/api/rooms`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: "x" })
    });
    assert.equal(badRes.status, 400);

    const infoRes = await fetch(`${baseUrl}/api/rooms/dev-room-1/info`);
    assert.equal(infoRes.status, 200);
    const info = await infoRes.json();
    assert.equal(info.exists, true);
    assert.equal(info.hasPassword, true);
  });

  it("enforces room password on Socket.IO join_room", async () => {
    const client = await makeClient();

    const missingPw = await emitAck(client, "join_room", {
      roomId: "dev-room-1",
      nickname: "Alice"
    });
    assert.equal(missingPw.ok, false);
    assert.equal(missingPw.code, "PASSWORD_REQUIRED");

    const wrongPw = await emitAck(client, "join_room", {
      roomId: "dev-room-1",
      nickname: "Alice",
      password: "wrong"
    });
    assert.equal(wrongPw.ok, false);
    assert.equal(wrongPw.code, "INVALID_PASSWORD");

    const okJoin = await emitAck(client, "join_room", {
      roomId: "dev-room-1",
      nickname: "Alice",
      password: "secret"
    });
    assert.equal(okJoin.ok, true);
    assert.equal(okJoin.roomId, "dev-room-1");
  });

  it("preserves special characters without HTML double-encoding and supports replies, reactions, typing, and cooldown", async () => {
    const alice = await makeClient();
    const bob = await makeClient();

    await emitAck(alice, "join_room", { roomId: "chat-test", nickname: "Alice" });
    await emitAck(bob, "join_room", { roomId: "chat-test", nickname: "Bob" });

    // Typing indicator
    const typingPromise = waitForEvent(bob, "user_typing");
    alice.emit("typing", { isTyping: true });
    const typingEv = await typingPromise;
    assert.equal(typingEv.nickname, "Alice");
    assert.equal(typingEv.isTyping, true);

    // Special chars preserved verbatim
    const rawMsg = 'Tom & Jerry <3 "quoted" \'single\'\nSecond line';
    const msgPromise = waitForEvent(bob, "receive_message");
    const sendRes = await emitAck(alice, "send_message", { message: rawMsg });
    assert.equal(sendRes.ok, true);

    const received = await msgPromise;
    assert.equal(received.text, rawMsg);
    assert.equal(received.nickname, "Alice");

    // Immediate second message hits cooldown
    const fastRes = await emitAck(alice, "send_message", { message: "too fast" });
    assert.equal(fastRes.ok, false);

    // Toggle emoji reaction
    const reactEventPromise = waitForEvent(alice, "message_reaction_updated");
    const reactRes = await emitAck(bob, "toggle_reaction", {
      messageId: received.id,
      emoji: "🔥"
    });
    assert.equal(reactRes.ok, true);
    const reactUpdate = await reactEventPromise;
    assert.deepEqual(reactUpdate.reactions["🔥"], [bob.id]);

    // Toggle off
    const unreactPromise = waitForEvent(alice, "message_reaction_updated");
    await emitAck(bob, "toggle_reaction", { messageId: received.id, emoji: "🔥" });
    const unreactUpdate = await unreactPromise;
    assert.equal(unreactUpdate.reactions["🔥"], undefined);

    // Reply metadata after cooldown
    await new Promise((r) => setTimeout(r, 150));
    const replyPromise = waitForEvent(alice, "receive_message");
    const replyRes = await emitAck(bob, "send_message", {
      message: "Nice!",
      replyTo: { id: received.id, nickname: "Alice", text: "Tom & Jerry", hasImage: false }
    });
    assert.equal(replyRes.ok, true);
    const replyMsg = await replyPromise;
    assert.equal(replyMsg.replyTo.id, received.id);
    assert.equal(replyMsg.replyTo.nickname, "Alice");
  });

  it("validates ephemeral images (allows valid PNG, rejects SVG and oversized payloads)", async () => {
    const sender = await makeClient();
    const receiver = await makeClient();
    await emitAck(sender, "join_room", { roomId: "img-room", nickname: "Sender" });
    await emitAck(receiver, "join_room", { roomId: "img-room", nickname: "Receiver" });

    const svgRes = await emitAck(sender, "send_message", {
      message: "",
      image: SVG_DATA_URL
    });
    assert.equal(svgRes.ok, false);

    const bigBase64 = "A".repeat(3000);
    const bigRes = await emitAck(sender, "send_message", {
      message: "",
      image: `data:image/png;base64,${bigBase64}`
    });
    assert.equal(bigRes.ok, false);

    const imgPromise = waitForEvent(receiver, "receive_message");
    const okRes = await emitAck(sender, "send_message", {
      message: "Check this pic",
      image: VALID_PNG_DATA_URL
    });
    assert.equal(okRes.ok, true);
    const received = await imgPromise;
    assert.equal(received.image, VALID_PNG_DATA_URL);
  });

  it("isolates WebRTC signaling strictly to active voice peers in the same room and cleans up on disconnect", async () => {
    const peerA1 = await makeClient();
    const peerA2 = await makeClient();
    const peerB1 = await makeClient();

    await emitAck(peerA1, "join_room", { roomId: "voice-a", nickname: "A1" });
    await emitAck(peerA2, "join_room", { roomId: "voice-a", nickname: "A2" });
    await emitAck(peerB1, "join_room", { roomId: "voice-b", nickname: "B1" });

    const v1 = await emitAck(peerA1, "voice_join", { roomId: "voice-a" });
    assert.equal(v1.ok, true);
    const v2 = await emitAck(peerA2, "voice_join", { roomId: "voice-a" });
    assert.equal(v2.ok, true);
    assert.equal(v2.peers.length, 1);
    assert.equal(v2.peers[0].id, peerA1.id);

    await emitAck(peerB1, "voice_join", { roomId: "voice-b" });

    // Cross-room signaling attempt from A1 -> B1 must be dropped
    let crossRoomTriggered = false;
    peerB1.once("voice_offer", () => {
      crossRoomTriggered = true;
    });
    peerA1.emit("voice_offer", {
      to: peerB1.id,
      offer: { type: "offer", sdp: "fake-sdp" }
    });

    // Same-room signaling A1 -> A2 must arrive
    const offerPromise = waitForEvent(peerA2, "voice_offer");
    peerA1.emit("voice_offer", {
      to: peerA2.id,
      offer: { type: "offer", sdp: "valid-sdp" }
    });
    const offerEv = await offerPromise;
    assert.equal(offerEv.from, peerA1.id);
    assert.equal(offerEv.offer.sdp, "valid-sdp");
    assert.equal(crossRoomTriggered, false);

    // Disconnect cleanup notifies peerA1
    const peerA2Id = peerA2.id;
    const leftPromise = waitForEvent(peerA1, "voice_user_left");
    peerA2.disconnect();
    const leftEv = await leftPromise;
    assert.equal(leftEv.peerId, peerA2Id);
  });

  it("falls back cleanly to in-memory storage when REDIS_URL is unreachable", async () => {
    const fallbackApp = createApp({
      PORT: 0,
      REDIS_URL: "redis://127.0.0.1:1"
    });
    await fallbackApp.start();
    assert.equal(fallbackApp.store.getStorageMode(), "memory");
    await fallbackApp.shutdown();
  });
});
