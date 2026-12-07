# Gỡ ChumChum Chấm Công (giữ lại thư mục C:\ChumChumChamCong để còn cấu hình + nhật ký).
$task = 'ChumChum Cham Cong'
Stop-ScheduledTask -TaskName $task -ErrorAction SilentlyContinue
Unregister-ScheduledTask -TaskName $task -Confirm:$false -ErrorAction SilentlyContinue
Get-Process ChumChumChamCong -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Remove-Item "$env:PUBLIC\Desktop\ChumChum Cham Cong.url", "$env:PUBLIC\Desktop\ChumChum Cham Cong.lnk", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\ChumChum Cham Cong.lnk" -ErrorAction SilentlyContinue
Write-Host 'Da go. Thu muc C:\ChumChumChamCong van giu cau hinh, xoa tay neu khong can.'
Start-Sleep -Seconds 3
