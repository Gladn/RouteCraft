# RouteCraft — оптимизатор маршрута

## Deployment: Hetzner 4 GB + Cloudflare Tunnel

Production-схема сохраняет уже работающий маршрут трафика:

```text
route-craft.glladn.xyz
→ HTTPS завершается в Cloudflare
→ существующий Cloudflare Tunnel
→ HTTP host port 80
→ Docker RouteCraft
→ Next.js port 3000
```

Для проверки прямого адреса приложения при деплое задайте `ROUTECRAFT_PUBLIC_BASE_URL`. Порт 443 занят другим сервисом и RouteCraft его не использует. Nginx не добавляется, домен и Tunnel менять не нужно. PMTiles и `/maps/manifest.json` потоково раздаёт тот же Next.js через `/maps/*`, включая HTTP Range Requests.

На сервере используются уже подготовленные persistent-каталоги:

```text
/data/routecraft/db
/data/routecraft/maps
/data/routecraft/maps/kz
/data/routecraft/backups
```

SQLite находится в `/data/routecraft/db/routecraft.db`, а карты и атомарный manifest — в `/data/routecraft/maps`; они не входят в Docker image и переживают `down`, rebuild и redeploy. Compose сохраняет `80:3000`, ограничивает приложение 1200 МБ/1.5 CPU, updater — 900 МБ/1 CPU, а единственный route-map worker — 700 МБ/1 CPU. Node heap ограничен отдельно: 768 МБ для приложения, 384 МБ для map-процессов и 1024 МБ на build-шаге.

Файл `.env` необязателен: Compose имеет безопасные defaults провайдеров, а существующий server `.env` по-прежнему может переопределить их через стандартную Compose interpolation.

Обычное развёртывание:

```bash
cd /opt/routecraft
chmod +x scripts/deploy.sh scripts/backup-database.sh
./scripts/deploy.sh
```

Скрипт проверяет Docker/Compose, существующие каталоги, RAM и диск, последовательно собирает образы, запускает RouteCraft, ждёт local health и проверяет manifest/HEAD/Range. При первом запуске без обязательной карты он сам получает Алматы. При последующих обычных deploy карта повторно не загружается.

Явное обновление enabled-карт и deploy без пересборки:

```bash
./scripts/deploy.sh --update-maps
./scripts/deploy.sh --skip-build
```

Диагностический запуск одного enabled-региона (для обычного использования не требуется):

```bash
docker compose --profile maps run --rm map-updater --region kz-almaty
```

Региональный список задаётся только в `config/offline-regions.json`. В первой production-конфигурации включён Алматы с запасом для городских подъездов; Астана и Шымкент присутствуют, но имеют `enabled: false` и не обрабатываются. Updater закреплён на `go-pmtiles v1.31.0`, автоматически ищет свежую официальную daily build и вызывает удалённый `pmtiles extract` с одним download thread. Полный planet-файл на VPS не скачивается и не загружается в RAM. `PROTOMAPS_SOURCE_URL` — только диагностическое/тестовое переопределение.

Обновление выполняется one-shot контейнером и строго последовательно: lock → проверки RAM/диска → remote Range extract во временный файл → PMTiles v3/root/header/zoom/bounds validation → потоковый SHA-256 → atomic rename → atomic manifest → локальные HEAD/Range → retention. Хранятся активная и одна rollback-версия. Если обновление не удалось, рабочий manifest и прежняя карта не меняются.

Необязательный monthly timer не включается автоматически. Установка:

```bash
sudo cp deploy/systemd/routecraft-map-update.service deploy/systemd/routecraft-map-update.timer /etc/systemd/system/
sudo systemctl daemon-reload
sudo systemctl enable --now routecraft-map-update.timer
```

Консистентная SQLite-копия с проверкой целостности и retention 14 дней:

```bash
./scripts/backup-database.sh
```

Backup не запускается при активном map-updater lock; PMTiles резервировать не нужно, они воспроизводимы. Владелец не скачивает `.pmtiles`, не считает checksum и не редактирует generated manifest вручную.

