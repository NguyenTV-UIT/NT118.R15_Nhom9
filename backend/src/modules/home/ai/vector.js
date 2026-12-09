/** Hàm tính toán vector dùng chung cho phần AI (không phụ thuộc database / API). */

function norm(v) {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  return Math.sqrt(s);
}

/** Chuẩn hoá về độ dài 1 (vector 0 giữ nguyên). */
function normalize(v) {
  const n = norm(v);
  if (!n) return Float32Array.from(v);
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / n;
  return out;
}

function cosine(a, b) {
  if (!a || !b || a.length !== b.length) return 0;
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

/**
 * Cộng có trọng số nhiều vector (đã chuẩn hoá) rồi chuẩn hoá lại.
 * parts: [{ vec, weight }] - phần nào vec rỗng thì bỏ qua. Không còn phần nào -> null.
 */
function weightedMean(parts) {
  const usable = parts.filter((p) => p.vec && p.weight > 0);
  if (!usable.length) return null;
  const dims = usable[0].vec.length;
  const out = new Float32Array(dims);
  for (const { vec, weight } of usable) {
    if (vec.length !== dims) continue;
    const unit = normalize(vec);
    for (let i = 0; i < dims; i++) out[i] += weight * unit[i];
  }
  return norm(out) ? normalize(out) : null;
}

/** Float32Array <-> Buffer để lưu cột BLOB trong MySQL. */
function toBuffer(v) {
  const f = Float32Array.from(v);
  return Buffer.from(f.buffer, f.byteOffset, f.byteLength);
}

function fromBuffer(buf) {
  if (!buf) return null;
  if (buf.length % 4) return null;
  // Chép sang ArrayBuffer riêng (offset 0) vì Buffer của mysql2 có thể nằm lệch trong vùng nhớ chung
  return new Float32Array(new Uint8Array(buf).buffer);
}

module.exports = { norm, normalize, cosine, weightedMean, toBuffer, fromBuffer };
