import { getLang, setLang, t, applyTranslations } from "./i18n.js";
import {
  showToast,
  renderTextWithLinks,
  compressImageFile,
  playNotificationSound,
  getInitials,
  formatTime,
  extractRoomId,
  getRecentRooms,
  saveRecentRoom,
  removeRecentRoom
} from "./utils.js";
import { VoiceChat } from "./voice.js";
import { MicTester } from "./mictest.js";

const QUICK_EMOJIS = [
  "👍", "❤️", "😂", "🔥", "🎉", "😮", "😢", "👏",
  "🙏", "💯", "🤔", "😎", "🥳", "👀", "🚀", "⚡"
];
const REACTION_CHOICES = ["👍", "❤️", "😂", "🔥", "🎉", "😮"];
const ROOM_ID_REGEX = /^[a-zA-Z0-9_-]{3,32}$/;

const socket = io({
  autoConnect: true,
  reconnection: true,
  reconnectionDelay: 800,
  reconnectionDelayMax: 5000
});

// Application state
const state = {
  currentRoomId: null,
  currentPassword: "",
  selfId: null,
  hasPassword: false,
  participants: [],
  messages: [],
  replyTo: null,
  pendingImage: null,
  maxMessageLength: 1000,
  maxImageBytes: 1_500_000,
  soundEnabled: localStorage.getItem("swifttalk_sound") !== "off",
  typingPeers: new Map(), // socketId -> { nickname, timer }
  isNearBottom: true,
  unreadCount: 0,
  editingNickname: false,
  pendingPasswordRoomId: null
};

// Elements
const lobbyView = document.getElementById("lobbyView");
const roomView = document.getElementById("roomView");

const lobbyNicknameInput = document.getElementById("lobbyNicknameInput");
const createRoomForm = document.getElementById("createRoomForm");
const customRoomInput = document.getElementById("customRoomInput");
const createPasswordInput = document.getElementById("createPasswordInput");
const createRoomBtn = document.getElementById("createRoomBtn");

const joinRoomForm = document.getElementById("joinRoomForm");
const joinRoomInput = document.getElementById("joinRoomInput");
const recentRoomsSection = document.getElementById("recentRoomsSection");
const recentRoomsList = document.getElementById("recentRoomsList");
const lobbyTestMicBtn = document.getElementById("lobbyTestMicBtn");

const roomCodeCopyBtn = document.getElementById("roomCodeCopyBtn");
const roomCodeLabel = document.getElementById("roomCodeLabel");
const roomLockIcon = document.getElementById("roomLockIcon");
const headerOnlineCount = document.getElementById("headerOnlineCount");
const headerOnlineNum = document.getElementById("headerOnlineNum");
const copyLinkBtn = document.getElementById("copyLinkBtn");
const sidebarToggleBtn = document.getElementById("sidebarToggleBtn");
const closeSidebarBtn = document.getElementById("closeSidebarBtn");
const leaveRoomBtn = document.getElementById("leaveRoomBtn");

const connectionBanner = document.getElementById("connectionBanner");
const connectionBannerText = document.getElementById("connectionBannerText");

const chatArea = document.getElementById("chatArea");
const emptyChatState = document.getElementById("emptyChatState");
const messagesList = document.getElementById("messagesList");
const scrollToBottomBtn = document.getElementById("scrollToBottomBtn");
const unreadBadge = document.getElementById("unreadBadge");
const typingIndicator = document.getElementById("typingIndicator");

const replyPreviewBar = document.getElementById("replyPreviewBar");
const replyPreviewTitle = document.getElementById("replyPreviewTitle");
const replyPreviewBody = document.getElementById("replyPreviewBody");
const cancelReplyBtn = document.getElementById("cancelReplyBtn");

const imagePreviewBar = document.getElementById("imagePreviewBar");
const imagePreviewThumb = document.getElementById("imagePreviewThumb");
const cancelImageBtn = document.getElementById("cancelImageBtn");

const emojiPickerPopover = document.getElementById("emojiPickerPopover");
const messageForm = document.getElementById("messageForm");
const imageFileInput = document.getElementById("imageFileInput");
const attachImageBtn = document.getElementById("attachImageBtn");
const emojiToggleBtn = document.getElementById("emojiToggleBtn");
const messageInput = document.getElementById("messageInput");
const charCounter = document.getElementById("charCounter");

const roomSidebar = document.getElementById("roomSidebar");
const sidebarBackdrop = document.getElementById("sidebarBackdrop");
const voiceStatusBadge = document.getElementById("voiceStatusBadge");
const voiceJoinBtn = document.getElementById("voiceJoinBtn");
const voiceControlsRow = document.getElementById("voiceControlsRow");
const voiceMuteBtn = document.getElementById("voiceMuteBtn");
const voiceMuteLabel = document.getElementById("voiceMuteLabel");
const voiceDeafenBtn = document.getElementById("voiceDeafenBtn");
const voiceDeafenLabel = document.getElementById("voiceDeafenLabel");
const noiseSuppressionToggle = document.getElementById("noiseSuppressionToggle");
const voiceMicSelect = document.getElementById("voiceMicSelect");
const roomTestMicBtn = document.getElementById("roomTestMicBtn");
const voicePeersList = document.getElementById("voicePeersList");
const voicePeersEmpty = document.getElementById("voicePeersEmpty");
const participantsTitleCount = document.getElementById("participantsTitleCount");
const participantsList = document.getElementById("participantsList");

