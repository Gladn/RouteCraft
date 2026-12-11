# CI/CD RouteCraft

В GitHub откройте **Actions → RouteCraft CI/CD → Run workflow**. В списке **Branch** выберите ветку. По умолчанию запускаются проверки. Для выкладки выберите `main` и включите `deploy`. Pull request и push в `main` запускают CI автоматически.

После успешного CI workflow собирает образы приложения и воркера для `linux/amd64` и публикует их в GitHub Container Registry с тегом SHA коммита. Сервер получает эти образы по хешам содержимого. Деплой проверяет `/api/health` и запуск воркера. Если проверка провалилась после переключения, скрипт возвращает предыдущие образы. SQLite, карты и бэкапы находятся в `/data/routecraft` и переживают замену контейнеров.

## Конфигурация production

Окружение GitHub `production` разрешает выкладку из ветки `main`. Оно содержит три секрета.

| Секрет | Назначение |
| --- | --- |
| `ROUTECRAFT_DEPLOY_HOST` | Адрес Hetzner |
| `ROUTECRAFT_DEPLOY_KEY` | Отдельный ключ с принудительным вызовом обработчика деплоя |
| `ROUTECRAFT_DEPLOY_KNOWN_HOSTS` | Проверенный ключ хоста для SSH |

На Hetzner используются Compose v2, `/opt/routecraft/.env`, копии `docker-compose.yml` и `deploy/compose.release.yml` в `/etc/routecraft/` и обработчик `/usr/local/sbin/routecraft-ci-deploy` из `deploy/routecraft-ci-deploy.sh`. При изменении этих файлов обновите серверные копии перед деплоем. Состояние последней успешной выкладки записывается в `/var/lib/routecraft-deploy/revision`. Офлайн-карты обновляются отдельным заданием через map-updater.
