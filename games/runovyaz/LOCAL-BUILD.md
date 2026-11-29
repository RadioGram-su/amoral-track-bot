# Руновязь: перенос на ПК и локальная сборка APK

Инструкция для сессии Claude Code на компьютере пользователя (проект `mgrmga-launch`) или для человека. Облачная сессия, где делалась игра, собрать APK не может: у неё нет доступа к Google Maven и Android SDK. На ПК, где уже собирались APK (например, «Снос»), сборка делается одной командой.

Если читаешь это через WebFetch, команды могут прийти пересказанными. Возьми файл дословно:
`curl -sL https://raw.githubusercontent.com/RadioGram-su/amoral-track-bot/refs/heads/game/runovyaz-opus/games/runovyaz/LOCAL-BUILD.md`

## Где лежит наработка

- Репозиторий: https://github.com/RadioGram-su/amoral-track-bot (публичный).
- Ветка: `game/runovyaz-opus`. Точный SHA коммита указан в сообщении о передаче; если в ветке коммит новее, бери его.
- Что относится к игре:
  - `games/runovyaz/` — игра `web/index.html`, автотест `test/smoke.cjs`, `screenshots/`, Android-проект `android/`, `README.md` и эта инструкция;
  - `games/prompts/runovyaz.md` — исходное ТЗ;
  - `.github/workflows/runovyaz-opus-apk.yml` — CI-сборка APK на GitHub.
- Веб-версия: https://claude.ai/artifact/DwBzVsDFwxifaZzBCAyhcL. Ссылка приватная и открывается в браузере под аккаунтом пользователя. Агенту читать её не нужно: это тот же `web/index.html`.
- **APK уже собран на GitHub.** Workflow «Руновязь (Opus) APK» зелёный на каждом коммите ветки: https://github.com/RadioGram-su/amoral-track-bot/actions/workflows/runovyaz-opus-apk.yml. Бери последний успешный запуск, артефакт `runovyaz-opus-apk` около 59 КБ. Значит, сам Android-проект рабочий, и если локальная сборка падает, причина в окружении (SDK, JDK, пути).

## 0. Где работать

Только на этом ПК (Windows) и только в основной папке mgrmga-launch. Облачный контейнер не подходит: в нём APK не собрать. Временный git worktree тоже не подходит: незакоммиченная игра пропадёт вместе с ним. Проверить, не во временном ли ты worktree: `git rev-parse --path-format=absolute --git-dir --git-common-dir` — если две строки различаются, это worktree.

В той же папке может работать сессия «Снос». Файлы игры не должны попасть в её коммиты, поэтому в mgrmga-launch добавляй файлы поимённо, а не `git add -A` или `git add .`.

## 1. Забрать файлы

