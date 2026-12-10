# Clone PC pages.dev — Siêu Ứng Dụng PC Treo Nhiều Clone & Dồn Tài Nguyên

Ứng dụng PC chạy nền 24/7 **cực kỳ nhẹ** (chạy thuần **Node.js + Microsoft Edge / Chrome Headless qua CDP**, **không cần `npm install`**), đồng bộ link game `https://volamidle.pages.dev` và lõi AutoPilot `vlmauto-107` từ bản Android nhưng hoạt động **độc lập hoàn toàn**.

---

## 1. Cách mở thành Dự án riêng trên Antigravity
Thư mục này đã được cấu hình sẵn `AGENTS.md`, `package.json` và `.gitignore` để hoạt động độc lập:
1. Mở Antigravity → chọn **Open Folder** (hoặc **Add Workspace**).
2. Trỏ thẳng tới thư mục: `d:\Clier Võ Lâm Idle\Clone PC pages.dev`.
3. Từ đó mọi chỉnh sửa/nâng cấp bản PC sẽ nằm gọn trong dự án này, **tuyệt đối không ảnh hưởng** tới thư mục code Android (`volam-idle-TEST`).

---

## 2. Yêu cầu & Cách chạy 1-Click
- **Yêu cầu trên máy Windows:**
  - **Node.js v22 trở lên** (máy bạn đang có sẵn `v26.14.0`).
  - **Microsoft Edge** hoặc **Google Chrome** (máy Windows có sẵn Edge).
- **Khởi động ngay:**
  - Double-click file **`START.bat`** trong thư mục dự án, hoặc mở Terminal chạy `node src/main.js`.
  - Bảng điều khiển Web Dashboard tự mở tại: **http://127.0.0.1:8787**.

---

## 3. Hai phương án xử lý giới hạn 8 acc / 1 IP (An toàn, không bị khóa nick)

Game chặn quá **8 tài khoản online cùng lúc trên 1 IP**. Ứng dụng hỗ trợ 2 phương án an toàn tuyệt đối (không giả mạo request, không can thiệp kiểm tra `Dx()`/`Px()` của game):

### Phương án 1: Xoay Ca Tự Động ≤ 8 acc / IP (Chi phí 0đ — không cần Proxy)
Phù hợp nếu bạn chỉ dùng mạng nhà (1 IP gốc) nhưng muốn nuôi 15–30 Clone:
1. Thêm tất cả Clone + 1 Nick Chính (Main) vào cùng nhóm **`IP Gốc (direct)`**.
2. Vào **Cài Đặt PC** → bật **Tự Xoay ca khi > 8 acc/IP** và **Đổi ca sớm khi xong Dã Tẩu & đã dồn Thư** (thời lượng mỗi ca gợi ý: `90 phút`).
3. Bấm **Chạy Tất Cả**:
   - Hệ thống tự giữ **1 Nick Chính** online nhận đồ, còn lại tự chia thành từng đợt **tối đa 7 Clone / Ca** (tổng luôn **≤ 8 acc online**).
   - Khi xong Dã Tẩu/Hoạt động ngày hoặc hết giờ Ca → Hệ thống tự **Gửi Thư dồn hết Bạc + Đồ quý về Main** → **Đăng xuất sạch (`#loY`)** → Nghỉ vài giây rồi tự mở **Ca kế tiếp**.

### Phương án 2: Dùng Proxy Riêng theo Nhóm ≤ 8 acc (Treo 24/7 đồng thời hàng chục acc)
Phù hợp khi muốn chạy song song **16, 24, 40+ acc cùng lúc 24/7**:
1. Chuẩn bị Proxy IPv4 Tĩnh (HTTP hoặc SOCKS5, hỗ trợ dạng `http://user:pass@ip:port`, `socks5://ip:port`, hoặc `ip:port:user:pass`).
2. Cứ **1 Proxy = 1 Nhóm IP tối đa 8 acc** (ví dụ: 1 IP mạng nhà + 2 Proxy VN = treo song song **24 acc** cùng lúc 24/7).
3. Vào nút **🌐 Proxy / IP** trên Dashboard → thêm từng Proxy → gán tối đa 8 tài khoản vào mỗi nhóm Proxy.
4. Mỗi tài khoản chạy trong một **`BrowserContext` cách ly hoàn toàn** (cookie/localStorage/Proxy riêng biệt) nhưng dùng chung nhân Edge Headless giúp giảm tối đa RAM.

---

## 4. Cơ chế Tiết kiệm Tài Nguyên PC & Tự Động Dồn Tài Nguyên về Nick Chính

- **Siêu nhẹ cho máy yếu / treo nhiều ngày:**
  - Chạy **Headless không giao diện GPU**, chặn tải **Ảnh (`.png/.jpg/.webp`) + Âm thanh (`.mp3/.ogg`) + Font** bằng CDP `Fetch` (vẫn giữ nguyên JS/API Supabase của game).
  - Khóa nhịp `requestAnimationFrame` ở **`115ms` (~8.7 FPS)** nhưng vẫn giữ **tốc độ game chuẩn `1.0x`** (`safeDelta <= 155ms`), giảm ~80–85% CPU.
  - Tự động **Soft-Reload mỗi 4 tiếng** + thu gom rác Heap để chống phình RAM khi treo liên tục 24/7.
- **Tự động Dồn Tài Nguyên (Hòm Thư → Nick Chính):**
  - Mặc định dùng **Hòm Thư trong game (`Thư`)** — **0% thuế, 0% bị người khác cướp mất đồ**.
  - Clone giữ lại lượng Bạc tối thiểu (mặc định `500,000` Bạc để làm Dã Tẩu / mua LBDT), phần Bạc dư vượt ngưỡng (`1,000,000`) cùng các vật phẩm mở khóa thuộc nhóm đã chọn (**VLMT, TTK, Rương Ngựa, HKMP, Hoàng Kim, Bạch Kim, Đồ Phổ/Huyền Tinh**) sẽ tự động đóng gói tối đa 10 món/thư gửi thẳng về **Tên nhân vật Chính**.
  - Ngay sau khi Clone gửi xong, **Nick Chính tự mở Thư bấm `Nhận tất cả`**.
- **An toàn khi muốn xem trực tiếp:**
  - Bấm nút **👁 Xem** ở dòng acc bất kỳ: hệ thống tự lưu phiên, **tạm dừng tab chạy ẩn** trước rồi mới mở cửa sổ Edge bình thường cho bạn thao tác — tránh bị đá đăng nhập (`sess_ok`).

---

## 5. Kiểm tra mã nguồn (Cho dev / Antigravity)
```bash
node --test tests/*.test.js
npm.cmd run check
```
