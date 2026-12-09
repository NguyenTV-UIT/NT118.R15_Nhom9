/**
 * Ghép hồ sơ thành 1 đoạn văn để AI đọc.
 * CHỈ dùng thông tin công khai trên thẻ hồ sơ: giới thiệu, nghề, trường, sở thích, mục tiêu, lối sống.
 * KHÔNG đưa vào: cân nặng, ngày sinh, giới tính, vị trí, tin nhắn, ảnh.
 */
const crypto = require('crypto');
const options = require('../../meta/options');

const LABELLED = [
  ['relationshipGoal', 'relationship_goal', 'Đang tìm'],
  ['smoking', 'smoking', 'Hút thuốc'],
  ['drinking', 'drinking', 'Rượu bia'],
  ['exercise', 'exercise', 'Tập luyện'],
  ['education', 'education', 'Học vấn'],
];

const clean = (s, max) =>
  String(s ?? '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);

/**
 * row: dòng profiles (cột snake_case như trong DB). interestNames: mảng tên sở thích.
 * Trả về chuỗi rỗng nếu hồ sơ không có gì để đọc.
 */
function buildProfileText(row, interestNames = []) {
  const lines = [];
  const bio = clean(row.bio, 500);
  if (bio) lines.push(`Giới thiệu: ${bio}`);
  const job = clean(row.job_title, 100);
  if (job) lines.push(`Công việc: ${job}`);
  const school = clean(row.school, 150);
  if (school) lines.push(`Trường: ${school}`);
  if (interestNames.length) lines.push(`Sở thích: ${interestNames.map((n) => clean(n, 50)).join(', ')}`);
  for (const [key, column, title] of LABELLED) {
    const label = row[column] ? options.labelOf(key, row[column]) : null;
    if (label) lines.push(`${title}: ${label}`);
  }
  return lines.join('\n');
}

const hashText = (text) => crypto.createHash('sha256').update(text).digest('hex');

module.exports = { buildProfileText, hashText };