const passwordModal = document.getElementById("passwordModal");
const passwordModalDesc = document.getElementById("passwordModalDesc");
const passwordModalForm = document.getElementById("passwordModalForm");
const passwordModalInput = document.getElementById("passwordModalInput");
const passwordModalError = document.getElementById("passwordModalError");
const cancelPasswordModal = document.getElementById("cancelPasswordModal");

const imageLightboxModal = document.getElementById("imageLightboxModal");
const lightboxImg = document.getElementById("lightboxImg");
const closeLightboxBtn = document.getElementById("closeLightboxBtn");

// Initialize Voice & MicTester
const voiceChat = new VoiceChat(socket, {
  onStateChange: (vState) => renderVoiceControls(vState),
  onPeersChange: (peers) => renderVoicePeers(peers),
  onError: (key) => showToast(t(key), "error")
});

const micTester = new MicTester({
  isVoiceActive: () => voiceChat.isActive,
  isVoiceMuted: () => voiceChat.isMuted,
  getVoiceStream: () => voiceChat.getLocalStream(),
  getVoiceDeviceId: () => voiceChat.getSelectedDeviceId(),
  onVoiceDeviceChange: async (deviceId) => {
    await voiceChat.setInputDevice(deviceId);
    if (voiceMicSelect) {
      voiceMicSelect.value = deviceId;
    }
  }
});

// ==================== THEME & LANGUAGE ====================
function getTheme() {
  return document.documentElement.getAttribute("data-theme") || "light";
}

function setTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  try {
    localStorage.setItem("swifttalk_theme", theme);
  } catch {
    // ignore
  }
  syncThemeButtons();
}

function syncThemeButtons() {
  const isDark = getTheme() === "dark";
  document.querySelectorAll('[data-action="toggle-theme"]').forEach((btn) => {
    btn.textContent = isDark ? "☀️" : "🌙";
    btn.title = isDark ? t("themeLight") : t("themeDark");
  });
}

function syncLangButtons() {
  const lang = getLang();
  document.querySelectorAll('[data-action="toggle-lang"]').forEach((btn) => {
    btn.textContent = lang.toUpperCase();
  });
}

function syncSoundButton() {
  document.querySelectorAll('[data-action="toggle-sound"]').forEach((btn) => {
    btn.textContent = state.soundEnabled ? "🔔" : "🔕";
    btn.title = state.soundEnabled ? t("soundOnTitle") : t("soundOffTitle");
  });
}

document.querySelectorAll('[data-action="toggle-theme"]').forEach((btn) => {
  btn.addEventListener("click", () => {
    setTheme(getTheme() === "dark" ? "light" : "dark");
  });
});

document.querySelectorAll('[data-action="toggle-lang"]').forEach((btn) => {
  btn.addEventListener("click", () => {
    const next = getLang() === "vi" ? "en" : "vi";
    setLang(next);
    syncLangButtons();
    syncThemeButtons();
    syncSoundButton();
    renderRecentRooms();
    renderParticipants();
    renderVoiceControls(voiceChat.getState());
    renderVoicePeers(voiceChat.getPeersList());
    renderTypingIndicator();
    rerenderSystemMessages();
    populateVoiceMicDevices();
  });
});

document.querySelectorAll('[data-action="toggle-sound"]').forEach((btn) => {
  btn.addEventListener("click", () => {
    state.soundEnabled = !state.soundEnabled;
    try {
      localStorage.setItem("swifttalk_sound", state.soundEnabled ? "on" : "off");
    } catch {
      // ignore
    }
    syncSoundButton();
  });
});

// ==================== NICKNAME PERSISTENCE ====================
function getStoredNickname() {
  try {
    return (localStorage.getItem("swifttalk_nickname") || "").trim().slice(0, 30);
  } catch {
    return "";
  }
}

function saveNickname(name) {
  const clean = String(name || "").trim().slice(0, 30);
  try {
    if (clean) {
      localStorage.setItem("swifttalk_nickname", clean);
    } else {
      localStorage.removeItem("swifttalk_nickname");
    }
  } catch {
    // ignore
  }
  return clean || "Guest";
}

lobbyNicknameInput.value = getStoredNickname();
lobbyNicknameInput.addEventListener("input", () => {
  saveNickname(lobbyNicknameInput.value);
});

// ==================== RECENT ROOMS ====================
function renderRecentRooms() {
  const rooms = getRecentRooms();
  recentRoomsList.textContent = "";
  if (rooms.length === 0) {
    recentRoomsSection.classList.add("hidden");
    return;
  }

  recentRoomsSection.classList.remove("hidden");
  for (const roomId of rooms) {
    const chip = document.createElement("button");
    chip.type = "button";
    chip.className = "recent-chip";
    chip.textContent = `#${roomId}`;
    chip.addEventListener("click", () => enterRoomFlow(roomId));
    recentRoomsList.appendChild(chip);
  }
}

// ==================== ROUTING & VIEW SWITCHING ====================
function getRoomIdFromPath() {
  const parts = window.location.pathname.split("/").filter(Boolean);
  if (parts[0] === "room" && parts[1]) {
    return decodeURIComponent(parts[1]);
  }
  return null;
}

function showLobbyView() {
  roomView.classList.add("hidden");
  lobbyView.classList.remove("hidden");
  closeSidebar();
  renderRecentRooms();
  if (window.location.pathname !== "/") {
    window.history.replaceState({}, "", "/");
  }
}

function showRoomView(roomId, hasPassword) {
  lobbyView.classList.add("hidden");
  roomView.classList.remove("hidden");
  roomCodeLabel.textContent = roomId;
  roomLockIcon.classList.toggle("hidden", !hasPassword);
  roomLockIcon.title = t("protectedRoomBadge");

  const targetPath = `/room/${encodeURIComponent(roomId)}`;
  if (window.location.pathname !== targetPath) {
    window.history.replaceState({}, "", targetPath);
  }
}

