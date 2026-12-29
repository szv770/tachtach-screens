# ============================================================================
#  TachTach TV stick kit (TEST version)
# ============================================================================
#  Double-click START-HERE.cmd. Prepares ONE stick, over a USB cable or the Wi-Fi: puts the test app on it, locks it,
#  checks it, and gives it back. Changes nothing on this computer except the folder platform-tools
#  next to this file (Google's own tool for talking to Android devices).
#  Written for Windows PowerShell 5.1. ASCII only on purpose (test/tvKit.test.js checks it).
# ============================================================================
param([string]$Adb = '', [string]$Serial = '', [string]$Do = '', [string]$Address = '', [switch]$Yes)

Set-StrictMode -Version 2
$ErrorActionPreference = 'Stop'
$Pkg = 'org.tachtach.tv.test'
$Screen = "$Pkg/org.tachtach.tv.ScreenActivity"
$Orders = "$Pkg/org.tachtach.tv.FromComputer"
$Owner = "$Pkg/org.tachtach.tv.Owner"
$Apk = Join-Path $PSScriptRoot 'tachtach-tv-test.apk'

# Everything the kit does is also written to logs\, so that a problem can be sent to us. Private things are taken out before
# a line is written: links, codes, passwords, names, network numbers.
$LogFolder = Join-Path $PSScriptRoot 'logs'
$LogFile = Join-Path $LogFolder ('kit-' + (Get-Date -Format 'yyyy-MM-dd-HHmmss') + '.txt')
$script:Secrets = @($PSScriptRoot, $env:USERPROFILE, $env:COMPUTERNAME)
$script:LastLine = ''
$script:Window = $null
function Protect-Text([string]$Text) {
    foreach ($word in $script:Secrets) { if ("$word".Length -ge 4) { $Text = $Text.Replace($word, '<hidden>') } }
    $Text = $Text -replace '(?i)\b[A-Z]:\\Users\\[^\\"\r\n]+', '<you>'
    $Text = $Text -replace '(?i)\b[a-z][a-z0-9+.-]*://[^\s"''<>)]+', '<address>'
    $Text = $Text -replace '(?i)/live/[^\s"''<>)]+', '/live/<word>'
    $Text = $Text -replace '[^\s@=<]+@[A-Za-z0-9-]+\.[^\s@,}]+', '<mail>'
    $Text = $Text -replace '\b[0-9A-Fa-f]{2}([:-][0-9A-Fa-f]{2}){5}\b', '<network number>'
    $Text = $Text -replace '\b(?:\d{1,3}\.){3}\d{1,3}\b', '<network number>'
    $Text = $Text -replace 'adb-[A-Za-z0-9]+-[A-Za-z0-9]+', '<stick>'
    return ($Text -replace '(?i)(\bSSID: ?)("[^"]*"|\S+)', '$1<hidden>')
}
function Write-Log([string]$Text) {
    try {
        if (-not (Test-Path -LiteralPath $LogFolder)) { [void](New-Item -ItemType Directory -Path $LogFolder) }
        [IO.File]::AppendAllText($LogFile, (Get-Date -Format 'HH:mm:ss') + '  ' + (Protect-Text $Text) + "`r`n")
    } catch { return } # a folder that cannot be written to must not stop the kit
}
function Say([string]$Text, [string]$Color = 'White') { Write-Host $Text -ForegroundColor $Color; if ($Text -and $Text -notmatch '^  [0-9]  ') { Write-Log "SAYS: $Text" } }
# Ends the current step only: the menu catches it, so the stick stays connected.
function Stop-Kit([string]$Text) { throw "TT:$Text" }

function Get-Adb {
    if ($Adb) { return $Adb }
    # The adb that is already on this computer, when it is new enough (30 can pair over the Wi-Fi).
    $sdk = ''; if ($env:LOCALAPPDATA) { $sdk = Join-Path $env:LOCALAPPDATA 'Android\Sdk\platform-tools\adb.exe' }
    foreach ($exe in @(Get-Command adb -CommandType Application -ErrorAction SilentlyContinue | ForEach-Object { $_.Path }) + @($sdk)) {
        if (-not $exe -or -not (Test-Path -LiteralPath $exe)) { continue }
        $text = ''; try { $text = "$(& $exe version)" } catch { continue }
        if ($text -cmatch 'Version (\d+)\.' -and [int]$Matches[1] -ge 30) { Say "Using the adb of this computer: $exe"; return $exe }
    }
    $folder = Join-Path $PSScriptRoot 'platform-tools'
    $exe = Join-Path $folder 'adb.exe'
    if (Test-Path -LiteralPath $exe) { return $exe }
    Say 'Getting the Android tool from Google (about 8 MB, only the first time)...'
    [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
    $zip = Join-Path $PSScriptRoot 'platform-tools.zip'
    $old = $global:ProgressPreference; $global:ProgressPreference = 'SilentlyContinue'
    try { Invoke-WebRequest -UseBasicParsing -Uri 'https://dl.google.com/android/repository/platform-tools-latest-windows.zip' -OutFile $zip }
    catch { Stop-Kit "This computer could not reach Google's download site (a web filter, or no internet?).`nUse the complete kit that has the folder platform-tools in it, or another internet connection.`n$($_.Exception.Message)" }
    finally { $global:ProgressPreference = $old }
    Expand-Archive -LiteralPath $zip -DestinationPath $PSScriptRoot -Force
    Remove-Item -LiteralPath $zip
    return $exe
}

# Runs adb and returns its text. Never throws for what adb writes to its error line.
function Invoke-Adb([string[]]$Words) {
    $ErrorActionPreference = 'Continue'
    $all = $Words
    if ($script:Serial) { $all = @('-s', $script:Serial) + $Words; if ($script:Secrets -notcontains $script:Serial) { $script:Secrets += $script:Serial } }
    $start = Get-Date
    $out = ((& $script:AdbExe @all 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -ne 'System.Management.Automation.RemoteException' }) -join "`n").Trim()
    # What was typed or saved, and lists that can hold names, never go into the log.
    $line = "$($Words -join ' ')" -replace 'order setup.*', 'order setup <hidden>' -replace 'input text.*', 'input text <hidden>' -replace '^pair .*', 'pair <hidden>'
    $note = "$(Get-Short $out)"
    if ($line -match 'dumpsys (account|user|wifi)|pm list users|order log|^devices') { $note = "($($out.Length) characters, not written down)" }
    if ($note.Length -gt 400) { $note = $note.Substring(0, 400) + '...' }
    if ("$line$note" -ne $script:LastLine) { Write-Log ("adb {0}  [{1:0.0} s]  -> {2}" -f $line, ((Get-Date) - $start).TotalSeconds, $note) } # waiting asks the same again and again
    $script:LastLine = "$line$note"
    return $out
}
# -n: without it adb reads the keyboard while it works, and swallows what somebody types for the next question.
function Invoke-Shell([string]$Line) { return Invoke-Adb @('shell', '-n', $Line) }

