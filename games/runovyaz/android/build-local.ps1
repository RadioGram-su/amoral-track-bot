<#
  Локальная сборка APK «Руновязь (Opus)» на Windows.

  Запуск (из любой папки):
    powershell -NoProfile -ExecutionPolicy Bypass -File <путь>\runovyaz\android\build-local.ps1

  Что делает:
    1. Находит Android SDK (ANDROID_HOME, ANDROID_SDK_ROOT, %LOCALAPPDATA%\Android\Sdk, C:\Android\Sdk)
       или берёт путь из параметра -Sdk.
    2. Находит JDK 17+ (JAVA_HOME, JBR из Android Studio, java в PATH) или берёт параметр -Jdk.
    3. Пишет android\local.properties (с \uXXXX-экранированием, если в пути есть кириллица).
    4. Если в пути к проекту есть не-ASCII символы (AGP на Windows с ними падает),
       копирует web\ и android\ во временную ASCII-папку и собирает там.
    5. gradlew.bat --no-daemon assembleRelease, копирует APK в runovyaz\dist\runovyaz-opus.apk.

  Совместим с Windows PowerShell 5.1 и PowerShell 7.
#>
[CmdletBinding()]
param(
  [string]$Sdk = '',
  [string]$Jdk = '',
  [string]$BuildRoot = ''
)
$ErrorActionPreference = 'Stop'

