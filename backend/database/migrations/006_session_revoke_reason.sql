-- Đăng xuất thiết bị từ xa:
--  1. Lưu lý do thu hồi phiên -> thiết bị đang offline lúc bị đăng xuất, khi mở lại app vẫn nhận đúng
--     mã SESSION_REVOKED + lý do để quay về màn hình chính.
--  2. FCM token gắn với phiên -> thiết bị bị đăng xuất nhận 1 push "session.revoked" rồi bị xoá token,
--     không còn nhận thông báo của tài khoản nữa.
-- Chạy 1 lần, không xoá dữ liệu.

ALTER TABLE sessions
  ADD COLUMN revoked_reason VARCHAR(32) NULL AFTER revoked_at;

ALTER TABLE device_tokens
  ADD COLUMN session_id BIGINT UNSIGNED NULL AFTER user_id,
  ADD KEY idx_device_session (session_id),
  ADD CONSTRAINT fk_device_session FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE SET NULL;
