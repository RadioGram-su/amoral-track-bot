# Задание: сделай с одного захода мобильную игру «Руновязь» для Android (APK)

Ты — сильный геймдев и технический художник. Сделай полностью рабочую, зрелищную и увлекательную игру по ТЗ ниже: от пустой папки до закоммиченного кода, автотеста, скриншотов и готовой сборки APK. Качество важнее скорости: используй всё усилие, проверяй себя, итерируй по скриншотам.

## Игра «Руновязь»: коротко

Ночь. На вершине башни внизу экрана стоит маг. Сверху и с боков к башне ползут и летят порождения тьмы. Игрок **рисует пальцем руны прямо поверх врагов**: каждая распознанная руна превращается в заклинание (огонь, молния, лёд, луч света, вихрь), которое бьёт туда, где руна нарисована. Стихии вступают в зрелищные реакции. Волны бесконечные, сложность растёт; цель — продержаться как можно дольше и набрать максимум очков.

Ключевое ощущение: «я колдую пальцем», и каждый росчерк взрывается светом, частицами и звуком.

## Геймдизайн (точные правила — реализуй их)

### Поле и ориентация
- Портрет. Башня мага — внизу по центру (основание ~12% высоты экрана). Враги появляются у верхнего края и по бокам в верхней половине и движутся к кристаллу на вершине башни.
- Вся игровая логика — в «мировых» координатах фиксированной ширины 400 единиц (высота по пропорции экрана), отрисовка масштабируется. Так баланс одинаков на любых экранах.

### Рисование рун и распознавание
- Палец вниз — начинается росчерк; движение — линия; палец вверх — распознавание. Росчерк короче 40 мировых единиц по длине пути считается тапом и ничего не делает (кроме подсказки в обучении).
- Используй алгоритм **$1 Unistroke Recognizer** (ресэмплинг до 64 точек, масштаб к квадрату с сохранением пропорций для «плоских» жестов, перенос центроида в 0, golden section search по углу) — реализуй его сам.
- ВАЖНО: руны различаются по ориентации (горизонтальная и вертикальная линия — разные руны), поэтому **отключи инвариантность к повороту**: не поворачивай жест к «indicative angle», а golden section search делай только в диапазоне ±20°. Для одномерных жестов (линии) масштабируй с сохранением пропорций, иначе линия превратится в шум.
- Шаблоны рун генерируй кодом (идеальные формы), для каждой руны — несколько вариантов: оба направления рисования, чуть разные пропорции. Порог уверенности подбери так, чтобы автотест (раздел 6) давал ≥ 90% верных распознаваний на зашумлённых росчерках и ≥ 80% отклонений для случайных каракулей.
- **Точка удара** заклинания — центр габаритного прямоугольника росчерка; **размер** (для льда/луча/вихря) — из размеров росчерка.

### Пять рун (открываются по ходу игры)

| Руна | Жест | Заклинание | Мана | Открывается |
|---|---|---|---|---|
| Огонь | «^» (галочка вверх) | Огненный шар летит от кристалла башни к точке удара и взрывается: 40 урона в радиусе 70, поджигает (8 урона/с, 3 с) | 20 | волна 1 |
| Молния | «Z» (зигзаг) | Фрактальная молния бьёт с неба в ближайшего к точке удара врага (поиск в радиусе 120): 35 урона, затем перескакивает цепью на 3 следующих ближайших врагов в радиусе 150 от предыдущего, −20% урона за прыжок | 25 | волна 2 |
| Лёд | «—» (горизонтальная линия) | Ледяная волна вдоль линии (ширина = длине росчерка, высота полосы 60): 10 урона, замораживает на 3 с (враг стоит, замороженный враг получает ×2 урона от следующего удара и снимает заморозку) | 20 | волна 3 |
| Вихрь | «O» (круг, любое направление) | Вихрь в центре круга (радиус = радиусу нарисованного круга, от 50 до 140): 2 с стягивает врагов к центру и крутит, 6 урона/с | 30 | волна 4 |
| Луч | «\|» (вертикальная линия, любое направление) | Столб света во всю высоту экрана по x росчерка, ширина 46: 60 урона всем в колонне, сбивает вражеские снаряды | 35 | волна 6 |

