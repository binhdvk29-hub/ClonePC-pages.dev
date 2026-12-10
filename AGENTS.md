# Clone PC pages.dev — Antigravity Workspace Guide

## 1. Mục tiêu dự án
- Ứng dụng PC chạy nền 24/7 cực nhẹ (Zero external npm dependencies, chạy thuần **Node.js >= 22** + **Microsoft Edge / Google Chrome CDP**).
- Target webgame: `https://volamidle.pages.dev` (cùng link với bản Android, nhưng dự án này hoàn toàn độc lập với thư mục Android).
- Mục đích cốt lõi:
  1. Treo nhiều tài khoản **Clone** + tài khoản **Main** ổn định nhiều ngày, tiêu thụ tối thiểu RAM/CPU/GPU.
  2. Tuân thủ giới hạn **tối đa 8 tài khoản online / 1 IP** qua 2 cơ chế hợp lệ:
     - **Proxy Pool / IP Group**: gán proxy HTTP/SOCKS5 riêng cho từng nhóm tối đa 8 acc (cách ly `BrowserContext` qua CDP `Target.createBrowserContext`).
     - **Shift Rotation (Xoay ca <= 8 acc / IP)**: tự động chia cụm tối đa 8 acc cùng IP luân phiên chạy hoạt động ngày + dồn tài nguyên rồi đăng xuất sạch sang ca kế tiếp.
  3. Tự động **bơm/dồn tài nguyên (KNB, Bạc, VLMT, TTK, Rương Ngựa, Đồ hiếm)** từ Clone về Main qua **Hòm thư trong game (`Y0("mail")`)** (an toàn 0% bị cướp) hoặc **Chợ (`Y0("mkt")`)**.

## 2. Kiến trúc mã nguồn
- `src/main.js`: Entry point — khởi tạo DataStore, BrowserPool, Coordinator, Dashboard HTTP/SSE server.
- `src/config/store.js`: Quản lý JSON DB (`data/db.json`), Proxy Pools, Accounts (`MAIN` | `CLONE`), AutoConfig (`vlmauto-107`), TransferConfig, Bulk Import (`user|pass|role|proxy`).
- `src/cdp/cdp-client.js`: Native WebSocket CDP client (dùng `WebSocket` sẵn có của Node v22+/v26).
- `src/cdp/browser-pool.js`: Quản lý tiến trình Edge/Chrome headless (`--headless=new --disable-gpu --blink-settings=imagesEnabled=false --mute-audio`), chặn asset nặng bằng CDP `Fetch`, snapshot/restore `localStorage` mỗi acc, và hỗ trợ nút **Mở cửa sổ xem** (`openVisible`) tạm dừng headless để tránh kick `sess_ok`.
- `src/inject/stealth-loop.js`: Driver `rAF` chuẩn tốc độ `1.0x` (`safeDelta <= 155ms`), giữ `visibilityState = visible`, polyfill `window.AndroidBridge` -> `__pcBridgeEmit`.
- `src/inject/login-step.js`: Tự động điền tài khoản (`#naU`/`#naP`), xử lý `#ssHere` ("Chơi ở đây"), `#fcOk`, chọn nhân vật (`#csGo`).
- `src/inject/autopilot-template.js` + `src/inject/autopilot-core.js`: Toàn bộ lõi AutoPilot `vlmauto-107` đồng bộ từ bản Android (`Dã Tẩu`, `LBDT`, `Sát Thủ`, `Phó Bản`, `Thủ Bảo Khố`, `Leo Tháp 1000 tầng + sau hết tầng`, `Buff`, `Boss Hoàng Kim #1`).
- `src/inject/transfer-mail-market.js`: Thu thập tồn kho/KNB/Bạc của Clone, gửi Thư về nhân vật Main (`#nmTo`, `#nmGold`, `#nmInv`, `#nmSend`) & Main tự nhận hết (`#nmAll`).
- `src/core/coordinator.js`: Điều phối Stagger Login, Enforce giới hạn `<= 8 acc / IP`, Xoay ca (`ShiftScheduler`), Watchdog chống treo/reload định kỳ, và Bus điều phối gửi/nhận Thư giữa Clone & Main.
- `src/server/dashboard-server.js` + `src/ui/*`: Web UI quản trị cục bộ tại `http://127.0.0.1:8787`.

## 3. Lệnh kiểm tra & chạy
- Chạy ứng dụng: `node src/main.js` (hoặc double-click `START.bat`).
- Chạy toàn bộ test: `node --test tests/*.test.js`
- Kiểm tra cú pháp JS: `npm.cmd run check` (lưu ý trên Windows PowerShell có thể chặn `npm.ps1`, dùng `npm.cmd` hoặc `node`).

## 4. Quy tắc an toàn khi chỉnh sửa
- Không bao giờ gắn cơ chế hack tốc độ (`safeDelta` luôn giữ <= 155ms, tốc độ game `1.0x`).
- Không giả mạo IP hay vượt qua kiểm tra `Dx()`/`Px()` của game; luôn dùng Proxy thật qua CDP `BrowserContext` hoặc Xoay ca `<= 8 acc / IP`.
- Luôn giữ bản Android (`d:\Clier Võ Lâm Idle\2 Data code app android\volam-idle-TEST`) tách biệt hoàn toàn, không sửa chéo file.