function openPasswordModal(roomId, errorMsg = "") {
  state.pendingPasswordRoomId = roomId;
  passwordModalDesc.textContent = t("passwordModalDesc", { roomId });
  passwordModalInput.value = "";
  if (errorMsg) {
    passwordModalError.textContent = errorMsg;
    passwordModalError.classList.remove("hidden");
  } else {
    passwordModalError.classList.add("hidden");
  }
  passwordModal.classList.remove("hidden");
  setTimeout(() => passwordModalInput.focus(), 50);
}

function closePasswordModal() {
  state.pendingPasswordRoomId = null;
  passwordModal.classList.add("hidden");
}

cancelPasswordModal.addEventListener("click", () => {
  closePasswordModal();
  if (!state.currentRoomId) {
    showLobbyView();
  }
});

passwordModalForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const roomId = state.pendingPasswordRoomId;
  const password = passwordModalInput.value;
  if (!roomId) return;
  joinSocketRoom(roomId, password, true);
});

async function enterRoomFlow(rawInput, providedPassword = "") {
  const roomId = extractRoomId(rawInput);
  if (!ROOM_ID_REGEX.test(roomId)) {
    showToast(t("errInvalidRoom"), "error");
    return;
  }

  if (!providedPassword) {
    try {
      const res = await fetch(`/api/rooms/${encodeURIComponent(roomId)}/info`);
      if (res.ok) {
        const info = await res.json();
        if (info.hasPassword) {
          openPasswordModal(roomId);
          return;
        }
      }
    } catch {
      // proceed directly to join_room which also enforces password
    }
  }

  joinSocketRoom(roomId, providedPassword, false);
}

function joinSocketRoom(roomId, password = "", fromPasswordModal = false) {
  const nickname = saveNickname(lobbyNicknameInput.value);

  socket.emit("join_room", { roomId, nickname, password }, (result) => {
    if (!result?.ok) {
      if (result?.code === "PASSWORD_REQUIRED" || result?.code === "INVALID_PASSWORD") {
        if (fromPasswordModal) {
          passwordModalError.textContent = result.error;
          passwordModalError.classList.remove("hidden");
          passwordModalInput.select();
        } else {
          openPasswordModal(roomId, result.code === "INVALID_PASSWORD" ? result.error : "");
        }
        return;
      }

      showToast(result?.error || t("errGeneric"), "error");
      if (!state.currentRoomId) {
        showLobbyView();
      }
      return;
    }

    closePasswordModal();
    state.currentRoomId = result.roomId;
    state.currentPassword = password;
    state.selfId = result.selfId;
    state.hasPassword = Boolean(result.hasPassword);
    state.replyTo = null;
    state.pendingImage = null;
    state.typingPeers.clear();
    renderReplyPreview();
    renderImagePreview();
    renderTypingIndicator();

    saveRecentRoom(result.roomId);
    showRoomView(result.roomId, result.hasPassword);
    populateVoiceMicDevices();
  });
}

// Lobby Create Room
createRoomForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  const requestedId = customRoomInput.value.trim();
  const password = createPasswordInput.value;

  if (requestedId && !ROOM_ID_REGEX.test(requestedId)) {
    showToast(t("errInvalidRoom"), "error");
    return;
  }

  createRoomBtn.disabled = true;
  try {
    const res = await fetch("/api/rooms", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ roomId: requestedId, password })
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok || !data.roomId) {
      showToast(data?.error || t("errGeneric"), "error");
      return;
    }

    createPasswordInput.value = "";
    joinSocketRoom(data.roomId, password, false);
  } catch {
    showToast(t("errGeneric"), "error");
  } finally {
    createRoomBtn.disabled = false;
  }
});

// Lobby Join Room
joinRoomForm.addEventListener("submit", (e) => {
  e.preventDefault();
  enterRoomFlow(joinRoomInput.value);
});

lobbyTestMicBtn.addEventListener("click", () => micTester.start());
roomTestMicBtn.addEventListener("click", () => micTester.start());

// Room Header Actions
async function copyText(text, successKey) {
  try {
    await navigator.clipboard.writeText(text);
    showToast(t(successKey), "success");
  } catch {
    showToast(t("copyFailed"), "error");
  }
}

roomCodeCopyBtn.addEventListener("click", () => {
  if (state.currentRoomId) copyText(state.currentRoomId, "roomCodeCopied");
});

copyLinkBtn.addEventListener("click", () => {
  copyText(window.location.href, "linkCopied");
});

leaveRoomBtn.addEventListener("click", () => {
  if (voiceChat.isActive) {
    voiceChat.stop(true);
  }
  socket.emit("leave_room", () => {});
  state.currentRoomId = null;
  state.currentPassword = "";
  state.messages = [];
  state.participants = [];
  messagesList.textContent = "";
  showLobbyView();
});

// Mobile sidebar drawer
function openSidebar() {
  roomSidebar.classList.add("open");
  sidebarBackdrop.classList.remove("hidden");
}

function closeSidebar() {
  roomSidebar.classList.remove("open");
  sidebarBackdrop.classList.add("hidden");
}

sidebarToggleBtn.addEventListener("click", () => {
  if (roomSidebar.classList.contains("open")) {
    closeSidebar();
  } else {
    openSidebar();
  }
});
closeSidebarBtn?.addEventListener("click", closeSidebar);
sidebarBackdrop.addEventListener("click", closeSidebar);

