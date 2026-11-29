<#
  Локальная сборка APK «Руновязь (Opus)» на Windows.

  Запуск (из PowerShell или из Git Bash — пути пишите с прямыми слэшами C:/..., они работают в обоих):
    powershell -NoProfile -ExecutionPolicy Bypass -File "./games/runovyaz/android/build-local.ps1"
  Параметры (все необязательные):
    -Sdk "C:/.../Android/Sdk"   путь к Android SDK (корень, в нём папка platforms)
    -Jdk "C:/.../jdk-21"        папка JDK 17–24 (в ней bin/java.exe) (Gradle 8.14.3 не запускается на Java 25+)
    -BuildRoot C:/rvb           собирать в отдельной ASCII-папке: новой, пустой или созданной этим
                                скриптом раньше (помечена файлом .runovyaz-build); её содержимое
                                удаляется перед сборкой, чужую непустую папку скрипт не тронет.

  Что делает:
    1. Находит JDK 17–24: -Jdk, JBR из Android Studio, JAVA_HOME, C:\Program Files\*\jdk-*,
       %USERPROFILE%\.jdks, java из PATH (настоящий java.home спрашивает у самой JVM).
    2. Находит Android SDK: -Sdk, ANDROID_HOME/ANDROID_SDK_ROOT (процесс, пользователь, система),
       %LOCALAPPDATA%\Android\Sdk, C:\Android\Sdk и др. Если нет platforms;android-35 или
       build-tools;34.0.0 (их использует AGP 8.7.3), ставит их через sdkmanager.
    3. Если в пути к проекту есть не-ASCII символы (AGP на Windows с ними падает) или задан
       -BuildRoot, копирует web\ и android\ туда и собирает там.
    4. Пишет local.properties (кириллица в пути к SDK -> \uXXXX), запускает
       gradlew.bat --no-daemon assembleRelease и кладёт APK в <runovyaz>\dist\runovyaz-opus.apk.

  Первый запуск качает Gradle 8.14.3 и Android Gradle Plugin (сотни МБ) и идёт 3–10 минут.
  Совместим с Windows PowerShell 5.1 и PowerShell 7. Файл сохранён в UTF-8 с BOM — не убирайте BOM:
  без него PowerShell 5.1 читает кириллицу как cp1251 и ломается на буквах «Г» и «Д».
#>
[CmdletBinding()]
param(
  [string]$Sdk = '',
  [string]$Jdk = '',
  [string]$BuildRoot = ''
)
$ErrorActionPreference = 'Stop'
# При перенаправленном выводе (так скрипт запускает Claude Code) PowerShell пишет в OEM cp866 —
# переключаемся на UTF-8, чтобы русские сообщения читались.
try { [Console]::OutputEncoding = New-Object System.Text.UTF8Encoding $false } catch { }
$OutputEncoding = New-Object System.Text.UTF8Encoding $false

