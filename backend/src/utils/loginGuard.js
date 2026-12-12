/**
 * Khoá tạm theo TÀI KHOẢN khi nhập sai mật khẩu nhiều lần (bổ sung cho rate limit theo IP:
 * kẻ dò mật khẩu đổi IP liên tục vẫn bị chặn trên từng tài khoản).
 *   Sai MAX_FAILS lần trong WINDOW -> khoá LOCK. Đăng nhập đúng -> xoá đếm.
 * Lưu trong RAM (1 PM2 instance), restart server thì đếm lại từ đầu.
 */
const ApiError = require('./ApiError');

const MAX_FAILS = 5;
const WINDOW_MS = 15 * 60 * 1000;
const LOCK_MS = 15 * 60 * 1000;

const entries = new Map(); // key -> { fails, firstAt, lockedUntil }

setInterval(() => {
  const now = Date.now();
  for (const [k, v] of entries) if (v.lockedUntil <= now && now - v.firstAt > WINDOW_MS) entries.delete(k);
}, 60 * 1000).unref();

const keyOf = (account) => String(account || '').trim().toLowerCase();

/** Gọi TRƯỚC khi kiểm tra mật khẩu: đang bị khoá thì báo 429. */
function assertNotLocked(account, now = Date.now()) {
  const e = entries.get(keyOf(account));
  if (e && e.lockedUntil > now) {
    const mins = Math.ceil((e.lockedUntil - now) / 60000);
    throw new ApiError(429, `Bạn đã nhập sai mật khẩu quá nhiều lần. Vui lòng thử lại sau ${mins} phút hoặc dùng "Quên mật khẩu".`, 'LOGIN_LOCKED');
  }
}

function recordFailure(account, now = Date.now()) {
  const k = keyOf(account);
  let e = entries.get(k);
  if (!e || now - e.firstAt > WINDOW_MS) e = { fails: 0, firstAt: now, lockedUntil: 0 };
  e.fails += 1;
  if (e.fails >= MAX_FAILS) {
    e.lockedUntil = now + LOCK_MS;
    e.fails = 0;
    e.firstAt = now;
  }
  entries.set(k, e);
}

function recordSuccess(account) {
  entries.delete(keyOf(account));
}

module.exports = { assertNotLocked, recordFailure, recordSuccess, MAX_FAILS, _entries: entries };