function Send-Order([string]$Line) {
    # A slow stick can miss an order right after an update or a start, so ask up to four times.
    for ($try = 0; $try -lt 4; $try++) {
        if ($try -gt 0) { Start-Sleep -Seconds 4 }
        $out = Invoke-Shell "am broadcast --include-stopped-packages -f 0x10000000 -n $Orders $Line"
        if ($out -match 'data="([^"]*)"') { return $Matches[1] }
    }
    return "NO-ANSWER $out"
}

function Get-DeviceState([string]$Name) {
    $script:Serial = ''
    foreach ($line in (Invoke-Adb @('devices')) -split "`n") { if ($line -match ('^' + [regex]::Escape($Name) + '\s+(\S+)')) { return $Matches[1] } }
    return 'none'
}

# Everything adb sees now, on a cable or still connected over the Wi-Fi: @{ name; state }
function Get-Devices {
    $script:Serial = ''
    return @((Invoke-Adb @('devices')) -split "`n" | Where-Object { $_ -match '^(\S+)\s+(device|unauthorized|offline)\s*$' } | ForEach-Object { [void]($_ -match '^(\S+)\s+(\S+)'); @{ name = $Matches[1]; state = $Matches[2] } })
}
# True when a stick was found without asking for an address.
function Find-Plugged {
    $told = $false
    for ($i = 0; $i -lt 30; $i++) {
        $all = @(Get-Devices)
        $ready = @($all | Where-Object { $_.state -eq 'device' })
        # The same stick can be there twice: on the cable, and still over the Wi-Fi from last time. The cable wins.
        $cable = @($ready | Where-Object { $_.name -notmatch ':\d+$|\._adb' })
        if ($cable.Count -eq 1) { $ready = $cable }
        if ($ready.Count -gt 1) { Stop-Kit 'More than one Android device is connected to this computer. Unplug the others (a phone?) and start the kit again.' }
        if ($ready.Count -eq 1) { $script:Serial = $ready[0].name; return $true }
        if ($all.Count -eq 0 -and $i -ge 3) { return $false }
        if (-not $told -and @($all | Where-Object { $_.state -eq 'unauthorized' }).Count -gt 0) { Say 'Found it. Look at the TV and choose "Always allow from this computer".' 'Yellow'; $told = $true }
        Start-Sleep -Seconds 2
    }
    return $false
}

function Connect-Stick {
    if ($Serial) { return }
    Say 'Looking for a stick on a USB cable...'
    if (Find-Plugged) { return }
    Say 'None found on a cable. To use the cable: plug the stick straight into this computer (not into the TV or a charger),'
    Say 'with a cable that also carries data, and USB debugging on. Some sticks only take power there. The Wi-Fi works too.'
    Say ''
    Say 'On the TV: Settings > System > About > press OK 7 times on "Android TV OS build".'
    Say 'Then Settings > System > Developer options > switch on "USB debugging" (or "Wireless debugging").'
    Say 'This computer and the stick must be on the same Wi-Fi.'
    Say 'The stick''s number is under Settings > Network & Internet > your Wi-Fi > IP address (like 192.168.1.44).'
    $ip = (Read-Host 'IP address of the stick (or only Enter to look at the USB cable again)').Trim()
    if (-not $ip) { if (Find-Plugged) { return }; Stop-Kit 'Still no stick on the cable. Start the kit again and type the IP address.' }
    if ($ip -notmatch '^\d{1,3}(\.\d{1,3}){3}$') { Stop-Kit 'That is not an IP address.' }
    $name = "${ip}:5555"
    [void](Invoke-Adb @('connect', $name))
    if ((Get-DeviceState $name) -eq 'none') {
        Say ''
        Say 'Not reached the simple way. On the TV: Developer options > Wireless debugging > Pair device with pairing code.' 'Yellow'
        $pair = (Read-Host 'The address and number shown there (like 192.168.1.44:37123)').Trim()
        $code = (Read-Host 'The 6-digit pairing code').Trim()
        if ($pair -notmatch '^\d{1,3}(\.\d{1,3}){3}:\d+$' -or $code -notmatch '^\d{6}$') { Stop-Kit 'That does not look right. Start again.' }
        Say (Invoke-Adb @('pair', $pair, $code))
        $name = (Read-Host 'Now the address and number on the Wireless debugging page itself (another number)').Trim()
        if ($name -notmatch '^\d{1,3}(\.\d{1,3}){3}:\d+$') { Stop-Kit 'That does not look right. Start again.' }
        [void](Invoke-Adb @('connect', $name))
    }
    for ($i = 0; $i -lt 30; $i++) {
        $state = Get-DeviceState $name
        if ($state -eq 'device') { $script:Serial = $name; return }
        if ($i -eq 0) { Say 'Look at the TV and choose "Always allow from this computer".' 'Yellow' }
        Start-Sleep -Seconds 2
    }
    Stop-Kit 'The stick did not answer. Is it on the same Wi-Fi, and did you press Allow on the TV? A locked stick: open the staff menu > All settings > System > Developer options, switch debugging on again, leave the settings open, and start the kit again.'
}

# Silence is not a "no": a stick that is still starting, or whose connection broke, answers nothing.
# Everything below that says "not installed" or "not locked" first needs a real answer.
function Test-Ready { return ((Invoke-Shell 'pm path android') -match '(?m)^package:') -and ((Invoke-Shell 'am get-started-user-state 0') -match 'RUNNING_UNLOCKED') }
# The one line that says what was wrong, without Android's long list of code lines.
function Get-Short([string]$Text) {
    $lines = @($Text -split "`n" | ForEach-Object { $_.Trim() } | Where-Object { $_ -and $_ -notmatch '^at ' -and $_ -notmatch '^Exception occurred' })
    return ($lines | Select-Object -Last 1)
}
function Wait-Ready {
    for ($i = 0; $i -lt 30; $i++) {
        if (Test-Ready) { return }
        if ($i -eq 0) { Say 'The stick is not ready yet (still starting?). Waiting up to 2 minutes...' 'Yellow' }
        Start-Sleep -Seconds 4
    }
    Stop-Kit 'The stick does not answer, so nothing is known about it now. Wait until the TV shows a picture, then close this window and start the kit again.'
}
function Test-Installed {
    if ((Invoke-Shell "pm path $Pkg") -match '(?m)^package:') { return $true }
    Wait-Ready
    return (Invoke-Shell "pm path $Pkg") -match '(?m)^package:'
}
# Android 12 and newer answer the first question, older ones the second.
function Test-Owner {
    if ((Invoke-Shell 'dpm list-owners') -match [regex]::Escape($Pkg)) { return $true }
    for ($i = 0; $i -lt 3; $i++) {
        $out = Invoke-Shell 'dumpsys device_policy'
        if ($out -match 'Device Policy Manager') { return $out -match ('Device Owner:[\s\S]{0,200}' + [regex]::Escape($Pkg)) }
        Wait-Ready
    }
    Stop-Kit 'The stick does not say if it is locked. Close this window and start the kit again.'
}
# Home apps that Android has but does not list any more = still hidden.
function Get-StillHidden([string[]]$Names) {
    return @($Names | Where-Object { $_ } | Where-Object { ((Invoke-Shell "pm list packages $_") -split "`n") -notcontains "package:$_" })
}

