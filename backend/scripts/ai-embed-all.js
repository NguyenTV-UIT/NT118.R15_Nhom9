/**
 * Tính sẵn vector AI cho mọi hồ sơ đã hoàn tất (để lần tìm kiếm đầu tiên không phải chờ).
 *   npm run ai:embed
 * Hồ sơ đã có vector đúng nội dung / đúng model thì bỏ qua. Chạy lại bao nhiêu lần cũng được.
 */
const db = require('../src/config/db');
const providers = require('../src/modules/home/ai/providers');
const store = require('../src/modules/home/ai/store');

const BATCH = 100;

async function main() {
  const provider = providers.current();
  if (!provider) throw new Error('AI_PROVIDER=off - không có gì để tính');
  const rows = await db.query('SELECT user_id FROM profiles WHERE completed_at IS NOT NULL ORDER BY user_id');
  const ids = rows.map((r) => Number(r.user_id));
  const total = { cached: 0, created: 0, empty: 0 };
  for (let i = 0; i < ids.length; i += BATCH) {
    const { stats } = await store.getVectors(ids.slice(i, i + BATCH), provider, { maxNew: BATCH });
    for (const k of Object.keys(total)) total[k] += stats[k];
    console.log(`[ai:embed] ${Math.min(i + BATCH, ids.length)}/${ids.length}`);
  }
  console.log(
    `[ai:embed] Xong (${provider.modelKey}): ${total.created} mới, ${total.cached} đã có, ${total.empty} hồ sơ trống`,
  );
}

main()
  .catch((err) => {
    console.error('[ai:embed] Lỗi:', err.message);
    process.exitCode = 1;
  })
  .finally(() => db.pool.end());