function Write-Step([string]$msg) { Write-Host "==> $msg" -ForegroundColor Cyan }
function Test-NonAscii([string]$s) { return ($s -match '[^\u0000-\u007F]') }
function Get-FullPath([string]$p) {
  if (-not $p) { return '' }
  $p = $p.Trim().Trim('"').Replace('/', '\')
  if ($p -match '^[A-Za-z]:(?!\\)') { throw "Путь «$p» без «\» после буквы диска: в Git Bash C:\rvb без кавычек превращается в C:rvb. Пишите C:/rvb или 'C:\rvb'." }
  return $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($p).TrimEnd('\')
}
function Join-Safe([string]$base, [string]$child) {
  # Join-Path в PS 5.1 бросает DriveNotFound на несуществующем диске — склеиваем строкой
  if (-not $base) { return $null }
  $b = $base.Trim().Trim('"').TrimEnd('\')
  if (-not $b) { return $null }
  return $b + '\' + $child
}
function Test-Exists([string]$p) { return ($p -and (Test-Path -LiteralPath $p -ErrorAction SilentlyContinue)) }
function ConvertTo-PropValue([string]$s) {
  # java.util.Properties читает файл в ISO-8859-1: не-ASCII символы пишем как \uXXXX, «\» -> «/»
  $sb = New-Object System.Text.StringBuilder
  foreach ($ch in $s.ToCharArray()) {
    $code = [int][char]$ch
    if ($code -gt 127) { [void]$sb.Append(('\u{0:x4}' -f $code)) }
    elseif ($ch -eq '\') { [void]$sb.Append('/') }
    else { [void]$sb.Append($ch) }
  }
  return $sb.ToString()
}
function Invoke-Native([string]$exe, [string[]]$argv, [string]$stdin) {
  # Нативные команды пишут предупреждения в stderr; в PS 5.1 при перенаправлении под 'Stop'
  # это становится NativeCommandError и обрывает скрипт. Поэтому временно 'Continue'.
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    $toText = { if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.Exception.Message } else { "$_" } }
    if ($stdin) { $stdin | & $exe @argv 2>&1 | ForEach-Object $toText | Where-Object { $_ -notmatch '^\s*\[[=\s]*\]\s*\d+%' } | Write-Host }
    else { & $exe @argv 2>&1 | ForEach-Object $toText | Write-Host }
    $code = $LASTEXITCODE
  } finally { $ErrorActionPreference = $prev }
  return $code
}
function Get-JavaInfo([string]$javaExe) {
  # Возвращает @{ Major = N; Home = '<настоящий java.home>' } или $null
  $prev = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try { $out = (& $javaExe -XshowSettings:properties -version 2>&1 | ForEach-Object { if ($_ -is [System.Management.Automation.ErrorRecord]) { $_.Exception.Message } else { "$_" } }) -join "`n" } catch { $out = '' }
  finally { $ErrorActionPreference = $prev }
  $major = 0
  if ($out -match 'version "(\d+)(\.(\d+))?') {
    $major = [int]$Matches[1]
    if ($major -eq 1 -and $Matches[3]) { $major = [int]$Matches[3] }   # старый формат 1.8
  }
  $jhome = ''   # не $home: это встроенная read-only переменная $HOME
  if ($out -match '(?m)^\s*java\.home = (.+?)\s*$') { $jhome = $Matches[1] }
  if ($major -eq 0) { return $null }
  return @{ Major = $major; Home = $jhome }
}

$androidDir = Split-Path -Parent $MyInvocation.MyCommand.Path
$root = Split-Path -Parent $androidDir
if (-not (Test-Exists (Join-Safe $root 'web\index.html'))) {
  throw "Не найден $root\web\index.html. Папки web\ и android\ должны лежать рядом внутри папки игры (Android-проект подключает ../../web)."
}
$Sdk = Get-FullPath $Sdk; $Jdk = Get-FullPath $Jdk; $BuildRoot = Get-FullPath $BuildRoot
if ($Jdk -and -not (Test-Exists (Join-Safe $Jdk 'bin\java.exe'))) { throw "-Jdk «$Jdk»: нет bin\java.exe. Укажите саму папку JDK (в ней лежит bin\java.exe), без версии и пояснений." }
if ($Sdk -and -not (Test-Exists (Join-Safe $Sdk 'platforms'))) { throw "-Sdk «$Sdk»: нет папки platforms. Нужен корень Android SDK — sdk.dir без экранирования (C\:\\ -> C:\, \uXXXX -> буква)." }

# ---------- 1. JDK 17–24 ----------
Write-Step 'Ищу JDK 17–24 (Gradle 8.14.3 не запускается на Java 25+)'
$jdkCandidates = @($Jdk, 'C:\Program Files\Android\Android Studio\jbr', 'C:\Program Files\Android\Android Studio\jre')
if ($env:LOCALAPPDATA) { $jdkCandidates += (Join-Safe $env:LOCALAPPDATA 'Programs\Android Studio\jbr') }
$jdkCandidates += $env:JAVA_HOME
foreach ($dir in @('C:\Program Files\Eclipse Adoptium', 'C:\Program Files\Microsoft', 'C:\Program Files\Java', 'C:\Program Files\Zulu', 'C:\Program Files\Amazon Corretto', (Join-Safe $env:USERPROFILE '.jdks'))) {
  if (Test-Exists $dir) {
    $jdkCandidates += @(Get-ChildItem -LiteralPath $dir -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | ForEach-Object { $_.FullName })
  }
}
$javaHome = $null
$rejected = @()
$seen = @{}
foreach ($c in $jdkCandidates) {
  if (-not $c) { continue }
  $k = $c.Trim().Trim('"').TrimEnd('\').ToLowerInvariant()
  if ($seen.ContainsKey($k)) { continue }
  $seen[$k] = 1
  $exe = Join-Safe $c 'bin\java.exe'
  if (-not (Test-Exists $exe)) { continue }
  $info = Get-JavaInfo $exe
  if ($info -and $info.Major -ge 17 -and $info.Major -le 24) { $javaHome = $c.Trim().Trim('"').TrimEnd('\'); break }
  $rejected += "$c (Java $(if ($info) { $info.Major } else { '?' }))"
}
if (-not $javaHome) {
  $javaCmd = Get-Command java -ErrorAction SilentlyContinue
  if ($javaCmd) {
    $info = Get-JavaInfo $javaCmd.Source
    # java.exe из PATH бывает ссылкой или шимом (Oracle javapath, scoop) — берём java.home у самой JVM
    if ($info -and $info.Major -ge 17 -and $info.Major -le 24 -and (Test-Exists (Join-Safe $info.Home 'bin\java.exe'))) { $javaHome = $info.Home }
    else { $rejected += "$($javaCmd.Source) (Java $(if ($info) { $info.Major } else { '?' }))" }
  }
}
if (-not $javaHome) {
  $why = if ($rejected.Count) { ' Отклонены: ' + ($rejected -join '; ') + '.' } else { '' }
  throw ('Не найден JDK 17–24 (Gradle 8.14.3 не запускается на Java 25+, ошибка «Unsupported class file major version 69»).' + $why +
         ' Укажите -Jdk на JDK 17 или 21 (подходит JBR из Android Studio версии ≤ 24) или поставьте: winget install EclipseAdoptium.Temurin.21.JDK')
}
foreach ($r in $rejected) { Write-Warning "Пропущен JDK: $r" }
$env:JAVA_HOME = $javaHome
$env:Path = (Join-Safe $javaHome 'bin') + ';' + $env:Path
Write-Host "    JAVA_HOME: $javaHome"

# ---------- 2. Android SDK ----------
Write-Step 'Ищу Android SDK'
$sdkCandidates = @($Sdk, $env:ANDROID_HOME, $env:ANDROID_SDK_ROOT,
  [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'User'), [Environment]::GetEnvironmentVariable('ANDROID_HOME', 'Machine'),
  [Environment]::GetEnvironmentVariable('ANDROID_SDK_ROOT', 'User'), [Environment]::GetEnvironmentVariable('ANDROID_SDK_ROOT', 'Machine'))
if ($env:LOCALAPPDATA) { $sdkCandidates += (Join-Safe $env:LOCALAPPDATA 'Android\Sdk') }
if ($env:USERPROFILE) { $sdkCandidates += @((Join-Safe $env:USERPROFILE 'android-sdk'), (Join-Safe $env:USERPROFILE 'AppData\Local\Android\Sdk')) }
$sdkCandidates += @('C:\Android\Sdk', 'C:\android-sdk', 'D:\Android\Sdk', 'C:\Program Files (x86)\Android\android-sdk')
$sdkDir = $null
foreach ($c in $sdkCandidates) {
  if (Test-Exists (Join-Safe $c 'platforms')) { $sdkDir = (Resolve-Path -LiteralPath $c.Trim().Trim('"')).ProviderPath.TrimEnd('\'); break }
}
if (-not $sdkDir) {
  throw ('Android SDK не найден. Укажите путь: -Sdk "C:\...\Android\Sdk" (или ANDROID_HOME). ' +
         'Подсказка: путь к SDK есть в sdk.dir файла local.properties другого Android-проекта на этом ПК (снимите экранирование: «C\:\\» -> «C:\», \uXXXX -> буква).')
}
Write-Host "    SDK: $sdkDir"
# AGP при расхождении ANDROID_HOME и ANDROID_SDK_ROOT падает — оставляем один, согласованный
$env:ANDROID_HOME = $sdkDir
Remove-Item Env:ANDROID_SDK_ROOT -ErrorAction SilentlyContinue
$need = @()
if (-not (Test-Exists (Join-Safe $sdkDir 'platforms\android-35'))) { $need += 'platforms;android-35' }
if (-not (Test-Exists (Join-Safe $sdkDir 'build-tools\34.0.0'))) { $need += 'build-tools;34.0.0' }
if ($need.Count) {
  # только cmdline-tools: старый tools\bin\sdkmanager не запускается на Java 17+
  $sdkm = @('latest') + @(Get-ChildItem -LiteralPath (Join-Safe $sdkDir 'cmdline-tools') -Directory -ErrorAction SilentlyContinue | Sort-Object Name -Descending | ForEach-Object { $_.Name }) |
    ForEach-Object { Join-Safe $sdkDir ('cmdline-tools\' + $_ + '\bin\sdkmanager.bat') } | Where-Object { Test-Exists $_ } | Select-Object -First 1
  if ($sdkm) {
    Write-Step ('Доставляю в SDK: ' + ($need -join ', ') + ' (на вопросы о лицензиях этих пакетов отвечаю «y»)')
    $yes = (1..30 | ForEach-Object { 'y' }) -join "`n"   # ответы на вопросы о лицензиях
    $code = Invoke-Native $sdkm $need $yes
    if ($code -ne 0) { Write-Warning "sdkmanager завершился с кодом $code — Gradle попробует докачать пакеты сам" }
  } else {
    Write-Warning ('Нет пакетов ' + ($need -join ', ') + ' и нет sdkmanager. Gradle попробует докачать их сам, если лицензии SDK приняты.')
  }
}
if (-not (Test-Exists (Join-Safe $sdkDir 'licenses\android-sdk-license'))) {
  Write-Warning "Лицензии SDK не приняты: если сборка упадёт с «licences not accepted», пусть пользователь в своём окне запустит `"$sdkDir\cmdline-tools\latest\bin\sdkmanager.bat`" --licenses (команда интерактивная)"
}

# ---------- 3. Папка сборки (AGP на Windows не любит не-ASCII пути) ----------
$buildRootDir = $root
if ($BuildRoot -or (Test-NonAscii $root)) {
  if (-not $BuildRoot) { $BuildRoot = $env:SystemDrive + '\runovyaz-build' }
  if (Test-NonAscii $BuildRoot) { throw "-BuildRoot $BuildRoot тоже содержит не-ASCII символы. Укажите, например, -BuildRoot C:/rvb" }
  if (($root + '\').StartsWith($BuildRoot + '\', [System.StringComparison]::OrdinalIgnoreCase)) {
    throw "-BuildRoot $BuildRoot содержит сам проект ($root). Укажите отдельную новую папку, например -BuildRoot C:/rvb."
  }
  $marker = Join-Safe $BuildRoot '.runovyaz-build'
  Write-Step "Собираю в отдельной папке $BuildRoot"
  if (Test-Exists $BuildRoot) {
    $first = Get-ChildItem -LiteralPath $BuildRoot -Force -ErrorAction SilentlyContinue | Select-Object -First 1
    if ($first -and -not (Test-Exists $marker)) {
      throw "Папка $BuildRoot не пуста и создана не этим скриптом — удалять её не буду. Укажите -BuildRoot с новой или пустой папкой, например C:/rvb."
    }
    Remove-Item -LiteralPath $BuildRoot -Recurse -Force
  }
  New-Item -ItemType Directory -Force -Path $BuildRoot | Out-Null
  New-Item -ItemType File -Force -Path $marker | Out-Null
  Copy-Item -LiteralPath (Join-Safe $root 'web') -Destination (Join-Safe $BuildRoot 'web') -Recurse -Force
  Copy-Item -LiteralPath $androidDir -Destination (Join-Safe $BuildRoot 'android') -Recurse -Force
  foreach ($junk in @('.gradle', 'build', 'app\build', 'local.properties')) {
    $p = Join-Safe $BuildRoot ('android\' + $junk)
    if (Test-Exists $p) { Remove-Item -LiteralPath $p -Recurse -Force }
  }
  $buildRootDir = $BuildRoot
}
if ((Test-NonAscii $env:USERPROFILE) -and -not $env:GRADLE_USER_HOME) {
  $env:GRADLE_USER_HOME = $env:SystemDrive + '\gradle-home'
  New-Item -ItemType Directory -Force -Path $env:GRADLE_USER_HOME | Out-Null
  Write-Host "    Профиль пользователя с не-ASCII символами — GRADLE_USER_HOME=$($env:GRADLE_USER_HOME)"
  # прокси (systemProp.* от Android Studio) и зеркала репозиториев живут в %USERPROFILE%\.gradle — переносим их
  $copied = @()
  foreach ($f in @('gradle.properties', 'init.gradle', 'init.gradle.kts', 'init.d')) {
    $from = Join-Safe $env:USERPROFILE ('.gradle\' + $f); $to = Join-Safe $env:GRADLE_USER_HOME $f
    if ((Test-Exists $from) -and -not (Test-Exists $to)) { Copy-Item -LiteralPath $from -Destination $to -Recurse -Force; $copied += $f }
  }
  if ($copied.Count) { Write-Host ('    Из %USERPROFILE%\.gradle скопированы: ' + ($copied -join ', ')) }
}
$buildAndroid = Join-Safe $buildRootDir 'android'
$prop = 'sdk.dir=' + (ConvertTo-PropValue $sdkDir)
Set-Content -LiteralPath (Join-Safe $buildAndroid 'local.properties') -Value $prop -Encoding ASCII
Write-Host "    local.properties: $prop"

# ---------- 4. Сборка ----------
Write-Step 'gradlew.bat --no-daemon assembleRelease (первый запуск: 3–10 минут, качает Gradle и AGP)'
Push-Location -LiteralPath $buildAndroid
try { $code = Invoke-Native (Join-Safe $buildAndroid 'gradlew.bat') @('--no-daemon', 'assembleRelease') $null }
finally { Pop-Location }
if ($code -ne 0) { throw "Gradle завершился с кодом $code (подробности выше)" }

$apk = Join-Safe $buildAndroid 'app\build\outputs\apk\release\app-release.apk'
if (-not (Test-Exists $apk)) { throw "APK не найден: $apk" }
$dist = Join-Safe $root 'dist'
New-Item -ItemType Directory -Force -Path $dist | Out-Null
$out = Join-Safe $dist 'runovyaz-opus.apk'
Copy-Item -LiteralPath $apk -Destination $out -Force
$size = [math]::Round((Get-Item -LiteralPath $out).Length / 1KB)
Write-Step "Готово: $out ($size КБ)"
