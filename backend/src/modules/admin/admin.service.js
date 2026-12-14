const db = require('../../config/db');
const ApiError = require('../../utils/ApiError');
const hub = require('../../realtime/hub');

const PAGE_SIZE = 20;
const reportSelect = `
  SELECT CAST(r.id AS CHAR) AS id, CAST(r.reporter_id AS CHAR) AS reporterId,
         CAST(r.reported_id AS CHAR) AS reportedId, r.reason, r.status,
         r.created_at AS createdAt, author.display_name AS reporterName,
         target.display_name AS reportedName, u.status AS reportedStatus, u.role AS reportedRole
`;
const reportFrom = `
  FROM reports r
  JOIN users u ON u.id = r.reported_id
  LEFT JOIN profiles author ON author.user_id = r.reporter_id
  LEFT JOIN profiles target ON target.user_id = r.reported_id
`;

async function list(sql, params, page) {
  const rows = await db.query(sql + ' LIMIT ? OFFSET ?', [...params, PAGE_SIZE + 1, (page - 1) * PAGE_SIZE]);
  return { items: rows.slice(0, PAGE_SIZE), page, hasNext: rows.length > PAGE_SIZE };
}

exports.stats = async () => {
  const [counts] = await db.query(`
    SELECT (SELECT COUNT(*) FROM users WHERE role = 'user' AND status IN ('active', 'banned')) AS users,
           (SELECT COUNT(*) FROM users WHERE role = 'user' AND status = 'banned') AS banned,
           (SELECT COUNT(*) FROM reports WHERE status = 'pending') AS pendingReports
  `);
  return counts;
};

exports.reports = ({ status, page }) => list(
  reportSelect + reportFrom + (status === 'all' ? '' : ' WHERE r.status = ?')
    + ' ORDER BY r.created_at DESC, r.id DESC',
  status === 'all' ? [] : [status],
  page,
);

exports.report = async (id) => {
  const [row] = await db.query(reportSelect + ', r.details ' + reportFrom + ' WHERE r.id = CAST(? AS UNSIGNED)', [id]);
  if (!row) throw ApiError.notFound('Không tìm thấy báo cáo.');
  return row;
};

exports.users = ({ q, status, page }) => {
  const clauses = ["u.role = 'user'"];
  const params = [];
  if (status !== 'all') {
    clauses.push('u.status = ?');
    params.push(status);
  }
  if (q) {
    clauses.push('(LOCATE(?, p.display_name) > 0 OR LOCATE(?, u.email) > 0)');
    params.push(q, q);
  }
  return list(`
    SELECT CAST(u.id AS CHAR) AS id, u.email, u.status, u.created_at AS createdAt,
           p.display_name AS displayName
    FROM users u LEFT JOIN profiles p ON p.user_id = u.id
    WHERE ${clauses.join(' AND ')}
    ORDER BY u.created_at DESC, u.id DESC
  `, params, page);
};

async function changeUserStatus(conn, id, status) {
  const [[user]] = await conn.query('SELECT role, status FROM users WHERE id = CAST(? AS UNSIGNED) FOR UPDATE', [id]);
  if (!user) throw ApiError.notFound('Không tìm thấy tài khoản.');
  if (user.role !== 'user' || user.status === 'deleted') {
    throw ApiError.conflict('Không thể thay đổi trạng thái tài khoản này.');
  }
  if (user.status === status) return;
  await conn.query('UPDATE users SET status = ? WHERE id = CAST(? AS UNSIGNED)', [status, id]);
  // Khóa hoặc xóa đều thu hồi mọi phiên đăng nhập
  if (status === 'banned' || status === 'deleted') {
    await conn.query('UPDATE sessions SET revoked_at = UTC_TIMESTAMP() WHERE user_id = CAST(? AS UNSIGNED) AND revoked_at IS NULL', [id]);
    await conn.query('UPDATE refresh_tokens SET revoked_at = UTC_TIMESTAMP() WHERE user_id = CAST(? AS UNSIGNED) AND revoked_at IS NULL', [id]);
  }
}

exports.updateUser = async (id, status) => {
  await db.transaction((conn) => changeUserStatus(conn, id, status));
  if (status === 'banned' || status === 'deleted') hub.disconnectUser(Number(id));
  return { id, status };
};

exports.updateReport = async (id, { status, banUser }) => {
  const bannedUserId = await db.transaction(async (conn) => {
    const [[row]] = await conn.query(
      'SELECT status, CAST(reported_id AS CHAR) AS reportedId FROM reports WHERE id = CAST(? AS UNSIGNED) FOR UPDATE',
      [id],
    );
    if (!row) throw ApiError.notFound('Không tìm thấy báo cáo.');
    if (row.status !== 'pending') throw ApiError.conflict('Báo cáo này đã được xử lý.');
    if (banUser) await changeUserStatus(conn, row.reportedId, 'banned');
    await conn.query('UPDATE reports SET status = ? WHERE id = CAST(? AS UNSIGNED)', [status, id]);
    return banUser ? row.reportedId : null;
  });
  if (bannedUserId) hub.disconnectUser(Number(bannedUserId));
  return { id, status, bannedUserId };
};

// ===== Sở thích (danh mục interests) =====
const duplicateName = (err) => {
  if (err && err.code === 'ER_DUP_ENTRY') throw ApiError.conflict('Sở thích này đã tồn tại.');
  throw err;
};

exports.interests = ({ q, page }) => list(`
  SELECT i.id, i.name, COUNT(ui.user_id) AS userCount
  FROM interests i LEFT JOIN user_interests ui ON ui.interest_id = i.id
  ${q ? 'WHERE LOCATE(?, i.name) > 0' : ''}
  GROUP BY i.id, i.name
  ORDER BY i.name, i.id
`, q ? [q] : [], page);

exports.createInterest = async (name) => {
  const result = await db.query('INSERT INTO interests (name) VALUES (?)', [name]).catch(duplicateName);
  return { id: result.insertId, name };
};

exports.updateInterest = async (id, name) => {
  const result = await db.query('UPDATE interests SET name = ? WHERE id = ?', [name, Number(id)]).catch(duplicateName);
  if (!result.affectedRows) throw ApiError.notFound('Không tìm thấy sở thích.');
  return { id: Number(id), name };
};

// user_interests có ON DELETE CASCADE nên người dùng đang chọn sở thích này sẽ tự được gỡ ra
exports.deleteInterest = async (id) => {
  const result = await db.query('DELETE FROM interests WHERE id = ?', [Number(id)]);
  if (!result.affectedRows) throw ApiError.notFound('Không tìm thấy sở thích.');
  return { id: Number(id) };
};
