/**
 * Đặc tả OpenAPI 3.0 cho toàn bộ REST API - dùng để test bằng Swagger UI tại GET /api/docs.
 * Danh mục lựa chọn (enum) và giới hạn lấy thẳng từ meta/options.js để luôn khớp với validation.
 * Thêm route mới thì khai báo thêm ở `paths` bên dưới (scripts/check-openapi.js sẽ báo nếu thiếu).
 */
const options = require('../modules/meta/options');
const env = require('../config/env');

const { LIMITS } = options;
const enumOf = (key) => ({ type: 'string', enum: options.codes(key) });
const ref = (name) => ({ $ref: `#/components/schemas/${name}` });
const SECURE = [{ bearerAuth: [] }];

// ── Helpers dựng response / request ─────────────────────────────

/** Response thành công: { success, message, data, meta } */
function success(description, data = {}, extra = {}) {
  return {
    description,
    content: {
      'application/json': {
        schema: {
          allOf: [ref('Success'), { type: 'object', properties: { data, ...extra } }],
        },
      },
    },
  };
}

const err = (name) => ({ $ref: `#/components/responses/${name}` });

function json(schema, example) {
  return { required: true, content: { 'application/json': { schema, ...(example ? { example } : {}) } } };
}

function photoUpload(description) {
  return {
    required: true,
    content: {
      'multipart/form-data': {
        schema: {
          type: 'object',
          required: ['photo'],
          properties: { photo: { type: 'string', format: 'binary', description } },
        },
      },
    },
  };
}

const pathId = (name, description) => ({
  name,
  in: 'path',
  required: true,
  description,
  schema: { type: 'integer', minimum: 1 },
});

const query = (name, schema, description) => ({ name, in: 'query', required: false, description, schema });

const listQuery = (key, description) =>
  query(key, { type: 'string' }, `${description}. Nhiều giá trị cách nhau bằng dấu phẩy. Mã hợp lệ: ${options.codes(key).join(', ')}`);

/** Một operation: tự gắn tag, bảo mật và các lỗi chung. */
function op(tag, summary, { auth = true, description, parameters, requestBody, responses, deprecated } = {}) {
  const base = {
    tags: [tag],
    summary,
    ...(description ? { description } : {}),
    ...(deprecated ? { deprecated: true } : {}),
    ...(parameters ? { parameters } : {}),
    ...(requestBody ? { requestBody } : {}),
    ...(auth ? { security: SECURE } : { security: [] }),
    responses: {
      ...(responses || { 200: success('OK') }),
      ...(requestBody || parameters ? { 400: err('BadRequest') } : {}),
      ...(auth ? { 401: err('Unauthorized') } : {}),
      500: err('ServerError'),
    },
  };
  return base;
}

// ── Schemas dùng lại ────────────────────────────────────────────

const email = { type: 'string', format: 'email', maxLength: 255, example: 'an@demo.local' };
const otp = { type: 'string', pattern: '^\\d{6}$', example: '123456', description: 'Mã OTP 6 chữ số' };
const password8 = { type: 'string', minLength: LIMITS.password.min, maxLength: LIMITS.password.max, example: 'matkhau123' };
const phone = { type: 'string', example: '0901000001', description: 'SĐT Việt Nam, server chuẩn hoá về +84...' };

