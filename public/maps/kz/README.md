# Региональные PMTiles

Production PMTiles не хранятся в Git и не копируются в Docker image. Их автоматически создаёт one-shot `map-updater` в `/data/routecraft/maps/kz` по `config/offline-regions.json`. Ручная загрузка файла, checksum и редактирование generated manifest владельцем не требуются.