// ==================== CHAT RENDERING ====================
function scrollChatToBottom(smooth = false) {
  chatArea.scrollTo({
    top: chatArea.scrollHeight,
    behavior: smooth ? "smooth" : "auto"
  });
  state.isNearBottom = true;
  state.unreadCount = 0;
  scrollToBottomBtn.classList.add("hidden");
  unreadBadge.classList.add("hidden");
}

chatArea.addEventListener("scroll", () => {
  const distanceFromBottom =
    chatArea.scrollHeight - chatArea.scrollTop - chatArea.clientHeight;
  state.isNearBottom = distanceFromBottom < 80;
  if (state.isNearBottom) {
    state.unreadCount = 0;
    scrollToBottomBtn.classList.add("hidden");
    unreadBadge.classList.add("hidden");
  }
});

scrollToBottomBtn.addEventListener("click", () => scrollChatToBottom(true));

function formatSystemMessageText(msg) {
  if (msg.type === "join") return t("sysJoined", { name: msg.nickname });
  if (msg.type === "leave") return t("sysLeft", { name: msg.nickname });
  if (msg.type === "rename") {
    return t("sysRenamed", { oldName: msg.oldName, name: msg.nickname });
  }
  return msg.text || "";
}

function rerenderSystemMessages() {
  messagesList.querySelectorAll(".system-msg").forEach((el) => {
    const raw = el.dataset.sysPayload;
    if (!raw) return;
    try {
      const payload = JSON.parse(raw);
      el.textContent = `[${formatTime(payload.timestamp)}] ${formatSystemMessageText(payload)}`;
    } catch {
      // ignore
    }
  });
}

function appendSystemMessage(payload) {
  emptyChatState.classList.add("hidden");
  const li = document.createElement("li");
  li.className = "system-msg";
  li.dataset.sysPayload = JSON.stringify(payload);
  li.textContent = `[${formatTime(payload.timestamp)}] ${formatSystemMessageText(payload)}`;
  messagesList.appendChild(li);

  if (state.isNearBottom) {
    scrollChatToBottom(false);
  }
}

function createReactionBar(msg) {
  const bar = document.createElement("div");
  bar.className = "msg-reactions";
  const entries = Object.entries(msg.reactions || {});

  for (const [emoji, reactors] of entries) {
    if (!Array.isArray(reactors) || reactors.length === 0) continue;
    const pill = document.createElement("button");
    pill.type = "button";
    pill.className = "reaction-pill";
    if (reactors.includes(state.selfId)) {
      pill.classList.add("reacted");
    }
    pill.textContent = `${emoji} ${reactors.length}`;
    pill.addEventListener("click", () => {
      socket.emit("toggle_reaction", { messageId: msg.id, emoji });
    });
    bar.appendChild(pill);
  }
  return bar;
}

function renderSingleMessage(msg, prevMsg) {
  emptyChatState.classList.add("hidden");

  const isOwn = msg.senderId === state.selfId;
  const isGrouped =
    prevMsg &&
    prevMsg.senderId &&
    prevMsg.senderId === msg.senderId &&
    new Date(msg.timestamp) - new Date(prevMsg.timestamp) < 120_000;

  const li = document.createElement("li");
  li.className = `msg-row ${isOwn ? "own" : "other"} ${isGrouped ? "grouped" : ""}`;
  li.dataset.messageId = msg.id;

  const avatar = document.createElement("div");
  avatar.className = "msg-avatar";
  avatar.style.backgroundColor = msg.color || "#2563eb";
  avatar.textContent = getInitials(msg.nickname);

  const contentWrap = document.createElement("div");
  contentWrap.className = "msg-content-wrap";

  if (!isGrouped) {
    const meta = document.createElement("div");
    meta.className = "msg-meta";

    const author = document.createElement("span");
    author.className = "msg-author";
    author.textContent = msg.nickname;

    const time = document.createElement("span");
    time.className = "msg-time";
    time.textContent = formatTime(msg.timestamp);

    meta.append(author, time);
    contentWrap.appendChild(meta);
  }

  const bubbleContainer = document.createElement("div");
  bubbleContainer.className = "msg-bubble-container";

  const bubble = document.createElement("div");
  bubble.className = "msg-bubble";

  if (msg.replyTo) {
    const quote = document.createElement("div");
    quote.className = "msg-reply-quote";
    const quoteAuthor = document.createElement("strong");
    quoteAuthor.textContent = msg.replyTo.nickname;
    const quoteText = document.createElement("span");
    quoteText.textContent =
      msg.replyTo.text || (msg.replyTo.hasImage ? t("imageAttachment") : "");
    quote.append(quoteAuthor, quoteText);
    bubble.appendChild(quote);
  }

  if (msg.text) {
    const p = document.createElement("p");
    p.className = "msg-text";
    renderTextWithLinks(p, msg.text);
    bubble.appendChild(p);
  }

  if (msg.image) {
    const img = document.createElement("img");
    img.className = "msg-image";
    img.src = msg.image;
    img.alt = t("imageAttachment");
    img.loading = "lazy";
    img.addEventListener("click", () => {
      lightboxImg.src = msg.image;
      imageLightboxModal.classList.remove("hidden");
    });
    bubble.appendChild(img);
  }

  const actions = document.createElement("div");
  actions.className = "msg-actions";

  const replyBtn = document.createElement("button");
  replyBtn.type = "button";
  replyBtn.className = "msg-action-btn";
  replyBtn.title = t("replyAction");
  replyBtn.textContent = "↩️";
  replyBtn.addEventListener("click", () => {
    state.replyTo = {
      id: msg.id,
      nickname: msg.nickname,
      text: msg.text ? msg.text.slice(0, 120) : "",
      hasImage: Boolean(msg.image)
    };
    renderReplyPreview();
    messageInput.focus();
  });
  actions.appendChild(replyBtn);

  for (const emoji of REACTION_CHOICES.slice(0, 3)) {
    const reactBtn = document.createElement("button");
    reactBtn.type = "button";
    reactBtn.className = "msg-action-btn";
    reactBtn.title = t("reactAction");
    reactBtn.textContent = emoji;
    reactBtn.addEventListener("click", () => {
      socket.emit("toggle_reaction", { messageId: msg.id, emoji });
    });
    actions.appendChild(reactBtn);
  }

  if (msg.text) {
    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "msg-action-btn";
    copyBtn.title = t("copyAction");
    copyBtn.textContent = "📋";
    copyBtn.addEventListener("click", () => {
      copyText(msg.text, "copiedText");
    });
    actions.appendChild(copyBtn);
  }

  bubbleContainer.append(bubble, actions);
  contentWrap.appendChild(bubbleContainer);
  contentWrap.appendChild(createReactionBar(msg));

  li.append(avatar, contentWrap);
  messagesList.appendChild(li);
}

