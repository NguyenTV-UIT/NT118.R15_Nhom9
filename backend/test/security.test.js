/**
 * Test các phần bảo mật không cần MySQL: link ảnh chat có chữ ký, khoá đăng nhập theo tài khoản,
 * kiểm tra nội dung file ảnh, mặc định OTP_DEV_MODE / Swagger trên production.
 *   npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFileSync } = require('node:child_process');
const path = require('path');

Object.assign(process.env, { DB_USER: 'test', DB_NAME: 'test', JWT_ACCESS_SECRET: 'test-secret' });

const mediaUrl = require('../src/utils/mediaUrl');
const loginGuard = require('../src/utils/loginGuard');
const { looksLikeImage } = require('../src/middlewares/upload');

test('link ảnh chat: đúng chữ ký thì mở được, sửa link / hết hạn thì không', () => {
  const now = 1_800_000_000;
  const signed = mediaUrl.sign('/uploads/chat/a.jpg', now);
  const q = new URLSearchParams(signed.split('?')[1]);
  assert.ok(mediaUrl.verify('/uploads/chat/a.jpg', q.get('exp'), q.get('sig'), now));
  assert.ok(!mediaUrl.verify('/uploads/chat/b.jpg', q.get('exp'), q.get('sig'), now), 'dùng chữ ký cho ảnh khác');
  assert.ok(!mediaUrl.verify('/uploads/chat/a.jpg', String(Number(q.get('exp')) + 86400), q.get('sig'), now), 'tự kéo dài hạn');
  assert.ok(!mediaUrl.verify('/uploads/chat/a.jpg', q.get('exp'), q.get('sig'), Number(q.get('exp')) + 1), 'đã hết hạn');
  assert.ok(!mediaUrl.verify('/uploads/chat/a.jpg', undefined, undefined, now), 'không có chữ ký');
  // Trong cùng 1 ngày link không đổi (app dùng lại ảnh đã tải)
  assert.equal(mediaUrl.sign('/uploads/chat/a.jpg', now + 60), signed);
});

test('khoá đăng nhập: sai 5 lần thì khoá, đúng mật khẩu thì xoá đếm', () => {
  const t = Date.now();
  for (let i = 0; i < loginGuard.MAX_FAILS - 1; i++) loginGuard.recordFailure('A@x.com', t);
  assert.doesNotThrow(() => loginGuard.assertNotLocked('a@x.com', t));
  loginGuard.recordFailure('a@x.com', t);
  assert.throws(() => loginGuard.assertNotLocked('a@x.com', t + 1000), (e) => e.statusCode === 429 || e.status === 429 || /LOGIN_LOCKED/.test(e.code));
  assert.doesNotThrow(() => loginGuard.assertNotLocked('b@x.com', t), 'tài khoản khác không bị ảnh hưởng');
  loginGuard.recordSuccess('a@x.com');
  assert.doesNotThrow(() => loginGuard.assertNotLocked('a@x.com', t + 2000));
});

test('kiểm tra nội dung ảnh: nhận JPG / PNG / WebP thật, từ chối file đổi đuôi', () => {
  const jpg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 0x10, 0x4a, 0x46, 0x49, 0x46, 0, 1]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d]);
  const webp = Buffer.concat([Buffer.from('RIFF'), Buffer.from([0, 0, 0, 0]), Buffer.from('WEBP')]);
  assert.ok(looksLikeImage(jpg) && looksLikeImage(png) && looksLikeImage(webp));
  assert.ok(!looksLikeImage(Buffer.from('<?php echo 1;')));
  assert.ok(!looksLikeImage(Buffer.from('<html><body>hi')));
});

test('production: mặc định tắt OTP_DEV_MODE và Swagger; dev: bật', () => {
  const read = (extra) =>
    JSON.parse(
      execFileSync(process.execPath, ['-e', "const e=require('./src/config/env');console.log(JSON.stringify([e.otp.devMode,e.docsEnabled]))"], {
        cwd: path.join(__dirname, '..'),
        env: { ...process.env, OTP_DEV_MODE: '', DOCS_ENABLED: '', ...extra },
      }).toString().trim().split('\n').pop(),
    );
  assert.deepEqual(read({ NODE_ENV: 'production' }), [false, false]);
  assert.deepEqual(read({ NODE_ENV: 'development' }), [true, true]);
  assert.deepEqual(read({ NODE_ENV: 'production', DOCS_ENABLED: 'true' }), [false, true]);
});