function New-Pin {
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    $b = New-Object byte[] 4
    do { $rng.GetBytes($b); $n = [BitConverter]::ToUInt32($b, 0) } while ($n -ge 4294000000)
    return '{0:D6}' -f ($n % 1000000)
}

function Install-Screen {
    if (-not (Test-Path -LiteralPath $Apk)) { Stop-Kit "The app file is missing: $Apk" }
    Say 'Putting the app on the stick. If the TV asks about an unknown app, choose "Install anyway".'
    $out = Invoke-Adb @('install', '-r', '-t', $Apk)
    if ($out -match "find service|Broken pipe") { Wait-Ready; $out = Invoke-Adb @('install', '-r', '-t', $Apk) }
    if ($out -notmatch 'Success') {
        if ($out -match 'UPDATE_INCOMPATIBLE') { Stop-Kit 'An older test app with another key is on the stick. Choose "Remove everything" first, then this again.' }
        if ($out -match 'VERIFICATION') { Stop-Kit 'Android checks a new app first, and that check did not finish. Is the stick online, and is there a question on the TV? Wait a minute and try again.' }
        Stop-Kit "The app could not be put on the stick:`n$(Get-Short $out)"
    }
    $link = $Address
    if (-not $link) {
        Say ''
        Say 'Which school? Only press Enter: the TV then shows a QR code, and you connect it with your phone.'
        $link = (Read-Host 'Enter (or paste a live link, https://.../live/...)').Trim()
    }
    $pin = ''
    while (-not $Address -and $pin -notmatch '^[0-9]{6}$') {
        $pin = (Read-Host 'Your own staff code, 6 digits (or only Enter: the kit makes one up)').Trim()
        if (-not $pin) { break }
        $script:Secrets += $pin
        if ($pin -notmatch '^[0-9]{6}$') { Say 'It has to be exactly 6 digits, because it is typed with the remote.' 'Yellow' }
        elseif ($pin -match '^(\d)\1{5}$' -or '01234567890 09876543210'.Contains($pin)) { Say 'That one is too easy to guess. Please take another.' 'Yellow'; $pin = '' ; continue }
    }
    if (-not $pin) { $pin = New-Pin }
    $script:Secrets += $pin
    $where = ''
    if ($link) {
        $script:Secrets += @($link, $link.Split('/')[-1], ($link -replace '^[a-z]+://' -replace '[/:?].*$'))
        $where = '--es address ' + [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($link))
    }
    $answer = Send-Order "--es order setup $where --es pin $pin"
    if ($answer -eq 'NO-WELCOME') { Stop-Kit 'This app has no QR code page built in. Paste a link instead.' }
    if ($answer -eq 'BAD-ADDRESS') { Stop-Kit 'That is not a link that starts with https://' }
    if ($answer -ne 'SAVED') { Stop-Kit "The app did not take the settings: $answer" }
    [void](Invoke-Shell "am start -n $Screen")
    [void](Invoke-Shell 'sync')
    Say ''
    if ($link) { Say 'The screen is opening on the TV.' 'Green' } else { Say 'Look at the TV: point your phone at the square and follow the steps. A TV that was connected before goes on with its school.' 'Green' }
    Say "Staff code: $pin   (write it down, it is not saved anywhere)" 'Green'
    Say 'Staff menu on the TV: press Left, Right, Left, Right, OK on the remote, then the code.'
}

# The numbers of all Android users except the main one (0). Google TV makes one for each extra profile, also without an account.
function Get-OtherUsers {
    for ($i = 0; $i -lt 3; $i++) {
        $out = Invoke-Shell 'pm list users'
        if ($out -match 'UserInfo\{0:') { return @([regex]::Matches($out, 'UserInfo\{(\d+):') | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -ne '0' }) }
        Wait-Ready
    }
    Stop-Kit 'The stick does not say which users it has. Close this window and start the kit again.'
}
# What kind it is, never its name.
function Get-UserKind([string]$Id) {
    $type = ''
    if ((Invoke-Shell 'dumpsys user') -match ('UserInfo\{' + $Id + ':[\s\S]*?Type: (\S+)')) { $type = $Matches[1] }
    $word = 'unknown kind'
    if ($type -match 'tv\.profile|RESTRICTED') { $word = 'a Google TV profile, for example for kids' } elseif ($type -match 'GUEST') { $word = 'a guest' } elseif ($type -match 'SECONDARY') { $word = 'a second user' }
    return "number $Id, $word ($type)"
}
# Android refuses the lock while there is a second user. Removing one is only done after somebody typed REMOVE.
function Remove-OtherUsers {
    foreach ($id in @(Get-OtherUsers)) {
        $kind = Get-UserKind $id
        if ((Invoke-Shell 'am get-current-user') -notmatch '^\s*0\s*$') { Stop-Kit "The TV is using an extra profile right now ($kind), or it does not say which one. On the TV, switch to the main profile, then try again. If there is no other profile to choose, send us this text." }
        Say ''
        Say "The stick has a second Android user: $kind." 'Yellow'
        Say 'Android does not allow the lock while it is there. Removing it deletes that profile and its apps from this stick only, for good.' 'Yellow'
        if ((Read-Host 'Type REMOVE to delete it, or only Enter to leave it') -cne 'REMOVE') { Stop-Kit 'Nothing was changed. The stick is not locked.' }
        $out = Invoke-Shell "pm remove-user $id"
        for ($i = 0; $i -lt 10 -and (@(Get-OtherUsers) -contains $id); $i++) { Start-Sleep -Seconds 2 }
        if (@(Get-OtherUsers) -contains $id) { Stop-Kit "Android did not remove it: $(Get-Short $out)" }
        Say 'The second user is gone.' 'Green'
    }
}
# Seen on Onn sticks by others: a Wi-Fi joined during the first setup belongs to Google's setup app and goes away with it.
function Test-WifiFromSetup {
    return (Invoke-Shell 'dumpsys wifi | grep -c cname=com.google.android.tungsten.setupwraith') -match '^\s*[1-9]'
}
function Get-OtherHomes {
    $out = Invoke-Shell 'cmd package query-activities --brief -a android.intent.action.MAIN -c android.intent.category.HOME'
    return @([regex]::Matches($out, '(?m)^\s*([A-Za-z0-9_.]+)/') | ForEach-Object { $_.Groups[1].Value } | Where-Object { $_ -ne $Pkg -and $_ -ne 'com.android.tv.settings' } | Sort-Object -Unique)
}
# What still stands in the way of the lock, without changing anything.
function Show-Blockers {
    foreach ($id in @(Get-OtherUsers)) { Say "  In the way: a second Android user, $(Get-UserKind $id). Choice 2 offers to remove it." 'Yellow' }
    $kinds = @(Get-AccountKinds)
    if ($kinds.Count -gt 0) { Say "  In the way: signed in with $($kinds.Count) kind(s) of account ($($kinds -join ', '))." 'Yellow' }
    if (Test-WifiFromSetup) { Say '  In the way: the Wi-Fi was saved during setup. Forget it in the settings and join it again.' 'Yellow' }
    Say "  Home apps on this stick: $(@(Get-OtherHomes) -join ', ')"
}
# Only the kinds are shown, never the names (a name is somebody's e-mail address).
function Get-AccountKinds { return @([regex]::Matches((Invoke-Shell 'dumpsys account'), 'Account \{name=.*?, type=([^}]+)\}') | ForEach-Object { $_.Groups[1].Value } | Sort-Object -Unique) }