- **Мана**: максимум 100, регенерация 10/с, каждый убитый враг роняет 1–3 кристалла маны, которые красиво летят к башне (+3 маны каждый). Если маны не хватает — росчерк распознаётся, но рассыпается красными искрами с подписью «Мало маны» и звуком осечки.
- **Неопознанный росчерк** рассыпается серыми искрами (без штрафа, кроме потерянного времени).
- Нераскрытые руны не срабатывают (при попытке — подсказка «Эта руна ещё не открыта»).

### Реакции стихий (главная глубина и главное зрелище)
Статусы врага: `burning`, `frozen`, `vortexed`. Реакции:
1. **Паровой взрыв**: огонь по замороженному врагу → ×2.5 урона, белое облако пара, ударная волна радиусом 90 (15 урона всем вокруг).
2. **Огненный смерч**: огонь в активный вихрь → вихрь становится огненным: все внутри горят, урон вихря ×3, оранжевая спираль пламени.
3. **Проводник**: молния по замороженному врагу → цепь получает +3 дополнительных прыжка, лёд разлетается осколками.
4. **Буря**: молния в активный вихрь → молнии бьют всех врагов внутри вихря одновременно.
5. **Призма**: луч сквозь замороженных врагов → каждый замороженный враг в луче испускает 2 боковых луча (влево/вправо, по 30 урона).

Каждая реакция: надпись названия реакции у места события, **slow-motion** 0.35 с (время ×0.3), **hit-stop** 60 мс, тряска экрана, особый звук, ×2 к очкам за убийства этой реакцией. В обучении к волне 4 игроку явно подсказывают одну реакцию («Заморозь, а потом подожги!»).

### Враги (процедурная графика: тёмные силуэты с фиолетовой аурой и светящимися глазами)
| Враг | HP | Скорость | Поведение | Особенность |
|---|---|---|---|---|
| Искра тьмы | 20 | 55 | летит к башне слабым зигзагом | появляется с волны 1 |
| Рой | 8 каждый, 6 штук | 70 | плотная стайка, движется вместе | идеальная цель для молнии/вихря; волна 2+ |
| Глыба | 140 | 22 | тяжело ползёт, трясёт землю | огонь ×0.5, молния ×1.5; волна 3+ |
| Ткач | 50 | 35 | зависает на 1/3 высоты, раз в 3 с стреляет тёмным сгустком в башню (сгусток 10 урона, его можно сбить любым заклинанием) | волна 5+ |
| Пожиратель (босс) | 600 + 150 за каждый следующий раз | 15 | каждые 5 волн; призывает искр; щит, который снимается только стихией, указанной цветом его ауры (меняется каждые 6 с) | при смерти — большой slow-mo и дождь кристаллов |

- Враг, коснувшийся кристалла башни, наносит урон (искра 8, рой 3, глыба 25, босс 40) и исчезает.
- При уроне враг мигает белым и отлетает (knockback), над ним всплывает число урона; при смерти рассыпается тёмными частицами с фиолетовыми искрами.

### Башня, волны, очки
- Башня: 100 HP. HP = 0 → game over.
- Волна N: врагов `4 + 2N` (рой считается за 2), HP врагов ×`(1 + 0.12·(N−1))`, скорость ×`(1 + 0.04·(N−1))`. Спавн равномерно с небольшими случайными паузами. Между волнами пауза 3 с с крупной надписью «Волна N».
- После каждой волны — **выбор 1 из 3 благословений** (карточки, тап по карточке): +25% урона огня; +2 прыжка молнии; +1.5 с заморозки; +40% радиуса вихря; +30% регенерации маны; +30 HP башни (восстановление); луч шире на 50%; −15% стоимости всех рун. Случайные 3 из списка без повторов в одной выборке.
- Очки: урон врага × множитель комбо (комбо = убийства с интервалом < 1.5 с, множитель до ×5) × 2 за реакцию. Рекорд: лучшие очки и лучшая волна (localStorage).
- Баланс: средний игрок доживает до волн 6–10. Первые 30 секунд (волна 1) — 4 медленные искры, большие подсказки.

### Обучение (первый запуск, затем — только при открытии новой руны)
- Перед волной 1: над первой искрой появляется полупрозрачная **анимированная призрачная руна «^»** (точка-«палец» рисует её на глазах, повторяется), подпись «Нарисуй руну поверх врага». Волна не ускоряется, пока игрок не применит руну хотя бы раз.
- При открытии каждой новой руны — короткий экран «Новая руна: <название>» с той же анимацией жеста и описанием в одну строку, закрывается тапом.
- В HUD внизу — маленькая панель открытых рун: иконка-начертание, стоимость маны; недоступные по мане — тусклые. Тап по иконке показывает анимацию жеста (подсказка).

