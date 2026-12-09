require('dotenv').config();

function bool(value, fallback) {
  if (value === undefined || value === '') return fallback;
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase());
}

function json(value, fallback) {
  if (!value) return fallback;
  try {
    return JSON.parse(value);
  } catch {
    throw new Error('Biến môi trường ICE_SERVERS không phải JSON hợp lệ');
  }
}

function required(name) {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Thiếu biến môi trường ${name} (xem .env.example)`);
  }
  return value;
}

const env = {
  nodeEnv: process.env.NODE_ENV || 'development',
  port: Number(process.env.PORT || 3000),
  publicBaseUrl: (process.env.PUBLIC_BASE_URL || `http://localhost:${process.env.PORT || 3000}`).replace(/\/$/, ''),

  db: {
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: required('DB_USER'),
    password: process.env.DB_PASSWORD || '',
    database: required('DB_NAME'),
  },

  jwt: {
    accessSecret: required('JWT_ACCESS_SECRET'),
    accessExpiresIn: process.env.JWT_ACCESS_EXPIRES_IN || '15m',
    refreshTokenDays: Number(process.env.REFRESH_TOKEN_DAYS || 30),
  },

  corsOrigins: (process.env.CORS_ORIGINS || '*').split(',').map((s) => s.trim()),

  // Đăng ký / đăng nhập bằng số điện thoại: TẠM NGỪNG (true để bật lại)
  phoneAuthEnabled: bool(process.env.PHONE_AUTH_ENABLED, false),

  mail: {
    // console = in email ra log server; smtp = gửi thật (VD Gmail + App Password). Xem src/services/mail.js
    provider: process.env.MAIL_PROVIDER || 'console',
    host: process.env.SMTP_HOST || 'smtp.gmail.com',
    port: Number(process.env.SMTP_PORT || 465),
    user: process.env.SMTP_USER || '',
    pass: process.env.SMTP_PASS || '',
    from: process.env.MAIL_FROM || process.env.SMTP_USER || 'DateZone <no-reply@datezone.local>',
  },

  otp: {
    // console = in mã OTP ra log server (chưa có nhà mạng SMS). Xem src/services/sms.js
    provider: process.env.SMS_PROVIDER || 'console',
    // true = trả mã OTP trong response (field devOtp) để test / demo. TẮT khi có SMS thật.
    devMode: bool(process.env.OTP_DEV_MODE, true),
    ttlSeconds: Number(process.env.OTP_TTL_SECONDS || 300),
    resendSeconds: Number(process.env.OTP_RESEND_SECONDS || 30), // khớp đồng hồ đếm ngược trên app
    maxAttempts: 5,
    maxPerHour: Number(process.env.OTP_MAX_PER_HOUR || 5),
  },
  // Đăng ký email có bắt buộc xác thực OTP không (mặc định: không - app gọi thẳng /auth/register)
  registerOtpRequired: bool(process.env.REGISTER_OTP_REQUIRED, false),
  // Đăng nhập email có bước OTP thứ 2 không (mặc định: không)
  emailLoginOtpRequired: bool(process.env.EMAIL_LOGIN_OTP_REQUIRED, false),
  // Đổi email: có gửi OTP tới email MỚI để xác nhận không (mặc định: không - giống luồng trên app)
  emailChangeVerifyNew: bool(process.env.EMAIL_CHANGE_VERIFY_NEW, false),

  chat: {
    intimacyPhoto: 10, // đủ 10 tin mỗi bên -> mở khoá gửi ảnh
    intimacyCall: 20, // đủ 20 tin mỗi bên -> mở khoá gọi thoại / video ("thân thiết")
    maxMessageLength: 2000,
    callRingSeconds: Number(process.env.CALL_RING_SECONDS || 45), // đổ chuông tối đa, quá thì thành cuộc gọi nhỡ
    onlineWindowSeconds: 300, // có hoạt động trong 5 phút gần đây = "Đang online"
  },
  // Máy chủ STUN/TURN cho WebRTC (JSON mảng iceServers). Mặc định dùng STUN công cộng của Google.
  iceServers: json(process.env.ICE_SERVERS, [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }]),
  // push: console = chỉ ghi log (chưa cấu hình Firebase). Xem src/services/push.js
  pushProvider: process.env.PUSH_PROVIDER || 'console',

  // Đăng nhập bằng SĐT có cần bước OTP thứ 2 không (app hiện tại: có)
  loginOtpRequired: bool(process.env.LOGIN_OTP_REQUIRED, true),
  // Số ảnh tối thiểu để hoàn tất hồ sơ (app yêu cầu 2)
  onboardingMinPhotos: Number(process.env.ONBOARDING_MIN_PHOTOS ?? 2),

  // Gợi ý bằng AI (lựa chọn thêm ở màn Bộ lọc, chạy song song với thuật toán gốc). Xem src/modules/home/ai/
  ai: {
    // gemini = gọi Gemini API; local = vector từ khoá chạy ngay trên server (không cần key, dùng để demo/test); off = tắt
    provider: process.env.AI_PROVIDER || (process.env.GEMINI_API_KEY ? 'gemini' : 'local'),
    geminiApiKey: process.env.GEMINI_API_KEY || '',
    embedModel: process.env.AI_EMBED_MODEL || 'gemini-embedding-001',
    embedDims: Number(process.env.AI_EMBED_DIMS || 768),
    // Model đọc câu mô tả tự do ("không hút thuốc, thích leo núi...") -> tiêu chí. Bỏ trống = chỉ dùng embedding
    chatModel: process.env.AI_CHAT_MODEL ?? 'gemini-3.5-flash-lite',
    // Tỉ trọng điểm AI khi trộn với matchScore của thuật toán gốc (0..1); có câu mô tả thì dùng weightWithQuery
    weight: Number(process.env.AI_WEIGHT || 0.3),
    weightWithQuery: Number(process.env.AI_WEIGHT_WITH_QUERY || 0.5),
    timeoutMs: Number(process.env.AI_TIMEOUT_MS || 2500), // quá thời gian -> trả kết quả thuật toán gốc
    maxNewEmbeddingsPerRequest: Number(process.env.AI_MAX_NEW_EMBEDDINGS || 100),
  },
};

env.isProduction = env.nodeEnv === 'production';

module.exports = env;