# A lock that failed halfway leaves the app as "device admin", and Android then refuses to remove the app.
# Never on a locked stick: the app would lose the right to bring back the home screens it hid.
function Clear-HalfLock {
    if (Test-Owner) { Stop-Kit 'The stick is still locked. Take the lock off first (4).' }
    [void](Invoke-Shell "dpm remove-active-admin $Owner")
}

function Lock-Stick {
    if (-not (Test-Installed)) { Stop-Kit 'First choose 1 (put the screen on the stick).' }
    if (Test-Owner) { Say 'This stick is locked already.' 'Green'; Show-Status; return }
    $kinds = @(Get-AccountKinds)
    if ($kinds.Count -gt 0) { Stop-Kit ("The stick is still signed in ($($kinds -join ', ')).`nOn the TV: Settings > Accounts > remove every account, then try again. Android only allows the lock on a stick without accounts.") }
    Remove-OtherUsers
    if (Test-WifiFromSetup) {
        Stop-Kit ("The stick's Wi-Fi was saved by Google's setup app. The lock switches that app off, and Android would then forget the Wi-Fi.`nFirst, on the TV: Settings > Network & Internet > your Wi-Fi > Forget network. Then choose the same Wi-Fi there and type its password again.`nThen start the kit again (the stick may have a new IP address) and choose 2.")
    }
    $homes = @(Get-OtherHomes)
    if ($homes.Count -gt 0) { Say "Hidden while the lock is on, and back when it comes off: $($homes -join ', ')" }
    if (-not $Yes) {
        Say ''
        Say 'After this the remote only reaches the TachTach screen: no Home, no other apps. You can undo it here (4).' 'Yellow'
        if ((Read-Host 'Type LOCK to go on') -cne 'LOCK') { Say 'Nothing was changed.'; return }
    }
    Wait-Ready
    $out = Invoke-Shell "dpm set-device-owner $Owner"
    if (-not (Test-Owner)) {
        Clear-HalfLock
        Stop-Kit "Android refused the lock. Nothing is locked, you can try again:`n$(Get-Short $out)"
    }
    # Android forgets a computer after 7 days, and a locked stick cannot show the Allow question again.
    [void](Invoke-Shell 'settings put global adb_allowed_connection_time 0')
    [void](Invoke-Shell "am start -n $Screen")
    Start-Sleep -Seconds 5
    [void](Invoke-Shell 'sync')
    Say 'Locked.' 'Green'
    Show-Status
}

function Show-Status {
    if (-not (Test-Installed)) { Say 'The app is not on this stick.'; return }
    $s = Send-Order '--es order status'
    if ($s -like 'NO-ANSWER*') { Say '  The app does not answer right now, so this says nothing about the lock. Try again in a minute.' 'Yellow'; return }
    Say "  $s"
    if ($s -match 'owner=true locked=true') { Say '  The lock is ON.' 'Green' } elseif ($s -match 'owner=true') { Say '  Prepared, but the lock is not on right now (settings open on the TV?).' 'Yellow' } else { Say '  Not locked.' 'Yellow'; Show-Blockers }
}

function Unlock-Stick {
    if (-not (Test-Owner)) { Say 'This stick is not locked.' 'Green'; return }
    # Which home screens have to come back? Not known = do not start.
    $s = Send-Order '--es order status'
    if ($s -notmatch 'hidden=') {
        [void](Invoke-Adb @('install', '-r', '-t', $Apk))
        $s = Send-Order '--es order status'
    }
    if ($s -notmatch 'hidden=(\S*)') { Stop-Kit 'The app does not answer, so the lock was left on. Try again in a minute, or use the staff menu on the TV (Take the lock off for good).' }
    $hidden = @($Matches[1] -split ',')
    [void](Send-Order '--es order release')
    if (Test-Owner) {
        Say 'The app did not let go. Putting it on the stick again and asking once more...' 'Yellow'
        [void](Invoke-Adb @('install', '-r', '-t', $Apk))
        [void](Send-Order '--es order release')
    }
    if (Test-Owner) { Stop-Kit 'The lock is still on. Try the staff menu on the TV (Take the lock off for good). Last way out: reset the stick with its button or in the settings.' }
    $left = @(Get-StillHidden $hidden)
    if ($left.Count -gt 0) { Stop-Kit "The lock is off, but the stick's own home screen did not come back ($($left -join ', ')). Do NOT remove the app. Reset the stick instead." }
    [void](Invoke-Shell 'settings delete global adb_allowed_connection_time')
    [void](Invoke-Shell 'sync')
    Say 'The lock is off. The stick works like before.' 'Green'
}

function Remove-Everything {
    Unlock-Stick
    if (Test-Installed) {
        if ((Invoke-Adb @('uninstall', $Pkg)) -notmatch 'Success') { Clear-HalfLock; [void](Invoke-Adb @('uninstall', $Pkg)) }
    }
    if (Test-Installed) { Stop-Kit 'The app is still on the stick. Try again.' }
    Say 'The app is gone from the stick.' 'Green'
}