Поскольку приложение одновременно доступно напрямую по публичному IP, `CF-Connecting-IP` намеренно не считается доверенным (`TRUSTED_PROXY_HEADER=none`). В Fetch API standalone Next.js фактический peer IP надёжно недоступен, поэтому текущий in-memory limiter не притворяется, что различает прямого клиента и локальный cloudflared. Для строгого per-IP perimeter потребуется отдельная доверенная граница/настройка origin вне этой задачи; произвольный клиентский header сейчас не используется.

Локальный MVP на Next.js, который принимает старт и от 2 до 100 адресов в зависимости от качества расчета, получает дорожную матрицу OSRM и выбирает порядок посещения с минимальным расчетным временем. Поддерживаются свободный финиш, фиксированный финиш и возврат к старту.

## Возможности

- адресные подсказки через server-side ArcGIS/Nominatim adapters;
- независимый выбор геометрии задачи и качества оптимизации;
- FAST до 100 адресов, BALANCED до 30 адресов и точный MAX до 15 адресов;
- геолокация браузера и обратное геокодирование старта;
- один запрос к OSRM Table API для всей направленной матрицы;
- доказанно точный расчет до 15 адресов: полный перебор до 8 и Held–Karp для 9–15;
- сравнение исходного и оптимального времени/расстояния;
- одновременное отображение исходного и оптимального маршрутов разными стилями;
- геометрия итогового маршрута из OSRM Route API;
- MapLibre GL JS-карта с отдельными слоями маршрута, старта, финиша и остановок;
- добавление новой остановки выбором точки на карте и обратным геокодированием;
- полноэкранный режим карты для водительского просмотра;
- PWA-оболочка и автоматическое восстановление приложения после потери сети;
- IndexedDB как основное хранилище активной поездки, истории, черновика и сохранённых адресов с миграцией прежнего localStorage;
- индивидуальные офлайн-карты по коридору маршрута: серверная очередь, один worker, сегменты PMTiles в OPFS, потоковая загрузка, отмена и проверка свободного места;
- явные состояния «онлайн», «нестабильная сеть» и «офлайн» без потери текущей поездки;
- безопасная очистка текущего маршрута и возврат к пустому планировщику;
- отдельный mobile-first режим активной поездки на `/trip`;
- восстановление незавершенной поездки, статусы остановок, прогресс и undo;
- GPS через `watchPosition`, маркер точности и ручное подтверждение прибытия;
- активное приближение карты, курс водителя, пройденная/оставшаяся линия и визуальные OSRM-подсказки по маневрам;
- перестроение только оставшихся точек, добавление и редактирование остановок;
- открытие следующей точки в Яндекс Картах или Google Maps;
- русскоязычные loading, empty и error-состояния;
- Zod-валидация всех входных данных API;
- ограничение частоты, timeout и in-memory cache для внешних запросов;
- массовая вставка адресов и импорт CSV/XLSX с preview, mapping колонок и частичными ошибками;
- метаданные остановок, приоритеты, ограничения порядка, временные окна и время обслуживания;
- расчетное расписание с планируемым стартом, ожиданием, ETA и явными нарушениями окон;
- независимые цели «быстрее», «короче» и «компромисс» с дедупликацией одинаковых вариантов;
- локальная история, повтор, независимое дублирование, экспорт CSV/XLSX и копирование порядка;
- публичные ссылки без телефонов и комментариев через SQLite с TTL и постоянным Docker volume.

## Технологии

Next.js 16 (App Router), React 19, TypeScript 5, Tailwind CSS 4, MapLibre GL JS, PMTiles, Protomaps basemaps, IndexedDB, OPFS, Zod, Vitest, ESLint, `read-excel-file`, `write-excel-file` и встроенный `node:sqlite`.

## Импорт, расписание и обмен маршрутами

