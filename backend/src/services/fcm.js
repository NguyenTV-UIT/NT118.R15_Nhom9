/**
 * Gửi thông báo đẩy qua Firebase Cloud Messaging (API HTTP v1).
 *
 * Không dùng thư viện firebase-admin: tự ký JWT bằng khoá service account (crypto có sẵn của Node),
 * đổi lấy access token của Google rồi gọi
 *   POST https://fcm.googleapis.com/v1/projects/<project_id>/messages:send
 *
 * Luôn gửi dạng DATA (không có khối "notification"): app tự dựng thông báo trong PushService,
 * nhờ vậy bấm vào thông báo mở đúng cuộc trò chuyện, và tôn trọng các cài đặt trong app.
 */
const crypto = require('crypto');
const fs = require('fs');
const env = require('../config/env');

const TOKEN_URL = 'https://oauth2.googleapis.com/token';
const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging';

let account = null; // { project_id, client_email, private_key }
let cachedToken = null; // { value, expiresAt }

/** Đọc file khoá service account (1 lần). */
function loadAccount() {
  if (account) return account;
  const file = env.firebaseServiceAccount;
  if (!file) throw new Error('Thiếu FIREBASE_SERVICE_ACCOUNT trong .env (đường dẫn file khoá service account)');
  let json;
  try {
    json = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    throw new Error(`Không đọc được file khoá Firebase (${file}): ${err.message}`);
  }
  if (!json.project_id || !json.client_email || !json.private_key) {
    throw new Error('File khoá Firebase thiếu project_id / client_email / private_key (tải lại ở Firebase Console)');
  }
  account = json;
  return account;
}

const b64url = (obj) => Buffer.from(JSON.stringify(obj)).toString('base64url');

/** Access token OAuth2 (hạn 1 giờ, dùng lại tới khi còn 5 phút). */
async function accessToken(now = Date.now()) {
  if (cachedToken && cachedToken.expiresAt - 5 * 60 * 1000 > now) return cachedToken.value;
  const acc = loadAccount();
  const iat = Math.floor(now / 1000);
  const unsigned = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({
    iss: acc.client_email,
    scope: SCOPE,
    aud: TOKEN_URL,
    iat,
    exp: iat + 3600,
  })}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(acc.private_key).toString('base64url');
  const res = await fetch(TOKEN_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${signature}` }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) {
    throw new Error(`Google từ chối khoá Firebase (${res.status}): ${body.error_description || body.error || 'không rõ'}`);
  }
  cachedToken = { value: body.access_token, expiresAt: now + Number(body.expires_in || 3600) * 1000 };
  return cachedToken.value;
}

/** FCM chỉ nhận data dạng chuỗi -> đổi mọi giá trị sang string (object -> JSON). */
function toStringMap(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj || {})) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === 'string' ? v : typeof v === 'object' ? JSON.stringify(v) : String(v);
  }
  return out;
}

/**
 * Gửi 1 thông báo tới nhiều token. Trả về { sent, invalidTokens } - invalidTokens là token đã chết
 * (gỡ app, đăng xuất, cài lại...) để xoá khỏi database.
 */
async function send(tokens, notification) {
  const acc = loadAccount();
  const bearer = await accessToken();
  const data = toStringMap({
    ...(notification.data || {}),
    kind: notification.type || '', // loại thông báo (new_message, new_like...); "type" để dành cho dữ liệu riêng như loại cuộc gọi
    title: notification.title || '',
    body: notification.body || '',
    silent: notification.silent ? '1' : undefined, // 1 = không hiện thông báo, app tự xử lý
  });
  const url = `https://fcm.googleapis.com/v1/projects/${acc.project_id}/messages:send`;
  const invalidTokens = [];
  let sent = 0;
  for (const token of tokens) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: {
          token,
          data,
          // high: đánh thức máy ngay cả khi app đã tắt (tin nhắn, cuộc gọi cần đến liền)
          android: { priority: 'high', ttl: notification.type === 'incoming_call' ? '45s' : '86400s' },
        },
      }),
    });
    if (res.ok) {
      sent += 1;
      continue;
    }
    const body = await res.json().catch(() => ({}));
    const status = body.error?.status || '';
    const fcmCode = (body.error?.details || []).map((d) => d.errorCode).find(Boolean) || '';
    if (res.status === 404 || fcmCode === 'UNREGISTERED' || (res.status === 400 && /registration token/i.test(body.error?.message || ''))) {
      invalidTokens.push(token);
    } else if (res.status === 401) {
      cachedToken = null; // access token hết hạn sớm: lần sau xin lại
      console.error('[push] FCM 401, sẽ xin lại access token');
    } else {
      console.error(`[push] FCM lỗi ${res.status} ${status} ${fcmCode}: ${body.error?.message || ''}`);
    }
  }
  return { sent, invalidTokens };
}

module.exports = { send, _toStringMap: toStringMap, _reset: () => { account = null; cachedToken = null; } };
