#!/usr/bin/env bash
# =====================================================================
#  DEPLOY CODE MỚI - chạy trên VPS mỗi khi có code mới trên GitHub
#    cd ~/NT118.R15_Nhom9 && bash deploy/deploy.sh            # branch hiện tại
#    bash deploy/deploy.sh main                                # đổi sang branch khác
#
#  Script làm: kéo code mới -> cài thư viện -> reload PM2 (không downtime)
#  -> kiểm tra /api/health, nếu lỗi thì tự quay về bản trước.
#  Trước khi chạy migration: sao lưu database vào ~/db-backups (giữ 5 bản gần nhất).
#  LƯU Ý: quay về bản trước chỉ quay CODE, không quay database. Vì vậy migration chỉ nên
#  THÊM (bảng / cột mới), không đổi tên / xoá cột mà code cũ còn dùng. Cần quay DB thì dùng bản sao lưu.
#  Không đụng vào thư mục uploads/.
# =====================================================================
set -euo pipefail

PM2_NAME=dating-api
log()  { echo -e "\n\033[1;32m==> $*\033[0m"; }
die()  { echo -e "\033[1;31m[x] $*\033[0m"; exit 1; }

[[ $EUID -ne 0 ]] || die "Không chạy bằng sudo/root, chạy bằng user thường: bash deploy/deploy.sh"

REPO_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
BACKEND_DIR="$REPO_DIR/backend"
cd "$REPO_DIR"

BRANCH="${1:-$(git rev-parse --abbrev-ref HEAD)}"
[[ -f "$BACKEND_DIR/.env" ]] || die "Chưa có backend/.env -> chạy 'sudo bash deploy/setup-server.sh' trước"

if [[ -n "$(git status --porcelain --untracked-files=no)" ]]; then
  die "Có file bị sửa trực tiếp trên VPS (git status). Hãy sửa trên máy, push lên GitHub rồi deploy lại."
fi

PREV_COMMIT=$(git rev-parse HEAD)

log "Kéo code mới từ branch '$BRANCH'"
git fetch origin "$BRANCH"
git checkout -q "$BRANCH" 2>/dev/null || git checkout -q -b "$BRANCH" "origin/$BRANCH"
git reset -q --hard "origin/$BRANCH"
NEW_COMMIT=$(git rev-parse HEAD)

if [[ "$PREV_COMMIT" == "$NEW_COMMIT" ]]; then
  echo "Không có commit mới ($(git log -1 --format='%h %s'))"
else
  echo "Các commit mới:"
  git log --format='   %h %an: %s' "$PREV_COMMIT..$NEW_COMMIT"
fi

log "Cài thư viện"
cd "$BACKEND_DIR"
npm install --omit=dev --no-audit --no-fund

# Đọc 1 biến trong backend/.env (bỏ dấu nháy bao quanh nếu có)
env_get() { { grep -E "^$1=" "$BACKEND_DIR/.env" || true; } | tail -1 | cut -d= -f2- | sed -E 's/^["'"'"']//; s/["'"'"']$//'; }

BACKUP_FILE=""
log "Sao lưu database trước khi migrate"
if command -v mysqldump >/dev/null 2>&1; then
  BACKUP_DIR="$HOME/db-backups"
  mkdir -p "$BACKUP_DIR"
  chmod 700 "$BACKUP_DIR"
  DB_NAME_="$(env_get DB_NAME)"; DB_HOST_="$(env_get DB_HOST)"; DB_PORT_="$(env_get DB_PORT)"; DB_USER_="$(env_get DB_USER)"
  BACKUP_FILE="$BACKUP_DIR/${DB_NAME_}-$(date +%Y%m%d-%H%M%S)-${PREV_COMMIT:0:7}.sql.gz"
  # Mật khẩu truyền qua biến môi trường MYSQL_PWD để không hiện trong danh sách tiến trình.
  # pipefail (đầu file) làm cả dòng thất bại nếu mysqldump lỗi.
  if MYSQL_PWD="$(env_get DB_PASSWORD)" mysqldump --no-tablespaces --single-transaction \
       -h "${DB_HOST_:-127.0.0.1}" -P "${DB_PORT_:-3306}" -u "$DB_USER_" "$DB_NAME_" \
       | gzip > "$BACKUP_FILE"; then
    chmod 600 "$BACKUP_FILE"
    echo "Đã lưu: $BACKUP_FILE"
    ls -1t "$BACKUP_DIR"/*.sql.gz 2>/dev/null | tail -n +6 | xargs -r rm -f   # chỉ giữ 5 bản mới nhất
  else
    rm -f "$BACKUP_FILE"; BACKUP_FILE=""
    echo -e "\033[1;33m[!] Không sao lưu được database (xem lỗi ở trên). Vẫn tiếp tục deploy.\033[0m"
  fi
else
  echo -e "\033[1;33m[!] Chưa có mysqldump (sudo apt install mysql-client) -> bỏ qua sao lưu.\033[0m"
fi

log "Cập nhật database (migration, không xoá dữ liệu)"
npm run db:migrate

log "Reload app"
pm2 startOrReload ecosystem.config.js --env production
pm2 save >/dev/null

log "Kiểm tra /api/health"
for i in {1..10}; do
  if curl -fsS http://127.0.0.1:3000/api/health >/dev/null 2>&1; then
    log "Deploy thành công: $(git log -1 --format='%h %s')"
    exit 0
  fi
  sleep 2
done

echo -e "\033[1;31m[x] App không phản hồi sau khi deploy -> quay về $PREV_COMMIT\033[0m"
pm2 logs "$PM2_NAME" --lines 30 --nostream || true
cd "$REPO_DIR"
git reset -q --hard "$PREV_COMMIT"
cd "$BACKEND_DIR"
npm install --omit=dev --no-audit --no-fund
pm2 startOrReload ecosystem.config.js --env production
if [[ -n "$BACKUP_FILE" ]]; then
  echo -e "\033[1;33m[!] Code đã quay về bản cũ nhưng database vẫn ở bản mới (migration không tự hoàn tác)."
  echo -e "    Nếu bản cũ lỗi vì database, khôi phục bằng:"
  echo -e "    gunzip -c $BACKUP_FILE | mysql -u <DB_USER> -p <DB_NAME>\033[0m"
fi
die "Đã rollback. Sửa lỗi ở trên rồi push lại."