## Визуал (обязателен; каждое заклинание должно выглядеть дорого)

Палитра (задай константами): ночь `#070512` → `#1a0f3a` (градиент неба), туман `#2b1d5c`, руны/магия — цвет стихии: огонь `#ff7a1a`→`#ffd166`, молния `#9fe8ff` с белым ядром, лёд `#7fd8ff`→`#e8fbff`, вихрь `#b388ff`, луч `#fff3b0`; враги — `#120a1f` с аурой `#8a2be2` и глазами `#ff3b6b`; UI-текст `#f2ecff`, вторичный `#a99ccf`. Цвет фона для Android: `0xFF070512`.

- **Фон**: многослойное ночное небо с параллаксом — звёзды (мерцание), туманность из мягких радиальных градиентов, луна с ореолом, силуэты гор и шпилей. Медленно плывущие светлячки/руны-пылинки. Небо подсвечивается цветом последнего заклинания на долю секунды.
- **Башня**: силуэт с окнами, на вершине — пульсирующий кристалл (свечение), при уроне — трещины и красная вспышка, при низком HP — дым.
- **Росчерк руны**: светящаяся линия с плавной толщиной (толще у пальца, тоньше к хвосту), цветной ореол, искры сыплются с кончика пальца. Пока палец ведёт — линия нейтрально-белая; при отпускании и успешном распознавании руна **вспыхивает идеальной формой своего цвета**, на 0.25 с «повисает» и сжимается в точку, из которой рождается заклинание. Неудача — серые искры рассыпаются вниз.
- **Огонь**: шар с хвостом из частиц летит по дуге; взрыв = белая вспышка → кольцо ударной волны → 60–100 частиц пламени (жёлтый→оранжевый→красный→дым) → тлеющие угли падают; тряска 6 px; на земле на 1 с остаётся светящееся пятно.
- **Молния**: ветвистая фрактальная молния (midpoint displacement + ответвления), белое ядро и голубое свечение, 3–4 кадра мерцания с перегенерацией формы, вспышка всего экрана (белый 12%), искры на цели, цепные дуги между целями.
- **Лёд**: по линии бежит волна инея, вырастают кристаллы-шипы (треугольники), замороженные враги покрыты голубой полупрозрачной коркой с бликом; при разрушении — треугольные осколки с вращением и гравитацией.
- **Вихрь**: спиральные рукава из сотен частиц, вращающееся кольцо-искажение, враги закручиваются по спирали к центру; огненный вариант — оранжевые языки пламени.
- **Луч**: столб света раскрывается от нуля до полной ширины за 0.1 с, яркое ядро, по краям поднимаются искры, после — медленно гаснущий шлейф.
- **Реакции**: крупная надпись (например, «ПАРОВОЙ ВЗРЫВ!») с масштабированием-«пружиной», slow-mo, хроматическая «двоящаяся» вспышка (сдвиг цветных копий на 2–3 кадра).
- **Свечение**: через заранее отрисованные спрайты с радиальным градиентом и `globalCompositeOperation = 'lighter'` (или WebGL). Не используй `ctx.filter = 'blur(...)'` и `shadowBlur` в горячем цикле.
- Пулы частиц (лимит ~1500 одновременно, автоснижение при падении FPS).
- **Game over**: время замедляется до остановки, кристалл башни гаснет, экран темнеет, итог со статистикой: волна, очки, убийства, лучшая реакция, рекорд.

## Звук (WebAudio, только синтез)
- Росчерк: тихий «шорох» (фильтрованный шум), громкость и тон зависят от скорости пальца.
- Огонь — низкий удар + шумовой взрыв; молния — резкий треск (шум с очень быстрыми огибающими) + гул; лёд — хрустальный звон (несколько синусов с лёгкой расстройкой); вихрь — нарастающий свист с вибрато; луч — светлый аккорд с нарастанием; осечка — глухое «пф»; реакция — особый аккорд + удар; новая волна — гонг; смерть босса — мощный низкочастотный удар; game over — нисходящий аккорд.
- Тихий фоновый эмбиент-дрон (две расстроенные пилы через lowpass с медленной модуляцией), громкость ~15%.
- Мастер-громкость с компрессором (`DynamicsCompressorNode`), чтобы взрывы не клиппировали.

