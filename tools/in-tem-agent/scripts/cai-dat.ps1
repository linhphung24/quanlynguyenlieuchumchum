# Cài ChumChum In Tem: chép vào %LOCALAPPDATA%\ChumChumInTem, tự chạy nền khi đăng nhập Windows (thư mục Startup).
# Chạy dưới tài khoản người dùng (không phải SYSTEM) để in được ra mọi máy in đã cài, kể cả máy in USB / chia sẻ.
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $MyInvocation.MyCommand.Path
$dir = Join-Path $env:LOCALAPPDATA 'ChumChumInTem'

Write-Host "Cai dat vao $dir ..."
New-Item -ItemType Directory -Force -Path $dir | Out-Null
Get-Process ChumChumInTem -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1
# Giữ config.json cũ khi cài đè
Get-ChildItem $src -File | Where-Object { $_.Name -ne 'config.json' } | Copy-Item -Destination $dir -Force

$ws = New-Object -ComObject WScript.Shell
$startup = [Environment]::GetFolderPath('Startup')
$lnk = $ws.CreateShortcut((Join-Path $startup 'ChumChum In Tem.lnk'))
$lnk.TargetPath = "$dir\ChumChumInTem.exe"
$lnk.Arguments = '--background'
$lnk.WorkingDirectory = $dir
$lnk.Description = 'ChumChum In Tem - chay nen nhan lenh in tem tu web'
$lnk.Save()

foreach ($p in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  $l = $ws.CreateShortcut((Join-Path $p 'ChumChum In Tem.lnk'))
  $l.TargetPath = "$dir\ChumChumInTem.exe"
  $l.WorkingDirectory = $dir
  $l.Description = 'ChumChum In Tem - cai dat may in tem'
  $l.Save()
}

Start-Process "$dir\ChumChumInTem.exe" -ArgumentList '--background' -WorkingDirectory $dir
Start-Sleep -Seconds 2
Start-Process "$dir\ChumChumInTem.exe" -WorkingDirectory $dir
Write-Host ''
Write-Host 'Da cai dat xong. App chay nen va tu khoi dong khi dang nhap Windows.'
Write-Host 'Trong cua so vua mo: chon may in tem -> Luu -> In tem thu.'
Start-Sleep -Seconds 3
