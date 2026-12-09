/**
 * Test đăng xuất thiết bị từ xa (sessions.service + hub) - không cần database / WebSocket thật.
 *   npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

const fake = (rel, exports) => {
  const p = require.resolve(path.join(__dirname, rel));
  require.cache[p] = { id: p, filename: p, loaded: true, exports };
};

// DB giả: ghi lại câu lệnh, trả dữ liệu theo câu SELECT
const queries = [];
const db = {
  sessionsOfUser: [{ id: 11 }, { id: 12 }],
  tokens: [{ token: 'fcm-11', session_id: 11 }],
  async query(sql, params) {
    queries.push({ sql, params });
    if (/SELECT id FROM sessions WHERE user_id/.test(sql)) return db.sessionsOfUser;
    if (/SELECT id FROM sessions WHERE id/.test(sql)) return [{ id: params[0] }];
    if (/SELECT token, session_id FROM device_tokens/.test(sql)) return db.tokens;
    return { affectedRows: 1 };
  },
};
const pushed = [];
const disconnected = [];
fake('../src/config/db', db);
fake('../src/services/push', { sendToTokens: async (tokens, n) => pushed.push({ tokens, n }), notify: async () => 0 });
fake('../src/realtime/hub', { disconnectSession: (id, info) => disconnected.push({ id, info }) });

const sessions = require('../src/modules/sessions/sessions.service');

test.beforeEach(() => {
  queries.length = 0;
  pushed.length = 0;
  disconnected.length = 0;
});

test('revokedError: 401 + mã SESSION_REVOKED + lý do để app về màn hình chính', () => {
  const err = sessions.revokedError(7, 'logout_others');
  assert.equal(err.status, 401);
  assert.equal(err.code, 'SESSION_REVOKED');
  assert.deepEqual(err.data, { sessionId: 7, reason: 'logout_others', message: sessions.REVOKE_MESSAGES.logout_others });
  // lý do lạ / chưa có (phiên thu hồi trước migration 006) -> mặc định remote_logout
  assert.equal(sessions.revokedError(7, null).data.reason, 'remote_logout');
});

test('revokeAll: đăng xuất mọi thiết bị khác, giữ thiết bị hiện tại', async () => {
  const count = await sessions.revokeAll(5, 10, 'logout_others');
  assert.equal(count, 2);

  const sel = queries.find((q) => /SELECT id FROM sessions WHERE user_id/.test(q.sql));
  assert.deepEqual(sel.params, [5, 10]); // loại trừ phiên hiện tại

  const upd = queries.find((q) => /UPDATE sessions SET revoked_at/.test(q.sql));
  assert.deepEqual(upd.params, ['logout_others', 5, [11, 12]]); // lưu lý do

  // Đóng WebSocket của đúng 2 thiết bị kia, kèm lý do
  assert.deepEqual(disconnected.map((d) => d.id), [11, 12]);
  assert.equal(disconnected[0].info.reason, 'logout_others');

  // Push im lặng "session.revoked" tới máy có FCM token, rồi xoá token của các phiên đó
  assert.equal(pushed.length, 1);
  assert.deepEqual(pushed[0].tokens, ['fcm-11']);
  assert.equal(pushed[0].n.type, 'session.revoked');
  assert.equal(pushed[0].n.silent, true);
  assert.ok(queries.some((q) => /DELETE FROM device_tokens WHERE user_id = \? AND session_id IN/.test(q.sql)));
  assert.ok(queries.some((q) => /DELETE FROM device_tokens WHERE user_id = \? AND session_id IS NULL/.test(q.sql)));
});

test('revokeAll: không có thiết bị khác -> không gửi gì', async () => {
  const saved = db.sessionsOfUser;
  db.sessionsOfUser = [];
  try {
    assert.equal(await sessions.revokeAll(5, 10), 0);
    assert.equal(disconnected.length, 0);
    assert.equal(pushed.length, 0);
  } finally {
    db.sessionsOfUser = saved;
  }
});

test('revoke 1 thiết bị: mặc định lý do remote_logout', async () => {
  await sessions.revoke(5, 12);
  assert.deepEqual(disconnected, [{ id: 12, info: sessions.revokedInfo(12, 'remote_logout') }]);
});

test('lỗi gửi push không làm hỏng API đăng xuất', async () => {
  const saved = db.query;
  db.query = async (sql, params) => {
    if (/SELECT token, session_id FROM device_tokens/.test(sql)) throw new Error('db down');
    return saved(sql, params);
  };
  try {
    assert.equal(await sessions.revokeAll(5, 10), 2);
  } finally {
    db.query = saved;
  }
});
