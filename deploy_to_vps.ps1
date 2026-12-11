# ============================================================
# SCRIPT 1-CLICK DEPLOY TỪ WINDOWS LÊN VPS 103.163.214.101
# ============================================================
param (
    [string]$VpsIp = "103.163.214.101",
    [string]$VpsUser = "root",
    [switch]$SkipBuild,
    # all (mặc định) = build 1 lần, deploy bản test trước rồi bản thật
    # prod = chỉ bản thật (kho.chumchumbakery.com) | test = chỉ bản thử nghiệm (test.chumchumbakery.com, CSDL riêng)
    [ValidateSet("all", "prod", "test")]
    [string]$Target = "all",
    # Chỉ cho -Target test: lần đầu dùng -CreateDb (chép CSDL thật → CSDL test + làm sạch); -RecreateDb chép lại từ đầu
    [switch]$CreateDb,
    [switch]$RecreateDb,
    # Bỏ qua build bản web của app điện thoại (/app). Không có thư mục mobile_tasks\build\web thì /app sẽ không có.
    [switch]$SkipAppWeb
)

Write-Host "==========================================================" -ForegroundColor Cyan
Write-Host "  TRIỂN KHAI BẢN MỚI CHUM CHUM BAKERY KHO LÊN VPS $VpsIp" -ForegroundColor Cyan
Write-Host "==========================================================" -ForegroundColor Cyan

if (-not $SkipBuild) {
    Write-Host "[+] Dọn sạch thư mục cache .next cũ..." -ForegroundColor Yellow
    Remove-Item -Path ".next" -Recurse -Force -ErrorAction SilentlyContinue
    Write-Host "[+] Đang build bản Next.js Standalone mới nhất..." -ForegroundColor Yellow
    npm run build
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[-] Build thất bại! Vui lòng kiểm tra lỗi code." -ForegroundColor Red
        exit 1
    }
}

# Bản web của app điện thoại (Flutter) → https://<tên miền>/app (cho iPhone khi app chưa có trên App Store)
$appWeb = "mobile_tasks\build\web"
if (-not $SkipAppWeb -and -not $SkipBuild) {
    $flutter = (Get-Command flutter -ErrorAction SilentlyContinue).Source
    if (-not $flutter) { $flutter = "D:\flutter\bin\flutter.bat" }
    Write-Host "[+] Đang build bản web của app điện thoại (/app)..." -ForegroundColor Yellow
    Push-Location mobile_tasks
    & $flutter build web --release --base-href /app/
    $code = $LASTEXITCODE
    Pop-Location
    if ($code -ne 0) {
        Write-Host "[-] Build bản web app thất bại! (chạy lại với -SkipAppWeb để deploy không có /app)" -ForegroundColor Red
        exit 1
    }
}

Write-Host "[+] Sao chép static files & file cấu hình..." -ForegroundColor Yellow
Copy-Item -Path ".next\static" -Destination ".next\standalone\.next\static" -Recurse -Force
Remove-Item -Path ".next\standalone\.env*" -Force -ErrorAction SilentlyContinue
Remove-Item -Path ".next\standalone\public" -Recurse -Force -ErrorAction SilentlyContinue
if (Test-Path "$appWeb\index.html") {
    New-Item -ItemType Directory -Force ".next\standalone\public" | Out-Null
    Copy-Item -Path $appWeb -Destination ".next\standalone\public\app" -Recurse -Force
    # Thư viện Firebase đăng ký service worker thông báo ở GỐC tên miền
    Copy-Item -Path "$appWeb\firebase-messaging-sw.js" -Destination ".next\standalone\public\firebase-messaging-sw.js" -Force
} else {
    Write-Host "[!] Không có $appWeb — bản deploy này KHÔNG có /app" -ForegroundColor Yellow
}
if (Test-Path "ecosystem.config.js") {
    Copy-Item -Path "ecosystem.config.js" -Destination ".next\standalone\ecosystem.config.js" -Force
}
if (Test-Path "scripts") {
    Copy-Item -Path "scripts" -Destination ".next\standalone\scripts" -Recurse -Force
}
$deployTest = $Target -in @("all", "test")
$deployProd = $Target -in @("all", "prod")

