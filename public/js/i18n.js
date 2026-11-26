const TRANSLATIONS = {
  vi: {
    appTagline: "Chat & Voice ẩn danh tức thì, không cần đăng ký",
    heroTitle: "Trò chuyện tức thì, không dấu vết",
    heroSubtitle:
      "Tạo phòng chat & thoại WebRTC chỉ trong 1 giây. Tin nhắn tự động xóa khi phòng hết hạn.",
    featureAnonTitle: "Ẩn danh hoàn toàn",
    featureAnonDesc: "Không tài khoản, không email, không lưu lịch sử dài hạn.",
    featureVoiceTitle: "Voice WebRTC HD",
    featureVoiceDesc: "Lọc ồn thông minh, chỉnh âm lượng từng người, độ trễ thấp.",
    featureMediaTitle: "Ảnh & Emoji nhanh",
    featureMediaDesc: "Dán ảnh trực tiếp, trả lời tin nhắn, thả cảm xúc realtime.",
    yourNickname: "Biệt danh của bạn",
    nicknamePlaceholder: "Nhập biệt danh (mặc định: Guest)",
    createRoomTitle: "Tạo phòng mới",
    customRoomLabel: "Mã phòng tùy chọn (để trống để tự tạo)",
    customRoomPlaceholder: "VD: team-dev-01 (3-32 ký tự)",
    roomPasswordLabel: "Mật khẩu phòng (tùy chọn)",
    roomPasswordPlaceholder: "Để trống nếu phòng công khai",
    createRoomBtn: "Tạo & Vào phòng",
    joinRoomTitle: "Tham gia phòng có sẵn",
    joinRoomLabel: "Nhập mã phòng hoặc dán link",
    joinRoomPlaceholder: "VD: st-a8k3m2p9 hoặc https://.../room/...",
    joinRoomBtn: "Vào phòng",
    recentRooms: "Phòng gần đây",
    quickTestMic: "Kiểm tra Micro trước khi vào",
    themeLight: "Chế độ sáng",
    themeDark: "Chế độ tối",
    switchLang: "Switch to English",
    copyLink: "Sao chép link",
    linkCopied: "Đã sao chép link phòng!",
    roomCodeCopied: "Đã sao chép mã phòng!",
    copyFailed: "Không thể sao chép vào clipboard.",
    leaveRoom: "Rời phòng",
    onlineCount: "{count} trực tuyến",
    onlineLabel: "trực tuyến",
    drawerTitle: "Kênh thoại & Thành viên",
    connected: "Đã kết nối",
    connecting: "Đang kết nối...",
    reconnecting: "Mất kết nối — đang tự động kết nối lại...",
    disconnected: "Đã ngắt kết nối máy chủ.",
    rejoined: "Đã kết nối lại vào phòng!",
    emptyChatTitle: "Phòng đã sẵn sàng!",
    emptyChatDesc: "Chia sẻ link phòng để mời mọi người tham gia trò chuyện hoặc bật voice.",
    typingOne: "{name} đang nhập...",
    typingTwo: "{name1} và {name2} đang nhập...",
    typingMany: "{count} người đang nhập...",
    scrollBottom: "Xuống mới nhất",
    replyingTo: "Đang trả lời {name}",
    imageAttachment: "[Hình ảnh]",
    messagePlaceholder: "Nhập tin nhắn...",
    messageInputHint: "Enter để gửi • Shift+Enter xuống dòng • Ctrl+V dán ảnh",
    sendBtn: "Gửi",
    attachImageTitle: "Đính kèm ảnh",
    emojiBtnTitle: "Chèn emoji",
    replyAction: "Trả lời",
    reactAction: "Thả cảm xúc",
    copyAction: "Sao chép",
    copiedText: "Đã sao chép tin nhắn.",
    voiceTitle: "Kênh thoại",
    voiceInactive: "Chưa kết nối thoại",
    voiceActive: "Đang thoại ({count} người)",
    startVoice: "Tham gia Voice",
    stopVoice: "Rời Voice",
    muteMic: "Tắt Mic (M)",
    unmuteMic: "Bật Mic (M)",
    deafenAudio: "Tắt Loa (D)",
    undeafenAudio: "Bật Loa (D)",
    krispFilter: "Lọc ồn (Krisp)",
    micDeviceLabel: "Thiết bị Micro",
    defaultDevice: "Mặc định hệ thống",
    testMicBtn: "Test Mic",
    voicePeersEmpty: "Chưa có ai trong kênh thoại.",
    participantsTitle: "Thành viên trực tuyến ({count})",
    youTag: "Bạn",
    editNicknameTitle: "Đổi biệt danh",
    saveNickname: "Lưu",
    cancel: "Hủy",
    soundOnTitle: "Âm báo đang bật (nhấn để tắt)",
    soundOffTitle: "Âm báo đang tắt (nhấn để bật)",
    sidebarToggleTitle: "Thành viên & Voice",
    passwordModalTitle: "Phòng có mật khẩu",
    passwordModalDesc: "Nhập mật khẩu để tham gia phòng {roomId}:",
    passwordInputPlaceholder: "Mật khẩu phòng...",
    confirmJoin: "Xác nhận vào phòng",
    micTestTitle: "Kiểm tra Microphone",
    micTestDesc: "Nói vào micro để kiểm tra mức âm lượng và nghe lại giọng của bạn.",
    micTestInit: "Đang khởi tạo micro...",
    micTestListening: "Đang nghe lại giọng của bạn. Hãy nói thử!",
    micTestVisualOnly: "Đang đo âm lượng (không phát lại loa).",
    micTestActiveLevel: "Micro hoạt động tốt! Âm lượng: {pct}%",
    micTestStopped: "Đã dừng kiểm tra.",
    micTestInVoice: "Đang kiểm tra trực tiếp mic của kênh thoại. Hãy nói thử!",
    micTestMutedInVoice: "Mic đang tắt trong kênh thoại — hãy bật Mic để kiểm tra âm lượng.",
    micTestUnsupported: "Trình duyệt không hỗ trợ micro (cần truy cập qua HTTPS).",
    micTestStopVoiceFirst: "Vui lòng rời kênh thoại trước khi Test Mic.",
    micTestError: "Không thể truy cập micro. Hãy kiểm tra quyền trình duyệt.",
    micTestPlayback: "Nghe lại giọng",
    micTestPlaybackTapHint: "Trình duyệt chặn tự phát loa — hãy bật lại công tắc Nghe lại giọng.",
    closeBtn: "Đóng",
    sysJoined: "{name} đã tham gia phòng.",
    sysLeft: "{name} đã rời phòng.",
    sysRenamed: "{oldName} đã đổi tên thành {name}.",
    errInvalidRoom: "Mã phòng không hợp lệ (dùng 3-32 ký tự chữ, số, _ hoặc -).",
    errMicPermission: "Không thể truy cập micro. Vui lòng cấp quyền cho trình duyệt.",
    errVoiceJoinFirst: "Hãy tham gia một phòng trước khi bật Voice.",
    errImageProcess: "Không thể xử lý ảnh. Hãy chọn ảnh PNG/JPEG/WebP/GIF hợp lệ.",
    errImageTooLarge: "Ảnh quá lớn sau khi nén (tối đa ~1.4 MB).",
    errGeneric: "Đã có lỗi xảy ra. Vui lòng thử lại.",
    protectedRoomBadge: "Phòng có mật khẩu",
    guestDefault: "Guest"
  },
  en: {
    appTagline: "Instant anonymous chat & voice, no sign-up required",
    heroTitle: "Instant conversations, zero footprint",
    heroSubtitle:
      "Spin up an anonymous chat & WebRTC voice room in 1 second. Messages expire automatically.",
    featureAnonTitle: "Truly Anonymous",
    featureAnonDesc: "No accounts, no emails, no permanent message logs.",
    featureVoiceTitle: "HD WebRTC Voice",
    featureVoiceDesc: "Smart noise gate, per-peer volume control, ultra-low latency.",
    featureMediaTitle: "Images & Reactions",
    featureMediaDesc: "Paste images directly, reply inline, react in real time.",
    yourNickname: "Your Nickname",
    nicknamePlaceholder: "Enter a nickname (default: Guest)",
    createRoomTitle: "Create a New Room",
    customRoomLabel: "Custom Room ID (leave blank to auto-generate)",
    customRoomPlaceholder: "e.g. team-sync-01 (3-32 chars)",
    roomPasswordLabel: "Room Password (optional)",
    roomPasswordPlaceholder: "Leave empty for public room",
    createRoomBtn: "Create & Join",
    joinRoomTitle: "Join an Existing Room",
    joinRoomLabel: "Enter Room ID or paste invite URL",
    joinRoomPlaceholder: "e.g. st-a8k3m2p9 or https://.../room/...",
    joinRoomBtn: "Join Room",
    recentRooms: "Recent Rooms",
    quickTestMic: "Test Microphone First",
    themeLight: "Light mode",
    themeDark: "Dark mode",
    switchLang: "Chuyển sang Tiếng Việt",
    copyLink: "Copy Link",
    linkCopied: "Room invite link copied!",
    roomCodeCopied: "Room code copied!",
    copyFailed: "Could not copy to clipboard.",
    leaveRoom: "Leave",
    onlineCount: "{count} online",
    onlineLabel: "online",
    drawerTitle: "Voice & Members",
    connected: "Connected",
    connecting: "Connecting...",
    reconnecting: "Connection lost — reconnecting automatically...",
    disconnected: "Disconnected from server.",
    rejoined: "Reconnected to room!",
    emptyChatTitle: "Room is ready!",
    emptyChatDesc: "Share the room link to invite others to chat or start voice.",
    typingOne: "{name} is typing...",
    typingTwo: "{name1} and {name2} are typing...",
    typingMany: "{count} people are typing...",
    scrollBottom: "Jump to latest",
    replyingTo: "Replying to {name}",
    imageAttachment: "[Image]",
    messagePlaceholder: "Type a message...",
    messageInputHint: "Enter to send • Shift+Enter newline • Ctrl+V paste image",
    sendBtn: "Send",
    attachImageTitle: "Attach image",
    emojiBtnTitle: "Insert emoji",
    replyAction: "Reply",
    reactAction: "React",
    copyAction: "Copy",
    copiedText: "Message copied.",
    voiceTitle: "Voice Channel",
    voiceInactive: "Voice disconnected",
    voiceActive: "In voice ({count} connected)",
    startVoice: "Join Voice",
    stopVoice: "Leave Voice",
    muteMic: "Mute Mic (M)",
    unmuteMic: "Unmute Mic (M)",
    deafenAudio: "Deafen (D)",
    undeafenAudio: "Undeafen (D)",
    krispFilter: "Noise Filter (Krisp)",
    micDeviceLabel: "Microphone Device",
    defaultDevice: "System Default",
    testMicBtn: "Test Mic",
    voicePeersEmpty: "No one in voice yet.",
    participantsTitle: "Online Members ({count})",
    youTag: "You",
    editNicknameTitle: "Change nickname",
    saveNickname: "Save",
    cancel: "Cancel",
    soundOnTitle: "Notification sound on (click to mute)",
    soundOffTitle: "Notification sound muted (click to enable)",
    sidebarToggleTitle: "Members & Voice",
    passwordModalTitle: "Password Required",
    passwordModalDesc: "Enter the password to join room {roomId}:",
    passwordInputPlaceholder: "Room password...",
    confirmJoin: "Unlock & Join",
    micTestTitle: "Microphone Test",
    micTestDesc: "Speak into your microphone to test volume levels and loopback audio.",
    micTestInit: "Requesting microphone access...",
    micTestListening: "Loopback active. Say something!",
    micTestVisualOnly: "Level meter only (loopback muted).",
    micTestActiveLevel: "Microphone working! Level: {pct}%",
    micTestStopped: "Test stopped.",
    micTestInVoice: "Testing active voice channel mic. Speak now!",
    micTestMutedInVoice: "Your mic is muted in voice — unmute to test levels.",
    micTestUnsupported: "Microphone API unavailable (HTTPS required).",
    micTestStopVoiceFirst: "Please leave the voice channel before testing your mic.",
    micTestError: "Cannot access microphone. Check browser permissions.",
    micTestPlayback: "Hear yourself",
    micTestPlaybackTapHint: "Browser blocked autoplay — toggle Hear yourself to enable audio.",
    closeBtn: "Close",
    sysJoined: "{name} joined the room.",
    sysLeft: "{name} left the room.",
    sysRenamed: "{oldName} changed nickname to {name}.",
    errInvalidRoom: "Invalid room ID (use 3-32 letters, numbers, _ or -).",
    errMicPermission: "Cannot access microphone. Please check browser permissions.",
    errVoiceJoinFirst: "Join a room first before starting voice chat.",
    errImageProcess: "Could not process image. Choose a valid PNG/JPEG/WebP/GIF file.",
    errImageTooLarge: "Image is too large even after compression (max ~1.4 MB).",
    errGeneric: "Something went wrong. Please try again.",
    protectedRoomBadge: "Password protected",
    guestDefault: "Guest"
  }
};

