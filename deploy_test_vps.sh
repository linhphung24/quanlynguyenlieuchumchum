#!/usr/bin/env bash
# ============================================================
# MÔI TRƯỜNG THỬ NGHIỆM (cho người thử app trên Google Play Closed testing)
# Domain: test.chumchumbakery.com  →  cùng VPS, app RIÊNG cổng 3006, CSDL RIÊNG ChumChumDB_Test
# Không đụng tới bản thật (/var/www/chumchum-web, cổng 3005, ChumChumDB).
#
# Chạy (deploy_to_vps.ps1 -Target test tự gọi):
#   /tmp/deploy_test_vps.sh                 # cập nhật code bản test
#   /tmp/deploy_test_vps.sh --create-db     # lần đầu: chép CSDL thật → ChumChumDB_Test + làm sạch + chép ảnh
#   /tmp/deploy_test_vps.sh --recreate-db   # chép lại CSDL test từ bản thật (XOÁ dữ liệu test hiện có)
#
# Env bản test: /var/www/chumchum-secrets/chumchum-test.env (tự tạo lần đầu từ env bản thật, KHÔNG bị deploy ghi đè)
# ============================================================
set -e

TEST_DOMAIN="${TEST_DOMAIN:-test.chumchumbakery.com}"
TEST_DB="${TEST_DB:-ChumChumDB_Test}"
APP_DIR=/var/www/chumchum-test
PROD_DIR=/var/www/chumchum-web
PORT=3006
PM2_NAME=chumchum-test-web
SECRETS_DIR=/var/www/chumchum-secrets
ENV_FILE=$SECRETS_DIR/chumchum-test.env
UPLOAD_DIR=/var/www/chumchum-test-uploads/chat
PROD_UPLOAD_DIR=/var/www/chumchum-uploads/chat
TARBALL=/tmp/chumchum_web_test.tar.gz
TOOLS_DIR=/opt/chumchum-tools

CREATE_DB=0
RECREATE_DB=0
for a in "$@"; do
  case "$a" in
    --create-db) CREATE_DB=1 ;;
    --recreate-db) CREATE_DB=1; RECREATE_DB=1 ;;
  esac
done

if [ ! -f "$TARBALL" ]; then
  echo "❌ Không thấy $TARBALL (chạy deploy_to_vps.ps1 -Target test từ máy Windows)"; exit 1
fi
if [ ! -f "$PROD_DIR/.env.production" ]; then
  echo "❌ Không thấy env bản thật $PROD_DIR/.env.production"; exit 1
fi

get_prod_env() { grep -E "^$1=" "$PROD_DIR/.env.production" | head -1 | cut -d= -f2-; }

echo "==> 1. Env bản test ($ENV_FILE)..."
mkdir -p "$SECRETS_DIR" "$UPLOAD_DIR"
if [ ! -f "$ENV_FILE" ]; then
  echo "Tạo mới từ env bản thật (chỉ lấy kết nối SQL + FCM; khoá đăng nhập SINH MỚI)"
  {
    echo "# Môi trường THỬ NGHIỆM — $TEST_DOMAIN (tạo $(date '+%F %T'))"
    echo "MSSQL_SERVER=$(get_prod_env MSSQL_SERVER)"
    echo "MSSQL_USER=$(get_prod_env MSSQL_USER)"
    echo "MSSQL_PASSWORD=$(get_prod_env MSSQL_PASSWORD)"
    echo "MSSQL_ENCRYPT=$(get_prod_env MSSQL_ENCRYPT)"
    P=$(get_prod_env MSSQL_PORT); [ -n "$P" ] && echo "MSSQL_PORT=$P"
    echo "MSSQL_DATABASE=$TEST_DB"
    echo "AUTH_JWT_SECRET=$(openssl rand -hex 32)"
    echo "CHAT_STATE_SECRET=$(openssl rand -hex 32)"
    echo "PUBLIC_BASE_URL=https://$TEST_DOMAIN"
    echo "CHAT_UPLOAD_DIR=$UPLOAD_DIR"
    F=$(get_prod_env FCM_SERVICE_ACCOUNT_FILE); [ -n "$F" ] && echo "FCM_SERVICE_ACCOUNT_FILE=$F"
    echo "# Tắt mọi thứ chạy nền / gửi ra ngoài"
    echo "CHAT_DISABLE_ZALO_PERSONAL=1"
    echo "ZALO_ALERT_SCHEDULER=0"
    echo "EINVOICE_WORKER=0"
    echo "# KHÔNG đặt SHOP_HOST / MEINVOICE_* ở bản test"
  } > "$ENV_FILE"
  chmod 600 "$ENV_FILE"
fi
# Tên công ty app hiện khi tài khoản thử nghiệm đăng nhập (app tự chọn server theo tài khoản)
if ! grep -qE '^APP_COMPANY_NAME=' "$ENV_FILE"; then
  { echo "APP_COMPANY_NAME=Công ty ABC (thử nghiệm)"; echo "APP_COMPANY_TEST=1"; } >> "$ENV_FILE"
fi
# Chặn nhầm: env test KHÔNG được trỏ vào CSDL thật
TEST_ENV_DB=$(grep -E '^MSSQL_DATABASE=' "$ENV_FILE" | cut -d= -f2-)
if [ "$TEST_ENV_DB" = "$(get_prod_env MSSQL_DATABASE)" ] || [ -z "$TEST_ENV_DB" ]; then
  echo "❌ $ENV_FILE đang trỏ vào CSDL thật ($TEST_ENV_DB) — sửa MSSQL_DATABASE rồi chạy lại"; exit 1
fi