## Технические особенности этой игры (дополнение к разделу 2)
- Хук для автотеста `window.__game` должен уметь: читать состояние (`screen`, `wave`, `score`, `towerHp`, `mana`, список врагов с координатами и статусами, `fps`), вызывать `castRune(name, x, y, size)` в обход распознавания, `recognize(points)` → `{name, score}` для теста распознавателя, `skipTutorial()`, `pickBlessing(i)`.
- Распознаватель — отдельная чистая функция без зависимостей от DOM (её тестирует автотест).

## Дополнительно к автотесту (раздел 6)
- **Тест распознавателя**: для каждой из 5 рун сгенерируй 40 синтетических росчерков (случайный масштаб 60–250, сдвиг, поворот ±12°, гауссов шум 3–6% размера, оба направления рисования, неравномерная скорость/плотность точек) → точность ≥ 90% по каждой руне. 50 случайных каракулей → ≥ 80% отклонено. Напечатай матрицу ошибок.
- **Тест реального ввода**: через `page.mouse` (down → серия move → up) нарисуй «^» поверх врага и убедись, что заклинание сработало (мана уменьшилась, у врага упало HP).
- Бот играет минимум 3 волны через `castRune`, выбирая благословения, и проверяет, что волны сменяются, а очки растут; затем бот бездействует до game over.
- Отдельно проверь каждую реакцию через хуки (заморозь → огонь → проверь «Паровой взрыв» и т.д.).


## 0. Режим работы — ОБЯЗАТЕЛЬНО

- Это задание с ОДНОГО промта. **Не задавай вопросов, не жди подтверждений, не используй AskUserQuestion.** Если что-то не определено в ТЗ — прими разумное решение сам и запиши его в `games/runovyaz/README.md` в раздел «Принятые решения».
- Работай до полностью рабочего результата: игра запускается, в неё можно играть от меню до game over и обратно, автотест проходит, всё закоммичено и запушено.
- Пиши код сам. Никаких клонов существующих игр: оригинальные названия, графика и тексты.
- Язык интерфейса игры — русский. Комментарии в коде — по-русски или по-английски, на твой выбор.
- Метка модели для этой сессии: **{{MODEL_TAG}}** (используется в путях и идентификаторах ниже).

## 1. Сеть и сборка APK — правила

- Сначала один раз проверь доступ к Android SDK: `curl -sS -o /dev/null -w "%{http_code}" https://dl.google.com/android/repository/repository2-3.xml`.
  - Если ответ **200** — поставь Android command-line tools в `$HOME/android-sdk` (`cmdline-tools/latest`, `platforms;android-35`, `build-tools;35.0.0`, прими лицензии), создай `local.properties` с `sdk.dir` (НЕ коммить его) и собери APK локально командой `gradle assembleRelease` (Gradle 8.14.3 уже стоит: `/opt/gradle/bin/gradle`). Скопируй APK в `games/runovyaz/dist/runovyaz-{{MODEL_TAG}}.apk` и закоммить.
  - Если ответ **не 200** (прокси возвращает 403) — **НЕ обходи сетевые ограничения**: не скачивай SDK, `android.jar`, `aapt2`, `d8` из сторонних источников (apktool, robolectric, зеркала, npm/pypi-пакеты и т.п.). В этом случае APK собирается только через GitHub Actions (раздел 5), а ты тщательно проверяешь всё, что можно проверить локально.
- Пакетные реестры (npm, PyPI, Maven Central, Gradle Plugin Portal) доступны. Google Maven (`maven.google.com`) редиректит на `dl.google.com`, поэтому без доступа к нему Android Gradle Plugin локально не скачается — это нормально.

## 2. Архитектура

```
games/runovyaz/
  README.md                      # как играть, как собрать, принятые решения, известные ограничения
  web/index.html                 # ВСЯ игра: один самодостаточный HTML-файл (HTML+CSS+JS внутри)
  test/smoke.cjs                 # автотест Playwright (раздел 6)
  screenshots/                   # скриншоты из автотеста (коммитить)
  android/                       # Android-обёртка (раздел 4)
.github/workflows/runovyaz-{{MODEL_TAG}}-apk.yml   # CI-сборка APK (раздел 5)
```

