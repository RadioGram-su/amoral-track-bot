# Руновязь: перенос на ПК и локальная сборка APK

Инструкция для сессии Claude Code на компьютере пользователя (проект `mgrmga-launch`) или для человека. Облачная сессия, где делалась игра, собрать APK не может: у неё нет доступа к Google Maven и Android SDK. На ПК, где уже собирались APK (например, «Снос»), сборка делается одной командой.

## Где лежит наработка

- Репозиторий: https://github.com/RadioGram-su/amoral-track-bot (публичный).
- Ветка: `game/runovyaz-opus`. Точный SHA коммита указан в сообщении о передаче; если в ветке коммит новее, бери его.
- Что относится к игре:
  - `games/runovyaz/` — игра `web/index.html`, автотест `test/smoke.cjs`, `screenshots/`, Android-проект `android/`, `README.md` и эта инструкция;
  - `games/prompts/runovyaz.md` — исходное ТЗ;
  - `.github/workflows/runovyaz-opus-apk.yml` — CI-сборка APK на GitHub.
- Веб-версия: https://claude.ai/artifact/DwBzVsDFwxifaZzBCAyhcL. Ссылка приватная и открывается в браузере под аккаунтом пользователя. Агенту читать её не нужно: это тот же `web/index.html`.
- **APK уже собран на GitHub.** Workflow «Руновязь (Opus) APK» зелёный на всех коммитах ветки (запуски #1–#3, последний — https://github.com/RadioGram-su/amoral-track-bot/actions/runs/46265340740, артефакт `runovyaz-opus-apk` 58.5 КБ). Значит, сам Android-проект рабочий, и если локальная сборка падает, причина в окружении (SDK, JDK, пути).

## 1. Забрать файлы

Раскладка по умолчанию повторяет пути репозитория: `games\runovyaz\`, `games\prompts\runovyaz.md`, `.github\workflows\runovyaz-opus-apk.yml`. Тогда ссылки и команды из README и CI работают без правок. Если у mgrmga-launch свои правила раскладки, следуй им, но **не разноси `web\` и `android\`**: Android-проект подключает игру как `../../web`. Если mgrmga-launch выложен на GitHub, workflow из `.github\workflows` начнёт срабатывать при пуше — предупреди об этом пользователя или не копируй этот файл.

Нужно около 5 МБ из ветки, а не вся ветка (в ней лежит ещё и бот, около 80 МБ), поэтому клон разреженный.

**Git Bash** (так работает Bash-инструмент Claude Code на Windows), из корня mgrmga-launch:

```bash
SRC="$(mktemp -d)/rv-src"
git clone --depth 1 --filter=blob:none --sparse --branch game/runovyaz-opus \
  https://github.com/RadioGram-su/amoral-track-bot.git "$SRC"
git -C "$SRC" sparse-checkout set games/runovyaz games/prompts .github/workflows
git -C "$SRC" log -1 --format='%H %s'          # сверь SHA с сообщением о передаче
[ -e games/runovyaz ] && { echo 'games/runovyaz уже есть — не копирую поверх (получится вложенная папка)'; exit 1; }
mkdir -p games/prompts .github/workflows
cp -r "$SRC/games/runovyaz" games/runovyaz
cp "$SRC/games/prompts/runovyaz.md" games/prompts/runovyaz.md
cp "$SRC/.github/workflows/runovyaz-opus-apk.yml" .github/workflows/runovyaz-opus-apk.yml
rm -rf "$SRC"
```

**PowerShell** (блок целиком запускается в PowerShell; из Git Bash его можно обернуть в `powershell -NoProfile -Command '...'` в одинарных кавычках):

```powershell
$src = Join-Path $env:TEMP 'rv-src'
if (Test-Path $src) { Remove-Item -Recurse -Force $src }
git clone --depth 1 --filter=blob:none --sparse --branch game/runovyaz-opus https://github.com/RadioGram-su/amoral-track-bot.git $src
if ($LASTEXITCODE) { throw 'git clone не удался' }
git -C $src sparse-checkout set games/runovyaz games/prompts .github/workflows
git -C $src log -1 --format='%H %s'
if (Test-Path .\games\runovyaz) { throw '.\games\runovyaz уже есть: копирование поверх даст вложенную папку. Удалите или переименуйте её (с согласия пользователя).' }
New-Item -ItemType Directory -Force .\games\prompts, .\.github\workflows | Out-Null
Copy-Item -Recurse "$src\games\runovyaz" .\games\runovyaz
Copy-Item "$src\games\prompts\runovyaz.md" .\games\prompts\runovyaz.md
Copy-Item "$src\.github\workflows\runovyaz-opus-apk.yml" .\.github\workflows\runovyaz-opus-apk.yml
Remove-Item -Recurse -Force $src
```

**Без git**: архив ветки https://github.com/RadioGram-su/amoral-track-bot/archive/refs/heads/game/runovyaz-opus.zip (около 80 МБ, внутри папка `amoral-track-bot-game-runovyaz-opus`). Распакуй его (`Expand-Archive`) и скопируй те же три пути. Если архив распакован Проводником из браузерной загрузки, Windows помечает файлы как скачанные, поэтому скрипт запускай с `-ExecutionPolicy Bypass` или после `Unblock-File`.

## 2. Собрать APK

**Windows.** Команда одинаково работает в PowerShell и в Git Bash, из корня mgrmga-launch:

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File "./games/runovyaz/android/build-local.ps1"
# при необходимости: ... -Sdk "C:/Users/<имя>/AppData/Local/Android/Sdk" -Jdk "C:/Program Files/Android/Android Studio/jbr"
```

Первый запуск качает Gradle 8.14.3 и Android Gradle Plugin (сотни МБ) и идёт **3–10 минут**. Запускай его с таймаутом 10 минут (Bash-инструмент: `timeout: 600000`) или в фоне.

**Linux/macOS:** `bash games/runovyaz/android/build-local.sh [путь-к-SDK]`

Результат: `games\runovyaz\dist\runovyaz-opus.apk`, примерно 60 КБ. Он подписан debug-ключом этого ПК (AGP сам создаёт `%USERPROFILE%\.android\debug.keystore`), пакет `su.radiogram.runovyaz.opus`, в лаунчере «Руновязь (Opus)». Ставится на телефон сразу. CI-APK подписан другим debug-ключом: чтобы поставить одну сборку поверх другой, сначала удали приложение с телефона.

Что делает `build-local.ps1`:

1. **JDK 17–24.** Gradle 8.14.3 не запускается на Java 25+: падает с «Unsupported class file major version 69». Скрипт перебирает `-Jdk`, JBR из Android Studio, `JAVA_HOME`, `C:\Program Files\*\jdk-*`, `%USERPROFILE%\.jdks` и `java` из PATH. Для java из PATH настоящий `java.home` он спрашивает у самой JVM, потому что Oracle `javapath` и шимы scoop — это ссылки. Неподходящие версии пропускает с предупреждением.
2. **Android SDK.** Перебирает `-Sdk`, `ANDROID_HOME`/`ANDROID_SDK_ROOT` (процесса, пользователя и системы), `%LOCALAPPDATA%\Android\Sdk`, `C:\Android\Sdk` и другие типовые места. Недостающие `platforms;android-35` и `build-tools;34.0.0` (их использует AGP 8.7.3) ставит через `sdkmanager`. `ANDROID_SDK_ROOT` убирает, чтобы AGP не ругался на расхождение с `ANDROID_HOME`.
3. **Пути.** Если в пути к проекту есть не-ASCII символы (AGP на Windows с ними падает) или задан `-BuildRoot`, копирует `web\` и `android\` в отдельную ASCII-папку (по умолчанию `C:\runovyaz-build`) и собирает там. Чужую непустую папку не трогает: удаляет только свою, помеченную файлом `.runovyaz-build`. При профиле пользователя с кириллицей задаёт `GRADLE_USER_HOME=C:\gradle-home`.
4. **local.properties.** Пишет `sdk.dir`; кириллицу в пути кодирует как `\uXXXX`, потому что Properties читаются в ISO-8859-1.
5. **Запуск.** `gradlew.bat --no-daemon assembleRelease`; предупреждения в stderr сборку не обрывают. Вывод идёт в UTF-8.

Скрипт написан в облаке, где нет PowerShell, и прошёл только вычитку двумя независимыми ревью. Считай его рабочим черновиком: если он споткнётся, поправь по месту или собери вручную (ниже). Сам Gradle-проект проверен сборкой в GitHub Actions.

**Если что-то не так:**

- **Не найден SDK.** Возьми `sdk.dir` из `local.properties` проекта «Снос» на этом ПК (там APK уже собирался). Сними экранирование: `C\:\\` → `C:\`, `\uXXXX` → буква. Передай путь в `-Sdk`.
- **`licences not accepted`.** Запусти `"<SDK>\cmdline-tools\latest\bin\sdkmanager.bat" --licenses`. Лицензии принимает пользователь.
- **Ошибки про пути.** Запусти с `-BuildRoot C:\rvb` — нужна новая или пустая папка.
- **Сборка не выходит совсем.** Готовый APK лежит в артефакте CI-запуска (ссылка выше, скачивается под входом в GitHub) или берётся командой `gh run download 46265340740 -R RadioGram-su/amoral-track-bot -n runovyaz-opus-apk -D games/runovyaz/dist-ci`.

**Вручную, без скрипта.** Путь к папке проекта должен состоять только из ASCII-символов; если нет — скопируй `web\` и `android\` рядом, например в `C:\rvb\`. SDK задаём переменной, а не через `local.properties`: `Set-Content -Encoding ASCII` превратил бы кириллицу в `?`.

```powershell
cd games\runovyaz\android
Remove-Item local.properties -ErrorAction SilentlyContinue
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"     # или путь SDK из local.properties «Сноса», без экранирования
Remove-Item Env:ANDROID_SDK_ROOT -ErrorAction SilentlyContinue
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'   # любой JDK 17–24
if ($env:USERPROFILE -match '[^\u0000-\u007F]') { $env:GRADLE_USER_HOME = 'C:\gradle-home' }
.\gradlew.bat --no-daemon assembleRelease
# APK: app\build\outputs\apk\release\app-release.apk
```

## 3. Проверить (по желанию)

- Открой `games\runovyaz\web\index.html` в Chrome — игра работает офлайн прямо из файла.
- Автотест (нужен Node 18+). Playwright ставим во временную папку, чтобы не засорять проект. В PowerShell используем `npm.cmd`, потому что `npm.ps1` блокируется политикой выполнения:

  ```powershell
  $t = Join-Path $env:TEMP 'rv-test'; New-Item -ItemType Directory -Force $t | Out-Null
  npm.cmd --prefix $t install playwright
  & "$t\node_modules\.bin\playwright.cmd" install chromium     # около 150 МБ в %LOCALAPPDATA%\ms-playwright
  $env:NODE_PATH = "$t\node_modules"; node games\runovyaz\test\smoke.cjs
  ```

  Код выхода 0 — все проверки пройдены. Тест перезаписывает `screenshots\`.
- Поставь APK на телефон: `adb install -r games\runovyaz\dist\runovyaz-opus.apk` или передай файл тем же способом, каким передавали APK «Сноса».

## Что уже проверено в облаке

- **Автотест проходит:**
  - распознаватель: 97.5–100% по каждой руне, 94% каракуль отклонено;
  - 60 FPS в headless Chromium;
  - все 5 реакций, пауза, game over и рекорд;
  - ландшафт и работа без localStorage.
- **Android-проект:** XML и YAML валидны, `MainActivity.java` компилируется `javac`.
- **GitHub Actions** собирает APK на каждом коммите ветки (Temurin 17, Gradle 8.14.3).
- **`build-local.sh`** доходит до загрузки Android Gradle Plugin; дальше облаку не пускает закрытый Google Maven.
