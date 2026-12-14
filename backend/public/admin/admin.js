'use strict';

const byId = (id) => document.getElementById(id);
const loginForm = byId('login-form');
const statusFilter = byId('status-filter');
const dialog = byId('details');
const labels = {
  overview: 'Tổng quan', reports: 'Báo cáo', users: 'Người dùng', interests: 'Sở thích',
  all: 'Tất cả', pending: 'Chờ xử lý', reviewed: 'Đã xử lý', dismissed: 'Đã bỏ qua',
  active: 'Hoạt động', banned: 'Đã khóa', deleted: 'Đã xóa',
};
const reasons = {
  fake_profile: 'Hồ sơ giả', sexual_content: 'Nội dung tình dục', harassment: 'Quấy rối',
  scam_spam: 'Lừa đảo hoặc spam', underage: 'Chưa đủ tuổi', other: 'Lý do khác',
};
const dateFormat = new Intl.DateTimeFormat('vi-VN', { dateStyle: 'short', timeStyle: 'short' });
const numberFormat = new Intl.NumberFormat('vi-VN');
let tokens;
let otpEmail;
let view = 'overview';
let page = 1;
let filters = { status: 'all', q: '' };
let requestVersion = 0;
let detailVersion = 0;

function setNotice(target, message = '', error = false) {
  const node = byId(target);
  node.textContent = message;
  node.classList.toggle('error', error);
}