Требования к `web/index.html`:
- Полноценный HTML-документ: `<!doctype html>`, `<html lang="ru">`, `<meta charset="utf-8">`, `<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, user-scalable=no">`, `<title>`.
- **Полностью офлайн**: ни одного сетевого запроса. Никаких CDN, Google Fonts, внешних картинок или звуков. Шрифты — системный стек (`system-ui, Roboto, "Segoe UI", sans-serif`). Вся графика рисуется кодом (Canvas 2D и/или WebGL), весь звук синтезируется через WebAudio.
- Никаких сторонних библиотек. Чистый JavaScript (ES2020), один `<script>`. Если используешь WebGL — обязательно корректный фоллбэк на Canvas 2D, если `getContext('webgl')` вернул null.
- Canvas на весь экран, учёт `devicePixelRatio` (ограничь максимум 2), перерасчёт при `resize`/смене ориентации. Целевая ориентация — портрет, но в ландшафте игра не должна ломаться.
- Игровой цикл на `requestAnimationFrame` с **фиксированным шагом симуляции** (например, 1/120 с, накопитель времени, кламп кадра до 0.1 с) — чтобы физика и столкновения не зависели от FPS и не «пролетали» насквозь.
- Ввод через Pointer Events (`pointerdown/move/up/cancel`), `touch-action: none`, без выделения текста и подсветки тапа. Дублирование с клавиатуры/мыши для десктопа (пробел/стрелки/клик).
- Пауза при `visibilitychange` (скрытие вкладки или сворачивание приложения), продолжение по тапу.
- Звук: `AudioContext` создаётся/возобновляется только по первому жесту пользователя. Кнопка «звук вкл/выкл» в углу (SVG-иконка, не эмодзи), состояние в `localStorage`.
- Вибрация: `navigator.vibrate` в `try/catch` (короткие импульсы на ключевые события), отключается вместе со звуком или отдельной настройкой.
- Рекорды и настройки — `localStorage`, каждое чтение/запись в `try/catch` (в некоторых WebView хранилище может быть недоступно — игра обязана работать и без него).
- Производительность: целевые 60 fps на среднем Android-телефоне. Пулы объектов для частиц, без аллокаций в горячем цикле, без `shadowBlur` на сотнях объектов каждый кадр (свечение — через заранее отрисованные спрайты с радиальным градиентом и `globalCompositeOperation = 'lighter'`, либо через WebGL). Предусмотри автоматическое снижение качества (меньше частиц или ниже разрешение), если средний FPS падает ниже 45.
- `prefers-reduced-motion`: ослабить тряску экрана и вспышки.
- Тестовый хук для автотеста: `window.__game = { state, start(), tap(x, y), pause(), ... }` — минимальный набор, чтобы тест мог прочитать состояние (режим экрана, очки, жизни/статус, FPS) и управлять игрой.

## 3. Экраны и UX (обязательный минимум)

1. **Меню**: название игры крупно, живой анимированный фон (сама игра в демо-режиме или эффектная заставка), «Тапни, чтобы начать», лучший рекорд, краткое обучение (1–2 строки или анимированная подсказка).
2. **Игра**: HUD (очки, прогресс/уровень, кнопка паузы), понятная обратная связь на каждое действие.
3. **Пауза**: затемнение, «Продолжить», «Заново», «Звук».
4. **Game over / итог**: очки, рекорд, «Новый рекорд!» с отдельным эффектом, «Тапни, чтобы снова» (с задержкой ~0.7 с от случайного тапа).
5. **Первый запуск**: интерактивное обучение в первые 10–20 секунд (подсказки появляются по месту), не стена текста.

Все тексты — по-русски, коротко и живо. Минимальный размер текста на телефоне — 14 px CSS; кнопки — не меньше 44×44 px.

## 4. Android-обёртка (WebView) — используй этот шаблон

Пакет: `su.radiogram.runovyaz.{{MODEL_TAG}}` (разные метки моделей → три APK ставятся рядом). Название в лаунчере: `Руновязь ({{MODEL_LABEL}})`.

Сборка копирует `web/index.html` в assets. Структура:

```
games/runovyaz/android/
  settings.gradle
  build.gradle
  gradle.properties
  gradlew, gradlew.bat, gradle/wrapper/*   # см. ниже
  app/build.gradle
  app/proguard-rules.pro
  app/src/main/AndroidManifest.xml
  app/src/main/java/su/radiogram/runovyaz/{{MODEL_TAG}}/MainActivity.java
  app/src/main/res/values/{strings.xml,colors.xml,themes.xml}
  app/src/main/res/drawable/ic_launcher_foreground.xml       # векторная иконка (108dp, контент в центральных 66dp)
  app/src/main/res/mipmap-anydpi-v26/ic_launcher.xml         # adaptive-icon: background=@color/bg, foreground, monochrome
  app/src/main/res/mipmap/ic_launcher.xml                    # векторная иконка для API 24–25 (с фоном)
```