# Types into whatever is selected on the TV. Sent as base64, so no character of a password can turn into a command.
function Send-Text([string]$Text) {
    if ($Text -match '[^\x20-\x7e]') { Say 'Only plain English letters, digits and signs can be sent. Nothing was typed.' 'Yellow'; return }
    # Android reads "%s" as a space, so those two go separately.
    foreach ($part in ($Text -csplit '(?<=%)(?=s)')) {
        $code = [Convert]::ToBase64String([Text.Encoding]::ASCII.GetBytes($part))
        $out = Invoke-Shell "IFS=; set -f; input text `$(echo $code | base64 -d)"
        if ($out) { Say 'The stick did not take it. Select the text box on the TV and try again.' 'Yellow'; return }
    }
    Say "Typed $($Text.Length) characters." 'Green'
}
function Use-Remote {
    Say 'This computer is now the remote. Look at the TV and click this window first.' 'Cyan'
    Say '  Arrows = move    Enter = OK    Backspace = back    H = home    W = open the Wi-Fi settings'
    Say '  V = type what you copied on this computer (it is not shown here)    D = delete one character    Q = done'
    $keys = @{ UpArrow = 19; DownArrow = 20; LeftArrow = 21; RightArrow = 22; Enter = 23; Backspace = 4; Escape = 4; H = 3; D = 67 }
    while ([Console]::KeyAvailable) { [void][Console]::ReadKey($true) }
    while ($true) {
        $key = "$([Console]::ReadKey($true).Key)"
        if ($key -eq 'Q') { return }
        $out = ''
        if ($keys.ContainsKey($key)) { $out = Invoke-Shell "input keyevent $($keys[$key])" }
        elseif ($key -eq 'W') { [void](Invoke-Shell 'am start -a android.settings.WIFI_SETTINGS') }
        elseif ($key -eq 'V') {
            $text = "$(Get-Clipboard -Raw)".Trim("`r", "`n")
            if ($text) { Send-Text $text } else { Say 'Nothing is copied on this computer yet.' 'Yellow' }
        }
        if ($out -match 'not found|offline|error') { Stop-Kit 'The stick is not connected any more. Start the kit again.' }
    }
}

# The TV as a window on this computer, with mouse and keyboard: scrcpy (Genymobile, Apache 2.0), unchanged, in the folder scrcpy.
function Close-Window {
    if ($script:Window -and -not $script:Window.HasExited) { try { $script:Window.Kill(); [void]$script:Window.WaitForExit(5000) } catch { Write-Log "window: $($_.Exception.Message)" } }
    $script:Window = $null
    # Into the cleaned log, and away: these two hold the number of the stick.
    foreach ($name in @('window.txt', 'window-errors.txt')) {
        $file = Join-Path $LogFolder $name
        if (-not (Test-Path -LiteralPath $file)) { continue }
        try { Write-Log "$name`: $(Get-Content -LiteralPath $file -Raw)" } catch { Write-Log "window: $($_.Exception.Message)" }
        # A helper of the window can hold the file a few seconds longer.
        for ($i = 0; $i -lt 12 -and (Test-Path -LiteralPath $file); $i++) { try { Remove-Item -LiteralPath $file -ErrorAction Stop } catch { Start-Sleep -Milliseconds 500 } }
        if (Test-Path -LiteralPath $file) { Write-Log "window: $name is still there" }
    }
}
function Show-Window {
    $exe = Join-Path (Join-Path $PSScriptRoot 'scrcpy') 'scrcpy.exe'
    if (-not (Test-Path -LiteralPath $exe)) { Stop-Kit 'The folder scrcpy is missing. Unpack the whole kit again.' }
    Close-Window
    if (-not (Test-Path -LiteralPath $LogFolder)) { [void](New-Item -ItemType Directory -Path $LogFolder) }
    $said = Join-Path $LogFolder 'window.txt'; $bad = Join-Path $LogFolder 'window-errors.txt'
    $env:ADB = $script:AdbExe
    $words = @('-s', $script:Serial, '--no-audio', '--max-size=1280', '--max-fps=30', '--legacy-paste', '--window-title=TachTach-stick')
    $script:Window = Start-Process -FilePath $exe -ArgumentList $words -NoNewWindow -PassThru -RedirectStandardOutput $said -RedirectStandardError $bad
    [void]$script:Window.Handle # Windows PowerShell only remembers how it ended when somebody asked for this
    Say 'Opening the TV in a window...'
    $there = $false
    for ($i = 0; $i -lt 50 -and -not $there -and -not $script:Window.HasExited; $i++) { Start-Sleep -Milliseconds 500; $there = @(@(Get-Content -LiteralPath $said -ErrorAction SilentlyContinue) -match 'Texture:|Renderer:').Count -gt 0 }
    if ($script:Window.HasExited) {
        $text = "$(Get-Content -LiteralPath $bad -Raw -ErrorAction SilentlyContinue)"
        Close-Window
        Stop-Kit "The window did not open. Choose 7 instead (the simple remote), and 9 to make a report for us.`n$(Get-Short $text)"
    }
    if ($there) { Say 'The window is open. This menu stays here.' 'Green' } else { Say 'The window takes long. If it does not come, choose 7 (the simple remote), then 9 for a report.' 'Yellow' }
    Say '  Arrows and Enter = the remote    Mouse = click    Right click = back    left Alt + H = home    Ctrl + V = paste'
    Say '  Close the window like any other. It makes a slow stick slower, so the speed test closes it.'
}

