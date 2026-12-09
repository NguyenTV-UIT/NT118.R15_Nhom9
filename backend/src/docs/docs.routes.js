/**
 * Swagger UI để test API:
 *   GET /api/docs               -> giao diện Swagger UI
 *   GET /api/docs/openapi.json  -> đặc tả OpenAPI (import được vào Postman nếu cần)
 */
const router = require('express').Router();
const spec = require('./openapi');
const { CSP, html, initScript } = require('./swagger-page');

// Ghi đè CSP mặc định của helmet cho riêng các route docs
router.use((req, res, next) => {
  res.setHeader('Content-Security-Policy', CSP);
  next();
});

router.get('/', (req, res) => res.type('html').send(html));
router.get('/openapi.json', (req, res) => res.json(spec));
router.get('/init.js', (req, res) => res.type('application/javascript').send(initScript));

module.exports = router;