Кнопка «Импорт адресов» принимает текст (одна остановка на строку), CSV и XLSX. CSV автоматически распознает разделители `,`, `;` и TAB, включая русские Excel-файлы с BOM. Для файлов сначала показывается preview и сопоставление колонок. Одинаковые адреса сохраняются как отдельные заказы, но одинаковый запрос геокодинга выполняется один раз. Строки обрабатываются независимо: неоднозначный адрес можно выбрать вручную, ненайденный — исправить, повторить или исключить. Ограничение импорта — 500 строк и 5 МБ; в текущий маршрут пользователь явно выбирает не больше лимита активного режима.

Для остановки доступны имя клиента, телефон, комментарий, приоритет, позиционное ограничение, временное окно и длительность обслуживания. Планируемое начало позволяет рассчитать ожидаемые прибытия, ожидание до открытия окна и завершение маршрута. Эти значения расчетные: публичный OSRM не передает пробки в реальном времени.

Высокий приоритет является мягким предпочтением среди близких допустимых маршрутов. Он не отменяет hard constraints, не создает нарушения временных окон и не гарантирует конкретную позицию. Вес ограничен примерно одной минутой для цели fastest, 500 метрами для shortest и небольшим нормализованным компромиссом для balanced.

История маршрутов, черновик планировщика, сохранённые адреса и активная поездка сохраняются в IndexedDB текущего браузера. Старые записи из `localStorage` переносятся автоматически при первом чтении. Публичная ссылка хранит очищенный DTO без телефона и комментария в SQLite. В production Docker файл расположен в host bind mount `/data/routecraft/db/routecraft.db`, переживает рестарт/redeploy и автоматически очищается по TTL 30 дней; без `ROUTECRAFT_DB_PATH`/`SHARED_ROUTE_DATABASE_PATH` репозиторий использует временный `:memory:` fallback.

## Offline-first и PWA

После первого успешного открытия service worker сохраняет оболочку приложения. Уже рассчитанная поездка, порядок, статусы, ограничения, ETA, последняя GPS-позиция и инструкции остаются доступны без сети. Геокодирование неизвестного адреса, новый расчёт через OSRM и серверное перестроение честно требуют соединения; приложение не подменяет их прямыми линиями.

Карта выбирается в порядке `локальный PMTiles → глобальный удалённый PMTiles → пустая подложка с маршрутом`. Регион считается подходящим для офлайн-установки только при полном покрытии геометрии с запасом; отсутствие Уфы, Москвы или другого города в региональном manifest не отключает онлайн-подложку. Во время выбора/чтения источника виден статус загрузки, а при ошибке маршрут и точки остаются на нейтральном фоне с понятным сообщением. Бинарные PMTiles не включены в Git: перед публикацией регионального пакета его нужно положить по URL из manifest и отметить `available: true`.

Подробная эксплуатационная инструкция: [docs/offline-first.md](docs/offline-first.md).

### Offline architecture

Критические данные идут через application ports в IndexedDB/OPFS adapters. React-компоненты не открывают IndexedDB и OPFS напрямую. Карта запрашивает `MapArchiveSource`, а источник сам выбирает локальный или удалённый архив.

### PWA

Manifest находится в `src/app/manifest.ts`. Типизированный исходник service worker — в `src/infrastructure/pwa/service-worker.ts`, а `public/sw.js` генерируется во время сборки. Критический shell кэшируется атомарно: неудачная установка не активируется и не удаляет cache предыдущего build ID. Старые cache удаляются только после проверки нового shell.

### Active trip persistence

Полный versioned snapshot сохраняется после значимых действий и GPS checkpoint. При reroute сохраняются ограничения оставшихся точек, а ETA заменяются результатом нового расписания. Active trip имеет приоритет над черновиком и тяжёлой историей при исчерпании quota.

### IndexedDB

База `routecraft` содержит stores `activeTrip`, `routeHistory`, `savedAddresses`, `offlineMaps`, `syncQueue` и `appMetadata`. Прежние active trip, история и черновик из localStorage мигрируют при первом чтении.

### OPFS

Большие архивы пишутся потоком в `/routecraft/maps`. PMTiles adapter читает только нужный диапазон через `File.slice(offset, offset + length)`, не загружая архив целиком в RAM.

