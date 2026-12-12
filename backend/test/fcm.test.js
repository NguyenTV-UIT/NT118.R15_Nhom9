/**
 * Test gửi thông báo FCM (src/services/fcm.js) - giả lập Google, không gửi thật.
 *   npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { privateKey, publicKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const keyFile = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fcm-')), 'sa.json');
fs.writeFileSync(
  keyFile,
  JSON.stringify({
    project_id: 'datezone-test',
    client_email: 'push@datezone-test.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  }),
);
Object.assign(process.env, { DB_USER: 't', DB_NAME: 't', JWT_ACCESS_SECRET: 't', FIREBASE_SERVICE_ACCOUNT: keyFile });

const fcm = require('../src/services/fcm');

function fakeGoogle({ sendStatus = () => 200 } = {}) {
  const calls = { token: 0, sends: [] };
  global.fetch = async (url, opts) => {
    if (url.startsWith('https://oauth2.googleapis.com/token')) {
      calls.token += 1;
      const assertion = new URLSearchParams(opts.body.toString()).get('assertion');
      const [h, p, sig] = assertion.split('.');
      const ok = crypto.createVerify('RSA-SHA256').update(`${h}.${p}`).verify(publicKey, Buffer.from(sig, 'base64url'));
      const claims = JSON.parse(Buffer.from(p, 'base64url'));
      calls.jwt = { ok, claims };
      return { ok: true, status: 200, json: async () => ({ access_token: 'ya29.fake', expires_in: 3600 }) };
    }
    const body = JSON.parse(opts.body);
    calls.sends.push({ url, auth: opts.headers.Authorization, message: body.message });
    const status = sendStatus(body.message.token);
    return status === 200
      ? { ok: true, status, json: async () => ({ name: 'projects/x/messages/1' }) }
      : { ok: false, status, json: async () => ({ error: { status: 'NOT_FOUND', message: 'Requested entity was not found.', details: [{ errorCode: 'UNREGISTERED' }] } }) };
  };
  return calls;
}

test('ký JWT bằng khoá service account, gửi data dạng chuỗi tới đúng project, ưu tiên cao', async () => {
  fcm._reset();
  const calls = fakeGoogle();
  const r = await fcm.send(['tokA', 'tokB'], { type: 'new_message', title: 'Lan', body: 'Chào bạn', data: { matchId: 12, senderId: 7 } });
  assert.equal(r.sent, 2);
  assert.ok(calls.jwt.ok, 'chữ ký JWT hợp lệ');
  assert.equal(calls.jwt.claims.scope, 'https://www.googleapis.com/auth/firebase.messaging');
  assert.equal(calls.sends[0].url, 'https://fcm.googleapis.com/v1/projects/datezone-test/messages:send');
  assert.equal(calls.sends[0].auth, 'Bearer ya29.fake');
  assert.deepEqual(calls.sends[0].message.data, { matchId: '12', senderId: '7', kind: 'new_message', title: 'Lan', body: 'Chào bạn' });
  assert.equal(calls.sends[0].message.android.priority, 'high');
  assert.equal(calls.sends[0].message.notification, undefined, 'chỉ gửi data, app tự dựng thông báo');
});

test('dùng lại access token, không xin lại mỗi lần gửi', async () => {
  fcm._reset();
  const calls = fakeGoogle();
  await fcm.send(['a'], { type: 'x', title: 't', body: 'b' });
  await fcm.send(['b'], { type: 'x', title: 't', body: 'b' });
  assert.equal(calls.token, 1);
});

test('token đã chết (UNREGISTERED) được trả về để xoá', async () => {
  fcm._reset();
  fakeGoogle({ sendStatus: (t) => (t === 'dead' ? 404 : 200) });
  const r = await fcm.send(['ok', 'dead'], { type: 'new_like', title: 'DateZone', body: 'Có người thích bạn' });
  assert.equal(r.sent, 1);
  assert.deepEqual(r.invalidTokens, ['dead']);
});

test('data lồng nhau được đổi sang JSON, bỏ giá trị rỗng', () => {
  assert.deepEqual(fcm._toStringMap({ a: { b: 1 }, c: null, d: true }), { a: '{"b":1}', d: 'true' });
});