# ---- tests and the report ------------------------------------------------------------------------------------------------
$script:Results = @()
function Add-Result([string]$How, [string]$What, [string]$More = '') {
    $script:Results += ('{0,-5} {1}{2}' -f $How, $What, $(if ($More) { ": $More" } else { '' }))
    $color = 'Green'; if ($How -eq 'BAD') { $color = 'Red' } elseif ($How -ne 'OK') { $color = 'Yellow' }
    Say "  $($script:Results[-1])" $color
}
# What is in front on the TV: package/activity, or '' when the stick does not say.
function Get-Front {
    for ($i = 0; $i -lt 2; $i++) {
        if ((Invoke-Shell 'dumpsys activity activities 2>/dev/null | grep -E -m1 topResumedActivity\|mResumedActivity\|ResumedActivity:') -match '\su\d+ ([A-Za-z0-9_.]+/[A-Za-z0-9_.$]+)') { return $Matches[1] }
        Start-Sleep -Seconds 1
    }
    return ''
}
# A panel can lie over our screen without being "in front". Returns its name, or '' when the keys go to us (or nobody).
function Get-Cover {
    for ($i = 0; $i -lt 2; $i++) {
        $name = ''
        if ((Invoke-Shell 'dumpsys window 2>/dev/null | grep -m1 mCurrentFocus=Window') -match 'Window\{\S+ (?:u\d+ )?([^}]+)\}') { $name = $Matches[1] }
        if (-not $name -or $name -like "*$Pkg*") { return '' }
        Start-Sleep -Seconds 1
    }
    return $name
}
function Test-LockOn { return (Invoke-Shell 'dumpsys activity activities 2>/dev/null | grep -m1 mLockTaskModeState') -match 'LOCKED' }
# Waits until our screen is in front (and the lock is on, when it should be). Returns the seconds, or -1.
function Wait-Screen([int]$Seconds, [bool]$Locked) {
    $start = Get-Date
    while (((Get-Date) - $start).TotalSeconds -lt $Seconds) {
        if ((Get-Front) -like "$Pkg/*" -and (-not $Locked -or (Test-LockOn))) { return [int]((Get-Date) - $start).TotalSeconds }
        Start-Sleep -Seconds 1
    }
    return -1
}
function Wait-Page([int]$Seconds) {
    $start = Get-Date
    while (((Get-Date) - $start).TotalSeconds -lt $Seconds) {
        $s = Send-Order '--es order status'
        if ($s -match ' page=shown') { return [int]((Get-Date) - $start).TotalSeconds }
        Start-Sleep -Seconds 2
    }
    return -1
}
function Test-Buttons {
    # The numbers of Android's remote buttons. The app buttons (Netflix...) differ per remote, 188-191 are the usual ones.
    $all = [ordered]@{ 'Home' = 3; 'Back' = 4; 'Menu' = 82; 'Search' = 84; 'Settings' = 176; 'Recent apps' = 187; 'Assistant' = 219; 'Guide' = 172; 'Notifications' = 83; 'All apps' = 284; 'Input' = 178; 'App button 1' = 188; 'App button 2' = 189; 'App button 3' = 190; 'App button 4' = 191 }
    $bad = @()
    foreach ($name in $all.Keys) {
        [void](Invoke-Shell "input keyevent $($all[$name])")
        Start-Sleep -Milliseconds 1200
        $front = Get-Front
        if ($front -like "$Pkg/*") { $cover = Get-Cover; if ($cover) { $front = $cover; [void](Invoke-Shell 'input keyevent 4') } }
        if ($front -notlike "$Pkg/*" -or -not (Test-LockOn)) { $bad += "$name opened '$front'"; [void](Invoke-Shell "am start -n $Screen"); [void](Wait-Screen 20 $true) }
    }
    if ($bad.Count) { Add-Result 'BAD' 'No button gets out of the screen' ($bad -join '; ') } else { Add-Result 'OK' 'No button gets out of the screen' "$($all.Count) tried from the computer. Please try the real remote too, above all the microphone and Netflix." }
}
function Test-Speed([int]$Seconds) {
    Close-Window
    $answer = Send-Order "--es order speed --ei seconds $Seconds"
    if ($answer -ne 'MEASURING') { Add-Result 'SKIP' 'Speed' "the page is not on the screen ($answer)"; return }
    Say "  Measuring the speed for $Seconds seconds. Please don't touch the stick..."
    Start-Sleep -Seconds $Seconds
    for ($i = 0; $i -lt 8 -and $answer -eq 'MEASURING'; $i++) { Start-Sleep -Seconds 2; $answer = Send-Order '--es order speed' }
    if ($answer -notmatch 'fps=(\d+)') { Add-Result 'BAD' 'Speed' "no answer ($answer)"; return }
    $fps = [int]$Matches[1]
    $how = 'OK'; if ($fps -lt 40) { $how = 'BAD' } elseif ($fps -lt 50) { $how = 'WARN' }
    Add-Result $how 'Speed (60 is perfect, under 40 looks choppy)' $answer
}
# One command on the stick itself switches the Wi-Fi off and on again, so it comes back when only the computer is lost. When the
# stick loses its power in between, the note $Off is still there, and the next start of the kit switches the Wi-Fi on.
$Off = '/data/local/tmp/tachtach-wifi-off'
function Test-Online { return (Invoke-Shell 'dumpsys connectivity 2>/dev/null | grep -m1 Active.default.network') -match 'network: \d+' }
function Repair-Wifi { if ((Invoke-Shell "ls $Off 2>/dev/null") -match 'tachtach') { [void](Invoke-Shell "svc wifi enable; rm -f $Off"); Say 'The Wi-Fi was still off from a test. It is on again.' 'Yellow' } }
function Test-Wifi {
    if (-not (Test-Online)) { Add-Result 'SKIP' 'Internet gone and back' 'the stick has no internet right now'; return }
    [void](Invoke-Shell "nohup sh -c 'touch $Off; svc wifi disable; sleep 25; svc wifi enable; rm -f $Off' >/dev/null 2>&1 &")
    Say '  The Wi-Fi is off for 25 seconds. Do NOT unplug the stick now...'
    Start-Sleep -Seconds 4 # not longer: the app itself switches the Wi-Fi on again within 20 seconds
    if (Test-Online) { Add-Result 'SKIP' 'Internet gone and back' 'the stick stayed online (a network cable?), so nothing was tested'; Start-Sleep -Seconds 24; Repair-Wifi; return }
    if ((Get-Front) -like "$Pkg/*") { Add-Result 'OK' 'Our screen stays in front without internet' } else { Add-Result 'BAD' 'Our screen stays in front without internet' (Get-Front) }
    for ($i = 0; $i -lt 40 -and -not (Test-Online); $i++) { Start-Sleep -Seconds 2 }
    if (-not (Test-Online)) {
        [void](Invoke-Shell "svc wifi enable; rm -f $Off")
        Add-Result 'BAD' 'Online again by itself' 'not after more than a minute. The Wi-Fi was switched on once more, please look at the TV.'
        return
    }
    Add-Result 'OK' 'Online again by itself'
    if ((Wait-Page 120) -ge 0) { Add-Result 'OK' 'The page is on the screen when the internet is back' } else { Add-Result 'BAD' 'The page is on the screen when the internet is back' (Send-Order '--es order status') }
}
function Test-Restart {
    $over = $script:Serial -match ':\d+$'
    $locked = Test-Owner # what it should be, also when the lock is not working right now
    $count = Invoke-Shell 'settings get global boot_count' # goes up by one at every start
    $start = Get-Date
    [void](Invoke-Adb @('reboot'))
    Say '  The stick restarts now. Look at the TV: does anything else than its logo show up before our screen?'
    Start-Sleep -Seconds 15
    $seen = $false
    while (((Get-Date) - $start).TotalSeconds -lt 300) {
        if ($over) { [void](Invoke-Adb @('connect', $script:Serial)) }
        if ((Invoke-Shell 'getprop sys.boot_completed') -eq '1' -and (Invoke-Shell 'settings get global boot_count') -notin @($count, '')) { $seen = $true; if (-not $locked -or (Get-Front) -like "$Pkg/*") { break } }
        Start-Sleep -Seconds 2
    }
    if (-not $seen) { Add-Result $(if ($over) { 'SKIP' } else { 'BAD' }) 'Restart' "the computer did not find the stick again$(if ($over) { ' (normal over the Wi-Fi)' }). Look at the TV and tell us what it shows."; return }
    if (-not $locked) { Add-Result 'INFO' 'Restart' 'it started again. Our screen only opens by itself on a locked stick.'; return }
    $n = [int]((Get-Date) - $start).TotalSeconds
    $front = Get-Front
    if ($front -like "$Pkg/*") { Add-Result 'OK' 'Our screen opens by itself after a restart' "$n s after the restart began" } else { Add-Result 'BAD' 'Our screen opens by itself after a restart' "in front: $front" }
    if ((Wait-Screen 60 $true) -ge 0) { Add-Result 'OK' 'The lock is on again after a restart' } else { Add-Result 'BAD' 'The lock is on again after a restart' }
    # Android's own list of everything that was in front since the start.
    $list = @([regex]::Matches((Invoke-Shell 'logcat -d -b events | grep -E wm_resume_activity\|wm_set_resumed_activity'), '([A-Za-z0-9_.]+)/[A-Za-z0-9_.$]+') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
    $names = @([regex]::Matches((Invoke-Shell 'logcat -d -b events | grep -E wm_resume_activity\|wm_set_resumed_activity'), '(com\.android\.systemui/[A-Za-z0-9_.$]+)') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
    $other = @($list | Where-Object { $_ -ne $Pkg -and $_ -notin @('com.android.tv.settings', 'com.android.settings') })
    if ($list.Count) { if ($other.Count) { Add-Result 'BAD' 'Straight into our screen, nothing else on the way' "also in front: $($other -join ', ') ($($names -join ', '))" } else { Add-Result 'OK' 'Straight into our screen, nothing else on the way' } }
    $p = Wait-Page 180
    if ($p -ge 0) { Add-Result 'OK' 'The page is shown after a restart' "$([int]((Get-Date) - $start).TotalSeconds) s after the restart began" } else { Add-Result 'BAD' 'The page is shown after a restart' (Send-Order '--es order status') }
}
function Test-Stick {
    Repair-Wifi
    if (-not (Test-Installed)) { Stop-Kit 'First choose 1 (put the screen on the stick).' }
    $script:Results = @()
    $cable = $script:Serial -notmatch ':\d+$|\._adb'
    $restart = $cable; $wifi = $cable
    if (-not $Yes) {
        Say 'This takes about 3 minutes, with a restart about 6. The TV will jump around a little. Nothing is deleted or changed.'
        if ($cable) { $restart = (Read-Host 'Also restart the stick? Enter = yes, N = no').Trim() -notmatch '^[nN]' }
        else { $restart = (Read-Host 'Also restart the stick? Over the Wi-Fi this computer may lose it, then use a cable or the staff menu. Y = yes, Enter = no').Trim() -match '^[yY]' }
        if ($cable) { $wifi = (Read-Host 'Also switch its Wi-Fi off for 25 seconds? Enter = yes, N = no').Trim() -notmatch '^[nN]' }
    }
    $s = Send-Order '--es order status'
    if ($s -like 'NO-ANSWER*') { Add-Result 'BAD' 'The app answers' } else { Add-Result 'OK' 'The app answers' }
    [void](Invoke-Shell "am start -n $Screen")
    if ((Wait-Screen 30 $false) -ge 0) { Add-Result 'OK' 'Our screen is in front' } else { Add-Result 'BAD' 'Our screen is in front' (Get-Front) }
    $n = Wait-Page 90
    if ($n -ge 0) { Add-Result 'OK' 'The page is shown' } else { Add-Result 'BAD' 'The page is shown' (Send-Order '--es order status') }
    $locked = Test-LockOn
    for ($i = 0; $i -lt 8 -and -not $locked -and $s -match 'owner=true'; $i++) { Start-Sleep -Seconds 2; $locked = Test-LockOn }
    if ($locked) {
        Add-Result 'OK' 'The lock is on'
        Test-Buttons
        $before = Invoke-Shell "pidof $Pkg"
        [void](Invoke-Shell "am crash $Pkg")
        Start-Sleep -Seconds 3
        $n = Wait-Screen 45 $true
        if ((Invoke-Shell "pidof $Pkg") -eq $before) { Add-Result 'SKIP' 'Comes back by itself after a crash' 'the stick did not let the computer crash the app, so nothing was tested' }
        elseif ($n -ge 0) { Add-Result 'OK' 'Comes back by itself after a crash' "$($n + 3) s" } else { Add-Result 'BAD' 'Comes back by itself after a crash' (Get-Front) }
        [void](Wait-Page 90)
    } elseif ($s -match 'owner=true') { Add-Result 'BAD' 'The lock is on' 'the stick was locked with choice 2, but the lock does not work right now. The button and crash tests were left out.'
    } else { Add-Result 'INFO' 'The lock is not on' 'the button and crash tests need the lock, so they were left out' }
    Test-Speed 60
    if ($wifi) { Test-Wifi } elseif (-not $cable) { Add-Result 'SKIP' 'Internet gone and back' 'only on a USB cable' }
    if ($restart) { Test-Restart }
    Write-Report
}
function Add-StickParts($part) {
    & $part 'Status' (Send-Order '--es order status')
    $way = @(); foreach ($id in @(Get-OtherUsers)) { $way += "second Android user, $(Get-UserKind $id)" }
    $kinds = @(Get-AccountKinds); if ($kinds.Count) { $way += "account kinds: $($kinds -join ', ')" }
    if (Test-WifiFromSetup) { $way += 'the Wi-Fi was saved during setup' }
    & $part 'In the way of the lock' "$($way -join "`r`n")`r`nhome apps: $(@(Get-OtherHomes) -join ', ')"
    $facts = [ordered]@{
        'model' = 'getprop ro.product.manufacturer; getprop ro.product.model; getprop ro.product.device; getprop ro.build.id'
        'android' = 'getprop ro.build.version.release; getprop ro.build.version.security_patch; getprop ro.product.cpu.abi'
        'app' = "dumpsys package $Pkg | grep -E versionName\|lastUpdateTime"
        'web engine' = 'dumpsys webviewupdate | grep -i current'
        'memory' = 'head -3 /proc/meminfo'
        'our memory' = "dumpsys meminfo $Pkg | grep -E 'TOTAL (PSS|RSS)|TOTAL:'"
        'storage' = 'df -h /data | tail -1'
        'picture' = 'wm size; wm density; dumpsys display 2>/dev/null | grep -o -m1 -E renderFrameRate.[0-9.]+'
        'running since' = 'uptime; getprop sys.boot.reason'
        'heat' = 'dumpsys thermalservice | grep -o -E mValue=[0-9.]+..mType=[0-9]+..mName=[A-Za-z0-9_-]+ | sort -u | head -8'
        'wifi signal' = "cmd wifi status | grep -o -E '(RSSI|Link.speed|Frequency):.[-0-9]+' | head -3"
    }
    $lines = @(); foreach ($name in $facts.Keys) { $lines += ('{0,-14} {1}' -f $name, ((Invoke-Shell $facts[$name]) -replace '\s*\n\s*', ' | ')) }
    & $part 'The stick' ($lines -join "`r`n")
    $diary = Send-Order '--es order log'
    try { $diary = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String($diary)) } catch { $diary = "(no answer: $diary)" }
    & $part 'Diary of the app (newest at the bottom)' ((($diary -split "`n") | Select-Object -Last 150) -join "`r`n")
    & $part 'Why Android ended the app' (((Invoke-Shell "dumpsys activity exit-info $Pkg 2>/dev/null | grep -E timestamp=\|reason=\|description=") -split "`n" | Select-Object -First 24) -join "`r`n")
    # Cut short on the stick itself: the whole thing can be megabytes.
    & $part 'Android errors' (Invoke-Shell "logcat -d -v time -b main,crash,system TachTachTV:W AndroidRuntime:E chromium:E '*:S' | grep -v -E 'process_memory|file_io|process_snapshot' | tail -50 | cut -c1-300; logcat -d -v time -b crash | grep -E 'Cmdline:|signal |Abort message' | tail -12 | cut -c1-200")
}
# One text file to send to us, also copied. Every part goes through Protect-Text.
function Write-Report {
    Say 'Collecting the report...'
    $b = New-Object Text.StringBuilder
    $part = { param($Title, $Text) [void]$b.AppendLine("=== $Title ==="); [void]$b.AppendLine("$Text".Trim()); [void]$b.AppendLine('') }
    $tests = '(not run this time)'; if ($script:Results.Count) { $tests = $script:Results -join "`r`n" }
    & $part 'TachTach stick report' "$(Get-Date -Format 'yyyy-MM-dd HH:mm')  kit 7, PowerShell $($PSVersionTable.PSVersion), $([Environment]::OSVersion.VersionString)`r`nconnected by $(if ($script:Serial -match ':\d+$|\._adb') { 'Wi-Fi' } else { 'USB cable' }), adb $(if ((Invoke-Adb @('version')) -cmatch 'Version (\S+)') { $Matches[1] })"
    & $part 'Tests' $tests
    # The report matters most when the stick is in trouble, so no question to it may stop the report.
    $alive = $false
    for ($i = 0; $i -lt 3 -and -not $alive; $i++) { $alive = (Invoke-Shell 'echo stick-is-here') -match '(?m)^stick-is-here'; if (-not $alive) { Start-Sleep -Seconds 3 } }
    if ($alive) { try { Add-StickParts $part } catch { & $part 'The rest of the stick' "(stopped: $($_.Exception.Message))" } } else { & $part 'The stick' '(it does not answer the computer)' }
    $own = @(); if (Test-Path -LiteralPath $LogFile) { $own = @(Get-Content -LiteralPath $LogFile | Select-Object -Last 120) }
    & $part 'What the kit did' ($own -join "`r`n")
    $file = Join-Path $LogFolder ('TachTach-report-' + (Get-Date -Format 'yyyy-MM-dd-HHmm') + '.txt')
    $text = Protect-Text $b.ToString()
    if (-not (Test-Path -LiteralPath $LogFolder)) { [void](New-Item -ItemType Directory -Path $LogFolder) }
    [IO.File]::WriteAllText($file, $text)
    Say ''
    if ($script:Results.Count) { Say ("Result: {0} good, {1} bad, {2} other." -f @($script:Results | Where-Object { $_ -like 'OK*' }).Count, @($script:Results | Where-Object { $_ -like 'BAD*' }).Count, @($script:Results | Where-Object { $_ -notmatch '^(OK|BAD)' }).Count) }
    Say "The report: $file" 'Green'
    try { Set-Clipboard -Value $text; Say 'It is also copied: paste it into the chat with Ctrl + V. Links, codes, passwords and names were taken out, but have a look at it first.' } catch { Say 'Send us that file. Links, codes, passwords and names were taken out, but have a look at it first.' }
}

# adb stays running in the background. From our folder it would keep Windows from deleting the folder.
function Stop-OurAdb {
    Close-Window
    if (-not $script:AdbExe -or -not $script:AdbExe.StartsWith($PSScriptRoot, [StringComparison]::OrdinalIgnoreCase)) { return }
    $script:Serial = ''
    [void](Invoke-Adb @('kill-server'))
}

function Start-Kit {
    Say 'TachTach TV stick kit - TEST version' 'Cyan'
    $script:AdbExe = Get-Adb
    [void](Invoke-Adb @('start-server'))
    Connect-Stick
    $sdk = 0; [void][int]::TryParse((Invoke-Shell 'getprop ro.build.version.sdk'), [ref]$sdk)
    Say ("Connected: {0} {1}, Android {2}" -f (Invoke-Shell 'getprop ro.product.manufacturer'), (Invoke-Shell 'getprop ro.product.model'), (Invoke-Shell 'getprop ro.build.version.release')) 'Green'
    if ($sdk -lt 1) { Stop-Kit 'The stick does not answer. Start the kit again.' }
    if ($sdk -lt 28) { Stop-Kit 'This stick is too old (Android 9 or newer is needed).' }
    Wait-Ready
    Repair-Wifi
    if ((Invoke-Shell 'pm list features') -notmatch 'android\.software\.leanback|android\.hardware\.type\.television') { Stop-Kit 'This is not a TV device (a phone or tablet?). Nothing was changed on it. Unplug it and start the kit again.' }
}

function Invoke-Step([scriptblock]$Step) {
    try { & $Step | Out-Null; return $true } catch {
        $text = "$($_.Exception.Message)"
        if ($text -like 'TT:*') { $text = $text.Substring(3) } else { $text = "Something unexpected went wrong: $text" }
        Say ''; Say $text 'Red'
        Write-Log "at: $($_.InvocationInfo.PositionMessage)"
        return $false
    }
}

$script:AdbExe = ''
if (-not (Invoke-Step { Start-Kit })) { Say "What the kit did is in $LogFile - send us that file if you need help."; Stop-OurAdb; exit 1 }
while ($true) {
    $what = $Do
    if (-not $what) {
        Say ''
        Say '  1  Put the screen on the stick (no lock, everything else keeps working)'
        Say '  2  Lock the stick to the screen'
        Say '  3  Check it'
        Say '  4  Take the lock off'
        Say '  5  Remove everything of TachTach from the stick'
        Say '  6  Show the TV in a window here, with mouse and keyboard'
        Say '  7  Simple remote (arrows, and paste a password), if the window does not work'
        Say '  8  Test the stick and make a report'
        Say '  9  Only make a report (when something went wrong)'
        Say '  0  Stop'
        $what = (Read-Host 'Choose').Trim()
    }
    if ($what -eq '0') { Stop-OurAdb; Say 'You can delete this folder now. The screen stays on the stick.'; exit 0 }
    $ok = Invoke-Step {
        switch ($what) {
            '1' { Install-Screen }
            '2' { Lock-Stick }
            '3' { Show-Status }
            '4' { Unlock-Stick }
            '5' { Remove-Everything }
            '6' { Show-Window }
            '7' { Use-Remote }
            '8' { Test-Stick }
            '9' { Write-Report }
            default { Say 'Choose 0 to 9.' }
        }
    }
    if ($Do) { Stop-OurAdb; if ($ok) { exit 0 } else { exit 1 } }
}