### Offline maps, MapLibre и PMTiles

Leaflet заменён на MapLibre GL JS. Маршруты, остановки, состояния точек и GPS остаются отдельными GeoJSON/HTML-marker слоями. Подложка использует PMTiles и совместимый Protomaps/OpenStreetMap style.

### Map manifest

Стиль карты создаётся одной фабрикой `createRouteCraftMapStyle`: она сопоставляет реальные `vector_layers` архива с логическими слоями RouteCraft, формирует светлую/тёмную палитру и режим «Для водителя». Переключение темы или режима сохраняет экземпляр MapLibre, viewport, маршрут и GPS. Для online-карты используются glyphs Protomaps, а установленный offline-пакет использует локальные Noto Sans glyphs и light/dark sprites из `public/map-assets`.

Проверить metadata удалённого или локального архива без загрузки файла целиком можно командами:

```bash
npm run inspect:map-source
node scripts/inspect-pmtiles-source.mjs <URL-или-путь.pmtiles>
```

Диагностика выводит PMTiles spec/version, bounds, zoom, tile type, настоящие vector layers с полями и доступность glyphs/sprites. Для текущего Protomaps v4 source обнаружены слои `boundaries`, `buildings`, `earth`, `landcover`, `landuse`, `places`, `pois`, `roads`, `water`.

`config/offline-regions.json` — единственный редактируемый каталог регионов. Generated `/data/routecraft/maps/manifest.json` содержит фактическую версию, URL, точный размер, SHA-256, bounds и zoom. Реальные бинарные файлы и manifest создаёт updater вне Git/Docker image. Полный автоматический pipeline и rollback: [docs/pmtiles-publishing.md](docs/pmtiles-publishing.md).

Кнопка «Скачать карту маршрута» явно создаёт задачу по текущей ревизии реальной дорожной геометрии. Один `map-worker` последовательно извлекает обзор, коридоры участков и детальные зоны остановок, валидирует PMTiles и публикует сегменты атомарно. Браузер скачивает их по одному в OPFS, показывает реальные байты, умеет отменять/продолжать установку и автоматически выбирает сегмент текущей цели. Заранее опубликованные региональные пакеты остаются дополнительным вариантом для популярных городов.

Глобальная online-подложка использует same-origin URL `/maps/global/v4.pmtiles`. Route Handler передаёт `Range` в `BASEMAP_PMTILES_UPSTREAM_URL`, сохраняет статус `206` и заголовки `Content-Range`, `Content-Length`, `Accept-Ranges`, а тело отдаёт исходным `ReadableStream`. Полный planet-файл не скачивается на VPS и не собирается в `ArrayBuffer`; GET без `Range` отклоняется, чтобы случайно не проксировать весь архив. `NEXT_PUBLIC_BASEMAP_PMTILES_URL` встраивается во frontend при Docker build и в Compose зафиксирован на локальном proxy URL. Для долгосрочного production всё ещё рекомендуется собственный PMTiles object storage/CDN вместо зависимости от публичного daily source.

### Saved addresses

Пользователь задаёт собственное название, ищет, редактирует и удаляет локальные адреса. Выбор сохранённой записи использует валидные координаты напрямую без повторного geocoding. Вероятные дубликаты определяются по нормализованному адресу и близким координатам.

### Known offline limitations

Без сети нельзя геокодировать неизвестный адрес, получить новую точную дорожную геометрию/матрицу или выполнить server-side reroute. Без установленного маршрутного или регионального PMTiles маршрут и точки видны на нейтральном фоне, но базовой карты нет. Данные не синхронизируются между устройствами, профилями браузера или после очистки site data.

## Lane guidance

OSRM Route API запрашивается с `steps=true`. Infrastructure mapper выбирает только `steps[].intersections[]`, совпадающий с `maneuver.location`, нормализует `lanes[].indications` и сохраняет подтверждённые provider-поля `valid`/`active` в независимую модель RouteCraft. Неизвестные направления безопасно игнорируются. Подсказки по полосам отображаются только там, где routing provider и данные OpenStreetMap содержат соответствующую информацию; RouteCraft не угадывает число полос или подходящее направление.