function renderAllMessages() {
  messagesList.textContent = "";
  if (state.messages.length === 0) {
    emptyChatState.classList.remove("hidden");
    return;
  }

  emptyChatState.classList.add("hidden");
  let prev = null;
  for (const msg of state.messages) {
    renderSingleMessage(msg, prev);
    prev = msg;
  }
  scrollChatToBottom(false);
}

// ==================== COMPOSER (REPLY, IMAGE, EMOJI, TYPING) ====================
function renderReplyPreview() {
  if (!state.replyTo) {
    replyPreviewBar.classList.add("hidden");
    return;
  }
  replyPreviewTitle.textContent = t("replyingTo", { name: state.replyTo.nickname });
  replyPreviewBody.textContent =
    state.replyTo.text || (state.replyTo.hasImage ? t("imageAttachment") : "");
  replyPreviewBar.classList.remove("hidden");
}

cancelReplyBtn.addEventListener("click", () => {
  state.replyTo = null;
  renderReplyPreview();
});

function renderImagePreview() {
  if (!state.pendingImage) {
    imagePreviewBar.classList.add("hidden");
    imagePreviewThumb.src = "";
    return;
  }
  imagePreviewThumb.src = state.pendingImage;
  imagePreviewBar.classList.remove("hidden");
}

cancelImageBtn.addEventListener("click", () => {
  state.pendingImage = null;
  imageFileInput.value = "";
  renderImagePreview();
});

async function handleImageFile(file) {
  try {
    const dataUrl = await compressImageFile(file, 1280, Math.min(1_400_000, state.maxImageBytes));
    state.pendingImage = dataUrl;
    renderImagePreview();
  } catch (err) {
    if (err.message === "IMAGE_TOO_LARGE") {
      showToast(t("errImageTooLarge"), "error");
    } else {
      showToast(t("errImageProcess"), "error");
    }
  }
}

attachImageBtn.addEventListener("click", () => imageFileInput.click());
imageFileInput.addEventListener("change", () => {
  const file = imageFileInput.files?.[0];
  if (file) handleImageFile(file);
  imageFileInput.value = "";
});

messageInput.addEventListener("paste", (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (const item of items) {
    if (item.type.startsWith("image/")) {
      const file = item.getAsFile();
      if (file) {
        e.preventDefault();
        handleImageFile(file);
        return;
      }
    }
  }
});

// Emoji picker
QUICK_EMOJIS.forEach((emoji) => {
  const btn = document.createElement("button");
  btn.type = "button";
  btn.className = "emoji-item-btn";
  btn.textContent = emoji;
  btn.addEventListener("click", () => {
    const start = messageInput.selectionStart ?? messageInput.value.length;
    const end = messageInput.selectionEnd ?? messageInput.value.length;
    const text = messageInput.value;
    messageInput.value = text.slice(0, start) + emoji + text.slice(end);
    const cursor = start + emoji.length;
    messageInput.setSelectionRange(cursor, cursor);
    messageInput.focus();
    updateComposerUI();
    emojiPickerPopover.classList.add("hidden");
  });
  emojiPickerPopover.appendChild(btn);
});

emojiToggleBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  emojiPickerPopover.classList.toggle("hidden");
});

document.addEventListener("click", (e) => {
  if (!emojiPickerPopover.contains(e.target) && e.target !== emojiToggleBtn) {
    emojiPickerPopover.classList.add("hidden");
  }
});

// Auto-resize textarea + typing indicator + char count
let typingEmitTimer = null;
let isCurrentlyTyping = false;

function emitTyping(active) {
  if (!state.currentRoomId || !socket.connected) return;
  if (active && !isCurrentlyTyping) {
    isCurrentlyTyping = true;
    socket.emit("typing", { isTyping: true });
  } else if (!active && isCurrentlyTyping) {
    isCurrentlyTyping = false;
    socket.emit("typing", { isTyping: false });
  }
}

function updateComposerUI() {
  messageInput.style.height = "auto";
  messageInput.style.height = `${Math.min(120, messageInput.scrollHeight)}px`;

  const len = messageInput.value.length;
  if (len > state.maxMessageLength * 0.7) {
    charCounter.textContent = `${len}/${state.maxMessageLength}`;
    charCounter.classList.remove("hidden");
    charCounter.classList.toggle("warn", len >= state.maxMessageLength * 0.95);
  } else {
    charCounter.classList.add("hidden");
  }
}

