/**
 * Link có chữ ký cho ảnh chat (/uploads/chat/...).
 *
 * Ảnh chat là riêng tư giữa 2 người nên không phục vụ công khai như ảnh hồ sơ: server chỉ trả link kèm
 * ?exp=<hạn>&sig=<chữ ký> cho 2 người trong cuộc trò chuyện. Không có / sai / hết hạn chữ ký -> 404.
 * Hạn được làm tròn theo ngày, nên trong 1 ngày link không đổi (app vẫn dùng lại ảnh đã tải).
 */
const crypto = require('crypto');
const env = require('../config/env');

const DAY = 86400;
const key = crypto.createHash('sha256').update(`chat-media:${env.jwt.accessSecret}`).digest();

function signature(urlPath, exp) {
  return crypto.createHmac('sha256', key).update(`${urlPath}:${exp}`).digest('base64url').slice(0, 32);
}

/** /uploads/chat/a.jpg -> /uploads/chat/a.jpg?exp=...&sig=... */
function sign(urlPath, nowSec = Math.floor(Date.now() / 1000)) {
  const exp = (Math.floor(nowSec / DAY) + 1 + env.chatMediaUrlDays) * DAY;
  return `${urlPath}?exp=${exp}&sig=${signature(urlPath, exp)}`;
}

function verify(urlPath, exp, sig, nowSec = Math.floor(Date.now() / 1000)) {
  const e = Number(exp);
  if (!Number.isInteger(e) || e < nowSec || typeof sig !== 'string') return false;
  const expected = Buffer.from(signature(urlPath, e));
  const given = Buffer.from(sig);
  return expected.length === given.length && crypto.timingSafeEqual(expected, given);
}

/** Middleware đặt trước express.static cho /uploads/chat. */
function requireSignedChatMedia(req, res, next) {
  const urlPath = `/uploads/chat${req.path}`;
  if (verify(urlPath, req.query.exp, req.query.sig)) {
    res.set('Cache-Control', 'private, max-age=86400');
    return next();
  }
  res.status(404).end();
}

module.exports = { sign, verify, requireSignedChatMedia };