echo "==> 2. Giải nén code vào $APP_DIR..."
mkdir -p "$APP_DIR"
rm -rf "${APP_DIR:?}"/* "$APP_DIR"/.env* "$APP_DIR"/.next 2>/dev/null || true
tar -xzf "$TARBALL" -C "$APP_DIR"
rm -f "$APP_DIR"/.env* "$APP_DIR/ecosystem.config.js"
cp "$ENV_FILE" "$APP_DIR/.env.production"
chmod 600 "$APP_DIR/.env.production"
chown -R root:root "$APP_DIR"

if [ "$CREATE_DB" = "1" ]; then
  echo "==> 2b. Tạo CSDL test $TEST_DB từ bản thật + làm sạch..."
  if [ ! -d "$TOOLS_DIR/node_modules/mssql" ]; then
    mkdir -p "$TOOLS_DIR" && (cd "$TOOLS_DIR" && npm init -y >/dev/null && npm i mssql@12 --no-audit --no-fund)
  fi
  EXTRA=""; [ "$RECREATE_DB" = "1" ] && EXTRA="--replace"
  # Login của app không có quyền BACKUP/RESTORE → dùng tài khoản quản trị SQL (không lưu lại)
  if [ -z "$MSSQL_ADMIN_PASSWORD" ]; then
    read -rp "Tài khoản quản trị SQL Server [sa]: " MSSQL_ADMIN_USER
    read -rsp "Mật khẩu ${MSSQL_ADMIN_USER:-sa}: " MSSQL_ADMIN_PASSWORD; echo
  fi
  export MSSQL_ADMIN_USER="${MSSQL_ADMIN_USER:-sa}" MSSQL_ADMIN_PASSWORD
  (cd "$PROD_DIR" && NODE_PATH="$TOOLS_DIR/node_modules" node --env-file=.env.production \
     "$APP_DIR/scripts/create_test_db.js" --target "$TEST_DB" --apply $EXTRA)
  unset MSSQL_ADMIN_PASSWORD
  if [ -d "$PROD_UPLOAD_DIR" ]; then
    echo "Chép ảnh / tệp (ảnh món, ảnh việc...) sang $UPLOAD_DIR"
    cp -an "$PROD_UPLOAD_DIR/." "$UPLOAD_DIR/" || true
  fi
fi

if [ ! -d "$TOOLS_DIR/node_modules/sharp" ]; then
  echo "==> Cài thư viện nén ảnh (sharp bản Linux) vào $TOOLS_DIR..."
  mkdir -p "$TOOLS_DIR"
  (cd "$TOOLS_DIR" && { [ -f package.json ] || npm init -y >/dev/null; } && npm i sharp@0.33.5 --no-audit --no-fund) \
    || echo "⚠ Không cài được sharp — ảnh tải lên sẽ lưu nguyên (không nén)"
fi

echo "==> 3. Khởi động $PM2_NAME (cổng $PORT, chỉ nghe nội bộ)..."
cd "$APP_DIR"
pm2 delete "$PM2_NAME" 2>/dev/null || true
PORT=$PORT HOSTNAME=127.0.0.1 NODE_ENV=production pm2 start server.js --name "$PM2_NAME" --max-memory-restart 400M
pm2 save --force
sleep 3
if curl -s "http://127.0.0.1:$PORT/" | grep -qi "Chum"; then
  echo "✅ Bản test chạy trên cổng $PORT"
else
  pm2 logs "$PM2_NAME" --lines 30 --nostream || true
fi

echo "==> 4. Nginx + SSL cho $TEST_DOMAIN (cần bản ghi DNS A: test → IP VPS)..."
PROXY="
    add_header X-Robots-Tag \"noindex, nofollow\" always;
    location / {
        proxy_pass http://127.0.0.1:$PORT;
        proxy_http_version 1.1;
        proxy_set_header Upgrade \$http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host \$host;
        proxy_cache_bypass \$http_upgrade;
        proxy_buffering off;
        proxy_set_header X-Real-IP \$remote_addr;
        proxy_set_header X-Forwarded-For \$proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto \$scheme;
    }"
if [ -f "/etc/letsencrypt/live/$TEST_DOMAIN/fullchain.pem" ]; then
  cat > /etc/nginx/sites-available/$TEST_DOMAIN << NGINX
server {
    listen 80;
    server_name $TEST_DOMAIN;
    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl http2;
    server_name $TEST_DOMAIN;
    client_max_body_size 30m;

    ssl_certificate /etc/letsencrypt/live/$TEST_DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$TEST_DOMAIN/privkey.pem;
$PROXY
}
NGINX
  ln -sf /etc/nginx/sites-available/$TEST_DOMAIN /etc/nginx/sites-enabled/
  nginx -t && systemctl reload nginx
else
  cat > /etc/nginx/sites-available/$TEST_DOMAIN << NGINX
server {
    listen 80;
    server_name $TEST_DOMAIN;
    client_max_body_size 30m;
$PROXY
}
NGINX
  ln -sf /etc/nginx/sites-available/$TEST_DOMAIN /etc/nginx/sites-enabled/
  nginx -t && systemctl reload nginx
  if command -v certbot &> /dev/null; then
    certbot --nginx -d "$TEST_DOMAIN" --non-interactive --agree-tos --redirect -m admin@chumchumbakery.com \
      || echo "⚠️ Chưa cấp được SSL cho $TEST_DOMAIN — kiểm tra DNS rồi chạy lại script"
  fi
fi

echo "=========================================================="
echo "🧪 BẢN THỬ NGHIỆM: https://$TEST_DOMAIN   (CSDL: $TEST_ENV_DB)"
echo "   Bản thật không bị ảnh hưởng: https://kho.chumchumbakery.com"
echo "=========================================================="
