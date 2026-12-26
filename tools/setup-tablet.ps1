# DeviceGuard: sets up every tablet connected by USB, without a factory reset.
# Run in PowerShell:  powershell -ExecutionPolicy Bypass -File setup-tablet.ps1
# It never deletes accounts, users or data. If something is in the way, it says what to remove.
param([string]$Url = 'https://arju9gb123456.github.io/DeviceGuard-MDM/app/setup.apk', [int]$Pause = 20)

$ErrorActionPreference = 'Continue'
$pkg = 'com.deviceguard.app'
$admin = "$pkg/.AdminReceiver"

function Say($text, $color = 'Gray') { Write-Host $text -ForegroundColor $color }
function Invoke-Tab($serial) { ((& adb -s $serial @args 2>&1) | ForEach-Object { "$_" }) -join "`n" }
function Get-Tablets {
    foreach ($line in (& adb devices)) {
        if ($line -match '^(\S+)\s+(device|unauthorized|offline)\s*$') { [pscustomobject]@{ Serial = $Matches[1]; State = $Matches[2] } }
    }
}
function Test-Owner($s) { (Invoke-Tab $s shell dpm list-owners) -match [regex]::Escape($pkg) }

function Wait-Boot($s) {
    $told = $false
    for ($i = 0; $i -lt 60; $i++) {
        Start-Sleep -Seconds ([Math]::Min(5, $Pause))
        $state = (Get-Tablets | Where-Object { $_.Serial -eq $s }).State
        if ($state -eq 'unauthorized' -and -not $told) { Say '   Unlock the tablet and tap Allow on "Allow USB debugging".' Yellow; $told = $true }
        if ($state -eq 'device' -and (Invoke-Tab $s shell getprop sys.boot_completed).Trim() -eq '1') { return $true }
    }
    return $false
}

# Returns '' when Device Owner is set, otherwise the last error
function Set-Owner($s, $tries) {
    $last = ''
    for ($i = 1; $i -le $tries; $i++) {
        $out = Invoke-Tab $s shell dpm set-device-owner $admin
        if (Test-Owner $s) { return '' }
        $last = ($out -split "`n" | Where-Object { $_ -match 'Exception:|error:' } | Select-Object -First 1)
        if (-not $last) { $last = $out }
        if ($i -lt $tries) { Say "   Try $i did not work. Trying again in $Pause seconds..."; Start-Sleep -Seconds $Pause }
    }
    return "$last"
}

# Returns '' when the tablet is ready, otherwise what to fix
function Install-Tablet($s) {
    if (Test-Owner $s) { Say '   Device control is already on. Nothing was changed.' Green; return '' }
    $owners = Invoke-Tab $s shell dpm list-owners
    if ($owners -match 'admin=') { return "Another app controls this tablet: $owners" }

    $sdk = 0; [void][int]::TryParse((Invoke-Tab $s shell getprop ro.build.version.sdk).Trim(), [ref]$sdk)
    if ($sdk -lt 31) { return "Android 12 or newer is needed (found: SDK $sdk)." }

    $users = @([regex]::Matches((Invoke-Tab $s shell pm list users), 'UserInfo\{(\d+):([^:}]*)') | ForEach-Object { $_.Groups[2].Value })
    Say "   Users: $($users.Count)"
    if ($users.Count -gt 1) { return "Remove the extra users (Secure Folder, Work Profile or a second user): $(($users | Select-Object -Skip 1) -join ', ')" }

    $dump = Invoke-Tab $s shell dumpsys account
    $count = 0; if ($dump -match 'Accounts:\s*(\d+)') { $count = [int]$Matches[1] }
    Say "   Accounts: $count"
    if ($count -gt 0) {
        $types = @([regex]::Matches($dump, 'Account \{name=.*?, type=([^}\s]+)\}') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique)
        return "Remove these accounts in Settings > Accounts, then run the script again: $($types -join ', ')"
    }

    Say '   Installing the app...'
    $out = Invoke-Tab $s install -r -t $apk
    if ($out -notmatch '(?m)^Success') { return "Not installed. Is Auto Blocker off? The tablet said: $out" }

    Say '   Setting device control...'
    $problem = Set-Owner $s 3
    if ($problem) {
        Say '   Restarting the tablet to try again. UNLOCK it after the restart.' Yellow
        [void](Invoke-Tab $s reboot)
        Start-Sleep -Seconds $Pause
        if (-not (Wait-Boot $s)) { return 'The tablet did not reconnect after the restart. Unlock it, tap Allow, then run the script again.' }
        Start-Sleep -Seconds ($Pause * 3)
        $problem = Set-Owner $s 6
    }
    if ($problem) { return "Device control was not set: $problem" }

    foreach ($p in 'POST_NOTIFICATIONS', 'ACCESS_COARSE_LOCATION', 'ACCESS_FINE_LOCATION', 'ACCESS_BACKGROUND_LOCATION') { [void](Invoke-Tab $s shell pm grant $pkg "android.permission.$p") }
    [void](Invoke-Tab $s shell dumpsys deviceidle whitelist "+$pkg")
    [void](Invoke-Tab $s shell am start -n "$pkg/.MainActivity")
    return ''
}

if (-not (Get-Command adb -ErrorAction SilentlyContinue)) { Say 'adb was not found. Install platform-tools first.' Red; return }
Say 'Looking for tablets...' Cyan
$told = $false
for ($i = 0; $i -lt 40; $i++) {
    $tabs = @(Get-Tablets)
    if (@($tabs | Where-Object { $_.State -eq 'device' }).Count -gt 0) { break }
    if (-not $told) { Say 'Unlock the tablet, turn on USB debugging and tap "Allow". Waiting...' Yellow; $told = $true }
    Start-Sleep -Seconds ([Math]::Min(3, $Pause))
}
$ready = @($tabs | Where-Object { $_.State -eq 'device' })
foreach ($t in @($tabs | Where-Object { $_.State -ne 'device' })) { Say "$($t.Serial): $($t.State). Tap Allow on this tablet, then run the script again." Yellow }
if ($ready.Count -eq 0) { Say 'No tablet found. Check the cable, USB debugging and Auto Blocker.' Red; return }

$apk = Join-Path ([IO.Path]::GetTempPath()) 'deviceguard-setup.apk'
Say 'Downloading the app...' Cyan
if (Test-Path $apk) { Remove-Item $apk -Force }
$curl = if (Get-Command curl.exe -ErrorAction SilentlyContinue) { 'curl.exe' } else { 'curl' }
& $curl -fsSL -o $apk $Url
if (-not (Test-Path $apk) -or (Get-Item $apk).Length -lt 1MB) { Say 'The app was not downloaded. Check the internet.' Red; return }

$results = foreach ($t in $ready) {
    Say "`n$($t.Serial)  $((Invoke-Tab $t.Serial shell getprop ro.product.model).Trim())" Cyan
    $problem = Install-Tablet $t.Serial
    if ($problem) { Say "   STOPPED: $problem" Red } else { Say '   DONE. Now type the enrollment code in the app on the tablet.' Green }
    [pscustomobject]@{ Tablet = $t.Serial; Result = $(if ($problem) { 'STOPPED' } else { 'DONE' }); What_to_do = $problem }
}
$results | Format-List | Out-String | Write-Host