messageInput.addEventListener("input", () => {
  updateComposerUI();
  if (messageInput.value.trim()) {
    emitTyping(true);
    clearTimeout(typingEmitTimer);
    typingEmitTimer = setTimeout(() => emitTyping(false), 1800);
  } else {
    emitTyping(false);
  }
});

messageInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter" && !e.shiftKey) {
    e.preventDefault();
    messageForm.requestSubmit();
  }
});

messageForm.addEventListener("submit", (e) => {
  e.preventDefault();
  if (!state.currentRoomId) return;

  const text = messageInput.value.trim();
  const image = state.pendingImage;
  if (!text && !image) return;

  const payload = {
    message: text,
    image,
    replyTo: state.replyTo
  };

  socket.emit("send_message", payload, (result) => {
    if (!result?.ok) {
      showToast(result?.error || t("errGeneric"), "error");
      return;
    }

    messageInput.value = "";
    state.replyTo = null;
    state.pendingImage = null;
    renderReplyPreview();
    renderImagePreview();
    updateComposerUI();
    emitTyping(false);
    scrollChatToBottom(true);
  });
});

function renderTypingIndicator() {
  const names = Array.from(state.typingPeers.values()).map((v) => v.nickname);
  if (names.length === 0) {
    typingIndicator.textContent = "";
  } else if (names.length === 1) {
    typingIndicator.textContent = t("typingOne", { name: names[0] });
  } else if (names.length === 2) {
    typingIndicator.textContent = t("typingTwo", { name1: names[0], name2: names[1] });
  } else {
    typingIndicator.textContent = t("typingMany", { count: names.length });
  }
}

// Lightbox modal
closeLightboxBtn.addEventListener("click", () => {
  imageLightboxModal.classList.add("hidden");
  lightboxImg.src = "";
});

imageLightboxModal.addEventListener("click", (e) => {
  if (e.target === imageLightboxModal) {
    imageLightboxModal.classList.add("hidden");
    lightboxImg.src = "";
  }
});

// ==================== SIDEBAR (VOICE + PARTICIPANTS) ====================
function renderVoiceControls(vState) {
  sidebarToggleBtn?.classList.toggle("voice-live", vState.isActive);

  if (vState.isActive) {
    voiceJoinBtn.classList.add("active");
    voiceJoinBtn.textContent = `📞 ${t("stopVoice")}`;
    voiceStatusBadge.textContent = t("voiceActive", { count: vState.peerCount + 1 });
    voiceStatusBadge.classList.add("active");
    voiceControlsRow.classList.remove("hidden");

    voiceMuteLabel.textContent = vState.isMuted ? t("unmuteMic") : t("muteMic");
    voiceMuteBtn.classList.toggle("active-alert", vState.isMuted);

    voiceDeafenLabel.textContent = vState.isDeafened ? t("undeafenAudio") : t("deafenAudio");
    voiceDeafenBtn.classList.toggle("active-alert", vState.isDeafened);
  } else {
    voiceJoinBtn.classList.remove("active");
    voiceJoinBtn.textContent = `🎤 ${t("startVoice")}`;
    voiceStatusBadge.textContent = t("voiceInactive");
    voiceStatusBadge.classList.remove("active");
    voiceControlsRow.classList.add("hidden");
  }
}

function renderVoicePeers(peers) {
  voicePeersList.textContent = "";

  if (!voiceChat.isActive && peers.length === 0) {
    voicePeersEmpty.classList.remove("hidden");
    return;
  }

  voicePeersEmpty.classList.add("hidden");

  // Render self entry if active
  if (voiceChat.isActive) {
    const selfParticipant = state.participants.find((p) => p.id === state.selfId);
    const selfItem = document.createElement("li");
    selfItem.className = "voice-peer-item";

    const top = document.createElement("div");
    top.className = "voice-peer-top";

    const ident = document.createElement("div");
    ident.className = "peer-identity";

    const av = document.createElement("span");
    av.className = `peer-avatar-sm ${voiceChat.isSpeaking ? "speaking" : ""}`;
    av.style.backgroundColor = selfParticipant?.color || "#2563eb";
    av.textContent = getInitials(selfParticipant?.nickname || "Me");

    const name = document.createElement("span");
    name.className = "peer-name";
    name.textContent = `${selfParticipant?.nickname || "Guest"} (${t("youTag")})`;

    ident.append(av, name);

    const flags = document.createElement("div");
    flags.className = "peer-flags";
    flags.textContent = `${voiceChat.isMuted ? "🔇" : "🎙️"} ${voiceChat.isDeafened ? "🔕" : ""}`;

    top.append(ident, flags);
    selfItem.appendChild(top);
    voicePeersList.appendChild(selfItem);
  }

  for (const peer of peers) {
    const li = document.createElement("li");
    li.className = "voice-peer-item";

    const top = document.createElement("div");
    top.className = "voice-peer-top";

    const ident = document.createElement("div");
    ident.className = "peer-identity";

    const av = document.createElement("span");
    av.className = `peer-avatar-sm ${peer.speaking && !peer.muted ? "speaking" : ""}`;
    av.style.backgroundColor = peer.color || "#3b82f6";
    av.textContent = getInitials(peer.nickname);

    const name = document.createElement("span");
    name.className = "peer-name";
    name.textContent = peer.nickname;

    ident.append(av, name);

    const flags = document.createElement("div");
    flags.className = "peer-flags";
    flags.textContent = `${peer.muted ? "🔇" : "🎙️"} ${peer.deafened ? "🔕" : ""}`;

    top.append(ident, flags);

    const volRow = document.createElement("div");
    volRow.className = "peer-volume-row";

    const volIcon = document.createElement("span");
    volIcon.textContent = "🔈";

    const slider = document.createElement("input");
    slider.type = "range";
    slider.min = "0";
    slider.max = "150";
    slider.value = String(Math.round((peer.volume ?? 1) * 100));
    slider.className = "peer-volume-slider";

    const volLabel = document.createElement("span");
    volLabel.textContent = `${slider.value}%`;

    slider.addEventListener("input", () => {
      volLabel.textContent = `${slider.value}%`;
      voiceChat.setPeerVolume(peer.peerId, Number(slider.value) / 100);
    });

    volRow.append(volIcon, slider, volLabel);
    li.append(top, volRow);
    voicePeersList.appendChild(li);
  }
}

