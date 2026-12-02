# Pixberry print bridge for Windows
# Collects tickets from your Pixberry website and sends them to Wi-Fi (network) printers in the cafe.
# Keep this window open (minimised is fine) on a PC that stays on and is on the cafe Wi-Fi.
# To change the website or key later, delete bridge-config.txt next to this file.

$ErrorActionPreference = 'Stop'
[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
$Host.UI.RawUI.WindowTitle = 'Pixberry print bridge'
$cfgPath = Join-Path $PSScriptRoot 'bridge-config.txt'

if (-not (Test-Path $cfgPath)) {
    Write-Host 'Pixberry print bridge - first-time setup' -ForegroundColor Magenta
    $site = (Read-Host 'Your Pixberry website (for example https://budcafe.pixberry.in)').Trim().TrimEnd('/')
    if ($site -notmatch '^https?://') { $site = 'https://' + $site }
    $key = (Read-Host 'Print key (Pixberry > Printer setup > Wi-Fi print agent)').Trim()
    Set-Content -Path $cfgPath -Value @($site, $key) -Encoding ASCII
}
$lines = Get-Content $cfgPath
$site = $lines[0].Trim(); $key = $lines[1].Trim()
$api = "$site/api.php"
Write-Host "Connected to $site. Waiting for tickets... (close this window to stop)" -ForegroundColor Green

function Send-ToPrinter([string]$printer, [byte[]]$bytes) {
    $parts = $printer.Split(':'); $ip = $parts[0]; $port = if ($parts.Count -gt 1) { [int]$parts[1] } else { 9100 }
    $client = New-Object System.Net.Sockets.TcpClient
    try {
        $wait = $client.BeginConnect($ip, $port, $null, $null)
        if (-not $wait.AsyncWaitHandle.WaitOne(5000)) { throw "printer $printer did not answer" }
        $client.EndConnect($wait)
        $stream = $client.GetStream(); $stream.WriteTimeout = 10000
        $stream.Write($bytes, 0, $bytes.Length); $stream.Flush()
        Start-Sleep -Milliseconds 300
    } finally { $client.Close() }
}

$quiet = 0
while ($true) {
    try {
        $res = Invoke-RestMethod -Uri "$api`?a=print_jobs&k=$key" -Method Post -ContentType 'application/json' -Body '{}' -TimeoutSec 20 -UserAgent 'PixberryPrintBridge/1.0'
        $quiet = 0
        foreach ($job in $res.jobs) {
            $ok = $true; $err = ''
            try { Send-ToPrinter $job.printer ([Convert]::FromBase64String($job.data)) }
            catch { $ok = $false; $err = $_.Exception.Message }
            $body = @{ id = $job.id; ok = $ok; error = $err } | ConvertTo-Json -Compress
            try { Invoke-RestMethod -Uri "$api`?a=print_done&k=$key" -Method Post -ContentType 'application/json' -Body $body -TimeoutSec 20 -UserAgent 'PixberryPrintBridge/1.0' | Out-Null } catch { }
            $stamp = Get-Date -Format 'HH:mm:ss'
            if ($ok) { Write-Host "$stamp  printed  $($job.label)  ->  $($job.printer)" -ForegroundColor Green }
            else { Write-Host "$stamp  FAILED   $($job.label)  ->  $($job.printer): $err" -ForegroundColor Red }
        }
        Start-Sleep -Milliseconds 1500
    } catch {
        $msg = $_.Exception.Message
        if ($msg -match '401') { Write-Host 'Wrong print key. Delete bridge-config.txt and start again with the key from Printer setup.' -ForegroundColor Red; Read-Host 'Press Enter to close'; exit }
        if ($quiet -eq 0) { Write-Host "$(Get-Date -Format 'HH:mm:ss')  Can't reach the website ($msg). Retrying..." -ForegroundColor Yellow }
        $quiet++; Start-Sleep -Seconds 5
    }
}
