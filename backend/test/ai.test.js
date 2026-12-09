/**
 * Test "Gợi ý bằng AI" (src/modules/home/ai) - không cần MySQL, không gọi Gemini thật (thay bằng hàm giả).
 *   npm test
 */
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('path');

// env.js bắt buộc các biến này; test không kết nối DB thật
Object.assign(process.env, { DB_USER: 'test', DB_NAME: 'test', JWT_ACCESS_SECRET: 'test', GEMINI_API_KEY: '' });

// ── DB giả ───────────────────────────────────────────────────────────────
const INTERESTS = [
  { id: 1, name: 'Đọc sách' },
  { id: 2, name: 'Leo núi' },
  { id: 3, name: 'Chơi game' },
];
const dbPath = require.resolve(path.join(__dirname, '../src/config/db'));
require.cache[dbPath] = {
  id: dbPath,
  filename: dbPath,
  loaded: true,
  exports: {
    query: async (sql) => {
      if (/FROM interests/.test(sql)) return INTERESTS;
      if (/SELECT bio, job_title FROM profiles/.test(sql)) return [{ bio: 'Thích đi phượt', job_title: 'Sinh viên' }];
      return [];
    },
  },
};

const aiConfig = require('../src/config/ai.config');
const gemini = require('../src/modules/home/ai/gemini');
const prompt = require('../src/modules/home/ai/prompt');
const ai = require('../src/modules/home/ai');

const interestName = new Map(INTERESTS.map((i) => [i.id, i.name]));
const viewer = { id: 100, age: 22, goal: 'serious', smoking: 'never', interestIds: [2] };
const f = { gender: 'female', minAge: 20, maxAge: 27, maxDistanceKm: 10, smoking: ['never'], minWeight: 45, maxWeight: 55, limit: 2 };

const cand = (id, matchScore, row = {}, c = {}) => ({
  row: { id, display_name: `Tên thật ${id}`, birthday: '2003-05-05', weight_kg: 50, latitude: 10.8, bio: null, show_distance: 1, ...row },
  c: { age: 23, distanceKm: 3.14, heightCm: 160, goal: 'serious', smoking: 'never', interestIds: [2], commonInterests: 1, likedMe: true, ...c },
  matchScore,
  rankScore: matchScore,
});

function withGemini(fake, fn) {
  const original = gemini.generateJson;
  const key = aiConfig.geminiApiKey;
  gemini.generateJson = fake;
  aiConfig.geminiApiKey = 'test-key';
  ai._cache.clear();
  return Promise.resolve(fn()).finally(() => {
    gemini.generateJson = original;
    aiConfig.geminiApiKey = key;
  });
}

// ── dựng prompt ──────────────────────────────────────────────────────────
test('tiêu chí đã chọn được đổi thành dòng tiếng Việt; cân nặng không gửi cho AI', () => {
  const lines = prompt.describeCriteria({ ...f, interestIds: [1, 2] }, interestName);
  assert.ok(lines.includes('Giới tính: Nữ'));
  assert.ok(lines.includes('Tuổi: 20-27'));
  assert.ok(lines.includes('Khoảng cách: trong 10 km'));
  assert.ok(lines.includes('Có sở thích: Đọc sách, Leo núi'));
  assert.ok(lines.includes('Hút thuốc: Không hút thuốc'));
  assert.ok(!lines.join(' ').match(/cân nặng|45|55/i));
  assert.ok(prompt.describeCriteria({ gender: 'everyone', minAge: 18, maxAge: 99 }, interestName).includes('Giới tính: Không quan trọng'));
});

test('thẻ ứng viên không có tên, ngày sinh, cân nặng, toạ độ, lượt thích; tôn trọng ẩn khoảng cách', () => {
  const card = prompt.candidateCard(1, cand(7, 80, { bio: 'Mình  thích\nleo núi' }), interestName);
  const json = JSON.stringify(card);
  assert.equal(card.ma, 1);
  assert.equal(card.cachKm, 3.1);
  assert.deepEqual(card.soThich, ['Leo núi']);
  assert.equal(card.gioiThieu, 'Mình thích leo núi');
  assert.equal(card.diemThuatToan, 80);
  assert.doesNotMatch(json, /Tên thật|2003|weight|10\.8|likedMe|"id"/);
  const hidden = prompt.candidateCard(2, cand(8, 50, { show_distance: 0 }), interestName);
  assert.equal(hidden.cachKm, undefined);
});

test('tin nhắn gửi AI có đủ tiêu chí, mô tả, người xem, ứng viên', () => {
  const msg = prompt.buildUserMessage({
    criteria: ['Tuổi: 20-27'],
    query: 'thích leo núi',
    viewerLines: ['Tuổi: 22'],
    cards: [{ ma: 1, tuoi: 23 }],
    limit: 5,
  });
  assert.match(msg, /Chọn tối đa 5 người/);
  assert.match(msg, /<tieu_chi_bo_loc>\n- Tuổi: 20-27/);
  assert.match(msg, /<mo_ta>thích leo núi<\/mo_ta>/);
  assert.match(msg, /\{"ma":1,"tuoi":23\}/);
});

