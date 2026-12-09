/**
 * Kiểm tra đặc tả Swagger (src/docs/openapi.js) có khớp với routes thật không:
 *   - Route nào có trong code mà thiếu trong spec (hoặc ngược lại)
 *   - $ref trỏ tới schema / response không tồn tại
 *   - Path có {param} mà chưa khai báo parameter
 * Chạy: npm run docs:check   (không cần database)
 */
const fs = require('fs');
const path = require('path');

const SRC = path.join(__dirname, '..', 'src');
// Script chỉ đọc code, không kết nối DB -> điền giá trị giả nếu máy chưa có .env
for (const name of ['DB_USER', 'DB_NAME', 'JWT_ACCESS_SECRET']) process.env[name] = process.env[name] || 'check-openapi';
const spec = require('../src/docs/openapi');

// 1) Đọc các route mount trong app.js: app.use('/api/xxx', xxxRoutes) + require('./modules/...')
const appJs = fs.readFileSync(path.join(SRC, 'app.js'), 'utf8');
const requires = Object.fromEntries(
  [...appJs.matchAll(/const (\w+) = require\('\.\/(modules\/[^']+)'\)/g)].map((m) => [m[1], m[2]]),
);
const mounts = [...appJs.matchAll(/app\.use\('\/api(\/[^']+)', (\w+)\)/g)].map((m) => ({ prefix: m[1], file: requires[m[2]] }));

const toOpenApi = (p) => p.replace(/:(\w+)/g, '{$1}').replace(/\/$/, '') || '/';

const codeRoutes = new Set();
for (const { prefix, file } of mounts) {
  if (!file) continue; // docs router
  const src = fs.readFileSync(path.join(SRC, `${file}.js`), 'utf8');
  for (const m of src.matchAll(/router\.(get|post|put|patch|delete)\(\s*'([^']*)'/g)) {
    codeRoutes.add(`${m[1].toUpperCase()} ${toOpenApi(prefix + (m[2] === '/' ? '' : m[2]))}`);
  }
}
// Route khai báo thẳng trong app.js
for (const m of appJs.matchAll(/app\.(get|post|put|patch|delete)\('\/api(\/[^']+)'/g)) {
  codeRoutes.add(`${m[1].toUpperCase()} ${toOpenApi(m[2])}`);
}

// 2) Route trong spec
const METHODS = ['get', 'post', 'put', 'patch', 'delete'];
const specRoutes = new Set();
const problems = [];
for (const [p, item] of Object.entries(spec.paths)) {
  for (const method of METHODS) {
    const op = item[method];
    if (!op) continue;
    specRoutes.add(`${method.toUpperCase()} ${p}`);
    if (!op.responses || !Object.keys(op.responses).length) problems.push(`${method.toUpperCase()} ${p}: thiếu responses`);
    const declared = new Set((op.parameters || []).filter((x) => x.in === 'path').map((x) => x.name));
    for (const [, name] of p.matchAll(/\{(\w+)\}/g)) {
      if (!declared.has(name)) problems.push(`${method.toUpperCase()} ${p}: chưa khai báo path param {${name}}`);
    }
  }
}

// 3) $ref phải trỏ tới thứ có thật
const refs = JSON.stringify(spec).match(/"\$ref":"[^"]+"/g) || [];
for (const r of new Set(refs)) {
  const [, , section, name] = r.slice(8, -1).split('/'); // #/components/<section>/<name>
  if (!spec.components[section] || !spec.components[section][name]) problems.push(`$ref không tồn tại: ${r}`);
}

for (const r of codeRoutes) if (!specRoutes.has(r)) problems.push(`Thiếu trong Swagger: ${r}`);
for (const r of specRoutes) if (!codeRoutes.has(r)) problems.push(`Có trong Swagger nhưng không có trong code: ${r}`);

console.log(`Routes trong code: ${codeRoutes.size}, trong Swagger: ${specRoutes.size}`);
if (problems.length) {
  console.error(problems.map((x) => `  ✗ ${x}`).join('\n'));
  process.exit(1);
}
console.log('  ✓ Swagger khớp với routes');
