/** Test model AI dự phòng (AI_MODEL_FALLBACKS) - giả lập fetch, không gọi Gemini thật. */
const test = require('node:test'); const assert = require('node:assert/strict');
Object.assign(process.env, { DB_USER:'t', DB_NAME:'t', JWT_ACCESS_SECRET:'t', GEMINI_API_KEY:'k', AI_MODEL:'main', AI_MODEL_FALLBACKS:'backup1, backup2' });
const B = require('path').join(__dirname, '../src');
const gemini = require(B + '/modules/home/ai/gemini');
const ok = (obj) => ({ ok: true, status: 200, json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] }) });
const fail = (status) => ({ ok: false, status, text: async () => 'x' });
test('429 trên model chính -> dùng model dự phòng, model chính tạm nghỉ', async () => {
  const calls = []; global.fetch = async (url) => { calls.push(url.split('/models/')[1].split(':')[0]); return calls.length === 1 ? fail(429) : ok({ a: 1 }); };
  const out = {}; const r = await gemini.generateJson({ system:'s', user:'u', schema:{} }, undefined, out);
  assert.deepEqual(r, { a: 1 }); assert.equal(out.model, 'backup1'); assert.deepEqual(calls, ['main', 'backup1']);
  assert.deepEqual(gemini._modelsToTry(), ['backup1', 'backup2', 'main']);
});
test('key sai (403) -> dừng ngay, không thử model khác', async () => {
  gemini._cooldown.clear(); let n = 0; global.fetch = async () => { n++; return fail(403); };
  await assert.rejects(gemini.generateJson({ system:'s', user:'u', schema:{} }), gemini.AiUnavailableError); assert.equal(n, 1);
});
test('mọi model lỗi -> báo lỗi model cuối', async () => {
  gemini._cooldown.clear(); global.fetch = async () => fail(503);
  await assert.rejects(gemini.generateJson({ system:'s', user:'u', schema:{} }), /backup2/);
});