let currentLang = "vi";
try {
  const saved = localStorage.getItem("swifttalk_lang");
  if (saved === "vi" || saved === "en") {
    currentLang = saved;
  }
} catch {
  // ignore storage errors
}

export function getLang() {
  return currentLang;
}

export function setLang(lang) {
  currentLang = lang === "en" ? "en" : "vi";
  try {
    localStorage.setItem("swifttalk_lang", currentLang);
  } catch {
    // ignore
  }
  document.documentElement.lang = currentLang;
  applyTranslations(document);
  return currentLang;
}

export function t(key, vars = {}) {
  const table = TRANSLATIONS[currentLang] || TRANSLATIONS.vi;
  let template = table[key] ?? TRANSLATIONS.en[key] ?? key;
  for (const [k, v] of Object.entries(vars)) {
    template = template.replaceAll(`{${k}}`, String(v));
  }
  return template;
}

export function applyTranslations(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (key) {
      el.textContent = t(key);
    }
  });

  root.querySelectorAll("[data-i18n-placeholder]").forEach((el) => {
    const key = el.getAttribute("data-i18n-placeholder");
    if (key) {
      el.setAttribute("placeholder", t(key));
    }
  });

  root.querySelectorAll("[data-i18n-title]").forEach((el) => {
    const key = el.getAttribute("data-i18n-title");
    if (key) {
      el.setAttribute("title", t(key));
    }
  });

  root.querySelectorAll("[data-i18n-aria]").forEach((el) => {
    const key = el.getAttribute("data-i18n-aria");
    if (key) {
      el.setAttribute("aria-label", t(key));
    }
  });
}