const schemas = {
  Success: {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: true },
      message: { type: 'string', example: 'OK' },
      data: {},
      meta: { type: 'object', description: 'Phân trang / thông tin thêm (không bắt buộc)' },
    },
  },
  Error: {
    type: 'object',
    properties: {
      success: { type: 'boolean', example: false },
      message: { type: 'string', example: 'Dữ liệu không hợp lệ' },
      code: { type: 'string', example: 'BAD_REQUEST' },
      errors: {
        type: 'array',
        items: {
          type: 'object',
          properties: { field: { type: 'string', example: 'email' }, message: { type: 'string', example: 'Email không hợp lệ' } },
        },
      },
    },
  },
  Tokens: {
    type: 'object',
    properties: {
      accessToken: { type: 'string', description: 'JWT - gửi trong header Authorization: Bearer <accessToken>' },
      refreshToken: { type: 'string' },
      tokenType: { type: 'string', example: 'Bearer' },
      expiresIn: { type: 'string', example: env.jwt.accessExpiresIn },
      sessionId: { type: 'integer', example: 1 },
    },
  },
  AuthResult: {
    type: 'object',
    properties: {
      otpRequired: { type: 'boolean', description: 'true: server đã gửi OTP, gọi tiếp /auth/login/verify-otp' },
      user: ref('Me'),
      tokens: ref('Tokens'),
    },
  },
  Me: {
    type: 'object',
    description: 'Hồ sơ đầy đủ của người đang đăng nhập (profile, preferences, interests, photos, onboarding...)',
    additionalProperties: true,
  },
  ProfileUpdate: {
    type: 'object',
    description: 'Gửi field nào sửa field đó. Field lựa chọn nhận MÃ hoặc NHÃN tiếng Việt; gửi null để xoá.',
    properties: {
      displayName: { type: 'string', minLength: LIMITS.displayName.min, maxLength: LIMITS.displayName.max },
      birthday: { type: 'string', example: '2004-03-12', description: 'YYYY-MM-DD hoặc DD/MM/YYYY, đủ 18 tuổi' },
      gender: enumOf('gender'),
      showGender: { type: 'boolean' },
      bio: { type: 'string', maxLength: LIMITS.bio.max, nullable: true },
      jobTitle: { type: 'string', maxLength: 100, nullable: true },
      school: { type: 'string', maxLength: 150, nullable: true },
      city: { type: 'string', maxLength: 100, nullable: true },
      latitude: { type: 'number', minimum: -90, maximum: 90, nullable: true, description: 'Gửi kèm longitude' },
      longitude: { type: 'number', minimum: -180, maximum: 180, nullable: true },
      heightCm: { type: 'integer', minimum: LIMITS.heightCm.min, maximum: LIMITS.heightCm.max, nullable: true },
      weightKg: { type: 'integer', minimum: LIMITS.weightKg.min, maximum: LIMITS.weightKg.max, nullable: true },
      relationshipGoal: { ...enumOf('relationshipGoal'), nullable: true },
      zodiac: { ...enumOf('zodiac'), nullable: true },
      smoking: { ...enumOf('smoking'), nullable: true },
      drinking: { ...enumOf('drinking'), nullable: true },
      exercise: { ...enumOf('exercise'), nullable: true },
      education: { ...enumOf('education'), nullable: true },
    },
  },
};

const responses = {
  BadRequest: {
    description: 'Dữ liệu gửi lên không hợp lệ (xem mảng errors)',
    content: { 'application/json': { schema: ref('Error') } },
  },
  Unauthorized: {
    description: 'Thiếu / sai / hết hạn access token, hoặc phiên đã bị thu hồi (SESSION_REVOKED)',
    content: { 'application/json': { schema: ref('Error') } },
  },
  Forbidden: {
    description: 'Không đủ quyền / chức năng bị khoá',
    content: { 'application/json': { schema: ref('Error') } },
  },
  Conflict: {
    description: 'Đã tồn tại (VD: email đã được sử dụng)',
    content: { 'application/json': { schema: ref('Error') } },
  },
  NotFound: {
    description: 'Không tìm thấy',
    content: { 'application/json': { schema: ref('Error') } },
  },
  TooManyRequests: {
    description: 'Gọi quá nhiều lần trong 1 phút (rate limit)',
    content: { 'application/json': { schema: ref('Error') } },
  },
  ServerError: {
    description: 'Lỗi máy chủ',
    content: { 'application/json': { schema: ref('Error') } },
  },
};

// ── Paths (đường dẫn tính từ /api) ──────────────────────────────

const A = 'Auth';
const PH = 'Auth - Số điện thoại (tạm ngừng)';
const U = 'Users - Hồ sơ';
const S = 'Users - Cài đặt & tài khoản';
const SF = 'Users - Chặn & báo cáo';
const H = 'Home - Gợi ý & match';
const C = 'Chats';
const CL = 'Calls';
const SYS = 'Hệ thống';

const limited = { 429: err('TooManyRequests') };
const phoneDisabled = 'Chỉ dùng được khi server bật PHONE_AUTH_ENABLED=true, ngược lại trả 403 PHONE_AUTH_DISABLED.';