Раскладка по умолчанию повторяет пути репозитория: `games\runovyaz\`, `games\prompts\runovyaz.md`, `.github\workflows\runovyaz-opus-apk.yml`. Тогда ссылки и команды из README работают без правок. Если у mgrmga-launch свои правила раскладки, следуй им, но **не разноси `web\` и `android\`**: Android-проект подключает игру как `../../web`.

Workflow `.github\workflows\runovyaz-opus-apk.yml` копируй только с согласия пользователя. Если у mgrmga-launch есть удалённый репозиторий на GitHub, этот workflow будет запускаться при каждом пуше, затрагивающем `games/runovyaz/**`. Без него игра и локальная сборка работают так же; при отказе убери из блока ниже две строки с `.github`.

Нужно около 5 МБ из ветки, а не вся ветка (в ней лежит ещё и бот, около 80 МБ), поэтому клон разреженный.

**Git Bash** (так работает Bash-инструмент Claude Code на Windows). Из корня mgrmga-launch, **весь блок одним вызовом**: переменные между вызовами не сохраняются, а `git -C ""` сработал бы в самой mgrmga-launch.

```bash
if [ -e games/runovyaz ]; then
  echo 'games/runovyaz уже есть — не копирую поверх (получится вложенная папка). Спроси пользователя, что с ней делать.' >&2
else
  (
    set -e
    TMP="$(mktemp -d)"; trap 'rm -rf "$TMP"' EXIT
    SRC="$TMP/rv-src"
    git clone --depth 1 --filter=blob:none --sparse --branch game/runovyaz-opus \
      https://github.com/RadioGram-su/amoral-track-bot.git "${SRC:?}"
    git -C "${SRC:?}" sparse-checkout set games/runovyaz games/prompts .github/workflows
    git -C "${SRC:?}" log -1 --format='%H %s'          # сверь SHA с сообщением о передаче
    mkdir -p games/prompts .github/workflows
    cp -r "${SRC:?}/games/runovyaz" games/runovyaz
    cp "${SRC:?}/games/prompts/runovyaz.md" games/prompts/runovyaz.md
    cp "${SRC:?}/.github/workflows/runovyaz-opus-apk.yml" .github/workflows/runovyaz-opus-apk.yml
  )
fi
```

**PowerShell** — только в самом окне PowerShell. Блок обёрнут в `& { }`, чтобы `throw` останавливал его целиком даже при построчной вставке. Из Git Bash используй блок выше: этот обернуть в `powershell -Command '...'` нельзя, внутри одинарные кавычки.

```powershell
& {
  if (Test-Path .\games\runovyaz) { throw '.\games\runovyaz уже есть: копирование поверх даст вложенную папку. Удалите или переименуйте её (с согласия пользователя).' }
  $src = Join-Path $env:TEMP 'rv-src'
  if (Test-Path $src) { Remove-Item -Recurse -Force $src }
  git clone --depth 1 --filter=blob:none --sparse --branch game/runovyaz-opus https://github.com/RadioGram-su/amoral-track-bot.git $src
  if ($LASTEXITCODE) { throw 'git clone не удался' }
  git -C $src sparse-checkout set games/runovyaz games/prompts .github/workflows
  if ($LASTEXITCODE) { throw 'git sparse-checkout не удался' }
  git -C $src log -1 --format='%H %s'
  New-Item -ItemType Directory -Force .\games\prompts, .\.github\workflows | Out-Null
  Copy-Item -Recurse "$src\games\runovyaz" .\games\runovyaz
  Copy-Item "$src\games\prompts\runovyaz.md" .\games\prompts\runovyaz.md
  Copy-Item "$src\.github\workflows\runovyaz-opus-apk.yml" .\.github\workflows\runovyaz-opus-apk.yml
  Remove-Item -Recurse -Force $src
}
```

**Без git**: архив ветки https://github.com/RadioGram-su/amoral-track-bot/archive/refs/heads/game/runovyaz-opus.zip (около 80 МБ, внутри папка `amoral-track-bot-game-runovyaz-opus`). Распакуй его (`Expand-Archive`) и скопируй те же три пути. Если архив распакован Проводником из браузерной загрузки, Windows помечает файлы как скачанные, поэтому скрипт запускай с `-ExecutionPolicy Bypass` или после `Unblock-File`.

## 2. Собрать APK

**Windows.** Команда одинаково работает в PowerShell и в Git Bash, из корня mgrmga-launch. Пути пиши с прямыми слэшами `C:/...`: в Git Bash обратный слэш без кавычек пропадает, `C:\rvb` превращается в `C:rvb`.

```bash
powershell -NoProfile -ExecutionPolicy Bypass -File "./games/runovyaz/android/build-local.ps1"
# при необходимости: ... -Sdk "C:/Users/<имя>/AppData/Local/Android/Sdk" -Jdk "C:/Program Files/Android/Android Studio/jbr"
```

Первый запуск качает Gradle 8.14.3 и Android Gradle Plugin (сотни МБ) и идёт **3–10 минут**. Запускай его в фоне (у Bash-инструмента `run_in_background: true`) и дождись завершения: обычный вызов обрывается через 10 минут, и медленная загрузка может в них не уложиться. Если запуск всё же оборвался, не завершай `java.exe` наугад: `taskkill /IM java.exe` убьёт и Gradle «Сноса», и Android Studio. Дождись, пока процесс закончится сам, или спроси пользователя, потом запусти скрипт заново.

**Linux/macOS:** `bash games/runovyaz/android/build-local.sh [путь-к-SDK]`

Результат: `games\runovyaz\dist\runovyaz-opus.apk`, около 60 КБ. Папки `dist\` и `dist-ci\` в git не попадают (`games/runovyaz/.gitignore`). APK подписан debug-ключом этого ПК (AGP сам создаёт `%USERPROFILE%\.android\debug.keystore`), пакет `su.radiogram.runovyaz.opus`, в лаунчере «Руновязь (Opus)». Ставится на телефон сразу. CI-APK подписан другим debug-ключом: чтобы поставить одну сборку поверх другой, сначала удали приложение с телефона.

Что делает `build-local.ps1`:

1. **JDK 17–24.** Gradle 8.14.3 не запускается на Java 25+: падает с «Unsupported class file major version 69». Скрипт перебирает `-Jdk`, JBR из Android Studio, `JAVA_HOME`, `C:\Program Files\*\jdk-*`, `%USERPROFILE%\.jdks` и `java` из PATH. Для java из PATH настоящий `java.home` он спрашивает у самой JVM, потому что Oracle `javapath` и шимы scoop — это ссылки. Неподходящие версии пропускает с предупреждением. Неверный явный `-Jdk` или `-Sdk` даёт понятную ошибку, а не тихую подмену.
2. **Android SDK.** Перебирает `-Sdk`, `ANDROID_HOME`/`ANDROID_SDK_ROOT` (процесса, пользователя и системы), `%LOCALAPPDATA%\Android\Sdk`, `C:\Android\Sdk` и другие типовые места. Недостающие `platforms;android-35` и `build-tools;34.0.0` (их использует AGP 8.7.3) ставит через `sdkmanager` из `cmdline-tools`. **На вопросы о лицензиях этих пакетов скрипт сам отвечает «y»**, поэтому запускай его только после согласия пользователя на лицензии Android SDK. `ANDROID_SDK_ROOT` скрипт убирает, чтобы AGP не ругался на расхождение с `ANDROID_HOME`.
3. **Пути.** Если в пути к проекту есть не-ASCII символы (AGP на Windows с ними падает) или задан `-BuildRoot`, копирует `web\` и `android\` в отдельную ASCII-папку (по умолчанию `C:\runovyaz-build`) и собирает там. Чужую непустую папку не трогает: удаляет только свою, помеченную файлом `.runovyaz-build`. При профиле пользователя с кириллицей задаёт `GRADLE_USER_HOME=C:\gradle-home` и переносит туда `gradle.properties` и init-скрипты из `%USERPROFILE%\.gradle` (там живут прокси и зеркала).
4. **local.properties.** Пишет `sdk.dir`; кириллицу в пути кодирует как `\uXXXX`, потому что Properties читаются в ISO-8859-1.
5. **Запуск.** `gradlew.bat --no-daemon assembleRelease`; предупреждения в stderr сборку не обрывают. Вывод идёт в UTF-8.

Скрипт написан в облаке, где нет PowerShell, и прошёл только вычитку двумя раундами независимых ревью. Считай его рабочим черновиком: если он споткнётся, поправь по месту или собери вручную (ниже). Сам Gradle-проект проверен сборкой в GitHub Actions.

**Если что-то не так:**

- **Не найден SDK.** Возьми `sdk.dir` из `local.properties` проекта «Снос» на этом ПК (там APK уже собирался). Сними экранирование: `C\:\\` → `C:/`, `\\` → `/`, `\uXXXX` → буква. Передай путь в `-Sdk "C:/..."`.
- **`licences not accepted`.** Попроси пользователя в своём окне cmd или PowerShell запустить `"<SDK>\cmdline-tools\latest\bin\sdkmanager.bat" --licenses` и принять лицензии. Команда интерактивная, из Bash-инструмента её не пройти.
- **Ошибки про пути.** Запусти с `-BuildRoot C:/rvb` — нужна новая или пустая папка.
- **Сборка не выходит совсем.** Готовый APK лежит в артефакте последнего успешного CI-запуска (ссылка выше), его можно скачать в браузере под входом в GitHub. Командой это делается, только если `gh` установлен и вошёл в GitHub (`gh auth status`): без входа артефакт не скачать даже из публичного репозитория. Иначе попроси пользователя скачать его в браузере.

  ```bash
  RUN=$(gh run list -R RadioGram-su/amoral-track-bot -w runovyaz-opus-apk.yml -b game/runovyaz-opus -s success -L 1 --json databaseId -q '.[0].databaseId')
  gh run download "${RUN:?}" -R RadioGram-su/amoral-track-bot -n runovyaz-opus-apk -D games/runovyaz/dist-ci
  ```

**Вручную, без скрипта** (в окне PowerShell). Путь к папке проекта должен состоять только из ASCII-символов; если нет — скопируй `web\` и `android\` рядом, например в `C:\rvb\`. SDK задаём переменной, а не через `local.properties`: `Set-Content -Encoding ASCII` превратил бы кириллицу в `?`.

```powershell
cd games\runovyaz\android
Remove-Item local.properties -ErrorAction SilentlyContinue
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"     # или путь SDK из local.properties «Сноса», без экранирования
Remove-Item Env:ANDROID_SDK_ROOT -ErrorAction SilentlyContinue
$env:JAVA_HOME = 'C:\Program Files\Android\Android Studio\jbr'   # любой JDK 17–24
if ($env:USERPROFILE -match '[^\u0000-\u007F]') {
  $env:GRADLE_USER_HOME = 'C:\gradle-home'; New-Item -ItemType Directory -Force $env:GRADLE_USER_HOME | Out-Null
  Copy-Item "$env:USERPROFILE\.gradle\gradle.properties" $env:GRADLE_USER_HOME -ErrorAction SilentlyContinue   # прокси Android Studio
}
.\gradlew.bat --no-daemon assembleRelease
# APK: app\build\outputs\apk\release\app-release.apk
```

## 3. Проверить (по желанию)

- Открой `games\runovyaz\web\index.html` в Chrome — игра работает офлайн прямо из файла.
- Автотест. Нужен Node 20+; на Node 18 ставь `playwright@1.61.1`, последнюю версию с его поддержкой. Playwright ставим во временную папку, чтобы не засорять проект; Chromium занимает около 150 МБ в `%LOCALAPPDATA%\ms-playwright`.

  Из Git Bash (Bash-инструмент Claude Code):

  ```bash
  t="$(cygpath -m "$(mktemp -d)")"
  npm --prefix "$t" install playwright \
    && node "$t/node_modules/playwright/cli.js" install chromium \
    && NODE_PATH="$t/node_modules" node games/runovyaz/test/smoke.cjs
  ```

  Из PowerShell (`npm.cmd`, потому что `npm.ps1` блокируется политикой выполнения):

  ```powershell
  $t = Join-Path $env:TEMP 'rv-test'; New-Item -ItemType Directory -Force $t | Out-Null
  npm.cmd --prefix $t install playwright
  & "$t\node_modules\.bin\playwright.cmd" install chromium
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
