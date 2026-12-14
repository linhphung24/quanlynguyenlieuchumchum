# Gỡ ChumChum In Tem (giữ lại thư mục cài đặt để còn cấu hình + nhật ký).
Get-Process ChumChumInTem -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
foreach ($p in @([Environment]::GetFolderPath('Startup'), [Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  Remove-Item (Join-Path $p 'ChumChum In Tem.lnk') -ErrorAction SilentlyContinue
}
Write-Host "Da go. Thu muc $env:LOCALAPPDATA\ChumChumInTem van giu cau hinh, xoa tay neu khong can."
Start-Sleep -Seconds 3