`settings.gradle`:
```groovy
pluginManagement {
    repositories { google(); mavenCentral(); gradlePluginPortal() }
}
dependencyResolutionManagement {
    repositoriesMode.set(RepositoriesMode.FAIL_ON_PROJECT_REPOS)
    repositories { google(); mavenCentral() }
}
rootProject.name = "runovyaz-{{MODEL_TAG}}"
include ':app'
```

`build.gradle` (корень):
```groovy
plugins { id 'com.android.application' version '8.7.3' apply false }
```

`gradle.properties`:
```
org.gradle.jvmargs=-Xmx2g -Dfile.encoding=UTF-8
android.useAndroidX=false
android.nonTransitiveRClass=true
```

`app/build.gradle`:
```groovy
plugins { id 'com.android.application' }

android {
    namespace = 'su.radiogram.runovyaz.{{MODEL_TAG}}'
    compileSdk = 35
    defaultConfig {
        applicationId = 'su.radiogram.runovyaz.{{MODEL_TAG}}'
        minSdk = 24
        targetSdk = 35
        versionCode = 1
        versionName = '1.0'
    }
    buildTypes {
        release {
            minifyEnabled = true
            shrinkResources = true
            proguardFiles getDefaultProguardFile('proguard-android-optimize.txt'), 'proguard-rules.pro'
            signingConfig = signingConfigs.debug   // подпись debug-ключом: APK ставится сразу, без своего keystore
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    sourceSets {
        main { assets.srcDirs += ['../../web'] }   // web/index.html попадает в assets как index.html
    }
}
```

`AndroidManifest.xml` (без атрибута `package` — он задаётся через `namespace`):
```xml
<?xml version="1.0" encoding="utf-8"?>
<manifest xmlns:android="http://schemas.android.com/apk/res/android">
    <uses-permission android:name="android.permission.VIBRATE" />
    <application
        android:label="@string/app_name"
        android:icon="@mipmap/ic_launcher"
        android:roundIcon="@mipmap/ic_launcher"
        android:theme="@style/GameTheme"
        android:hardwareAccelerated="true"
        android:allowBackup="true">
        <activity
            android:name=".MainActivity"
            android:exported="true"
            android:screenOrientation="portrait"
            android:launchMode="singleTask"
            android:configChanges="orientation|screenSize|screenLayout|keyboardHidden|uiMode|smallestScreenSize">
            <intent-filter>
                <action android:name="android.intent.action.MAIN" />
                <category android:name="android.intent.category.LAUNCHER" />
            </intent-filter>
        </activity>
    </application>
</manifest>
```
Разрешение INTERNET **не добавляй** — игра офлайн.

`themes.xml`: стиль `GameTheme` с родителем `@android:style/Theme.Material.NoActionBar.Fullscreen`, `android:windowBackground`, `android:statusBarColor`, `android:navigationBarColor` = `@color/bg` (цвет фона игры, чтобы при запуске не мигал белый экран).