function Write-Step([string]$msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Test-NonAscii([string]$s) { return ($s -match '[^\u0000-\u007F]') }
function ConvertTo-PropValue([string]$s) {
  # java.util.Properties читает файл в ISO-8859-1: не-ASCII символы пишем как \uXXXX
  $sb = New-Object System.Text.StringBuilder
  foreach ($ch in $s.ToCharArray()) {
    $code = [int][char]$ch
    if ($code -gt 127) { [void]$sb.Append(('\u{0:x4}' -f $code)) }
    elseif ($ch -eq '\') { [void]$sb.Append('/') }
    else { [void]$sb.Append($ch) }
  }
  return $sb.ToString()
}
function Get-JavaMajor([string]$javaExe) {
  # «java -version» пишет в stderr; в PS 5.1 это даёт ErrorRecord — временно снимаем Stop
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = (& $javaExe -version 2>&1 | ForEach-Object { "$_" }) -join "`n" } catch { $out = '' }
  $ErrorActionPreference = $prev
  if ($out -match 'version "(\d+)(\.(\d+))?') {
    $major = [int]$Matches[1]
    if ($major -eq 1 -and $Matches[3]) { $major = [int]$Matches[3] }  # старый формат 1.8
    return $major
  }
  return 0
}

$androidDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $androidDir
if (-not (Test-Path (Join-Path $root 'web\index.html'))) {
  throw "Не найден $root\web\index.html. Папки web\ и android\ должны лежать рядом внутри runovyaz\ (sourceSets ссылается на ../../web)."
}

# ---------- 1. Android SDK ----------
Write-Step 'Ищу Android SDK'
$sdkCandidates = @($Sdk, $env:ANDROID_HOME, $env:ANDROID_SDK_ROOT)
if ($env:LOCALAPPDATA) { $sdkCandidates += (Join-Path $env:LOCALAPPDATA 'Android\Sdk') }
$sdkCandidates += @('C:\Android\Sdk', 'C:\Android\sdk', 'D:\Android\Sdk')
$sdkDir = $null
foreach ($c in $sdkCandidates) {
  if ($c -and (Test-Path (Join-Path $c 'platforms'))) { $sdkDir = (Resolve-Path $c).Path; break }
}
if (-not $sdkDir) {
  throw ('Android SDK не найден. Укажите путь: -Sdk "C:\...\Android\Sdk" (или переменную ANDROID_HOME). ' +
         'Нужны пакеты platforms;android-35 и build-tools;35.0.0. Подсказка: путь к SDK есть в local.properties других Android-проектов на этом ПК.')
}
Write-Host "    SDK: $sdkDir"
if (-not (Test-Path (Join-Path $sdkDir 'platforms\android-35'))) {
  $sdkm = Join-Path $sdkDir 'cmdline-tools\latest\bin\sdkmanager.bat'
  if (Test-Path $sdkm) {
    Write-Step 'Ставлю platforms;android-35 и build-tools;35.0.0 через sdkmanager'
    & $sdkm 'platforms;android-35' 'build-tools;35.0.0'
  } else {
    Write-Warning 'Нет platforms\android-35 и нет sdkmanager. Gradle попробует докачать пакет сам, если лицензии SDK приняты.'
  }
}
if (-not (Test-Path (Join-Path $sdkDir 'licenses\android-sdk-license'))) {
  Write-Warning "Лицензии SDK не приняты: если сборка упадёт с «licences not accepted», запустите `"$sdkDir\cmdline-tools\latest\bin\sdkmanager.bat`" --licenses"
}

# ---------- 2. JDK 17+ ----------
Write-Step 'Ищу JDK 17+'
$jdkCandidates = @($Jdk, $env:JAVA_HOME,
  'C:\Program Files\Android\Android Studio\jbr',
  'C:\Program Files\Android\Android Studio\jre')
if ($env:LOCALAPPDATA) { $jdkCandidates += (Join-Path $env:LOCALAPPDATA 'Programs\Android Studio\jbr') }
$javaHome = $null
foreach ($c in $jdkCandidates) {
  if ($c -and (Test-Path (Join-Path $c 'bin\java.exe'))) {
    if ((Get-JavaMajor (Join-Path $c 'bin\java.exe')) -ge 17) { $javaHome = $c; break }
  }
}
if (-not $javaHome) {
  $javaCmd = Get-Command java -ErrorAction SilentlyContinue
  if ($javaCmd -and (Get-JavaMajor $javaCmd.Source) -ge 17) {
    $javaHome = Split-Path -Parent (Split-Path -Parent $javaCmd.Source)
  }
}
if (-not $javaHome) { throw 'Не найден JDK 17 или новее. Укажите -Jdk "C:\...\jdk-17" или поставьте Android Studio (в ней есть JBR).' }
$env:JAVA_HOME = $javaHome
$env:Path = (Join-Path $javaHome 'bin') + ';' + $env:Path
Write-Host "    JAVA_HOME: $javaHome"

# ---------- 3. Папка сборки (AGP на Windows не любит не-ASCII пути) ----------
$buildRootDir = $root
if (Test-NonAscii $root) {
  if (-not $BuildRoot) { $BuildRoot = Join-Path $env:SystemDrive 'runovyaz-build' }
  Write-Step "В пути есть не-ASCII символы — собираю в $BuildRoot"
  if (Test-Path $BuildRoot) { Remove-Item -Recurse -Force $BuildRoot }
  New-Item -ItemType Directory -Force -Path $BuildRoot | Out-Null
  Copy-Item -Recurse -Force (Join-Path $root 'web') (Join-Path $BuildRoot 'web')
  Copy-Item -Recurse -Force $androidDir (Join-Path $BuildRoot 'android')
  foreach ($junk in @('.gradle', 'build', 'app\build', 'local.properties')) {
    $p = Join-Path $BuildRoot ('android\' + $junk)
    if (Test-Path $p) { Remove-Item -Recurse -Force $p }
  }
  $buildRootDir = $BuildRoot
}
if ((Test-NonAscii $env:USERPROFILE) -and -not $env:GRADLE_USER_HOME) {
  $env:GRADLE_USER_HOME = Join-Path $env:SystemDrive 'gradle-home'
  Write-Host "    Профиль пользователя с не-ASCII символами — GRADLE_USER_HOME=$($env:GRADLE_USER_HOME)"
}
$buildAndroid = Join-Path $buildRootDir 'android'
Set-Content -Path (Join-Path $buildAndroid 'local.properties') -Value ('sdk.dir=' + (ConvertTo-PropValue $sdkDir)) -Encoding ASCII
Write-Host "    local.properties: sdk.dir=$(ConvertTo-PropValue $sdkDir)"

# ---------- 4. Сборка ----------
Write-Step 'gradlew.bat --no-daemon assembleRelease (первый запуск скачает Gradle 8.14.3 и Android Gradle Plugin)'
Push-Location $buildAndroid
try {
  & (Join-Path $buildAndroid 'gradlew.bat') --no-daemon assembleRelease
  if ($LASTEXITCODE -ne 0) { throw "Gradle завершился с кодом $LASTEXITCODE" }
} finally { Pop-Location }

$apk = Join-Path $buildAndroid 'app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Path $apk)) { throw "APK не найден: $apk" }
$dist = Join-Path $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$out = Join-Path $dist 'runovyaz-opus.apk'
Copy-Item -Force $apk $out
$size = [math]::Round((Get-Item $out).Length / 1KB)
Write-Step "Готово: $out ($size КБ)"