# ── BẢN TEST: gói KHÔNG mang env thật — env test nằm sẵn trên VPS (/var/www/chumchum-secrets/chumchum-test.env)
if ($deployTest) {
    Remove-Item -Path ".next\standalone\.env*" -Force -ErrorAction SilentlyContinue
    tar.exe -czf chumchum_web_test.tar.gz -C .next\standalone .
    $flags = ""
    if ($RecreateDb) { $flags = "--recreate-db" } elseif ($CreateDb) { $flags = "--create-db" }
    Write-Host "[+] TEST 1. Upload bản TEST lên VPS ($VpsUser@$VpsIp)..." -ForegroundColor Green
    scp chumchum_web_test.tar.gz ${VpsUser}@${VpsIp}:/tmp/
    scp deploy_test_vps.sh ${VpsUser}@${VpsIp}:/tmp/
    Write-Host "[+] TEST 2. Cài bản TEST trên VPS $flags..." -ForegroundColor Green
    ssh -t ${VpsUser}@${VpsIp} "sed -i 's/\r$//' /tmp/deploy_test_vps.sh && chmod +x /tmp/deploy_test_vps.sh && /tmp/deploy_test_vps.sh $flags"
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[-] Deploy bản TEST thất bại — DỪNG, chưa đụng bản thật." -ForegroundColor Red
        if ($deployProd) { Write-Host "    Sửa lỗi rồi chạy lại, hoặc chỉ deploy bản thật: .\deploy_to_vps.ps1 -Target prod -SkipBuild" -ForegroundColor Yellow }
        exit 1
    }
    Write-Host "  BẢN TEST: https://test.chumchumbakery.com" -ForegroundColor Green
}

# ── BẢN THẬT: gói mang .env.local (thành .env.production)
if ($deployProd) {
    if (-not (Test-Path ".env.local")) {
        Write-Host "[-] Không có .env.local — không deploy bản thật được." -ForegroundColor Red
        exit 1
    }
    Copy-Item -Path ".env.local" -Destination ".next\standalone\.env.production" -Force
    tar.exe -czf chumchum_web_deploy.tar.gz -C .next\standalone .
    # Không để env thật nằm lại trong thư mục build
    Remove-Item -Path ".next\standalone\.env*" -Force -ErrorAction SilentlyContinue

    Write-Host "[+] THẬT 1. Đang upload gói cài đặt mới lên VPS ($VpsUser@$VpsIp)..." -ForegroundColor Green
    scp chumchum_web_deploy.tar.gz ${VpsUser}@${VpsIp}:/tmp/
    scp deploy_vps.sh ${VpsUser}@${VpsIp}:/tmp/

    Write-Host "[+] THẬT 2. Đang thực thi cài đặt và cấu hình Nginx/PM2 trên VPS..." -ForegroundColor Green
    ssh -t ${VpsUser}@${VpsIp} "sed -i 's/\r$//' /tmp/deploy_vps.sh && chmod +x /tmp/deploy_vps.sh && /tmp/deploy_vps.sh"
    if ($LASTEXITCODE -ne 0) {
        Write-Host "[-] Deploy bản THẬT báo lỗi — kiểm tra log phía trên." -ForegroundColor Red
        exit 1
    }
}

Write-Host "==========================================================" -ForegroundColor Cyan
if ($deployTest) { Write-Host "  BẢN TEST:  https://test.chumchumbakery.com" -ForegroundColor Green }
if ($deployProd) { Write-Host "  BẢN THẬT:  https://kho.chumchumbakery.com" -ForegroundColor Green }
Write-Host "==========================================================" -ForegroundColor Cyan
