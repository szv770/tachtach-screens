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

function Say([string]$Text, [string]$Color = 'White') { Write-Host $Text -ForegroundColor $Color }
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
    if ($script:Serial) { $all = @('-s', $script:Serial) + $Words }
    return ((& $script:AdbExe @all 2>&1 | ForEach-Object { "$_" } | Where-Object { $_ -ne 'System.Management.Automation.RemoteException' }) -join "`n").Trim()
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
        Say 'Which screen? Admin > Health > Live link: switch it on and paste the whole link here (https://.../live/...).'
        $link = (Read-Host 'Live link').Trim()
    }
    $pin = New-Pin
    $b64 = [Convert]::ToBase64String([Text.Encoding]::UTF8.GetBytes($link))
    $answer = Send-Order "--es order setup --es address $b64 --es pin $pin"
    if ($answer -eq 'BAD-ADDRESS') { Stop-Kit 'That is not a link that starts with https://' }
    if ($answer -ne 'SAVED') { Stop-Kit "The app did not take the settings: $answer" }
    [void](Invoke-Shell "am start -n $Screen")
    [void](Invoke-Shell 'sync')
    Say ''
    Say 'The screen is opening on the TV.' 'Green'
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
    return (Invoke-Shell 'dumpsys wifi | grep -c "cname=com.google.android.tungsten.setupwraith"') -match '^\s*[1-9]'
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

# adb stays running in the background. From our folder it would keep Windows from deleting the folder.
function Stop-OurAdb {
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
    if ((Invoke-Shell 'pm list features') -notmatch 'android\.software\.leanback|android\.hardware\.type\.television') { Stop-Kit 'This is not a TV device (a phone or tablet?). Nothing was changed on it. Unplug it and start the kit again.' }
}

function Invoke-Step([scriptblock]$Step) {
    try { & $Step | Out-Null; return $true } catch {
        $text = "$($_.Exception.Message)"
        if ($text -like 'TT:*') { $text = $text.Substring(3) } else { $text = "Something unexpected went wrong: $text" }
        Say ''; Say $text 'Red'
        return $false
    }
}

$script:AdbExe = ''
if (-not (Invoke-Step { Start-Kit })) { Stop-OurAdb; exit 1 }
while ($true) {
    $what = $Do
    if (-not $what) {
        Say ''
        Say '  1  Put the screen on the stick (no lock, everything else keeps working)'
        Say '  2  Lock the stick to the screen'
        Say '  3  Check it'
        Say '  4  Take the lock off'
        Say '  5  Remove everything of TachTach from the stick'
        Say '  6  Use the stick from this computer (arrows, and paste a password)'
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
            '6' { Use-Remote }
            default { Say 'Choose 0 to 6.' }
        }
    }
    if ($Do) { Stop-OurAdb; if ($ok) { exit 0 } else { exit 1 } }
}
