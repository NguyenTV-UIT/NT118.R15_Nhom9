const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const morgan = require('morgan');

const env = require('./config/env');
const db = require('./config/db');
const { UPLOAD_DIR } = require('./middlewares/upload');
const { notFound, errorHandler } = require('./middlewares/errorHandler');
const { ok } = require('./utils/response');
const { requireSignedChatMedia } = require('./utils/mediaUrl');

const authRoutes = require('./modules/auth/auth.routes');
const userRoutes = require('./modules/users/users.routes');
const homeRoutes = require('./modules/home/home.routes');
const metaRoutes = require('./modules/meta/meta.routes');
const chatRoutes = require('./modules/chats/chats.routes');
const callRoutes = require('./modules/chats/calls.routes');
const docsRoutes = require('./docs/docs.routes');

const app = express();

app.set('trust proxy', 1); // chạy sau Nginx trên VPS
// Server chạy HTTP bằng IP (chưa có HTTPS): bỏ upgrade-insecure-requests và HSTS của helmet,
// nếu không trình duyệt sẽ đổi CSS/JS/ảnh của Web Admin sang https:// và tải hỏng.
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: { useDefaults: true, directives: { upgradeInsecureRequests: null } },
  strictTransportSecurity: false,
}));
app.use(cors({ origin: env.corsOrigins.includes('*') ? true : env.corsOrigins }));
app.use(express.json({ limit: '1mb' }));
app.use(morgan(env.isProduction ? 'combined' : 'dev'));

// Ảnh chat: chỉ mở được bằng link có chữ ký (server cấp cho 2 người trong cuộc trò chuyện)
app.use('/uploads/chat', requireSignedChatMedia);
// Ảnh hồ sơ (công khai trong app): GET /uploads/<file>
app.use('/uploads', express.static(UPLOAD_DIR, { maxAge: '7d' }));

// Kiểm tra server + DB còn sống (dùng cho script deploy / monitor)
app.get('/api/health', async (req, res) => {
  let database = 'up';
  try {
    await db.query('SELECT 1');
  } catch {
    database = 'down';
  }
  ok(res, { status: 'ok', database, uptime: Math.round(process.uptime()) }, 'OK', database === 'up' ? 200 : 503);
});

// Swagger UI để test API: http://<host>/api/docs (production: tắt, trừ khi DOCS_ENABLED=true)
if (env.docsEnabled) app.use('/api/docs', docsRoutes);

app.use('/api/auth', authRoutes);
app.use('/api/users', userRoutes);
app.use('/api/home', homeRoutes);
app.use('/api/meta', metaRoutes);
app.use('/api/chats', chatRoutes);
app.use('/api/calls', callRoutes);

const path = require('node:path');
const adminRoutes = require('./modules/admin/admin.routes');
// Mặc định Web Admin chỉ mở từ chính server (SSH tunnel). ADMIN_PUBLIC=true -> mở qua http://<IP>/admin
// (API admin vẫn bắt buộc đăng nhập tài khoản role admin).
const localAdminOnly = (req, res, next) => {
  if (env.adminPublic) return next();
  const peer = req.socket.remoteAddress;
  const loopback = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(peer);
  if (!loopback || req.get('x-forwarded-for') || req.get('forwarded')) return res.sendStatus(403);
  next();
};
app.use('/api/admin', localAdminOnly, adminRoutes);
app.use('/admin', localAdminOnly, express.static(path.join(__dirname, '../public/admin')));

app.use(notFound);
app.use(errorHandler);

module.exports = app;