Текущий манёвр определяется по прогрессу вдоль дорожной геометрии. Ограниченный локальный поиск, защита от скачка GPS назад и hysteresis не дают подсказке мигать или вернуться к уже пройденному перекрёстку. Порог появления адаптируется к достоверной свежей скорости, а при старой/неточной позиции используется безопасный городской порог. После reroute revision меняется и старые полосы сразу перестают считаться актуальными.

## Screen Wake Lock

Во время явного запуска поездки RouteCraft запрашивает стандартный `navigator.wakeLock.request("screen")`, если сохранённая настройка «Экран всегда включён» активна. На экране поездки виден честный статус. Настройка сохраняется в IndexedDB (`appMetadata`), но `WakeLockSentinel` никогда не сохраняется. После `visibilitychange`, `pageshow` или `focus` приложение проверяет видимость документа и при необходимости запрашивает новый lock без параллельных запросов. Lock освобождается при ручном отключении, завершении/отмене поездки и размонтировании контролирующего экрана.

## Browser limitations

Screen Wake Lock зависит от браузера, режима установки PWA и ограничений ОС. Система может снять lock, пользователь всегда может вручную заблокировать экран, а при низком заряде или выгрузке вкладки удержание не гарантируется. Это не native background GPS: при выключенном или заблокированном экране браузерная геолокация также не гарантируется. RouteCraft не управляет яркостью, не обходит системную блокировку и не реализует голосовые подсказки/SpeechSynthesis.

## Offline behavior

Navigation steps, maneuver location и lane data входят в versioned snapshot активной поездки и восстанавливаются из IndexedDB без нового обращения к OSRM. Поэтому уже подготовленные подсказки продолжают работать offline. После серьёзного отклонения старые полосы скрываются; точные новые полосы появятся только после online road reroute. Wake Lock и GPS не зависят от сети, Service Worker, OSRM или PMTiles, но после reload всегда создаётся новый lock — старый sentinel не восстанавливается.

## Быстрый запуск

Требуется Node.js 22+ (рекомендуется актуальная LTS-версия).

```bash
npm install
cp .env.example .env.local
npm run dev
```

На Windows вместо `cp` можно выполнить:

```powershell
Copy-Item .env.example .env.local
```

