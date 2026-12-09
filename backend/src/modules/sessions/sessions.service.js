/**
 * PHIÊN ĐĂNG NHẬP THEO THIẾT BỊ (màn Cài đặt > "Thiết bị đang đăng nhập")
 *
 * Mỗi lần đăng nhập / đăng ký tạo 1 phiên (session). Access token mang mã phiên (sid);
 * middleware kiểm tra phiên còn hiệu lực ở MỖI request -> "Đăng xuất thiết bị" có tác dụng ngay,
 * không phải chờ access token hết hạn. Refresh token xoay vòng nhưng vẫn thuộc cùng 1 phiên.
 */
const db = require('../../config/db');
const ApiError = require('../../utils/ApiError');

const header = (req, name) => {
  const v = req.headers?.[name];
  if (!v) return null;
  try {
    return decodeURIComponent(String(v)).trim().slice(0, 120) || null; // app có thể URL-encode tên tiếng Việt
  } catch {
    return String(v).trim().slice(0, 120) || null;
  }
};

/** Đoán tên thiết bị từ User-Agent khi app không gửi X-Device-Name. */
function deviceFromUserAgent(ua = '') {
  let m = /Android\s+([\d.]+);\s*([^;)]+?)(?:\s+Build|\)|;)/.exec(ua); // Dalvik/2.1.0 (Linux; U; Android 14; SM-S911B Build/...)
  if (m && !/Chrome|Firefox/.test(ua)) return { deviceName: `${m[2].trim()} (Android ${m[1]})`, platform: 'android' };
  if (/okhttp/i.test(ua)) return { deviceName: 'Thiết bị Android', platform: 'android' };
  if (/PostmanRuntime/i.test(ua)) return { deviceName: 'Postman', platform: 'web' };
  const browser = /Edg\//.test(ua) ? 'Edge' : /OPR\//.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox'
    : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : null;
  const os = /Windows/.test(ua) ? 'Windows' : /iPhone/.test(ua) ? 'iPhone' : /iPad/.test(ua) ? 'iPad'
    : /Android/.test(ua) ? 'Android' : /Mac OS X/.test(ua) ? 'macOS' : /Linux/.test(ua) ? 'Linux' : null;
  if (browser && os) return { deviceName: `${browser} trên ${os}`, platform: 'web' };
  return { deviceName: 'Thiết bị không xác định', platform: null };
}

/**
 * Thông tin thiết bị của request. App nên gửi header:
 *   X-Device-Name: "Samsung Galaxy S23"   X-Device-Platform: android   X-Device-Location: "TP. Hồ Chí Minh"
 * (không gửi thì server đoán từ User-Agent; vị trí bỏ trống sẽ lấy thành phố trong hồ sơ).
 */
function describeDevice(req) {
  const ua = String(req.headers?.['user-agent'] || '').slice(0, 255);
  const guessed = deviceFromUserAgent(ua);
  return {
    deviceName: header(req, 'x-device-name') || guessed.deviceName,
    platform: (header(req, 'x-device-platform') || guessed.platform || '').toLowerCase().slice(0, 20) || null,
    location: header(req, 'x-device-location'),
    ip: String(req.ip || req.socket?.remoteAddress || '').replace(/^::ffff:/, '').slice(0, 45) || null,
    userAgent: ua || null,
  };
}

/**
 * Tạo phiên mới. `run(sql, params)` là hàm chạy SQL trả về rows / result
 * (db.query, hoặc bản bọc của connection khi đang trong transaction).
 */
async function create(run, userId, device = {}) {
  let location = device.location || null;
  if (!location) {
    const rows = await run('SELECT city FROM profiles WHERE user_id = ?', [userId]);
    location = rows[0]?.city || null;
  }
  const result = await run(
    'INSERT INTO sessions (user_id, device_name, platform, location, ip, user_agent) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, device.deviceName || 'Thiết bị không xác định', device.platform || null, location, device.ip || null, device.userAgent || null],
  );
  return Number(result.insertId);
}

/** Danh sách thiết bị đang đăng nhập, thiết bị hiện tại đứng đầu. */
async function list(userId, currentSessionId) {
  const rows = await db.query(
    `SELECT id, device_name, platform, location, created_at, last_active_at
       FROM sessions WHERE user_id = ? AND revoked_at IS NULL
      ORDER BY (id = ?) DESC, last_active_at DESC`,
    [userId, currentSessionId || 0],
  );
  return rows.map((s) => {
    const current = Number(s.id) === Number(currentSessionId);
    return {
      id: Number(s.id),
      deviceName: s.device_name,
      platform: s.platform,
      location: s.location,
      current,
      // Coi là "đang hoạt động" nếu có request trong 5 phút gần đây
      active: current || Date.now() - new Date(s.last_active_at).getTime() < 5 * 60 * 1000,
      lastActiveAt: s.last_active_at,
      createdAt: s.created_at,
    };
  });
}

