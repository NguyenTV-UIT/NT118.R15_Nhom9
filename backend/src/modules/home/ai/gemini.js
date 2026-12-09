/**
 * Gọi Gemini API (Google AI Studio) và bắt model trả JSON đúng schema.
 * Dùng fetch có sẵn của Node >= 18, không cần cài thêm thư viện.
 */
const aiConfig = require('../../../config/ai.config');

const BASE = 'https://generativelanguage.googleapis.com/v1beta/models';

class AiUnavailableError extends Error {}

/**
 * system: hướng dẫn cho model; user: dữ liệu; schema: responseSchema (OpenAPI subset).
 * Trả về object đã parse. Lỗi mạng / HTTP / JSON hỏng -> AiUnavailableError.
 */
async function generateJson({ system, user, schema }, signal) {
  if (!aiConfig.geminiApiKey) throw new AiUnavailableError('Chưa cấu hình GEMINI_API_KEY');
  let res;
  try {
    res = await fetch(`${BASE}/${aiConfig.model}:generateContent`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': aiConfig.geminiApiKey },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [{ role: 'user', parts: [{ text: user }] }],
        generationConfig: { temperature: 0.2, responseMimeType: 'application/json', responseSchema: schema },
      }),
      signal,
    });
  } catch (err) {
    throw new AiUnavailableError(err.name === 'AbortError' ? 'Quá thời gian chờ AI' : `Không gọi được Gemini: ${err.message}`);
  }
  if (!res.ok) {
    const detail = (await res.text().catch(() => '')).slice(0, 200);
    if (res.status === 429) throw new AiUnavailableError('Hết lượt gọi AI miễn phí, thử lại sau');
    if (res.status === 400 || res.status === 403) throw new AiUnavailableError(`Key / model Gemini không hợp lệ (${res.status}): ${detail}`);
    throw new AiUnavailableError(`Gemini lỗi ${res.status}: ${detail}`);
  }
  const data = await res.json();
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text || '').join('') || '';
  try {
    return JSON.parse(text);
  } catch {
    throw new AiUnavailableError('AI trả về dữ liệu không đúng định dạng');
  }
}

module.exports = { generateJson, AiUnavailableError };
