# Руновязь: перенос на ПК и локальная сборка APK

Инструкция для сессии Claude Code на компьютере пользователя (проект `mgrmga-launch`) или для человека. Облачная сессия, где делалась игра, не может собрать APK: там закрыт доступ к Google Maven и Android SDK. На ПК, где уже собирались APK (например, «Снос»), это делается одной командой.

## Где лежит наработка

- Репозиторий: https://github.com/RadioGram-su/amoral-track-bot (публичный)
- Ветка: `game/runovyaz-opus`
- Всё, что относится к игре:
  - `games/runovyaz/` — игра, автотест, скриншоты, Android-проект, README;
  - `games/prompts/runovyaz.md` — исходное ТЗ;
  - `.github/workflows/runovyaz-opus-apk.yml` — CI-сборка APK на GitHub.
- Веб-версия: https://claude.ai/artifact/DwBzVsDFwxifaZzBCAyhcL

## 1. Забрать файлы в mgrmga-launch

Структуру папки `runovyaz` менять нельзя: `android/app/build.gradle` подключает игру как `../../web`, поэтому `web/` и `android/` должны лежать рядом.

**Через git** (PowerShell, из корня mgrmga-launch):

```powershell
git clone --depth 1 --branch game/runovyaz-opus https://github.com/RadioGram-su/amoral-track-bot.git "$env:TEMP\rv-src"
Copy-Item -Recurse -Force "$env:TEMP\rv-src\games\runovyaz" .\runovyaz
Copy-Item -Force "$env:TEMP\rv-src\games\prompts\runovyaz.md" .\runovyaz\TZ-runovyaz.md
Copy-Item -Force "$env:TEMP\rv-src\.github\workflows\runovyaz-opus-apk.yml" .\runovyaz\ci-runovyaz-opus-apk.yml
Remove-Item -Recurse -Force "$env:TEMP\rv-src"
```

**Без git**: скачать архив ветки https://github.com/RadioGram-su/amoral-track-bot/archive/refs/heads/game/runovyaz-opus.zip, распаковать и скопировать из него ту же тройку файлов и папок.

Если mgrmga-launch — git-репозиторий со своими правилами, раскладку внутри него (например, `games\runovyaz\`) выбирай по его конвенциям. Главное — не разносить `web\` и `android\`.

## 2. Собрать APK

**Windows:**

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File .\runovyaz\android\build-local.ps1
# если SDK или JDK лежат в нестандартном месте:
#   ... build-local.ps1 -Sdk "D:\Android\Sdk" -Jdk "C:\Program Files\Android\Android Studio\jbr"
```

**Linux/macOS:** `bash runovyaz/android/build-local.sh [путь-к-SDK]`

Результат: `runovyaz\dist\runovyaz-opus.apk`. Он подписан debug-ключом (AGP сам создаёт `%USERPROFILE%\.android\debug.keystore`) и ставится на телефон сразу: пакет `su.radiogram.runovyaz.opus`, в лаунчере «Руновязь (Opus)».

Что скрипт делает сам:

- ищет Android SDK: `-Sdk`, `ANDROID_HOME`, `ANDROID_SDK_ROOT`, `%LOCALAPPDATA%\Android\Sdk`, `C:\Android\Sdk`;
- ищет JDK 17+: `-Jdk`, `JAVA_HOME`, JBR из Android Studio, `java` в PATH;
- пишет `android\local.properties`; если в пути к SDK кириллица, экранирует её как `\uXXXX`, потому что Properties читаются в ISO-8859-1;
- если в пути к проекту есть не-ASCII символы (AGP на Windows с ними падает), собирает во временной папке `C:\runovyaz-build`;
- при профиле с кириллицей задаёт `GRADLE_USER_HOME=C:\gradle-home`;
- при отсутствии `platforms;android-35` ставит его через `sdkmanager`.

Требования: Android SDK с `platforms;android-35` (build-tools Gradle докачает сам при принятых лицензиях), JDK 17+ и интернет при первом запуске. Gradle Wrapper скачивает Gradle 8.14.3 с services.gradle.org, Android Gradle Plugin 8.7.3 берётся из Google Maven.

**Если что-то не так:**

- Не найден SDK — посмотри `sdk.dir` в `local.properties` проекта «Снос» на этом ПК, он уже собирался здесь, и передай этот путь в `-Sdk`.
- `licences not accepted` — запусти `"<SDK>\cmdline-tools\latest\bin\sdkmanager.bat" --licenses`.
- Ошибка про путь с не-ASCII символами — запусти скрипт с `-BuildRoot C:\rvb`.

Вручную, без скрипта:

```powershell
cd runovyaz\android
"sdk.dir=C:/Users/<имя>/AppData/Local/Android/Sdk" | Set-Content local.properties -Encoding ASCII
.\gradlew.bat --no-daemon assembleRelease
# APK: app\build\outputs\apk\release\app-release.apk
```

## 3. Проверить (по желанию)

- Открыть `runovyaz\web\index.html` в Chrome — игра работает офлайн прямо из файла.
- Автотест (нужен Node 18+ и Chromium для Playwright):

  ```powershell
  cd runovyaz
  npm init -y; npm i -D playwright; npx playwright install chromium
  node test\smoke.cjs
  ```

  Код выхода 0 — все проверки пройдены. Тест перезаписывает `screenshots\`.
- Поставить APK на телефон: `adb install -r runovyaz\dist\runovyaz-opus.apk` или передать файл тем же способом, каким передавали APK «Сноса».

## Что уже проверено в облаке

Автотест проходит:

- распознаватель: 97.5–100% по каждой руне, 94% каракуль отклонено;
- 60 FPS в headless Chromium;
- все 5 реакций, пауза, game over и рекорд;
- ландшафт и работа без localStorage.

Ещё проверено: XML и YAML валидны, `MainActivity.java` компилируется `javac`, Gradle Wrapper скачивает Gradle 8.14.3. Дальше сборка не пошла только потому, что в облаке недоступен Google Maven.