async function api(path, { method = 'GET', body, accessToken } = {}) {
  const headers = { Accept: 'application/json' };
  if (body) headers['Content-Type'] = 'application/json';
  if (accessToken) headers.Authorization = 'Bearer ' + accessToken;
  let response;
  try {
    response = await fetch('/api/' + path, {
      method, headers, body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new Error('Không kết nối được với máy chủ. Vui lòng thử lại.');
  }
  const envelope = await response.json().catch(() => null);
  if (!response.ok || !envelope?.success) {
    const error = new Error(envelope?.message || 'Máy chủ trả về dữ liệu không hợp lệ.');
    error.status = response.status;
    throw error;
  }
  return envelope.data;
}

async function endSession(message = '') {
  const previous = tokens;
  tokens = null;
  requestVersion += 1;
  detailVersion += 1;
  if (dialog.open) dialog.close();
  byId('table-body').replaceChildren();
  byId('dialog-content').replaceChildren();
  byId('workspace').hidden = true;
  byId('login').hidden = false;
  byId('admin-email').textContent = '';
  loginForm.reset();
  setOtpMode();
  setNotice('login-notice', message, Boolean(message));
  byId('email').focus();
  if (previous?.refreshToken) {
    try {
      await api('auth/logout', { method: 'POST', body: { refreshToken: previous.refreshToken } });
    } catch {
      if (!tokens && !message) setNotice('login-notice', 'Đã thoát trang. Máy chủ chưa xác nhận thu hồi phiên.', true);
    }
  }
}

async function adminApi(path, options) {
  const currentTokens = tokens;
  try {
    return await api('admin/' + path, { ...options, accessToken: currentTokens?.accessToken });
  } catch (error) {
    if (currentTokens && currentTokens === tokens && [401, 403].includes(error.status)) {
      await endSession('Phiên quản trị đã hết hạn hoặc quyền truy cập đã thay đổi.');
    }
    throw error;
  }
}

function setOtpMode(email) {
  otpEmail = email;
  byId('otp-fields').hidden = !email;
  byId('email').readOnly = Boolean(email);
  byId('password').disabled = Boolean(email);
  byId('password').hidden = Boolean(email);
  loginForm.querySelector('label[for="password"]').hidden = Boolean(email);
  byId('otp').disabled = !email;
  byId('otp').required = Boolean(email);
  byId('otp').value = '';
  byId('login-submit').textContent = email ? 'Xác nhận mã' : 'Đăng nhập';
}

loginForm.addEventListener('submit', async (event) => {
  event.preventDefault();
  const email = otpEmail || byId('email').value.trim().toLowerCase();
  const submit = byId('login-submit');
  submit.disabled = true;
  byId('otp-reset').disabled = true;
  byId('otp-resend').disabled = true;
  setNotice('login-notice');
  let issued;
  try {
    const result = otpEmail
      ? await api('auth/login/verify-otp', { method: 'POST', body: { email, otp: byId('otp').value } })
      : await api('auth/login', { method: 'POST', body: { email, password: byId('password').value } });

    if (result.otpRequired) {
      byId('password').value = '';
      setOtpMode(email);
      setNotice('login-notice', 'Nhập mã xác thực vừa được gửi tới email của bạn.');
      byId('otp').focus();
      return;
    }

    issued = result.tokens;
    await api('admin/me', { accessToken: issued?.accessToken });
    tokens = issued;
    loginForm.reset();
    setOtpMode();
    byId('login').hidden = true;
    byId('workspace').hidden = false;
    byId('admin-email').textContent = email;
    showView('overview');
  } catch (error) {
    if (issued?.refreshToken) {
      await api('auth/logout', { method: 'POST', body: { refreshToken: issued.refreshToken } }).catch(() => {});
      setOtpMode();
    }
    setNotice('login-notice', error.status === 403 && issued ? 'Tài khoản này không có quyền quản trị.' : error.message, true);
  } finally {
    submit.disabled = false;
    byId('otp-reset').disabled = false;
    byId('otp-resend').disabled = false;
  }
});

byId('otp-reset').addEventListener('click', () => {
  setOtpMode();
  setNotice('login-notice');
  byId('email').focus();
});

byId('otp-resend').addEventListener('click', async (event) => {
  const button = event.currentTarget;
  button.disabled = true;
  const email = otpEmail;
  try {
    await api('auth/login/resend-otp', { method: 'POST', body: { email } });
    if (otpEmail === email) setNotice('login-notice', 'Đã gửi lại mã xác thực.');
  } catch (error) {
    if (otpEmail === email) setNotice('login-notice', error.message, true);
  } finally {
    button.disabled = false;
  }
});

function showView(nextView) {
  view = nextView;
  page = 1;
  byId('view-title').textContent = labels[view];
  byId('overview').hidden = view !== 'overview';
  byId('listing').hidden = view === 'overview';
  const interests = view === 'interests';
  byId('search-field').hidden = view !== 'users' && !interests;
  byId('search-label').textContent = interests ? 'Tìm sở thích' : 'Tìm người dùng';
  byId('user-search').placeholder = interests ? 'Tên sở thích' : 'Tên hoặc email';
  byId('user-search').value = '';
  byId('status-field').hidden = interests;
  byId('add-interest').hidden = !interests;
  byId('search-submit').textContent = view === 'reports' ? 'Lọc báo cáo' : 'Tìm kiếm';
  statusFilter.replaceChildren();
  const statuses = view === 'reports' ? ['pending', 'reviewed', 'dismissed', 'all'] : ['all', 'active', 'banned', 'deleted'];
  for (const status of statuses) statusFilter.add(new Option(labels[status], status));
  filters = { status: statuses[0], q: '' };
  for (const button of document.querySelectorAll('[data-view]')) {
    if (button.dataset.view === view) button.setAttribute('aria-current', 'page');
    else button.removeAttribute('aria-current');
  }
  byId('view-title').focus();
  loadView();
}

function element(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  return node;
}

function action(text, onClick, className = 'secondary') {
  const button = element('button', text);
  button.type = 'button';
  button.className = className;
  button.addEventListener('click', onClick);
  return button;
}

function badge(status) {
  const node = element('span', labels[status] || status);
  node.className = 'tag ' + status;
  return node;
}

function displayName(name, id) {
  return name || 'Tài khoản #' + id;
}

function showInterestTable(items) {
  const header = element('tr');
  for (const label of ['Sở thích', 'Số người đang chọn', 'Thao tác']) {
    const cell = element('th', label);
    cell.scope = 'col';
    header.append(cell);
  }
  byId('table-head').replaceChildren(header);
  const rows = document.createDocumentFragment();
  for (const item of items) {
    const row = element('tr');
    row.append(element('td', item.name), element('td', numberFormat.format(item.userCount)));
    const controls = element('td');
    controls.append(
      action('Sửa', () => interestForm(item)), ' ',
      action('Xóa', () => confirmDeleteInterest(item), 'danger'),
    );
    row.append(controls);
    rows.append(row);
  }
  byId('table-body').replaceChildren(rows);
}

function showTable(items) {
  if (view === 'interests') return showInterestTable(items);
  const reports = view === 'reports';
  const columns = reports
    ? ['Báo cáo', 'Người bị báo cáo', 'Lý do', 'Ngày gửi', 'Trạng thái', 'Thao tác']
    : ['Người dùng', 'Email', 'Ngày tạo', 'Trạng thái', 'Thao tác'];
  const header = element('tr');
  for (const label of columns) {
    const cell = element('th', label);
    cell.scope = 'col';
    header.append(cell);
  }
  byId('table-head').replaceChildren(header);
  const rows = document.createDocumentFragment();
  for (const item of items) {
    const row = element('tr');
    const cells = reports
      ? ['#' + item.id, displayName(item.reportedName, item.reportedId), reasons[item.reason] || item.reason]
      : [displayName(item.displayName, item.id), item.email || '—'];
    cells.push(dateFormat.format(new Date(item.createdAt)));
    for (const value of cells) row.append(element('td', value));
    const status = element('td');
    status.append(badge(item.status));
    const controls = element('td');
    if (reports) controls.append(action('Xem chi tiết', () => openReport(item.id)));
    else if (item.status !== 'deleted') {
      controls.append(
        action(item.status === 'active' ? 'Khóa' : 'Mở khóa', () => confirmUser(item)), ' ',
        action('Xóa', () => confirmDeleteUser(item), 'danger'),
      );
    } else controls.textContent = '—';
    row.append(status, controls);
    rows.append(row);
  }
  byId('table-body').replaceChildren(rows);
}

async function loadView() {
  const version = ++requestVersion;
  setNotice('workspace-notice', 'Đang tải dữ liệu…');
  byId('previous').disabled = true;
  byId('next').disabled = true;
  byId('table-body').replaceChildren();
  byId('empty').hidden = true;
  byId('page-label').textContent = 'Trang ' + page;
  try {
    if (view === 'overview') {
      for (const id of ['count-users', 'count-banned', 'count-reports']) byId(id).textContent = '–';
      const stats = await adminApi('stats');
      if (version !== requestVersion) return;
      byId('count-users').textContent = numberFormat.format(stats.users);
      byId('count-banned').textContent = numberFormat.format(stats.banned);
      byId('count-reports').textContent = numberFormat.format(stats.pendingReports);
    } else {
      showTable([]);
      const params = new URLSearchParams({ page });
      if (view !== 'interests') params.set('status', filters.status);
      if (view !== 'reports') params.set('q', filters.q);
      const data = await adminApi(view + '?' + params);
      if (version !== requestVersion) return;
      if (data.items.length === 0 && page > 1) {
        page -= 1;
        return loadView();
      }
      showTable(data.items);
      byId('empty').textContent = {
        reports: 'Không có báo cáo phù hợp.', users: 'Không tìm thấy người dùng phù hợp.', interests: 'Không tìm thấy sở thích phù hợp.',
      }[view];
      byId('empty').hidden = data.items.length > 0;
      byId('previous').disabled = page <= 1;
      byId('next').disabled = !data.hasNext;
    }
    setNotice('workspace-notice');
  } catch (error) {
    if (version === requestVersion) setNotice('workspace-notice', error.message, true);
  }
}

function openDialog(title) {
  const version = ++detailVersion;
  byId('dialog-title').textContent = title;
  byId('dialog-content').replaceChildren();
  byId('dialog-actions').replaceChildren();
  setNotice('dialog-notice');
  if (!dialog.open) dialog.showModal();
  return version;
}

async function modify(path, body, message, method = 'PATCH') {
  const version = detailVersion;
  const buttons = [...dialog.querySelectorAll('button')];
  dialog.dataset.busy = 'true';
  for (const button of buttons) button.disabled = true;
  setNotice('dialog-notice', 'Đang lưu…');
  try {
    await adminApi(path, { method, body });
    if (version !== detailVersion) return;
    dialog.close();
    await loadView();
    if (tokens && !byId('workspace-notice').textContent) setNotice('workspace-notice', message);
  } catch (error) {
    if (version === detailVersion && dialog.open) {
      setNotice('dialog-notice', error.status === 409 && method === 'PATCH' ? error.message + ' Hãy mở lại mục này để xem trạng thái mới.' : error.message, true);
    }
  } finally {
    delete dialog.dataset.busy;
    for (const button of buttons) button.disabled = false;
  }
}

dialog.addEventListener('cancel', (event) => {
  if (dialog.dataset.busy) event.preventDefault();
});

function confirmBan(path, body, message, name) {
  openDialog('Xác nhận khóa tài khoản');
  byId('dialog-content').textContent = 'Các phiên đăng nhập của ' + name + ' sẽ bị thu hồi.';
  byId('dialog-actions').append(action('Khóa tài khoản', () => modify(path, body, message), 'danger'));
}

async function openReport(id) {
  const version = openDialog('Báo cáo #' + id);
  setNotice('dialog-notice', 'Đang tải chi tiết…');
  try {
    const item = await adminApi('reports/' + id);
    if (version !== detailVersion || !dialog.open) return;
    setNotice('dialog-notice');
    const facts = element('dl');
    const entries = [
      ['Người gửi', displayName(item.reporterName, item.reporterId)],
      ['Người bị báo cáo', displayName(item.reportedName, item.reportedId)],
      ['Lý do', reasons[item.reason] || item.reason],
      ['Ngày gửi', dateFormat.format(new Date(item.createdAt))],
      ['Trạng thái', labels[item.status]],
      ['Trạng thái tài khoản', labels[item.reportedStatus]],
      ['Nội dung', item.details || 'Không có nội dung bổ sung.'],
    ];
    for (const [name, value] of entries) facts.append(element('dt', name), element('dd', value));
    byId('dialog-content').append(facts);
    if (item.status !== 'pending') return;
    const path = 'reports/' + id + '/status';
    byId('dialog-actions').append(
      action('Đánh dấu đã xử lý', () => modify(path, { status: 'reviewed' }, 'Đã xử lý báo cáo.'), 'primary'),
      action('Bỏ qua', () => modify(path, { status: 'dismissed' }, 'Đã bỏ qua báo cáo.')),
    );
    if (item.reportedRole === 'user' && item.reportedStatus === 'active') {
      byId('dialog-actions').append(action('Khóa và xử lý', () => {
        confirmBan(path, { status: 'reviewed', banUser: true }, 'Đã khóa tài khoản và xử lý báo cáo.',
          displayName(item.reportedName, item.reportedId));
      }, 'danger'));
    }
  } catch (error) {
    if (version === detailVersion && dialog.open) setNotice('dialog-notice', error.message, true);
  }
}

function confirmUser(item) {
  const path = 'users/' + item.id + '/status';
  const name = displayName(item.displayName, item.id);
  if (item.status === 'active') {
    confirmBan(path, { status: 'banned' }, 'Đã khóa tài khoản.', name);
  } else {
    openDialog('Mở khóa tài khoản');
    byId('dialog-content').textContent = name + ' sẽ có thể đăng nhập lại.';
    byId('dialog-actions').append(action('Mở khóa', () => modify(path, { status: 'active' }, 'Đã mở khóa tài khoản.'), 'primary'));
  }
}

function confirmDeleteUser(item) {
  const name = displayName(item.displayName, item.id);
  openDialog('Xóa tài khoản');
  byId('dialog-content').textContent = name + ' sẽ bị xóa: không thể đăng nhập lại và mọi phiên đăng nhập bị thu hồi. '
    + 'Không thể hoàn tác thao tác này trên trang quản trị.';
  byId('dialog-actions').append(action('Xóa tài khoản',
    () => modify('users/' + item.id + '/status', { status: 'deleted' }, 'Đã xóa tài khoản.'), 'danger'));
}

function interestForm(item) {
  openDialog(item ? 'Sửa sở thích' : 'Thêm sở thích');
  const label = element('label', 'Tên sở thích');
  const input = element('input');
  input.id = 'interest-name';
  input.maxLength = 50;
  input.required = true;
  input.value = item?.name || '';
  label.htmlFor = input.id;
  label.style.display = 'block';
  byId('dialog-content').append(label, input);
  const save = () => {
    const name = input.value.trim();
    if (!name) return setNotice('dialog-notice', 'Tên sở thích không được để trống.', true);
    return item
      ? modify('interests/' + item.id, { name }, 'Đã cập nhật sở thích.', 'PUT')
      : modify('interests', { name }, 'Đã thêm sở thích.', 'POST');
  };
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      save();
    }
  });
  byId('dialog-actions').append(action(item ? 'Lưu' : 'Thêm', save, 'primary'));
  input.focus();
}

function confirmDeleteInterest(item) {
  openDialog('Xóa sở thích');
  byId('dialog-content').textContent = 'Xóa "' + item.name + '"? Sở thích này cũng sẽ bị gỡ khỏi hồ sơ của '
    + numberFormat.format(item.userCount) + ' người dùng đang chọn.';
  byId('dialog-actions').append(action('Xóa sở thích',
    () => modify('interests/' + item.id, undefined, 'Đã xóa sở thích.', 'DELETE'), 'danger'));
}

byId('add-interest').addEventListener('click', () => interestForm());

for (const button of document.querySelectorAll('[data-view]')) {
  button.addEventListener('click', () => showView(button.dataset.view));
}
byId('open-pending').addEventListener('click', () => showView('reports'));
byId('logout').addEventListener('click', () => endSession());
byId('filters').addEventListener('submit', (event) => {
  event.preventDefault();
  filters = { status: statusFilter.value, q: byId('user-search').value.trim() };
  page = 1;
  loadView();
});
byId('previous').addEventListener('click', () => {
  page -= 1;
  loadView();
});
byId('next').addEventListener('click', () => {
  page += 1;
  loadView();
});