async function populateVoiceMicDevices() {
  const devices = await voiceChat.listInputDevices();
  const prev = voiceMicSelect.value;
  voiceMicSelect.textContent = "";

  const defOpt = document.createElement("option");
  defOpt.value = "";
  defOpt.textContent = t("defaultDevice");
  voiceMicSelect.appendChild(defOpt);

  devices.forEach((dev, idx) => {
    const opt = document.createElement("option");
    opt.value = dev.deviceId;
    opt.textContent = dev.label || `Microphone ${idx + 1}`;
    voiceMicSelect.appendChild(opt);
  });

  if (prev && devices.some((d) => d.deviceId === prev)) {
    voiceMicSelect.value = prev;
  }
}

voiceJoinBtn.addEventListener("click", async () => {
  if (!state.currentRoomId) {
    showToast(t("errVoiceJoinFirst"), "warning");
    return;
  }

  if (voiceChat.isActive) {
    voiceChat.stop(true);
    return;
  }

  if (micTester.isActive) {
    micTester.stop();
  }

  voiceJoinBtn.disabled = true;
  try {
    await voiceChat.start(state.currentRoomId);
    await populateVoiceMicDevices();
  } catch {
    showToast(t("errMicPermission"), "error");
  } finally {
    voiceJoinBtn.disabled = false;
  }
});

voiceMuteBtn.addEventListener("click", () => {
  voiceChat.toggleMute();
  renderVoicePeers(voiceChat.getPeersList());
});

voiceDeafenBtn.addEventListener("click", () => {
  voiceChat.toggleDeafen();
  renderVoicePeers(voiceChat.getPeersList());
});

noiseSuppressionToggle.addEventListener("change", (e) => {
  voiceChat.setNoiseSuppression(e.target.checked);
});

voiceMicSelect.addEventListener("change", (e) => {
  voiceChat.setInputDevice(e.target.value);
});

function renderParticipants() {
  const count = state.participants.length;
  if (headerOnlineNum) {
    headerOnlineNum.textContent = String(count);
  }
  if (headerOnlineCount) {
    headerOnlineCount.title = t("onlineCount", { count });
  }
  participantsTitleCount.textContent = `👥 ${t("participantsTitle", { count })}`;
  participantsList.textContent = "";

  for (const p of state.participants) {
    const isSelf = p.id === state.selfId;
    const li = document.createElement("li");
    li.className = "participant-item";

    const left = document.createElement("div");
    left.className = "participant-left";

    const av = document.createElement("span");
    av.className = `peer-avatar-sm ${p.speaking && !p.muted ? "speaking" : ""}`;
    av.style.backgroundColor = p.color || "#2563eb";
    av.textContent = getInitials(p.nickname);

    const name = document.createElement("span");
    name.className = "peer-name";
    name.textContent = p.nickname;

    left.append(av, name);

    if (isSelf) {
      const badge = document.createElement("span");
      badge.className = "you-tag";
      badge.textContent = t("youTag");
      left.appendChild(badge);
    }

    const right = document.createElement("div");
    right.className = "peer-flags";
    if (p.inVoice) {
      const voiceBadge = document.createElement("span");
      voiceBadge.textContent = p.muted ? "🔇" : "🎧";
      right.appendChild(voiceBadge);
    }

    if (isSelf) {
      const editBtn = document.createElement("button");
      editBtn.type = "button";
      editBtn.className = "btn-icon-xs";
      editBtn.title = t("editNicknameTitle");
      editBtn.textContent = "✏️";
      editBtn.addEventListener("click", () => {
        state.editingNickname = !state.editingNickname;
        renderParticipants();
      });
      right.appendChild(editBtn);
    }

    li.append(left, right);
    participantsList.appendChild(li);

    if (isSelf && state.editingNickname) {
      const form = document.createElement("form");
      form.className = "inline-nick-edit";

      const input = document.createElement("input");
      input.type = "text";
      input.maxLength = 30;
      input.value = p.nickname;

      const saveBtn = document.createElement("button");
      saveBtn.type = "submit";
      saveBtn.className = "btn btn-sm btn-primary";
      saveBtn.textContent = t("saveNickname");

      form.addEventListener("submit", (e) => {
        e.preventDefault();
        const nextName = saveNickname(input.value);
        lobbyNicknameInput.value = nextName === "Guest" ? "" : nextName;
        socket.emit("update_nickname", { nickname: nextName }, (res) => {
          if (!res?.ok) {
            showToast(res?.error || t("errGeneric"), "error");
            return;
          }
          state.editingNickname = false;
          renderParticipants();
        });
      });

      form.append(input, saveBtn);
      participantsList.appendChild(form);
      setTimeout(() => input.focus(), 20);
    }
  }
}

