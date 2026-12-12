# Thông báo đẩy khi app đang tắt (Firebase Cloud Messaging)

```
Người A gửi tin ──► Server ──(B đang mở app?)──► có: WebSocket -> popup trong app
                                              └─► không: Firebase (FCM) -> thanh thông báo của máy B
```

Cần 2 file từ Firebase. **Cả hai đều là bí mật**: không commit lên GitHub, không gửi vào nhóm chat công khai.

| File | Dùng ở đâu | Bị lộ thì sao |
|---|---|---|
| `google-services.json` | Máy build APK, đặt ở `android-app/app/` | Ít nguy hiểm, nhưng vẫn không nên công khai |
| File khoá service account (`...-firebase-adminsdk-....json`) | VPS, ngoài thư mục repo | **Nguy hiểm**: ai có file này gửi được thông báo tới mọi người dùng. Lộ thì xoá khoá đó trong Firebase và tạo khoá mới |

## Bước 1. Tạo dự án Firebase (1 người trong nhóm làm)

1. Vào https://console.firebase.google.com, đăng nhập Gmail → **Create a project** (Tạo dự án), đặt tên `DateZone`. Google Analytics: tắt cũng được.
2. Trong dự án, bấm biểu tượng **Android** (Add app):
   - **Android package name**: `com.datezone.app` (phải đúng y hệt)
   - App nickname: tuỳ ý. SHA-1: bỏ trống (FCM không cần).
   - Bấm **Register app** → **Download google-services.json**.
   - Các bước sau của trình hướng dẫn (thêm plugin, thêm SDK) **bỏ qua**, code đã làm sẵn. Bấm Next / Continue tới hết.
3. Bánh răng ⚙ → **Project settings** → tab **Cloud Messaging**: dòng **Firebase Cloud Messaging API (V1)** phải là *Enabled* (dự án mới thường bật sẵn). Nếu *Disabled*: bấm ⋮ → mở Google Cloud Console → **Enable**.
4. Vẫn trong Project settings → tab **Service accounts** → **Generate new private key** → **Generate key**. Trình duyệt tải về 1 file `.json`: đây là file khoá service account.

## Bước 2. App Android (mỗi máy build APK)

1. Chép `google-services.json` vào thư mục `android-app/app/` (cùng chỗ với `build.gradle.kts`).
2. Android Studio → **Sync Project with Gradle Files** → build và cài APK lên điện thoại.
   - Không có file này app vẫn build được, chỉ không có thông báo ngoài app.
   - Báo lỗi *"google-services.json không có app Android 'com.datezone.app'"* = tải nhầm file của app khác → làm lại bước 1.2.
3. Mở app, đăng nhập. Android 13 trở lên sẽ hỏi **cho phép thông báo** → chọn **Cho phép**.
   - Lỡ bấm từ chối: Cài đặt điện thoại → Ứng dụng → DateZone → Thông báo → bật lại.

## Bước 3. Server (VPS)

**3.1. Đưa file khoá lên VPS.** Trên máy cá nhân (Git Bash / PowerShell), ở thư mục có file `.pem` và file khoá:

```bash
scp -i nhom9.pem <tên-file-khoá>.json ubuntu@13.228.203.107:~/
```

**3.2. Trên VPS:** cất file vào chỗ riêng, chỉ user `ubuntu` đọc được:

```bash
mkdir -p ~/secrets && chmod 700 ~/secrets
mv ~/<tên-file-khoá>.json ~/secrets/firebase-sa.json
chmod 600 ~/secrets/firebase-sa.json
```

**3.3. Sửa `backend/.env`** (`nano ~/NT118.R15_Nhom9/backend/.env`), đổi / thêm 2 dòng:

```
PUSH_PROVIDER=fcm
FIREBASE_SERVICE_ACCOUNT=/home/ubuntu/secrets/firebase-sa.json
```

**3.4. Deploy code có FCM** (nhánh `push_fcm`, hoặc `main` sau khi đã gộp):

