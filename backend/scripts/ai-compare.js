/**
 * SO SÁNH thuật toán gốc và "Gợi ý bằng AI" trên cùng 1 người dùng - lấy số liệu cho báo cáo.
 *   npm run ai:compare -- --user an@demo.local
 *   npm run ai:compare -- --user an@demo.local --query "nghiêm túc, không hút thuốc, thích đọc sách"
 * In top 10 của 2 cách xếp hạng cạnh nhau + những gì AI hiểu từ câu mô tả.
 */
const db = require('../src/config/db');
const home = require('../src/modules/home/home.service');

function arg(name) {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 ? process.argv[i + 1] : undefined;
}

const line = (u, i) =>
  `${String(i + 1).padStart(2)}. ${(u.displayName || `#${u.id}`).padEnd(14)} gốc ${String(u.matchScore).padStart(3)}` +
  (u.aiScore != null ? ` | AI ${String(u.aiScore).padStart(3)} | hạng gốc ${String(u.baselineRank).padStart(3)}` : '') +
  (u.reasons?.length ? `  - ${u.reasons.join('; ')}` : '');

async function main() {
  const email = arg('user');
  if (!email) throw new Error('Thiếu --user <email>');
  const [user] = await db.query('SELECT id FROM users WHERE email = ?', [email]);
  if (!user) throw new Error(`Không tìm thấy ${email}`);
  const query = arg('query');
  const base = { sort: 'score', limit: 10 };

  const before = await home.search(Number(user.id), base);
  const after = await home.search(Number(user.id), { ...base, ai: true, aiQuery: query });

  console.log('\n=== THUẬT TOÁN GỐC ===');
  before.items.forEach((u, i) => console.log(line(u, i)));
  console.log(`\n=== BẬT AI${query ? ` - "${query}"` : ''} ===`);
  after.items.forEach((u, i) => console.log(line(u, i)));
  console.log('\nmeta.ai =', JSON.stringify(after.meta.ai, null, 2));
}

main()
  .catch((err) => {
    console.error('[ai:compare] Lỗi:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());
