# ⚡ SwiftTalk v2.0 — Anonymous Real-time Chat & Voice Platform

**SwiftTalk** là nền tảng trò chuyện và thoại ẩn danh theo thời gian thực (real-time), tối ưu cho tốc độ, quyền riêng tư và triển khai production — không cần tài khoản, không cần đăng ký.

---

## ✨ Tính năng Production v2.0

### 💬 Chat Real-time
- **Phòng tức thì & tùy chỉnh:** Tạo phòng mã ngẫu nhiên (`st-xxxxxxxx`) hoặc tự đặt mã phòng (3–32 ký tự), hỗ trợ tùy chọn **mật khẩu phòng** (hash `scrypt` + `timingSafeEqual`).
- **Trải nghiệm nhắn tin hiện đại:**
  - Trả lời tin nhắn (Reply quote)
  - Thả cảm xúc realtime (Emoji Reactions) & bảng chọn Emoji nhanh
  - Chia sẻ ảnh tạm thời (nén tự động phía client qua `<canvas>`, hỗ trợ `Ctrl+V` dán ảnh, kéo chọn file và Lightbox phóng to)
  - Hiển thị trạng thái đang nhập (`typing indicator`)
  - Tự động nhận diện link URL an toàn (`rel="noopener noreferrer"`), không HTML double-encoding
  - Gom nhóm tin nhắn liên tiếp, nút cuộn xuống mới nhất kèm số tin chưa đọc, âm báo tùy chỉnh
- **Danh sách thành viên trực tuyến:** Hiển thị thành viên online, trạng thái voice và hỗ trợ đổi biệt danh ngay trong phòng.

### 🎧 Voice Chat WebRTC HD
- **Peer-to-Peer Mesh WebRTC:** Hỗ trợ STUN mặc định và cấu hình **TURN server** qua biến môi trường cho mạng NAT/Firewall khắt khe.
- **Lọc ồn thông minh (Krisp mode):** Web Audio API (`AnalyserNode` + `GainNode` noise gate + `DynamicsCompressorNode`), bật/tắt trực tiếp không cần ngắt kết nối.
- **Điều khiển đầy đủ:**
  - Nút **Mute (`M`)** & **Deafen (`D`)** đồng bộ trạng thái tới tất cả thành viên
  - Vòng sáng hiển thị người đang nói (Speaking indicator)
  - Thanh trượt điều chỉnh âm lượng riêng cho từng người (`0%–150%`)
  - Chuyển đổi thiết bị Micro trực tiếp khi đang thoại
  - Công cụ **Test Micro** kiểu Discord (nghe lại giọng + chọn thiết bị + đo mức âm lượng)

### 🌍 Song ngữ & Giao diện
- **Song ngữ Việt / Anh:** Chuyển đổi tức thì, mặc định Tiếng Việt.
- **Light / Dark Mode:** Tự động theo hệ thống hoặc lưu lựa chọn người dùng (không flash trắng khi tải trang).
- **Responsive Mobile:** Bố cục `100dvh`, ngăn kéo sidebar trên thiết bị di động.

### 🛡️ Bảo mật & Sẵn sàng Production
- **Helmet & CSP:** Chính sách Content Security Policy chặt chẽ, chống XSS/clickjacking.
- **Chống spam & DoS:** Rate limiting cho REST API (`express-rate-limit`) và từng sự kiện Socket.IO (`SocketRateLimiter`), giới hạn kích thước payload, từ chối ảnh SVG độc hại.
- **Cách ly tín hiệu WebRTC:** Server chỉ chuyển tiếp `voice_offer`, `voice_answer`, `voice_ice_candidate` giữa các peer đang cùng ở trong một phòng thoại.
- **Lưu trữ linh hoạt:** Tự động sử dụng **Redis (`ioredis`)** khi cấu hình `REDIS_URL`, và tự động fallback về RAM nếu không có hoặc Redis tạm gián đoạn.
- **Healthcheck & Graceful Shutdown:** Endpoint `GET /health` và xử lý `SIGTERM`/`SIGINT`.

---

## 🧱 Cấu trúc dự án

```text
SwiftTalk/
├── server.js               # Entry point Express + Socket.IO + Helmet + Compression
├── src/
│   ├── config.js           # Quản lý biến môi trường & cấu hình STUN/TURN
│   ├── security.js         # Validation, sanitize, scrypt password, rate limiter
│   └── store.js            # RoomStore (In-memory RAM + optional Redis persistence)
├── public/
│   ├── index.html          # Giao diện Lobby + Room + Modals
│   ├── style.css           # Light/Dark theme & responsive layout
│   └── js/
│       ├── theme-init.js   # Khởi tạo theme sớm tránh FOUC
│       ├── i18n.js         # Từ điển song ngữ VI / EN
│       ├── utils.js        # Toast, nén ảnh, parse link an toàn, recent rooms
│       ├── voice.js        # WebRTC engine + Web Audio noise gate & per-peer volume
│       ├── mictest.js      # Modal kiểm tra micro
│       └── app.js          # Bộ điều phối giao diện & Socket.IO client
├── test/
│   └── server.test.js      # Integration tests (node:test + socket.io-client)
├── Dockerfile              # Multi-stage/Alpine non-root container
├── render.yaml             # Cấu hình triển khai Render
└── .env.example            # Mẫu biến môi trường
```

---

## 🚀 Chạy Local & Kiểm thử

Yêu cầu: **Node.js 18+**

```bash
npm install
npm run dev
```

Mở trình duyệt tại `http://localhost:3001`.

Chạy bộ kiểm thử tự động:

```bash
npm test
```

---

## ⚙️ Biến môi trường

Xem chi tiết tại [.env.example](./.env.example):

| Biến | Mặc định | Mô tả |
| :--- | :--- | :--- |
| `PORT` | `3001` | Cổng HTTP server |
| `NODE_ENV` | `development` | `production` hoặc `development` |
| `CORS_ORIGIN` | `*` | Origin được phép (ngăn cách bằng dấu phẩy) |
| `TRUST_PROXY` | `1` | Bật trust proxy khi chạy sau Nginx/Render/Cloudflare |
| `ROOM_TTL_MS` | `7200000` | Thời gian tự xóa phòng không hoạt động (2 giờ) |
| `MAX_ROOMS` | `500` | Giới hạn số phòng tối đa trên server |
| `MAX_USERS_PER_ROOM` | `50` | Số người tối đa trong mỗi phòng |
| `REDIS_URL` | *(trống)* | URL Redis (nếu để trống sẽ lưu tạm trong RAM) |
| `TURN_URLS` | *(trống)* | Danh sách TURN server URL cho WebRTC (ngăn cách dấu phẩy) |
| `TURN_USERNAME` | *(trống)* | Username TURN server |
| `TURN_CREDENTIAL` | *(trống)* | Credential TURN server |

---

## 🐳 Triển khai Production

### Docker
```bash
docker build -t swifttalk .
docker run -d -p 3001:3001 --env-file .env --name swifttalk swifttalk
```

### Render
Repository đã cấu hình sẵn `render.yaml` với `npm ci --omit=dev`, `healthCheckPath: /health` và `TRUST_PROXY=1`. Chỉ cần kết nối repo trên Render và (tùy chọn) thêm `REDIS_URL` hoặc `TURN_URLS` trong Environment Variables.