`MainActivity.java` — возьми за основу этот код (поправь только пакет и цвет фона под игру):
```java
package su.radiogram.runovyaz.{{MODEL_TAG}};

import android.app.Activity;
import android.os.Build;
import android.os.Bundle;
import android.view.DisplayCutout;
import android.view.View;
import android.view.WindowManager;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.widget.FrameLayout;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {
    private static final int BG = 0xFF070512; // цвет фона игры (ARGB)
    private WebView web;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams lp = getWindow().getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(lp);
        }
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(BG);
        web = new WebView(this);
        web.setBackgroundColor(BG);
        web.setOverScrollMode(View.OVER_SCROLL_NEVER);
        web.setVerticalScrollBarEnabled(false);
        web.setHorizontalScrollBarEnabled(false);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setMediaPlaybackRequiresUserGesture(false);
        root.addView(web, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        if (Build.VERSION.SDK_INT >= 28) {
            // Не рисуем игру под вырезом камеры: отступы по безопасной зоне выреза
            root.setOnApplyWindowInsetsListener((v, insets) -> {
                DisplayCutout c = insets.getDisplayCutout();
                if (c != null) {
                    v.setPadding(c.getSafeInsetLeft(), c.getSafeInsetTop(), c.getSafeInsetRight(), c.getSafeInsetBottom());
                } else {
                    v.setPadding(0, 0, 0, 0);
                }
                return insets;
            });
        }
        setContentView(root);
        hideSystemUi();
        // Загружаем HTML с https-origin, чтобы localStorage работал стабильно
        web.loadDataWithBaseURL("https://appassets.androidplatform.net/",
                readAsset("index.html"), "text/html", "UTF-8", null);
    }

    private String readAsset(String name) {
        try (InputStream in = getAssets().open(name)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[16384];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
            return new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            return "<!doctype html><meta charset=utf-8><body style=\"background:#000;color:#fff;font:16px sans-serif\">"
                    + "Не удалось загрузить игру: " + e.getMessage();
        }
    }

    @SuppressWarnings("deprecation")
    private void hideSystemUi() {
        getWindow().getDecorView().setSystemUiVisibility(
                View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY
                        | View.SYSTEM_UI_FLAG_FULLSCREEN
                        | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_STABLE
                        | View.SYSTEM_UI_FLAG_LAYOUT_HIDE_NAVIGATION
                        | View.SYSTEM_UI_FLAG_LAYOUT_FULLSCREEN);
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        if (hasFocus) hideSystemUi();
    }

    @Override
    protected void onPause() {
        if (web != null) web.onPause();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (web != null) web.onResume();
    }

    @Override
    protected void onDestroy() {
        if (web != null) web.destroy();
        super.onDestroy();
    }
}
```

`proguard-rules.pro`: пустой файл с комментарием (JS-интерфейсов нет).

Gradle Wrapper: `gradle wrapper` в корне Android-проекта не сработает без доступа к Google Maven. Поэтому сгенерируй его во временной пустой папке и скопируй:
```bash
tmp=$(mktemp -d) && cd "$tmp" && echo 'rootProject.name="w"' > settings.gradle \
  && /opt/gradle/bin/gradle wrapper --gradle-version 8.14.3 --distribution-type bin \
  && cp -r gradlew gradlew.bat gradle <путь>/games/runovyaz/android/
```
Сделай `gradlew` исполняемым (`git update-index --chmod=+x`).

Локальные проверки обёртки (даже без SDK): XML-файлы валидны (`python3 -c "import xml.dom.minidom,sys; [xml.dom.minidom.parse(f) for f in sys.argv[1:]]" ...`), Java без синтаксических ошибок (можно проверить `javac` с заглушками или хотя бы внимательно вычитать), пути в `sourceSets` указывают на существующий `web/index.html`.

## 5. GitHub Actions: `.github/workflows/runovyaz-{{MODEL_TAG}}-apk.yml`

```yaml
name: Руновязь ({{MODEL_LABEL}}) APK

on:
  push:
    paths:
      - 'games/runovyaz/**'
      - '.github/workflows/runovyaz-{{MODEL_TAG}}-apk.yml'
  workflow_dispatch:
    inputs:
      release:
        description: 'Опубликовать GitHub Release с APK (прямая ссылка для телефона)'
        type: boolean
        default: false

permissions:
  contents: write

jobs:
  build:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: games/runovyaz/android
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-java@v4
        with:
          distribution: temurin
          java-version: '17'
      - uses: gradle/actions/setup-gradle@v4
        with:
          gradle-version: '8.14.3'
      - name: Build APK
        run: gradle --no-daemon assembleRelease
      - name: Rename APK
        run: cp app/build/outputs/apk/release/app-release.apk ../runovyaz-{{MODEL_TAG}}.apk
      - uses: actions/upload-artifact@v4
        with:
          name: runovyaz-{{MODEL_TAG}}-apk
          path: games/runovyaz/runovyaz-{{MODEL_TAG}}.apk
      - name: Release
        if: github.event_name == 'workflow_dispatch' && inputs.release
        uses: softprops/action-gh-release@v2
        with:
          tag_name: runovyaz-{{MODEL_TAG}}-v1.0-${{ github.run_number }}
          name: Руновязь ({{MODEL_LABEL}}) №${{ github.run_number }}
          files: games/runovyaz/runovyaz-{{MODEL_TAG}}.apk
          prerelease: true
```
Проверь YAML на валидность (`python3 -c "import yaml,sys; yaml.safe_load(open(sys.argv[1]))" <файл>`; если нет PyYAML — `pip install pyyaml`).

