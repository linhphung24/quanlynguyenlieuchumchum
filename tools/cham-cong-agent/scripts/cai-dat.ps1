# Cài ChumChum Chấm Công chạy nền khi Windows khởi động (tài khoản SYSTEM, không cần đăng nhập).
# Chạy bằng cai-dat.bat (tự xin quyền Administrator).
$ErrorActionPreference = 'Stop'
$src = Split-Path -Parent $MyInvocation.MyCommand.Path
$dir = 'C:\ChumChumChamCong'
$task = 'ChumChum Cham Cong'

Write-Host "Cai dat vao $dir ..."
New-Item -ItemType Directory -Force -Path $dir | Out-Null
if (Get-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue) {
  Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
  Start-Sleep -Seconds 2
}
Get-Process ChumChumChamCong -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1
# Chép exe + script; GIỮ config.json / state.json cũ khi cài đè
Get-ChildItem $src -File | Where-Object { $_.Name -notin @('config.json', 'state.json') } | Copy-Item -Destination $dir -Force

$action = New-ScheduledTaskAction -Execute "$dir\ChumChumChamCong.exe" -Argument '--background' -WorkingDirectory $dir
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries -StartWhenAvailable `
  -RestartCount 999 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit ([TimeSpan]::Zero) -MultipleInstances IgnoreNew
$principal = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest
Register-ScheduledTask -TaskName $task -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Force | Out-Null
Start-ScheduledTask -TaskName $task

# Lối tắt trên màn hình chung + menu Start: bấm vào = mở cửa sổ quản lý (app vẫn chạy nền)
Remove-Item "$env:PUBLIC\Desktop\ChumChum Cham Cong.url" -ErrorAction SilentlyContinue
$ws = New-Object -ComObject WScript.Shell
foreach ($lnkPath in @("$env:PUBLIC\Desktop\ChumChum Cham Cong.lnk", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\ChumChum Cham Cong.lnk")) {
  $lnk = $ws.CreateShortcut($lnkPath)
  $lnk.TargetPath = "$dir\ChumChumChamCong.exe"
  $lnk.WorkingDirectory = $dir
  $lnk.Description = 'ChumChum Cham Cong - dong bo may cham cong van tay'
  $lnk.Save()
}

Write-Host ''
Write-Host 'Da cai dat xong. App chay nen va tu khoi dong cung Windows.'
Write-Host 'Bam loi tat "ChumChum Cham Cong" tren man hinh de mo cua so cai dat.'
Start-Sleep -Seconds 3
Start-Process "$dir\ChumChumChamCong.exe"
