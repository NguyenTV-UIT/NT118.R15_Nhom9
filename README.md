# NT118.R15_Nhom9 – DateZone

Đồ án môn Phát triển ứng dụng trên thiết bị di động: ứng dụng hẹn hò **DateZone** của nhóm 9.

| Thư mục | Nội dung | Hướng dẫn chi tiết |
|---|---|---|
| `android-app/` | App Android (Java), gọi REST API + WebSocket, gọi thoại / video bằng WebRTC | [`android-app/API_INTEGRATION.md`](android-app/API_INTEGRATION.md) |
| `backend/` | REST API Node.js (Express) + MySQL 8, WebSocket `/ws`, gợi ý ghép đôi (có tuỳ chọn AI Gemini) | [`backend/README.md`](backend/README.md) |
| `deploy/` | Script cài đặt và deploy lên VPS (AWS EC2 + Nginx + PM2) | [`deploy/README.md`](deploy/README.md) |

```
App Android ──HTTP / WebSocket──► Nginx :80 ──► Node.js (PM2) :3000 ──► MySQL :3306
      ▲                                                  │
      └──────── WebRTC (thoại / video, qua STUN/TURN) ───┘ (server chỉ chuyển tín hiệu)
```

## Chạy lại toàn bộ dự án

### 1. Backend trên máy cá nhân

Cần Node.js ≥ 20 và MySQL 8 (hoặc `docker compose up -d` trong `backend/`).

```bash
cd backend
npm install
cp .env.example .env      # sửa DB_USER, DB_PASSWORD, JWT_ACCESS_SECRET
npm run db:reset          # tạo bảng + dữ liệu mẫu (XOÁ dữ liệu cũ)
npm run dev               # http://localhost:3000/api/health -> "database": "up"
npm test                  # test không cần MySQL
```

Khi chạy dev, Swagger UI có ở `http://localhost:3000/api/docs`, và mã OTP được trả kèm trong response (`devOtp`) để test nhanh.

### 2. App Android

1. Mở thư mục `android-app/` bằng Android Studio (bản mới, dùng JDK đi kèm), đợi Gradle sync.
2. Mặc định app gọi server của nhóm (`http://13.228.203.107/api/`). Muốn trỏ sang backend chạy trên máy, thêm vào `android-app/gradle.properties`:
   ```
   datezone.apiBaseUrl=http://10.0.2.2:3000/api/
   ```
   (`10.0.2.2` là máy tính khi chạy bằng máy ảo; điện thoại thật thì dùng IP LAN của máy tính.)
3. Run `app`. Bản debug cho phép HTTP tới mọi địa chỉ; bản release chỉ cho phép HTTP tới IP server ở `app/src/main/res/xml/network_security_config.xml`.

### 3. Deploy lên VPS

Làm theo [`deploy/README.md`](deploy/README.md): `sudo bash deploy/setup-server.sh` một lần, sau đó mỗi lần có code mới chạy `bash deploy/deploy.sh <branch>`. Script tự sao lưu database vào `~/db-backups` trước khi chạy migration.

## Hạn chế đã biết

- **Chưa có HTTPS** (chưa có domain): dữ liệu giữa app và server đi bằng HTTP thường. Khi có domain thì cài chứng chỉ (Let's Encrypt) cho Nginx, đổi `datezone.apiBaseUrl` sang `https://` và bỏ phần cho phép HTTP trong `network_security_config.xml`.
- **Thông báo đẩy khi app đang tắt** dùng Firebase Cloud Messaging: cần tự tạo dự án Firebase và đặt 2 file khoá (không có trong repo) - xem [`deploy/FCM.md`](deploy/FCM.md). Thiếu thì app vẫn chạy, chỉ không có thông báo ngoài app.
- **Web Admin** nằm ngoài repo này; backend chưa có nhóm API dành riêng cho admin.
- **Deploy rollback chỉ quay lại code**, không tự hoàn tác migration: migration chỉ nên thêm bảng / cột, không xoá hay đổi tên thứ code cũ còn dùng. Cần quay database thì dùng bản sao lưu trong `~/db-backups`.
- Gọi thoại / video giữa hai mạng khác nhau cần TURN server (coturn) trên VPS, khai báo qua `ICE_SERVERS` trong `backend/.env`.