const paths = {
  // ── Hệ thống ──
  '/health': {
    get: op(SYS, 'Kiểm tra server và kết nối database', {
      auth: false,
      responses: {
        200: success('Server và DB đang chạy', {
          type: 'object',
          properties: { status: { type: 'string', example: 'ok' }, database: { type: 'string', example: 'up' }, uptime: { type: 'integer' } },
        }),
        503: success('Server chạy nhưng DB không kết nối được'),
      },
    }),
  },
  '/meta/options': {
    get: op(SYS, 'Danh mục lựa chọn (mã ↔ nhãn tiếng Việt), giới hạn, cấu hình OTP và chat', { auth: false }),
  },

  // ── Auth (email) ──
  '/auth/register': {
    post: op(A, 'Đăng ký bằng email + mật khẩu', {
      auth: false,
      description: 'Trả về user + tokens. otp chỉ bắt buộc khi server bật REGISTER_OTP_REQUIRED.',
      requestBody: json(
        { type: 'object', required: ['email', 'password'], properties: { email, password: password8, otp } },
        { email: 'nguoimoi@demo.local', password: 'matkhau123' },
      ),
      responses: { 201: success('Đăng ký thành công', ref('AuthResult')), 409: err('Conflict'), ...limited },
    }),
  },
  '/auth/register/send-otp': {
    post: op(A, 'Gửi OTP xác thực email trước khi đăng ký (khi bật REGISTER_OTP_REQUIRED)', {
      auth: false,
      requestBody: json({ type: 'object', required: ['email'], properties: { email } }),
      responses: { 200: success('Đã gửi OTP'), ...limited },
    }),
  },
  '/auth/login': {
    post: op(A, 'Đăng nhập bằng email + mật khẩu', {
      auth: false,
      description:
        'Tài khoản demo sau khi seed: an@demo.local, binh@demo.local ... khoa@demo.local, mật khẩu 123456.\n\n' +
        'Đăng nhập thành công trên trang này thì Swagger UI tự gắn access token cho các API cần đăng nhập.',
      requestBody: json(
        { type: 'object', required: ['email', 'password'], properties: { email, password: { type: 'string', example: '123456' } } },
        { email: 'an@demo.local', password: '123456' },
      ),
      responses: { 200: success('Đăng nhập thành công (hoặc otpRequired = true)', ref('AuthResult')), ...limited },
    }),
  },
  '/auth/login/resend-otp': {
    post: op(A, 'Gửi lại OTP đăng nhập (khi bật EMAIL_LOGIN_OTP_REQUIRED)', {
      auth: false,
      requestBody: json({ type: 'object', required: ['email'], properties: { email } }),
      responses: { 200: success('Đã gửi lại OTP'), ...limited },
    }),
  },
  '/auth/login/verify-otp': {
    post: op(A, 'Xác thực OTP đăng nhập', {
      auth: false,
      requestBody: json({ type: 'object', required: ['email', 'otp'], properties: { email, otp } }),
      responses: { 200: success('Đăng nhập thành công', ref('AuthResult')), ...limited },
    }),
  },
  '/auth/password/forgot': {
    post: op(A, 'Quên mật khẩu - bước 1: gửi OTP về email', {
      auth: false,
      requestBody: json({ type: 'object', required: ['email'], properties: { email } }),
      responses: { 200: success('Đã gửi OTP'), ...limited },
    }),
  },
  '/auth/password/verify-otp': {
    post: op(A, 'Quên mật khẩu - bước 2: xác thực OTP, nhận resetToken', {
      auth: false,
      requestBody: json({ type: 'object', required: ['email', 'otp'], properties: { email, otp } }),
      responses: {
        200: success('OTP đúng', {
          type: 'object',
          properties: { resetToken: { type: 'string' }, expiresIn: { type: 'integer', example: 600 } },
        }),
        ...limited,
      },
    }),
  },
  '/auth/password/reset': {
    post: op(A, 'Quên mật khẩu - bước 3: đặt mật khẩu mới bằng resetToken', {
      auth: false,
      requestBody: json({
        type: 'object',
        required: ['resetToken', 'newPassword'],
        properties: { resetToken: { type: 'string' }, newPassword: { ...password8, description: 'Có ít nhất 1 chữ số' } },
      }),
      responses: { 200: success('Đặt lại mật khẩu thành công'), ...limited },
    }),
  },
  '/auth/refresh': {
    post: op(A, 'Lấy access token mới bằng refresh token', {
      auth: false,
      requestBody: json({ type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } }),
      responses: { 200: success('Token mới', ref('Tokens')), 401: err('Unauthorized') },
    }),
  },
  '/auth/logout': {
    post: op(A, 'Đăng xuất (thu hồi refresh token và phiên của thiết bị này)', {
      auth: false,
      requestBody: json({ type: 'object', required: ['refreshToken'], properties: { refreshToken: { type: 'string' } } }),
    }),
  },
  '/auth/password': {
    put: op(A, 'Đổi mật khẩu (các thiết bị khác bị đăng xuất)', {
      requestBody: json(
        {
          type: 'object',
          required: ['currentPassword', 'newPassword'],
          properties: { currentPassword: { type: 'string' }, newPassword: { type: 'string', minLength: 6, maxLength: 72 } },
        },
        { currentPassword: '123456', newPassword: 'matkhaumoi1' },
      ),
    }),
  },

  // ── Auth (số điện thoại - tạm ngừng) ──
  '/auth/otp/send': {
    post: op(PH, 'Gửi OTP qua SMS', {
      auth: false,
      deprecated: true,
      description: phoneDisabled,
      requestBody: json({
        type: 'object',
        required: ['phone', 'purpose'],
        properties: { phone, purpose: { type: 'string', enum: ['register', 'login', 'reset_password'] } },
      }),
      responses: { 200: success('Đã gửi OTP'), 403: err('Forbidden'), ...limited },
    }),
  },
  '/auth/register/phone': {
    post: op(PH, 'Đăng ký bằng SĐT + OTP', {
      auth: false,
      deprecated: true,
      description: phoneDisabled,
      requestBody: json({
        type: 'object',
        required: ['phone', 'otp', 'password', 'displayName'],
        properties: { phone, otp, password: password8, displayName: { type: 'string' } },
      }),
      responses: { 201: success('Đăng ký thành công', ref('AuthResult')), 403: err('Forbidden'), 409: err('Conflict'), ...limited },
    }),
  },
  '/auth/login/phone': {
    post: op(PH, 'Đăng nhập bằng SĐT + mật khẩu', {
      auth: false,
      deprecated: true,
      description: phoneDisabled,
      requestBody: json({ type: 'object', required: ['phone', 'password'], properties: { phone, password: { type: 'string' } } }),
      responses: { 200: success('Đăng nhập thành công (hoặc otpRequired = true)', ref('AuthResult')), 403: err('Forbidden'), ...limited },
    }),
  },
  '/auth/login/phone/verify': {
    post: op(PH, 'Xác thực OTP đăng nhập bằng SĐT', {
      auth: false,
      deprecated: true,
      description: phoneDisabled,
      requestBody: json({ type: 'object', required: ['phone', 'otp'], properties: { phone, otp } }),
      responses: { 200: success('Đăng nhập thành công', ref('AuthResult')), 403: err('Forbidden'), ...limited },
    }),
  },
  '/auth/otp/verify': {
    post: op(PH, 'Xác thực OTP quên mật khẩu bằng SĐT, nhận resetToken', {
      auth: false,
      deprecated: true,
      description: phoneDisabled,
      requestBody: json({ type: 'object', required: ['phone', 'otp'], properties: { phone, otp } }),
      responses: { 200: success('OTP đúng'), 403: err('Forbidden'), ...limited },
    }),
  },

  // ── Users: hồ sơ ──
  '/users/me': {
    get: op(U, 'Hồ sơ của tôi', { responses: { 200: success('Hồ sơ', ref('Me')) } }),
    delete: op(S, 'Xoá tài khoản vĩnh viễn', {
      requestBody: json(
        {
          type: 'object',
          required: ['confirm'],
          properties: {
            confirm: { type: 'string', example: 'XÓA', description: 'Phải nhập đúng chữ XÓA' },
            reason: { ...enumOf('deleteReason'), nullable: true },
            details: { type: 'string', maxLength: 500 },
          },
        },
        { confirm: 'XÓA', reason: 'taking_break' },
      ),
    }),
  },
  '/users/me/profile': {
    put: op(U, 'Cập nhật hồ sơ (gửi field nào sửa field đó)', {
      requestBody: json(ref('ProfileUpdate'), { displayName: 'An', birthday: '12/03/2004', gender: 'male', heightCm: 172, zodiac: 'pisces' }),
      responses: { 200: success('Hồ sơ sau khi cập nhật', ref('Me')) },
    }),
  },
  '/users/me/preferences': {
    put: op(U, 'Cập nhật tiêu chí tìm kiếm', {
      requestBody: json(
        {
          type: 'object',
          properties: {
            interestedIn: enumOf('interestedIn'),
            minAge: { type: 'integer', minimum: LIMITS.age.min, maximum: LIMITS.age.max },
            maxAge: { type: 'integer', minimum: LIMITS.age.min, maximum: LIMITS.age.max },
            maxDistanceKm: { type: 'integer', minimum: 1, maximum: 500 },
            minHeight: {
              type: 'integer', nullable: true, minimum: LIMITS.heightCm.min, maximum: LIMITS.heightCm.max,
              description: 'Chiều cao mong muốn (cm) - chỉ dùng để chấm điểm gợi ý, không loại ai. Gửi null để bỏ',
            },
            maxHeight: { type: 'integer', nullable: true, minimum: LIMITS.heightCm.min, maximum: LIMITS.heightCm.max },
          },
        },
        { interestedIn: 'female', minAge: 18, maxAge: 30, maxDistanceKm: 50, minHeight: 155, maxHeight: 175 },
      ),
    }),
  },
  '/users/me/interests': {
    put: op(U, 'Đặt danh sách sở thích (mảng rỗng = xoá hết)', {
      description: `Gửi interestIds hoặc interestNames (tối đa ${LIMITS.interests.max}). Xem danh sách ở GET /users/interests.`,
      requestBody: json(
        {
          type: 'object',
          properties: {
            interestIds: { type: 'array', items: { type: 'integer', minimum: 1 }, maxItems: LIMITS.interests.max },
            interestNames: { type: 'array', items: { type: 'string' }, maxItems: LIMITS.interests.max },
          },
        },
        { interestIds: [1, 2, 3] },
      ),
    }),
  },
  '/users/me/onboarding/complete': {
    post: op(U, 'Đánh dấu hoàn tất onboarding (kiểm tra đủ ảnh, sở thích...)'),
  },
  '/users/me/photos': {
    post: op(U, 'Tải ảnh hồ sơ lên', {
      description: `JPG / PNG / WEBP, tối đa 5MB. Hồ sơ cần ${LIMITS.photos.min}–${LIMITS.photos.max} ảnh.`,
      requestBody: photoUpload('Ảnh JPG / PNG / WEBP ≤ 5MB'),
      responses: { 201: success('Tải ảnh thành công') },
    }),
  },
  '/users/me/photos/{photoId}': {
    delete: op(U, 'Xoá 1 ảnh hồ sơ', { parameters: [pathId('photoId', 'Mã ảnh')], responses: { 200: success('Đã xoá'), 404: err('NotFound') } }),
  },
  '/users/interests': {
    get: op(U, 'Danh sách tất cả sở thích'),
  },
  '/users/{id}': {
    get: op(U, 'Xem hồ sơ người khác', { parameters: [pathId('id', 'Mã người dùng')], responses: { 200: success('Hồ sơ công khai'), 404: err('NotFound') } }),
  },

  // ── Users: cài đặt & tài khoản ──
  '/users/me/settings': {
    get: op(S, 'Xem cài đặt'),
    put: op(S, 'Lưu cài đặt (gửi ít nhất 1 công tắc)', {
      requestBody: json(
        {
          type: 'object',
          properties: { pushEnabled: { type: 'boolean' }, showActiveStatus: { type: 'boolean' }, showDistance: { type: 'boolean' } },
        },
        { showDistance: false },
      ),
    }),
  },
  '/users/me/sessions': {
    get: op(S, 'Các thiết bị đang đăng nhập'),
    delete: op(S, 'Đăng xuất tất cả thiết bị khác'),
  },
  '/users/me/sessions/{sessionId}': {
    delete: op(S, 'Đăng xuất 1 thiết bị', { parameters: [pathId('sessionId', 'Mã phiên')], responses: { 200: success('Đã đăng xuất thiết bị'), 404: err('NotFound') } }),
  },
  '/users/me/email/verify-current': {
    post: op(S, 'Đổi email - bước 1: gửi OTP tới email hiện tại', {
      requestBody: json({ type: 'object', required: ['email'], properties: { email } }),
      responses: { 200: success('Đã gửi OTP'), ...limited },
    }),
  },
  '/users/me/email/verify-otp': {
    post: op(S, 'Đổi email - bước 2: xác thực OTP, nhận emailChangeToken', {
      requestBody: json({ type: 'object', required: ['otp'], properties: { otp } }),
      responses: { 200: success('OTP đúng'), ...limited },
    }),
  },
  '/users/me/email': {
    put: op(S, 'Đổi email - bước 3: gửi email mới (có thể cần OTP ở email mới)', {
      requestBody: json({
        type: 'object',
        required: ['emailChangeToken', 'newEmail'],
        properties: { emailChangeToken: { type: 'string' }, newEmail: email },
      }),
      responses: { 200: success('Đã đổi email hoặc đã gửi OTP tới email mới (otpRequired)'), ...limited },
    }),
  },
  '/users/me/email/confirm': {
    post: op(S, 'Đổi email - bước 4: xác thực OTP ở email mới', {
      requestBody: json({ type: 'object', required: ['pendingToken', 'otp'], properties: { pendingToken: { type: 'string' }, otp } }),
      responses: { 200: success('Đổi email thành công'), ...limited },
    }),
  },
  '/users/me/device-token': {
    post: op(S, 'Đăng ký thiết bị nhận thông báo đẩy', {
      requestBody: json({
        type: 'object',
        required: ['token'],
        properties: { token: { type: 'string', minLength: 10, maxLength: 255 }, platform: { type: 'string', enum: ['android', 'web'], default: 'android' } },
      }),
    }),
    delete: op(S, 'Huỷ đăng ký thiết bị nhận thông báo', {
      requestBody: json({ type: 'object', required: ['token'], properties: { token: { type: 'string' } } }),
    }),
  },

  // ── Users: chặn & báo cáo ──
  '/users/me/blocks': {
    get: op(SF, 'Danh sách người đã chặn'),
  },
  '/users/{id}/block': {
    post: op(SF, 'Chặn người dùng', { parameters: [pathId('id', 'Mã người dùng')], responses: { 200: success('Đã chặn'), 404: err('NotFound') } }),
    delete: op(SF, 'Bỏ chặn người dùng', { parameters: [pathId('id', 'Mã người dùng')] }),
  },
  '/users/{id}/report': {
    post: op(SF, 'Báo cáo người dùng (đồng thời chặn)', {
      parameters: [pathId('id', 'Mã người dùng')],
      requestBody: json(
        { type: 'object', required: ['reason'], properties: { reason: enumOf('reportReason'), details: { type: 'string', maxLength: 1000 } } },
        { reason: 'fake_profile', details: 'Ảnh lấy trên mạng' },
      ),
      responses: { 201: success('Đã báo cáo và chặn'), 404: err('NotFound'), ...limited },
    }),
  },

  // ── Home ──
  '/home/feed': {
    get: op(H, 'Feed gợi ý mặc định (theo hồ sơ + tiêu chí + gu đã học)', {
      description: 'Quẹt hết người mới thì xoay vòng: trả lại người đã quẹt (chưa tương hợp, không bị chặn), quẹt lâu nhất lên trước; khi đó meta.recycled = true và mỗi item có recycled = true.',
      parameters: [query('limit', { type: 'integer', minimum: 1, maximum: 50, default: 20 })],
    }),
  },
  '/home/search': {
    get: op(H, 'Tìm kiếm với bộ lọc (filter là ranh giới cứng)', {
      description: 'Quẹt hết người mới thì xoay vòng: trả lại người đã quẹt (chưa tương hợp, không bị chặn), quẹt lâu nhất lên trước; khi đó meta.recycled = true và mỗi item có recycled = true.',
      parameters: [
        query('gender', enumOf('interestedIn'), 'Giới tính muốn tìm'),
        query('minAge', { type: 'integer', minimum: 18, maximum: 100 }),
        query('maxAge', { type: 'integer', minimum: 18, maximum: 100 }),
        query('maxDistanceKm', { type: 'integer', minimum: 1, maximum: 500 }),
        query('interestIds', { type: 'string', pattern: '^\\d+(,\\d+)*$', example: '1,3,5' }, 'Mã sở thích, cách nhau bằng dấu phẩy (tối đa 10)'),
        query('city', { type: 'string', maxLength: 100 }),
        query('q', { type: 'string', maxLength: 100 }, 'Tìm theo tên'),
        query('hasPhoto', { type: 'boolean' }),
        listQuery('relationshipGoal', 'Mục tiêu hẹn hò'),
        listQuery('zodiac', 'Cung hoàng đạo'),
        listQuery('smoking', 'Hút thuốc'),
        listQuery('drinking', 'Uống rượu bia'),
        listQuery('exercise', 'Tập thể dục'),
        listQuery('education', 'Học vấn'),
        query('minHeight', { type: 'integer', minimum: LIMITS.heightCm.min, maximum: LIMITS.heightCm.max }),
        query('maxHeight', { type: 'integer', minimum: LIMITS.heightCm.min, maximum: LIMITS.heightCm.max }),
        query('minWeight', { type: 'integer', minimum: LIMITS.weightKg.min, maximum: LIMITS.weightKg.max }),
        query('maxWeight', { type: 'integer', minimum: LIMITS.weightKg.min, maximum: LIMITS.weightKg.max }),
        query('sameCity', { type: 'boolean' }),
        query('sameDistrict', { type: 'boolean' }, 'Chưa hỗ trợ - bị bỏ qua, báo trong meta.ignoredFilters'),
        query('orientation', { type: 'string', maxLength: 30 }, 'Chưa hỗ trợ - bị bỏ qua, báo trong meta.ignoredFilters'),
        query('ai', { type: 'boolean' }, 'Gợi ý bằng AI (Gemini) chạy song song thuật toán gốc. Chưa có key / AI lỗi -> trả kết quả gốc, xem meta.ai'),
        query('aiQuery', { type: 'string', maxLength: 300 }, 'Mô tả thêm cho AI, VD "nghiêm túc, không hút thuốc, thích leo núi"'),
        query('sort', { type: 'string', enum: ['score', 'distance', 'newest', 'active'], default: 'score' }),
        query('limit', { type: 'integer', minimum: 1, maximum: 50, default: 20 }),
      ],
    }),
  },
  '/home/taste': {
    get: op(H, 'Gu đã học được từ lịch sử quẹt (cá nhân hoá)'),
  },
  '/home/swipe': {
    post: op(H, 'Quẹt: like / pass / superlike', {
      requestBody: json(
        {
          type: 'object',
          required: ['targetId', 'action'],
          properties: { targetId: { type: 'integer', minimum: 1 }, action: { type: 'string', enum: ['like', 'pass', 'superlike'] } },
        },
        { targetId: 3, action: 'like' },
      ),
      responses: { 200: success('Kết quả quẹt (matched = true nếu tương hợp)') },
    }),
  },
  '/home/likes': {
    get: op(H, 'Những người đã thích tôi', { parameters: [query('limit', { type: 'integer', minimum: 1, maximum: 100, default: 50 })] }),
  },
  '/home/matches': {
    get: op(H, 'Danh sách match', {
      parameters: [
        query('sort', { type: 'string', enum: ['activity', 'recent'], default: 'activity' }),
        query('newOnly', { type: 'boolean' }, 'Chỉ lấy match chưa nhắn tin'),
        query('limit', { type: 'integer', minimum: 1, maximum: 200, default: 100 }),
      ],
    }),
  },
  '/home/matches/{matchId}': {
    delete: op(H, 'Huỷ match', { parameters: [pathId('matchId', 'Mã match')], responses: { 200: success('Đã huỷ match'), 404: err('NotFound') } }),
  },

  // ── Chats ──
  '/chats': {
    get: op(C, 'Danh sách cuộc trò chuyện', {
      parameters: [
        query('q', { type: 'string', maxLength: 100 }, 'Tìm theo tên'),
        query('filter', { type: 'string', enum: ['all', 'close', 'unread', 'new'], default: 'all' }),
        query('limit', { type: 'integer', minimum: 1, maximum: 200, default: 100 }),
      ],
    }),
  },
  '/chats/intimacy': {
    get: op(C, 'Tổng quan độ thân thiết với các match', {
      description: `Mở khoá gửi ảnh ở ${env.chat.intimacyPhoto} tin nhắn, gọi điện ở ${env.chat.intimacyCall}.`,
    }),
  },
  '/chats/{matchId}': {
    get: op(C, 'Thông tin 1 cuộc trò chuyện', { parameters: [pathId('matchId', 'Mã match')], responses: { 200: success('OK'), 404: err('NotFound') } }),
  },
  '/chats/{matchId}/messages': {
    get: op(C, 'Lịch sử tin nhắn (phân trang bằng before / after)', {
      parameters: [
        pathId('matchId', 'Mã match'),
        query('before', { type: 'integer', minimum: 1 }, 'Lấy tin cũ hơn mã tin nhắn này'),
        query('after', { type: 'integer', minimum: 1 }, 'Lấy tin mới hơn mã tin nhắn này'),
        query('limit', { type: 'integer', minimum: 1, maximum: 100, default: 30 }),
      ],
      responses: { 200: success('OK'), 404: err('NotFound') },
    }),
    post: op(C, 'Gửi tin nhắn văn bản', {
      parameters: [pathId('matchId', 'Mã match')],
      requestBody: json(
        {
          type: 'object',
          required: ['content'],
          properties: {
            type: { type: 'string', enum: ['text'], default: 'text' },
            content: { type: 'string', minLength: 1, maxLength: env.chat.maxMessageLength },
            clientId: { type: 'string', maxLength: 64, description: 'Mã tạm phía client để chống gửi trùng' },
          },
        },
        { content: 'Chào bạn!' },
      ),
      responses: { 201: success('Đã gửi'), 200: success('Tin nhắn trùng clientId (đã gửi trước đó)'), 404: err('NotFound'), ...limited },
    }),
  },
  '/chats/{matchId}/photos': {
    post: op(C, 'Gửi ảnh trong chat', {
      description: `Cần độ thân thiết ≥ ${env.chat.intimacyPhoto}, chưa đủ trả 403 PHOTO_LOCKED.`,
      parameters: [pathId('matchId', 'Mã match')],
      requestBody: photoUpload('Ảnh JPG / PNG / WEBP ≤ 5MB'),
      responses: { 201: success('Đã gửi ảnh'), 403: err('Forbidden'), 404: err('NotFound'), ...limited },
    }),
  },
  '/chats/{matchId}/read': {
    post: op(C, 'Đánh dấu đã đọc', { parameters: [pathId('matchId', 'Mã match')] }),
  },
  '/chats/{matchId}/calls': {
    post: op(CL, 'Bắt đầu cuộc gọi', {
      description: `Cần độ thân thiết ${env.chat.intimacyCall}, chưa đủ trả 403 CALL_LOCKED. Tín hiệu WebRTC đi qua WebSocket /ws.`,
      parameters: [pathId('matchId', 'Mã match')],
      requestBody: json({ type: 'object', properties: { type: { type: 'string', enum: ['voice', 'video'], default: 'voice' } } }, { type: 'video' }),
      responses: { 201: success('Đang gọi'), 403: err('Forbidden'), 404: err('NotFound'), ...limited },
    }),
  },

  // ── Calls ──
  '/calls/ice-servers': {
    get: op(CL, 'Máy chủ STUN / TURN cho WebRTC'),
  },
  '/calls/active': {
    get: op(CL, 'Cuộc gọi đang diễn ra của tôi (null nếu không có)'),
  },
  '/calls/{callId}': {
    get: op(CL, 'Trạng thái 1 cuộc gọi', { parameters: [pathId('callId', 'Mã cuộc gọi')], responses: { 200: success('OK'), 404: err('NotFound') } }),
  },
  '/calls/{callId}/accept': {
    post: op(CL, 'Nhấc máy (người nhận)', { parameters: [pathId('callId', 'Mã cuộc gọi')] }),
  },
  '/calls/{callId}/reject': {
    post: op(CL, 'Từ chối (người nhận)', { parameters: [pathId('callId', 'Mã cuộc gọi')] }),
  },
  '/calls/{callId}/cancel': {
    post: op(CL, 'Huỷ cuộc gọi (người gọi, khi chưa nhấc máy)', { parameters: [pathId('callId', 'Mã cuộc gọi')] }),
  },
  '/calls/{callId}/end': {
    post: op(CL, 'Kết thúc cuộc gọi', { parameters: [pathId('callId', 'Mã cuộc gọi')] }),
  },
};

module.exports = {
  openapi: '3.0.3',
  info: {
    title: 'DateZone API - Nhóm 9 NT118.R15',
    version: require('../../package.json').version,
    description:
      'REST API của ứng dụng hẹn hò DateZone.\n\n' +
      '**Cách test:** gọi `POST /auth/login` (tài khoản demo `an@demo.local` / `123456`) → token được gắn tự động; ' +
      'hoặc bấm **Authorize** và dán `accessToken`.\n\n' +
      'Mọi response có dạng `{ success, message, data, meta }`, lỗi có dạng `{ success: false, message, code, errors }`.\n\n' +
      'Realtime (tin nhắn, cuộc gọi) đi qua WebSocket `ws://<host>/ws?token=<accessToken>`, không test được trên trang này.',
  },
  servers: [{ url: '/api', description: 'Server hiện tại' }],
  tags: [SYS, A, PH, U, S, SF, H, C, CL].map((name) => ({ name })),
  components: {
    securitySchemes: { bearerAuth: { type: 'http', scheme: 'bearer', bearerFormat: 'JWT' } },
    schemas,
    responses,
  },
  paths,
};