/**
 * Lý do thu hồi phiên -> thông báo hiển thị trên thiết bị bị đăng xuất.
 * App chỉ cần bắt mã SESSION_REVOKED (REST 401 / WebSocket "session.revoked" / push "session.revoked"),
 * xoá token rồi quay về màn hình chính; `message` dùng để hiện Toast/Dialog.
 */
const REVOKE_MESSAGES = {
  logout: 'Bạn đã đăng xuất',
  remote_logout: 'Thiết bị này đã bị đăng xuất từ một thiết bị khác',
  logout_others: 'Thiết bị này đã bị đăng xuất từ một thiết bị khác',
  password_changed: 'Mật khẩu tài khoản đã được thay đổi, vui lòng đăng nhập lại',
  password_reset: 'Mật khẩu tài khoản đã được đặt lại, vui lòng đăng nhập lại',
  account_deleted: 'Tài khoản đã bị xoá',
};
const DEFAULT_REASON = 'remote_logout';

/** Payload gửi cho thiết bị bị đăng xuất: { sessionId, reason, message }. */
function revokedInfo(sessionId, reason) {
  const r = REVOKE_MESSAGES[reason] ? reason : DEFAULT_REASON;
  return { sessionId: sessionId ? Number(sessionId) : null, reason: r, message: REVOKE_MESSAGES[r] };
}

/** Lỗi 401 thống nhất cho REST (middleware + /auth/refresh). */
function revokedError(sessionId, reason) {
  const info = revokedInfo(sessionId, reason);
  return new ApiError(401, info.message, 'SESSION_REVOKED', undefined, info);
}

/** Báo cho thiết bị bị đăng xuất biết ngay: WebSocket (đang mở app) + push (app chạy nền / đã tắt). */
async function notifyRevoked(userId, ids, reason) {
  // eslint-disable-next-line global-require
  const hub = require('../../realtime/hub'); // require muộn để tránh vòng lặp phụ thuộc
  // eslint-disable-next-line global-require
  const push = require('../../services/push');
  for (const id of ids) hub.disconnectSession(id, revokedInfo(id, reason));

  const tokens = await db.query('SELECT token, session_id FROM device_tokens WHERE user_id = ? AND session_id IN (?)', [userId, ids]);
  for (const t of tokens) {
    const info = revokedInfo(t.session_id, reason);
    // Push dạng data (im lặng) - app nhận được thì tự xoá phiên và về màn hình chính
    await push.sendToTokens([t.token], { type: 'session.revoked', title: 'Đã đăng xuất', body: info.message, data: info, silent: true });
  }
  // Máy đã đăng xuất không được nhận thông báo của tài khoản nữa
  await db.query('DELETE FROM device_tokens WHERE user_id = ? AND session_id IN (?)', [userId, ids]);
}

async function revokeIds(userId, ids, reason = DEFAULT_REASON) {
  if (!ids.length) return 0;
  await db.query(
    'UPDATE sessions SET revoked_at = UTC_TIMESTAMP(), revoked_reason = ? WHERE user_id = ? AND id IN (?) AND revoked_at IS NULL',
    [revokedInfo(null, reason).reason, userId, ids],
  );
  await db.query('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND session_id IN (?) AND revoked_at IS NULL', [userId, ids]);
  await notifyRevoked(userId, ids, reason).catch((err) => console.error('[sessions] notify revoked:', err.message));
  return ids.length;
}

/** Đăng xuất 1 thiết bị. */
async function revoke(userId, sessionId, reason = DEFAULT_REASON) {
  const [s] = await db.query('SELECT id FROM sessions WHERE id = ? AND user_id = ? AND revoked_at IS NULL', [sessionId, userId]);
  if (!s) throw ApiError.notFound('Không tìm thấy thiết bị (có thể đã đăng xuất)');
  await revokeIds(userId, [Number(s.id)], reason);
}

/**
 * Đăng xuất tất cả thiết bị, trừ exceptSessionId (nếu có). Trả về số thiết bị đã đăng xuất.
 * reason: logout_others (mặc định) | password_changed | password_reset ...
 */
async function revokeAll(userId, exceptSessionId = null, reason = 'logout_others') {
  const rows = await db.query('SELECT id FROM sessions WHERE user_id = ? AND revoked_at IS NULL AND id <> ?', [userId, exceptSessionId || 0]);
  const count = await revokeIds(userId, rows.map((r) => Number(r.id)), reason);
  // Dữ liệu cũ chưa gắn phiên (tạo trước bản v4 / trước migration 006): coi như thuộc thiết bị khác
  await db.query('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE user_id = ? AND session_id IS NULL AND revoked_at IS NULL', [userId]);
  await db.query('DELETE FROM device_tokens WHERE user_id = ? AND session_id IS NULL', [userId]);
  return count;
}

module.exports = {
  describeDevice, deviceFromUserAgent, create, list, revoke, revokeAll, revokedInfo, revokedError, REVOKE_MESSAGES,
};