## 6. Автотест и самопроверка (обязательно)

Chromium и Playwright уже установлены: `require('playwright')` работает из любой папки, `chromium.launch()` без опций. **Не запускай `playwright install`.**

Напиши `games/runovyaz/test/smoke.cjs` и добейся, чтобы он проходил (`node games/runovyaz/test/smoke.cjs`, код выхода 0):
1. Открывает `web/index.html` через `file://` в эмуляции телефона (viewport 390×844, `isMobile: true`, `hasTouch: true`, `deviceScaleFactor: 1`).
2. Собирает `console` ошибки и `pageerror` — **любая ошибка = провал**.
3. Проверяет, что за 30 секунд игры не было ни одного сетевого запроса, кроме самого файла (`page.on('request')`).
4. Скриншот меню → тап → игра; скриптовый «бот» играет через `window.__game` минимум 30 секунд игрового времени (простая эвристика, использующая состояние игры). Проверяет, что очки растут и состояние меняется как ожидается.
5. Доводит до game over (или итогового экрана), делает скриншот, тапает «снова» и проверяет перезапуск.
6. Проверяет паузу (`visibilitychange` эмуляцией или через хук) и продолжение.
7. Меряет средний FPS через `requestAnimationFrame` в странице и печатает его (в headless он может быть ниже реального; провал только если < 20).
8. Сохраняет скриншоты в `games/runovyaz/screenshots/` (`menu.png`, `gameplay-1.png`, `gameplay-2.png`, `gameover.png`) — **посмотри на них сам** (инструментом чтения изображений) и исправь всё, что выглядит сломанным, некрасивым, обрезанным или нечитаемым. Повтори цикл «скриншот → правка», пока картинка не станет действительно зрелищной.

Дополнительно проверь в ландшафтном viewport (844×390), что ничего не ломается.

## 7. Опубликуй игру для мгновенной игры с телефона

Если у тебя есть инструмент `Artifact` — опубликуй веб-версию игры как Artifact (следуй правилам этого инструмента: для публикации, вероятно, понадобится отдельная копия страницы в формате, который он требует; сам `web/index.html` для APK не ломай). Ссылку на артефакт добавь в README и в финальный отчёт. Если такого инструмента нет — пропусти этот шаг.

## 8. Git

- Работай в текущей ветке сессии. Коммить логическими шагами с понятными сообщениями на русском или английском. Пушь в текущую ветку (`git push -u origin HEAD`) после ключевых этапов и в конце. Pull request **не создавай**.
- Не коммить `local.properties`, `build/`, `.gradle/`, `node_modules/`. Добавь `games/runovyaz/android/.gitignore`.

## 9. Критерии приёмки (проверь каждый пункт перед завершением)

- [ ] `web/index.html` открывается без ошибок в консоли, полностью офлайн, без сетевых запросов.
- [ ] Полный цикл: меню → обучение → игра → пауза → продолжение → game over → рекорд → заново.
- [ ] Механика из ТЗ реализована полностью, баланс сложности нарастает плавно, первые 30 секунд — лёгкие и обучающие.
- [ ] Зрелищность: все эффекты из раздела «Визуал» есть и видны на скриншотах; каждое действие игрока даёт заметный отклик (частицы/звук/вибрация/тряска).
- [ ] Звук синтезируется, кнопка звука работает и запоминается.
- [ ] Рекорд сохраняется между перезапусками (и игра не падает без localStorage).
- [ ] Автотест `test/smoke.cjs` проходит; скриншоты закоммичены.
- [ ] Android-проект и CI-workflow на месте по шаблону; XML и YAML валидны; `gradlew` исполняемый.
- [ ] APK собран локально (если `dl.google.com` доступен) или CI-workflow готов собрать его на GitHub.
- [ ] README: как играть, как получить APK (вкладка Actions → артефакт; или Run workflow с `release: true` → прямая ссылка), принятые решения, известные ограничения.
- [ ] Всё закоммичено и запушено.

## 10. Финальный отчёт (последнее сообщение, по-русски)

Кратко: что сделано; результат автотеста (вывод с FPS); список скриншотов; ссылка на Artifact (если есть); как получить APK; что не удалось и почему; ветка и последний коммит.