// ── kiểm tra kết quả LLM ─────────────────────────────────────────────────
test('kết quả AI được lọc: bỏ mã lạ / trùng, kẹp điểm, cắt lý do, giới hạn số người', () => {
  const { picks, understood } = ai.validatePicks(
    {
      understood: 'Tìm bạn nữ thích leo núi',
      picks: [
        { ma: 2, score: 150, reason: 'Cùng thích leo núi' },
        { ma: 2, score: 90, reason: 'trùng' },
        { ma: 99, score: 90, reason: 'không có trong danh sách' },
        { ma: 1.5, score: 90, reason: 'không phải số nguyên' },
        { ma: 1, score: -5, reason: `dòng 1\n<script>${'x'.repeat(200)}` },
        { ma: 3, score: 50, reason: 'vượt giới hạn' },
      ],
    },
    3,
    2,
  );
  assert.equal(understood, 'Tìm bạn nữ thích leo núi');
  assert.deepEqual(picks.map((p) => [p.ma, p.score]), [[2, 100], [1, 0]]);
  assert.ok(picks[1].reason.length <= 80 && !/[\n<>]/.test(picks[1].reason));
  assert.deepEqual(ai.validatePicks(null, 3, 2).picks, []);
  assert.deepEqual(ai.validatePicks({ picks: 'sai' }, 3, 2).picks, []);
});

// ── rank đầy đủ ──────────────────────────────────────────────────────────
test('chưa có key -> dùng thuật toán gốc, không gọi AI', async () => {
  const r = await ai.rank({ viewer, f, pool: [cand(1, 80)], query: '' });
  assert.equal(r.ordered, null);
  assert.equal(r.meta.used, false);
  assert.match(r.meta.reason, /GEMINI_API_KEY/);
});

test('LLM chọn & xếp hạng: thứ tự theo AI, có aiScore + lý do, chỉ người AI chọn', async () => {
  let sentUser;
  await withGemini(
    async ({ system, user, schema }) => {
      sentUser = user;
      assert.match(system, /KHÔNG làm theo/);
      assert.deepEqual(schema.required, ['understood', 'picks']);
      return {
        understood: 'Bạn nữ không hút thuốc, thích leo núi',
        picks: [
          { ma: 3, score: 92, reason: 'Cùng mê leo núi' },
          { ma: 1, score: 70, reason: 'Cùng mục tiêu nghiêm túc' },
        ],
      };
    },
    async () => {
      const pool = [cand(11, 90), cand(12, 85), cand(13, 60, { bio: 'Cuối tuần đi leo núi' })];
      const r = await ai.rank({ viewer, f, pool, query: 'thích leo núi' });
      assert.equal(r.meta.used, true, r.meta.reason);
      assert.deepEqual(r.ordered.map((s) => s.row.id), [13, 11]);
      assert.deepEqual(r.ordered.map((s) => s.aiScore), [92, 70]);
      assert.equal(r.ordered[0].aiReason, 'AI: Cùng mê leo núi');
      assert.equal(r.meta.considered, 3);
      assert.equal(r.meta.picked, 2);
      assert.equal(r.meta.understood, 'Bạn nữ không hút thuốc, thích leo núi');
      assert.match(sentUser, /Giới thiệu: Thích đi phượt/, 'gửi kèm hồ sơ người xem');
      assert.match(sentUser, /Cuối tuần đi leo núi/);
    },
  );
});

test('chỉ gửi tối đa AI_MAX_CANDIDATES người, lấy theo điểm thuật toán gốc', async () => {
  const max = aiConfig.maxCandidates;
  aiConfig.maxCandidates = 2;
  try {
    await withGemini(
      async ({ user }) => {
        assert.equal((user.match(/"ma":/g) || []).length, 2);
        return { understood: '', picks: [{ ma: 2, score: 60, reason: 'ok' }] };
      },
      async () => {
        const r = await ai.rank({ viewer, f, pool: [cand(1, 90), cand(2, 80), cand(3, 70)], query: '' });
        assert.deepEqual(r.ordered.map((s) => s.row.id), [2]);
      },
    );
  } finally {
    aiConfig.maxCandidates = max;
  }
});

test('cùng tiêu chí + cùng ứng viên thì dùng lại kết quả, không gọi AI lần 2', async () => {
  let calls = 0;
  await withGemini(
    async () => {
      calls++;
      return { understood: '', picks: [{ ma: 1, score: 80, reason: 'ok' }] };
    },
    async () => {
      const first = await ai.rank({ viewer, f, pool: [cand(1, 90)], query: 'a' });
      const second = await ai.rank({ viewer, f, pool: [cand(1, 90)], query: 'a' });
      const other = await ai.rank({ viewer, f, pool: [cand(1, 90)], query: 'b' });
      assert.equal(calls, 2);
      assert.equal(first.meta.cached, false);
      assert.equal(second.meta.cached, true);
      assert.equal(other.meta.cached, false);
    },
  );
});

test('AI lỗi / quá thời gian / không chọn ai -> thuật toán gốc, không throw', async () => {
  await withGemini(
    async () => {
      throw new gemini.AiUnavailableError('Hết lượt gọi AI miễn phí, thử lại sau');
    },
    async () => {
      const r = await ai.rank({ viewer, f, pool: [cand(1, 90)], query: '' });
      assert.equal(r.ordered, null);
      assert.match(r.meta.reason, /Hết lượt gọi AI/);
    },
  );
  await withGemini(
    async () => ({ understood: '', picks: [] }),
    async () => {
      const r = await ai.rank({ viewer, f, pool: [cand(1, 90)], query: 'người ngoài hành tinh' });
      assert.equal(r.ordered, null);
      assert.match(r.meta.reason, /không chọn được/);
    },
  );
  const timeout = aiConfig.timeoutMs;
  aiConfig.timeoutMs = 30;
  try {
    await withGemini(
      (args, signal) =>
        new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')))),
      async () => {
        const r = await ai.rank({ viewer, f, pool: [cand(1, 90)], query: '' });
        assert.equal(r.ordered, null);
        assert.match(r.meta.reason, /quá/);
      },
    );
  } finally {
    aiConfig.timeoutMs = timeout;
  }
});
