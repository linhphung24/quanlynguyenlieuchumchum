#!/usr/bin/env bash
# ============================================================
# SCRIPT TRIỂN KHAI CHUM CHUM BAKERY KHO LÊN VPS UBUNTU
# Domain: kho.chumchumbakery.com
# Port ứng dụng: 3005 (tránh xung đột với các app port 3000)
# ============================================================
set -e

echo "==> 1. Kiểm tra môi trường Node.js & PM2..."
if ! command -v node &> /dev/null; then
    echo "Đang cài đặt Node.js 20 LTS..."
    curl -fsSL https://deb.nodesource.com/setup_20.x | bash -
    apt-get install -y nodejs
fi

if ! command -v pm2 &> /dev/null; then
    echo "Đang cài đặt PM2..."
    npm install -g pm2
fi

echo "==> 2. Giải nén code Quản lý kho mới vào /var/www/chumchum-web..."
mkdir -p /var/www/chumchum-web
rm -rf /var/www/chumchum-web/*
tar -xzf /tmp/chumchum_web_deploy.tar.gz -C /var/www/chumchum-web
chown -R root:root /var/www/chumchum-web

echo "==> 2b. Thư viện nén ảnh (sharp bản Linux, /opt/chumchum-tools)..."
# Bản build làm trên Windows → sharp trong gói là bản win32. Không cài được thì server vẫn chạy, chỉ không nén ảnh.
if [ ! -d /opt/chumchum-tools/node_modules/sharp ]; then
    mkdir -p /opt/chumchum-tools
    (cd /opt/chumchum-tools && { [ -f package.json ] || npm init -y >/dev/null; } && npm i sharp@0.33.5 --no-audit --no-fund) \
        || echo "⚠ Không cài được sharp — ảnh tải lên sẽ lưu nguyên (không nén)"
fi

echo "==> 3. Khởi động Quản lý kho trên PM2 (Port 3005)..."
cd /var/www/chumchum-web
pm2 delete chumchum-warehouse-web 2>/dev/null || true
# Dừng bất kỳ tiến trình nào đang chiếm port 3005 nếu có
fuser -k 3005/tcp 2>/dev/null || true

if [ -f ecosystem.config.js ]; then
    pm2 start ecosystem.config.js
else
    PORT=3005 HOSTNAME=0.0.0.0 pm2 start server.js --name "chumchum-warehouse-web"
fi
pm2 save --force
pm2 startup systemd -u root --hp /root 2>/dev/null || true

echo "Đợi ứng dụng khởi động trên cổng 3005..."
sleep 3

# Kiểm tra ứng dụng nội bộ
if curl -s http://127.0.0.1:3005/ | grep -qi "Quản lý\|Chum"; then
    echo "✅ Ứng dụng Quản lý kho đã chạy thành công trên cổng 3005!"
else
    echo "⚠️ Đang kiểm tra log PM2..."
    pm2 logs chumchum-warehouse-web --lines 20 --nostream
fi

echo "==> 4. Cập nhật Nginx cho domain kho.chumchumbakery.com..."
# Vô hiệu hóa mọi file config cũ đang trỏ domain kho.chumchumbakery.com
for f in /etc/nginx/sites-enabled/*; do
    if [ -f "$f" ] && grep -q "kho.chumchumbakery.com" "$f" 2>/dev/null; then
        echo "Tạm gỡ cấu hình cũ tại: $f"
        rm -f "$f"
    fi
done

# Kiểm tra chứng chỉ SSL Let's Encrypt đã cấp cho domain
SSL_CERT="/etc/letsencrypt/live/kho.chumchumbakery.com/fullchain.pem"
SSL_KEY="/etc/letsencrypt/live/kho.chumchumbakery.com/privkey.pem"

if [ -f "$SSL_CERT" ] && [ -f "$SSL_KEY" ]; then
    echo "Tìm thấy chứng chỉ SSL hợp lệ tại /etc/letsencrypt/live/kho.chumchumbakery.com"
    cat << 'EOF' > /etc/nginx/sites-available/kho.chumchumbakery.com
server {
    listen 80;
    server_name kho.chumchumbakery.com;
    client_max_body_size 30m;
    return 301 https://$host$request_uri;
}

server {
    listen 443 ssl http2;
    server_name kho.chumchumbakery.com;
    client_max_body_size 30m;

    ssl_certificate /etc/letsencrypt/live/kho.chumchumbakery.com/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/kho.chumchumbakery.com/privkey.pem;

    location / {
        proxy_pass http://127.0.0.1:3005;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto https;
    }
}
EOF
else
    echo "Chưa có chứng chỉ SSL có sẵn, cấu hình HTTP và chạy Certbot..."
    cat << 'EOF' > /etc/nginx/sites-available/kho.chumchumbakery.com
server {
    listen 80;
    server_name kho.chumchumbakery.com;
    client_max_body_size 30m;

    location / {
        proxy_pass http://127.0.0.1:3005;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }
}
EOF
    ln -sf /etc/nginx/sites-available/kho.chumchumbakery.com /etc/nginx/sites-enabled/
    nginx -t && systemctl reload nginx
    if command -v certbot &> /dev/null; then
        certbot --nginx -d kho.chumchumbakery.com --non-interactive --agree-tos --redirect -m admin@chumchumbakery.com || true
    fi
fi

ln -sf /etc/nginx/sites-available/kho.chumchumbakery.com /etc/nginx/sites-enabled/
nginx -t && systemctl reload nginx

echo "==> 4b. Nginx cho cửa hàng online shop.chumchumbakery.com (cùng app cổng 3005, middleware định tuyến theo tên miền)..."
# Cần bản ghi DNS A: shop → IP VPS TRƯỚC khi Certbot cấp chứng chỉ. Chưa có DNS → chỉ cấu hình HTTP, Certbot báo lỗi và bỏ qua.
SHOP_DOMAIN="shop.chumchumbakery.com"
SHOP_PROXY='
    location / {
        proxy_pass http://127.0.0.1:3005;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
        proxy_set_header X-Forwarded-Proto $scheme;
    }'
if [ -f "/etc/letsencrypt/live/$SHOP_DOMAIN/fullchain.pem" ]; then
    cat > /etc/nginx/sites-available/$SHOP_DOMAIN << NGINX_SHOP
server {
    listen 80;
    server_name $SHOP_DOMAIN;
    return 301 https://\$host\$request_uri;
}

server {
    listen 443 ssl http2;
    server_name $SHOP_DOMAIN;
    client_max_body_size 2m;

    ssl_certificate /etc/letsencrypt/live/$SHOP_DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$SHOP_DOMAIN/privkey.pem;
$SHOP_PROXY
}
NGINX_SHOP
    ln -sf /etc/nginx/sites-available/$SHOP_DOMAIN /etc/nginx/sites-enabled/
    nginx -t && systemctl reload nginx
else
    cat > /etc/nginx/sites-available/$SHOP_DOMAIN << NGINX_SHOP
server {
    listen 80;
    server_name $SHOP_DOMAIN;
    client_max_body_size 2m;
$SHOP_PROXY
}
NGINX_SHOP
    ln -sf /etc/nginx/sites-available/$SHOP_DOMAIN /etc/nginx/sites-enabled/
    nginx -t && systemctl reload nginx
    if command -v certbot &> /dev/null; then
        certbot --nginx -d $SHOP_DOMAIN --non-interactive --agree-tos --redirect -m admin@chumchumbakery.com \
          || echo "⚠️ Chưa cấp được SSL cho $SHOP_DOMAIN — kiểm tra DNS rồi chạy lại script"
    fi
fi

echo "==> 4c. Nginx cho trang giới thiệu công ty chumchumbakery.com + www (cùng app cổng 3005)..."
# Cần bản ghi DNS A: @ và www → IP VPS. Nếu tên miền gốc đang trỏ hosting khác thì Certbot báo lỗi và bỏ qua (không ảnh hưởng kho/shop).
SITE_DOMAIN="chumchumbakery.com"
if [ -f "/etc/letsencrypt/live/$SITE_DOMAIN/fullchain.pem" ]; then
    cat > /etc/nginx/sites-available/$SITE_DOMAIN << NGINX_SITE
server {
    listen 80;
    server_name $SITE_DOMAIN www.$SITE_DOMAIN;
    return 301 https://$SITE_DOMAIN\$request_uri;
}

server {
    listen 443 ssl http2;
    server_name $SITE_DOMAIN www.$SITE_DOMAIN;
    client_max_body_size 1m;

    ssl_certificate /etc/letsencrypt/live/$SITE_DOMAIN/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/$SITE_DOMAIN/privkey.pem;
$SHOP_PROXY
}
NGINX_SITE
    ln -sf /etc/nginx/sites-available/$SITE_DOMAIN /etc/nginx/sites-enabled/
    nginx -t && systemctl reload nginx
else
    cat > /etc/nginx/sites-available/$SITE_DOMAIN << NGINX_SITE
server {
    listen 80;
    server_name $SITE_DOMAIN www.$SITE_DOMAIN;
    client_max_body_size 1m;
$SHOP_PROXY
}
NGINX_SITE
    ln -sf /etc/nginx/sites-available/$SITE_DOMAIN /etc/nginx/sites-enabled/
    nginx -t && systemctl reload nginx
    if command -v certbot &> /dev/null; then
        certbot --nginx -d $SITE_DOMAIN -d www.$SITE_DOMAIN --non-interactive --agree-tos --redirect -m admin@chumchumbakery.com \
          || echo "⚠️ Chưa cấp được SSL cho $SITE_DOMAIN — kiểm tra DNS (@ và www) rồi chạy lại script"
    fi
fi

echo "==> 5. Kiểm tra kết quả truy cập qua Nginx..."
sleep 2
TEST_TITLE=$(curl -k -s https://kho.chumchumbakery.com/ | grep -o "<title>.*</title>" || true)
echo "Trang web hiện tại hiển thị: $TEST_TITLE"

echo "==> 6. Cấu hình Crontab 5 phút/lần kiểm tra lịch gửi cảnh báo Zalo tồn kho..."
CRON_CMD="*/5 * * * * /usr/bin/node /var/www/chumchum-web/scripts/cron_zalo_low_stock.js >> /var/log/chumchum_zalo_cron.log 2>&1"
(crontab -l 2>/dev/null | grep -v "cron_zalo_low_stock.js" || true; echo "$CRON_CMD") | crontab -
echo "Danh sách crontab hiện tại:"
crontab -l

echo "=========================================================="
echo "🎉 HOÀN TẤT TRIỂN KHAI BẢN MỚI!"
echo "Kiểm tra ngay tại: https://kho.chumchumbakery.com"
echo "=========================================================="