// ==================== SOCKET EVENTS ====================
let hasConnectedOnce = false;

socket.on("connect", () => {
  connectionBanner.classList.add("hidden");
  connectionBanner.classList.remove("error");

  const pathRoom = getRoomIdFromPath();
  if (state.currentRoomId) {
    // Auto-rejoin active session after network drop
    joinSocketRoom(state.currentRoomId, state.currentPassword, false);
    if (hasConnectedOnce) {
      showToast(t("rejoined"), "success");
    }
  } else if (pathRoom && !hasConnectedOnce) {
    enterRoomFlow(pathRoom);
  }
  hasConnectedOnce = true;
});

socket.on("disconnect", () => {
  if (voiceChat.isActive) {
    voiceChat.stop(false);
  }
  if (state.currentRoomId) {
    connectionBannerText.textContent = t("reconnecting");
    connectionBanner.classList.remove("hidden", "error");
  }
});

socket.on("connect_error", () => {
  if (state.currentRoomId) {
    connectionBannerText.textContent = t("disconnected");
    connectionBanner.classList.remove("hidden");
    connectionBanner.classList.add("error");
  }
});

socket.on("room_history", (messages) => {
  state.messages = Array.isArray(messages) ? messages : [];
  renderAllMessages();
});

socket.on("room_state", (roomState) => {
  state.selfId = roomState.selfId;
  state.hasPassword = Boolean(roomState.hasPassword);
  state.participants = Array.isArray(roomState.participants) ? roomState.participants : [];
  renderParticipants();
});

socket.on("participants_updated", (list) => {
  state.participants = Array.isArray(list) ? list : [];
  renderParticipants();
  if (voiceChat.isActive) {
    voiceChat.syncParticipants(state.participants);
    renderVoicePeers(voiceChat.getPeersList());
  }
});

socket.on("receive_message", (msg) => {
  const prev = state.messages[state.messages.length - 1] || null;
  state.messages.push(msg);
  renderSingleMessage(msg, prev);

  if (state.typingPeers.has(msg.senderId)) {
    clearTimeout(state.typingPeers.get(msg.senderId).timer);
    state.typingPeers.delete(msg.senderId);
    renderTypingIndicator();
  }

  if (msg.senderId !== state.selfId && state.soundEnabled) {
    playNotificationSound();
  }

  if (state.isNearBottom || msg.senderId === state.selfId) {
    scrollChatToBottom(false);
  } else {
    state.unreadCount += 1;
    unreadBadge.textContent = String(state.unreadCount);
    unreadBadge.classList.remove("hidden");
    scrollToBottomBtn.classList.remove("hidden");
  }
});

socket.on("message_reaction_updated", ({ messageId, reactions }) => {
  const msg = state.messages.find((m) => m.id === messageId);
  if (msg) {
    msg.reactions = reactions;
  }
  const safeId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(messageId) : messageId;
  const row = messagesList.querySelector(`[data-message-id="${safeId}"]`);
  if (!row) return;
  const oldBar = row.querySelector(".msg-reactions");
  if (oldBar && msg) {
    oldBar.replaceWith(createReactionBar(msg));
  }
});

socket.on("system_message", (payload) => {
  appendSystemMessage(payload);
});

socket.on("user_typing", ({ id, nickname, isTyping }) => {
  if (!id || id === state.selfId) return;

  if (state.typingPeers.has(id)) {
    clearTimeout(state.typingPeers.get(id).timer);
    state.typingPeers.delete(id);
  }

  if (isTyping) {
    const timer = setTimeout(() => {
      state.typingPeers.delete(id);
      renderTypingIndicator();
    }, 3000);
    state.typingPeers.set(id, { nickname, timer });
  }

  renderTypingIndicator();
});

// ==================== KEYBOARD SHORTCUTS ====================
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape") {
    if (!imageLightboxModal.classList.contains("hidden")) {
      imageLightboxModal.classList.add("hidden");
      lightboxImg.src = "";
    } else if (!emojiPickerPopover.classList.contains("hidden")) {
      emojiPickerPopover.classList.add("hidden");
    } else if (state.replyTo) {
      state.replyTo = null;
      renderReplyPreview();
    }
    return;
  }

  const tag = document.activeElement?.tagName;
  if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
    return;
  }

  if (voiceChat.isActive) {
    if (e.key.toLowerCase() === "m") {
      e.preventDefault();
      voiceChat.toggleMute();
      renderVoicePeers(voiceChat.getPeersList());
    } else if (e.key.toLowerCase() === "d") {
      e.preventDefault();
      voiceChat.toggleDeafen();
      renderVoicePeers(voiceChat.getPeersList());
    }
  }
});

// ==================== BOOTSTRAP ====================
async function loadServerConfig() {
  try {
    const res = await fetch("/api/config");
    if (!res.ok) return;
    const cfg = await res.json();
    if (typeof cfg.maxMessageLength === "number") {
      state.maxMessageLength = cfg.maxMessageLength;
      messageInput.maxLength = cfg.maxMessageLength;
    }
    if (typeof cfg.maxImageBytes === "number") {
      state.maxImageBytes = cfg.maxImageBytes;
    }
    if (Array.isArray(cfg.iceServers)) {
      voiceChat.setIceServers(cfg.iceServers);
    }
  } catch {
    // use client defaults
  }
}

setLang(getLang());
syncLangButtons();
syncThemeButtons();
syncSoundButton();
renderRecentRooms();
renderVoiceControls(voiceChat.getState());
loadServerConfig();
