# Install VK Shop Backend + Cloudflare Tunnel as Persistent Windows Services
# Run as Administrator in PowerShell

param(
  [string]$ProjectRoot = "C:\VK shop",
  [string]$CloudflaredConfig = "C:\ProgramData\cloudflared\config.yml"
)

Write-Host "1. Installing Cloudflare Tunnel Windows Service..."
if (Get-Command cloudflared -ErrorAction SilentlyContinue) {
  cloudflared service install
  sc.exe config cloudflared start= auto
  sc.exe failure cloudflared reset= 86400 actions= restart/5000/restart/10000/restart/30000
} else {
  Write-Warning "cloudflared not found in PATH. Install via: winget install Cloudflare.cloudflared"
}

Write-Host "2. Registering VK Shop API Scheduled Task (Restart on Boot)..."
$action = New-ScheduledTaskAction -Execute "node.exe" -Argument "`"$ProjectRoot\apps\api\dist\src\main.js`"" -WorkingDirectory "$ProjectRoot\apps\api"
$trigger = New-ScheduledTaskTrigger -AtStartup
$settings = New-ScheduledTaskSettingsSet -RestartCount 5 -RestartInterval (New-TimeSpan -Minutes 1) -ExecutionTimeLimit (New-TimeSpan -Days 365)
Register-ScheduledTask -TaskName "VKShopAPI" -Action $action -Trigger $trigger -Settings $settings -Force
Write-Host "Registered VKShopAPI startup service."
