/**
 * Trang Swagger UI. Giao diện tải từ CDN jsDelivr (ghim phiên bản) nên backend không cần thêm package.
 * Người mở trang cần có Internet; spec lấy từ chính server tại /api/docs/openapi.json.
 */
const SWAGGER_UI_VERSION = '5.24.2';
const CDN = `https://cdn.jsdelivr.net/npm/swagger-ui-dist@${SWAGGER_UI_VERSION}`;
const BASE = '/api/docs';

// CSP riêng cho trang docs: cho phép script/style từ CDN. Không đặt upgrade-insecure-requests
// vì server đang chạy HTTP bằng IP, nếu nâng lên HTTPS thì nút "Try it out" sẽ gọi hỏng.
const CSP = [
  "default-src 'self'",
  `script-src 'self' ${CDN.replace(/\/npm\/.*$/, '')}`,
  `style-src 'self' 'unsafe-inline' ${CDN.replace(/\/npm\/.*$/, '')}`,
  "img-src 'self' data: https:",
  "font-src 'self' data: https:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "frame-ancestors 'self'",
].join('; ');

const html = `<!DOCTYPE html>
<html lang="vi">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>DateZone API - Swagger</title>
  <link rel="stylesheet" href="${CDN}/swagger-ui.css" />
</head>
<body>
  <div id="swagger-ui"></div>
  <script src="${CDN}/swagger-ui-bundle.js" crossorigin="anonymous"></script>
  <script src="${BASE}/init.js"></script>
</body>
</html>
`;

// Tách ra file JS riêng (không inline) để CSP không cần 'unsafe-inline' cho script.
const initScript = `window.addEventListener('load', function () {
  // Đăng nhập / đăng ký / refresh thành công thì tự gắn access token, khỏi phải bấm Authorize.
  function autoAuthorize(res) {
    try {
      if (res.ok && /\\/api\\/auth\\/(login|register|refresh)/.test(res.url)) {
        var body = res.body || JSON.parse(res.text || '{}');
        var data = body && body.data;
        var token = data && ((data.tokens && data.tokens.accessToken) || data.accessToken);
        if (token) window.ui.preauthorizeApiKey('bearerAuth', token);
      }
    } catch (e) {}
    return res;
  }

  window.ui = SwaggerUIBundle({
    url: '${BASE}/openapi.json',
    dom_id: '#swagger-ui',
    presets: [SwaggerUIBundle.presets.apis],
    layout: 'BaseLayout',
    deepLinking: true,
    docExpansion: 'list',
    filter: true,
    tryItOutEnabled: true,
    persistAuthorization: true,
    displayRequestDuration: true,
    responseInterceptor: autoAuthorize,
  });
});
`;

module.exports = { SWAGGER_UI_VERSION, CSP, html, initScript };
