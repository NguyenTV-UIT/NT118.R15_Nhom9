/**
 * THÔNG BÁO ĐẨY (push notification) tới điện thoại khi người nhận đang KHÔNG mở app
 * (đang mở app thì đã nhận qua WebSocket).
 *
 *  PUSH_PROVIDER=console (mặc định): chỉ ghi log "[push] ..." - chưa gửi thật.
 *  PUSH_PROVIDER=fcm: gửi thật qua Firebase Cloud Messaging (src/services/fcm.js), cần
 *    FIREBASE_SERVICE_ACCOUNT=<đường dẫn file khoá service account>. Hướng dẫn: deploy/FCM.md
 *  App gọi POST /users/me/device-token để đăng ký máy; token chết thì tự xoá khỏi database.
 *
 * Tôn trọng công tắc "Thông báo đẩy" trong Cài đặt (users.push_enabled).
 */
const env = require('../config/env');
const db = require('../config/db');
const fcm = require('./fcm');

async function deliver(tokens, notification) {
  switch (env.pushProvider) {
    case 'console':
      console.log(`[push]${notification.silent ? '[data]' : ''} -> ${tokens.length} thiết bị | ${notification.type || ''} ${notification.title}: ${notification.body}`);
      return;
    case 'fcm': {
      const { invalidTokens } = await fcm.send(tokens, notification);
      if (invalidTokens.length) {
        // Máy đã gỡ app / cài lại / token hết hạn: xoá để lần sau không gửi nữa
        await db.query('DELETE FROM device_tokens WHERE token IN (?)', [invalidTokens]);
      }
      return;
    }
    default:
      throw new Error(`PUSH_PROVIDER "${env.pushProvider}" chưa được hỗ trợ (xem src/services/push.js)`);
  }
}

/**
 * Gửi thông báo cho 1 người. Không bao giờ ném lỗi (push hỏng không được làm hỏng API chính).
 * notification: { type, title, body, data }
 */
async function notify(userId, notification) {
  try {
    const rows = await db.query(
      `SELECT d.token FROM device_tokens d JOIN users u ON u.id = d.user_id
        WHERE d.user_id = ? AND u.push_enabled = 1`,
      [userId],
    );
    if (!rows.length) return 0;
    await deliver(rows.map((r) => r.token), notification);
    return rows.length;
  } catch (err) {
    console.error('[push]', err.message);
    return 0;
  }
}

/**
 * Gửi tới đúng các FCM token chỉ định, bỏ qua công tắc "Thông báo đẩy" (dùng cho thông báo hệ thống
 * như "session.revoked" - máy bị đăng xuất từ xa). silent: true = push dạng data, app tự xử lý, không hiện banner.
 * Không bao giờ ném lỗi.
 */
async function sendToTokens(tokens, notification) {
  if (!tokens.length) return 0;
  try {
    await deliver(tokens, notification);
    return tokens.length;
  } catch (err) {
    console.error('[push]', err.message);
    return 0;
  }
}

module.exports = { notify, sendToTokens };
