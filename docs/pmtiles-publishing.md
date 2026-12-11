# Автоматическая публикация региональных PMTiles

## Источник конфигурации

Регионы задаются только в `config/offline-regions.json`. Production по умолчанию обрабатывает Алматы; Астана и Шымкент не извлекаются, пока у них `enabled: false`. Bounds Алматы `[76.55,42.95,77.35,43.55]` включают город и запас основных подъездов, zoom — `0..15`.

Generated `/data/routecraft/maps/manifest.json` не редактируется вручную. Пока ни одной карты нет, Next.js возвращает встроенный manifest с `available: false` из той же region config.

## Автоматический pipeline

`map-updater` — отдельный one-shot образ из `Dockerfile.map-updater` с закреплённым `go-pmtiles v1.31.0`. Он автоматически проверяет свежие официальные daily builds `https://build.protomaps.com/YYYYMMDD.pmtiles` маленьким Range-запросом. `PROTOMAPS_SOURCE_URL` разрешён только как явный override для теста или диагностики.

Для каждого enabled-региона строго последовательно выполняются:

1. atomic lock `/data/routecraft/maps/.map-updater.lock`;
2. очистка только устаревших `.partial`;
3. проверки доступной RAM и свободного диска с запасом для старой, новой и временной версии;
4. `pmtiles extract <remote-source> <file.partial> --bbox=... --minzoom=... --maxzoom=... --download-threads=1`;
5. проверка размера, PMTiles v3 magic/version, root directory, `pmtiles verify`, bounds и zoom;
6. потоковый SHA-256;
7. atomic rename `.partial → .pmtiles`;
8. запись и JSON validation `manifest.json.partial`, затем atomic switch;
9. локальные HTTP `HEAD` и `Range: bytes=0-126` через Next.js;
10. retention: активная и одна предыдущая версия.

Полный planet PMTiles не скачивается: CLI читает удалённый archive диапазонами и записывает только региональный output. Node не читает итоговый архив целиком в Buffer.

Если extract, validation или HTTP-проверка завершаются ошибкой, partial удаляется, manifest возвращается к прежним байтам, старая карта не удаляется, lock освобождается, процесс завершает работу с ненулевым кодом.

## Запуск

Обычный deployment сам получает обязательную карту только при её отсутствии:

```bash
./scripts/deploy.sh
```

Явное обновление и диагностический запуск:

```bash
./scripts/deploy.sh --update-maps
docker compose --profile maps run --rm map-updater --region kz-almaty
```

Владелец не скачивает `.pmtiles`, не вычисляет checksum и не редактирует manifest вручную.

## Публикация и браузерный offline

Next.js обслуживает `/maps/manifest.json` без долгого cache, а versioned `.pmtiles` — как immutable с `Accept-Ranges: bytes`, ETag и Last-Modified. Браузер скачивает выбранный регион потоком во временный OPFS-файл, повторно валидирует и только затем активирует его. Поэтому server rollback и browser rollback независимы и оба сохраняют последнюю рабочую версию.

Для проверки:

```bash
curl -I http://127.0.0.1/maps/manifest.json
curl -D - -o /dev/null -H 'Range: bytes=0-16383' http://127.0.0.1/maps/kz/<actual-file>.pmtiles
```

Ожидаются `206 Partial Content`, `Accept-Ranges: bytes`, `Content-Range: bytes 0-16383/<size>` и `Content-Length: 16384`.

Upstream: [Protomaps getting started](https://docs.protomaps.com/guide/getting-started), [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli), [go-pmtiles releases](https://github.com/protomaps/go-pmtiles/releases).