Откройте [http://localhost:3000](http://localhost:3000).

## Запуск в Docker

Перед первым запуском создайте локальный файл окружения:

```powershell
Copy-Item .env.example .env
```

Для Docker Compose 1.29.2 используется совместимое имя `docker-compose.yml`:

```bash
docker-compose up -d --build
```

После изменения `NEXT_PUBLIC_BASEMAP_PMTILES_URL` обязательна чистая пересборка, потому что переменная встраивается в клиентский bundle:

```bash
docker-compose down
docker-compose build --no-cache routecraft
docker-compose up -d
```

Приложение будет доступно на [http://localhost](http://localhost). Остановить
контейнер можно командой:

```bash
docker-compose down
```

Файл `.env` не включается в Docker-образ и архив с исходниками.

Дополнительные команды:

```bash
npm run lint
npm run typecheck
npm test
npm run test:e2e
npm run build
npm start
npm run benchmark
```

## Переменные окружения

| Переменная | Значение по умолчанию | Назначение |
|---|---|---|
| `GEOCODING_PROVIDER` | `auto` | `auto`, `arcgis` или `nominatim` |
| `ARCGIS_GEOCODING_BASE_URL` | ArcGIS World Geocoder | Основной геокодер в режиме `auto` |
| `NOMINATIM_BASE_URL` | `https://nominatim.openstreetmap.org` | Резервный геокодер в режиме `auto` |
| `OSRM_BASE_URL` | `https://router.project-osrm.org` | Сервер матрицы и маршрутов |
| `GEOCODING_COUNTRY_CODES` | не задано | Необязательное ограничение поиска, например `ru,kz` |
| `APP_USER_AGENT` | `RouteCraft/1.0 (local-development)` | Идентификатор server-side запросов |
| `EXTERNAL_API_TIMEOUT_MS` | `10000` | Timeout внешних HTTP-запросов |
| `MAX_DEEP_SEARCH_TIME_MS` | `30000` | Верхний time budget углубленного поиска |
| `TRUSTED_PROXY_HEADER` | `none` | Единственный доверенный IP-header от настроенного reverse proxy: `x-real-ip`, `cf-connecting-ip` или `none`; `X-Forwarded-For` намеренно не принимается |
| `OSRM_MAX_CONCURRENCY` | `6` | Максимум одновременных запросов одного контейнера к OSRM |
| `OSRM_MAX_QUEUE` | `20` | Максимальный размер очереди запросов к OSRM |
| `OSRM_QUEUE_TIMEOUT_MS` | `2000` | Максимальное ожидание места в очереди OSRM |
| `NEXT_PUBLIC_BASEMAP_PMTILES_URL` | `/maps/global/v4.pmtiles` | Same-origin URL online-подложки; Docker встраивает значение как build arg |
| `BASEMAP_PMTILES_UPSTREAM_URL` | Source Cooperative Protomaps v4 | Серверный upstream для потокового Range-прокси |
| `BASEMAP_PROXY_TIMEOUT_MS` | `15000` | Timeout соединения и потокового ответа upstream, максимум 60 секунд |
| `SHARED_ROUTE_DATABASE_PATH` | `:memory:` вне настроенного окружения | Файл SQLite для публичных ссылок; Docker задаёт `/data/routecraft/routecraft.db` |
| `ROUTECRAFT_ROUTE_MAP_CONFIG` | `config/offline-route-maps.json` | Лимиты очереди, RAM/диска, zoom, размеров и TTL для одного route-map worker |

Для публичного Nominatim задайте осмысленный `APP_USER_AGENT` с названием приложения и контактным адресом.

## Архитектура

Проект следует Clean Architecture: зависимости направлены внутрь. `domain` ничего не знает о фреймворках; `application` зависит только от домена и собственных ports; `infrastructure` реализует ports; `presentation` адаптирует HTTP и React; `app` содержит только Next.js entrypoints. Правила ESLint запрещают домену и application-слою импортировать внешние слои.

```text
src/
├── app/
│   ├── api/
│   ├── layout.tsx
│   └── page.tsx                 # Next.js entrypoints
├── domain/route/
│   ├── route.constants.ts
│   ├── route.errors.ts
│   ├── route.types.ts
│   ├── route-permutations.ts
│   ├── route-optimizer.ts       # совместимый facade
│   └── optimization/
│       ├── strategy-resolver.ts
│       ├── fast/                # Haversine matrix
│       ├── heuristics/          # NN, multi-start, directed 2-opt
│       ├── exact/               # brute force, Held–Karp
│       └── deep/                # time-budget deep search
├── application/
│   ├── errors/
│   ├── models/
│   ├── ports/                   # контракты внешних систем
│   └── use-cases/               # сценарии приложения
├── infrastructure/
│   ├── composition/             # composition root / DI
│   ├── config/
│   ├── cache/
│   ├── http/
│   ├── geocoding/               # ArcGIS/Nominatim adapters
│   └── routing/                 # OSRM adapters
├── presentation/
│   ├── api/                     # Zod и HTTP error mapping
│   └── route-planner/
│       ├── components/
│       ├── hooks/
│       └── services/            # browser API client
└── shared/formatters/
```

UI обращается только к локальным API routes. Endpoint `/api/optimize` валидирует запрос и вызывает `OptimizeRouteUseCase`. Use case работает через `RouteMatrixPort` и `RouteGeometryPort`, применяет чистый доменный оптимизатор и не знает об OSRM. Все реализации собираются в единственном composition root `src/infrastructure/composition/server-container.ts`.

### Локальные API endpoints

- `GET /api/geocode?q=...` — до 5 адресных подсказок;
- `GET /api/reverse-geocode?lat=...&lon=...` — адрес координат;
- `GET /api/health` — быстрая проверка приложения; `?deep=1` дополнительно проверяет OSRM и геокодинг для ONLINE/DEGRADED;
- `POST /api/route-matrix` — направленная матрица для 3–31 точки;
- `POST /api/route-geometry` — геометрия упорядоченных точек;
- `POST /api/optimize` — полный пользовательский сценарий. Frontend передает только `routeMode`, `optimizationMode`, старт и адреса; техническую стратегию выбирает backend.

Пример запроса:

```json
{
  "routeMode": "free-finish",
  "optimizationMode": "balanced",
  "start": { "lat": 43.2389, "lon": 76.8897 },
  "destinations": [
    { "lat": 43.25, "lon": 76.92 },
    { "lat": 43.22, "lon": 76.85 }
  ]
}
```

### Публичные внешние endpoints

- ArcGIS World Geocoder: `/findAddressCandidates` и `/reverseGeocode`;
- Nominatim: `/search` и `/reverse` как резервный provider;
- OSRM: `/table/v1/driving/{coordinates}` и `/route/v1/driving/{coordinates}`. После оптимизации Route API вызывается для исходного и оптимального порядка, чтобы сравнить обе линии на карте.

URL внешнего провайдера никогда не принимается от клиента: он читается только из server environment.

## Как работает оптимизация

`RouteMode` и `OptimizationMode` независимы. Первый определяет ограничения начала/финиша, второй — источник матрицы и глубину поиска.

| Качество | Адресов | Матрица | Стратегия | Статус результата |
|---|---:|---|---|---|
| FAST | 2–100 | локальная Haversine | multi-start NN + directed-safe 2-opt | `approximate` |
| BALANCED | 2–30 | OSRM Table одним запросом | multi-start NN + directed 2-opt | `approximate` |
| MAX | 2–8 | OSRM Table | полный перебор | `proven` |
| MAX | 9–15 | OSRM Table | Held–Karp DP | `proven` |

FAST не вызывает OSRM Table для выбора порядка. После выбора порядка OSRM Route используется только для реальной геометрии, времени и расстояния. Для 100 адресов геометрия автоматически разбивается на совместимые с provider части и объединяется.

BALANCED — режим по умолчанию. Он учитывает направленную дорожную матрицу, где `A → B` может отличаться от `B → A`, но не обещает математический оптимум.

MAX отображается в интерфейсе как «Точный» и ограничен 15 адресами. Для всего доступного диапазона результат имеет статус `proven`: до 8 адресов используется полный перебор, для 9–15 — Held–Karp.

При добавлении временных окон, приоритетов или ограничений порядка до 8 адресов MAX выполняет полный перебор с лексикографической оценкой. Для 9–15 адресов такие расширенные правила применяются корректно, но результат помечается `best-found`, а не выдается за доказанный оптимум. Очередность критериев: hard constraints, число нарушенных окон, суммарное опоздание, выбранная цель и приоритет как preference.

Общие route constraints (`free-finish`, `fixed-finish`, `round-trip`) сосредоточены в `optimization/route-paths.ts` и применяются одинаково ко всем стратегиям.

## Реальные benchmarks

Выполнены командой `npm run benchmark` на встроенном Node.js 24.18.0. Это синтетические направленные матрицы без сетевого времени OSRM; значения зависят от CPU и текущей нагрузки.

| Стратегия | Адресов | Время | DP states | Компактная DP-память | Улучшений |
|---|---:|---:|---:|---:|---:|
| FAST Haversine | 100 | 404,23 мс | — | — | 0 |
| Brute force | 8 | 44,50 мс | — | — | 0 |
| Held–Karp | 10 | 2,84 мс | 5 120 | 0,10 МБ | 0 |
| Held–Karp | 12 | 3,18 мс | 24 576 | 0,47 МБ | 0 |
| Held–Karp | 15 | 31,84 мс | 245 760 | 4,69 МБ | 0 |
| Deep search | 16 | 2,62 мс | — | — | 1 |
| Deep search | 20 | 3,70 мс | — | — | 0 |

В текущей среде Held–Karp для 15 адресов имеет приемлемые время и память, поэтому пользовательский режим «Точный» ограничен 15 адресами. Экспериментальная стратегия `deep-search` сохранена внутри доменного слоя для будущих исследований, но публичный API ее не выбирает.

Unit- и application-тесты покрывают Haversine, NN/multi-start, directed 2-opt, все RouteMode, resolver, brute force, Held–Karp, deep search, статусы доказанности, ограничения API и отсутствие OSRM Table в FAST.

## Кэширование и ограничения

Геокодинг кэшируется в памяти процесса на 10 минут по нормализованному запросу и списку стран. В режиме `auto` сначала используется ArcGIS World Geocoder, а Nominatim служит резервом. Результаты фильтруются по `GEOCODING_COUNTRY_CODES`. Внешние запросы сериализуются с интервалом примерно в одну секунду; frontend использует debounce 800 мс, минимум 3 символа, `AbortController` и дедупликацию последнего запроса. Публичные API защищены раздельными in-memory token-bucket лимитами, ограниченными очередями и ответом `429 Retry-After`; запросы к OSRM имеют общий предел параллелизма. Эти лимиты локальны одному контейнеру, поэтому для нескольких реплик потребуется внешний distributed limiter.

### Node 22 и SQLite

Production-образ использует Node 22, typings зафиксированы на `@types/node` 22.x, а `package.json` требует Node `>=22.13 <23`. В этой линии `node:sqlite` больше не требует CLI-флага начиная с 22.13, но остаётся API в active development и может выводить `ExperimentalWarning`; предупреждение намеренно не скрывается. Интеграционный тест открывает файловую базу повторно и проверяет сохранность публичной ссылки после рестарта репозитория. Переход на стабильный внешний SQLite-драйвер остаётся отдельным backlog, если политика production-среды запретит experimental API.

Публичный Nominatim подходит для разработки и прототипирования, но перед production-запуском необходимо проверить usage policy или перейти на коммерческого/self-hosted провайдера.

Публичный OSRM не учитывает пробки в реальном времени, не гарантирует SLA и может ограничивать нагрузку. Это прямо указано в интерфейсе.

### Известные ограничения

- Публичный OSRM может ограничивать или замедлять крупные матрицы BALANCED; лимит приложения равен 30 адресам, но production-провайдер должен иметь подходящий SLA.
- FAST поддерживает 100 адресов для выбора порядка, однако реальная скорость получения геометрии зависит от публичного OSRM. Длинные последовательности разбиваются на несколько Route API-запросов и объединяются.
- `calculationTimeMs` отражает работу алгоритма после получения матрицы и не включает сетевую задержку geocoding/OSRM.
- Память `heapDelta` в benchmark нестабильна из-за сборщика мусора; для Held–Karp отдельно выводится детерминированный размер typed arrays.

## Замена providers

Создайте adapter для `GeocodingPort`, `RouteMatrixPort` и/или `RouteGeometryPort`, затем подключите его в `src/infrastructure/composition/server-container.ts`. Domain, use cases, API routes и UI менять не требуется. Так можно подключить Yandex, 2GIS или собственную инфраструктуру.

## Перед production-релизом

- выбрать провайдеров с подходящими SLA, лимитами и условиями использования;
- добавить распределенный rate limiting/cache для нескольких инстансов;
- настроить мониторинг, tracing и контроль ошибок;
- защитить API от abuse и ограничить размер/частоту запросов на perimeter;
- добавить integration/e2e-тесты с mock-серверами providers;
- настроить CSP, контактный User-Agent и production environment;
- проверить лицензии и обязательную attribution картографических данных.

## Идеи второй версии

Drag-and-drop исходного порядка, коммерческие providers с учетом трафика, аккаунты, облачная синхронизация и история поездок. Публичные ссылки уже хранятся в файловом SQLite с Docker volume, TTL 30 дней и ограничением 10 000 записей.

Устройство режима активной поездки и его ограничения описаны в `docs/active-trip.md`.