```bash
cd ~/NT118.R15_Nhom9
git fetch origin
git checkout main && git reset --hard origin/main      # hoặc push_fcm
bash deploy/deploy.sh main
```

Chỉ sửa `.env` mà code đã có sẵn FCM thì không cần deploy, chỉ cần: `pm2 restart dating-api --update-env`.

## Bước 4. Kiểm tra

1. Máy **B**: mở app, đăng nhập (để app gửi token lên server), rồi bấm nút **Home** cho app xuống nền (hoặc vuốt tắt app).
2. Máy **A**: nhắn tin cho B. Sau vài giây, thanh thông báo của B hiện *"Tên A: nội dung"*. Bấm vào → mở đúng cuộc trò chuyện.
3. Thử thêm: A thích B (tab Lượt thích), A gọi B khi B đang tắt app.

Xem trên VPS:

```bash
pm2 logs dating-api --lines 50 --nostream | grep -i push        # dòng "[push] FCM lỗi ..." nếu có
cd ~/NT118.R15_Nhom9/backend
mysql -u <DB_USER> -p <DB_NAME> -e "SELECT user_id, session_id, LEFT(token, 20) AS token, created_at FROM device_tokens ORDER BY id DESC LIMIT 5;"
```

## Lỗi thường gặp

| Hiện tượng | Nguyên nhân / cách xử lý |
|---|---|
| Bảng `device_tokens` trống | App build **không có** `google-services.json`; hoặc chưa đăng nhập lại sau khi cài APK mới; hoặc máy không có Google Play (máy ảo phải chọn image có **Google Play**) |
| Log: `Thiếu FIREBASE_SERVICE_ACCOUNT` / `Không đọc được file khoá` | Sai đường dẫn trong `.env`, hoặc quên `pm2 restart dating-api --update-env` |
| Log: `Google từ chối khoá Firebase (400/401)` | File khoá đã bị xoá / tạo lại trong Firebase → tải khoá mới (bước 1.4) |
| Log: `FCM lỗi 403 PERMISSION_DENIED` | Chưa bật *Firebase Cloud Messaging API (V1)* (bước 1.3) |
| Log: `FCM lỗi 403 SENDER_ID_MISMATCH` | `google-services.json` trong APK và file khoá trên server thuộc **2 dự án Firebase khác nhau** |
| Có token, server không báo lỗi nhưng máy không hiện | Chưa cho phép thông báo (bước 2.3); hoặc máy Xiaomi / Oppo / Vivo chặn app chạy nền: Cài đặt → Ứng dụng → DateZone → bật **Tự khởi chạy (Autostart)** và chọn **Pin: Không giới hạn**. Ứng dụng bị **Buộc dừng (Force stop)** thì Android không giao thông báo cho tới khi mở lại app |
| Đang mở app vẫn không thấy ở thanh thông báo | Đúng thiết kế: đang mở app thì hiện popup trong app thay vì thanh thông báo |

## Ghi chú kỹ thuật

- Server gửi qua **FCM HTTP v1** bằng `fetch` + JWT ký bằng khoá service account (`backend/src/services/fcm.js`), không cần thư viện `firebase-admin`.
- Luôn gửi dạng **data**, app tự dựng thông báo (`PushService.java`) để bấm vào mở đúng màn hình. Token chết (gỡ app, cài lại) server tự xoá khỏi `device_tokens`.
- Token gắn với **phiên đăng nhập**: đăng xuất / bị đăng xuất từ xa thì server xoá token của phiên đó, máy không nhận thông báo của tài khoản cũ nữa.
- Google đang chuyển FCM trên Android từ *registration token* sang *Firebase Installation ID* (từ firebase-messaging 25.1.0, token cũ vẫn dùng được). App đang ghim `firebase-messaging 25.0.2` dùng token; khi Google ngừng hỗ trợ token thì cần nâng cấp theo hướng dẫn của Firebase.
