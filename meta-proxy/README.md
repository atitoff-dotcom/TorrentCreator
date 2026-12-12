# meta-proxy

Лёгкий кэширующий reverse-proxy на Go для **TorrentCreator**, объединяющий доступ к **TMDB** и **Kinopoisk Unofficial API** (плюс опциональное проксирование постеров TMDB) через ваш VPS.

## Возможности
- **Один бинарник без CGO** (`modernc.org/sqlite` в WAL-режиме + gzip-сжатие JSON).
- **Гибкое кэширование (по умолчанию вечное):** отдельные `details_ttl` и `search_ttl` (`"0"` = вечно, или `"72h"` / `"7d"`), `allow_refresh` (`?refresh=1` / `X-Cache-Bypass: 1`), `stale_if_error`, нормализация query-параметров и регистра поисковых строк.
- **Пул API-ключей на каждый источник:**
  - Round-robin распределение нагрузки;
  - Автоматический ретрай на следующем живом ключе при `402` (дневная квота КП → cooldown до `00:05 МСК`), `429` (RPS → `Retry-After` или `cooldown_429`), `401/403`;
  - **Hot-reload ключей и настроек по `SIGHUP`** без рестарта сервиса (`systemctl reload meta-proxy`).
- **Дедупликация (`singleflight`)** — одновременные одинаковые запросы уходят в upstream ровно один раз.
- **Защита VPS:** опциональный `client_token`, per-IP rate-limit (отдельный лимит на `?refresh=1`), приватная статистика `/admin/stats` (ключи маскируются).
- **Прокси постеров TMDB** (`/tmdb-img/...`) с вечным дисковым кэшем.

## Маршруты
- `GET /tmdb/{path...}` → `https://api.themoviedb.org/3/{path}` (пример: `/tmdb/search/multi?query=Matrix&language=ru-RU`, `/tmdb/movie/603`)
- `GET /kp/{path...}` → `https://kinopoiskapiunofficial.tech/api/{path}` (пример: `/kp/v2.2/films/301`, `/kp/v1/staff?filmId=301`)
- `GET /tmdb-img/{path...}` → `https://image.tmdb.org/t/p/{path}` (пример: `/tmdb-img/w500/abc.jpg`)
- `GET /health` — проверка состояния
- `GET /admin/stats` — статистика кэша и пулов ключей (требует `X-Admin-Token`)

В ответах выставляется заголовок `X-Cache: HIT | MISS | STALE | BYPASS`.

## Сборка и запуск

### Локально / тест
```bash
cp config.example.yaml config.yaml
# Заполните api_keys в config.yaml
go run ./cmd/meta-proxy -config config.yaml
```

### Кросс-компиляция под Linux VPS (amd64) с Windows (PowerShell)
```powershell
$env:CGO_ENABLED="0"; $env:GOOS="linux"; $env:GOARCH="amd64"
go build -trimpath -ldflags="-s -w" -o meta-proxy ./cmd/meta-proxy
```

### Деплой на VPS (systemd + Caddy)
1. Скопируйте `meta-proxy` и `config.yaml` в `/opt/meta-proxy/`.
2. Установите юнит из `deploy/meta-proxy.service` в `/etc/systemd/system/meta-proxy.service`, затем:
   ```bash
   sudo systemctl daemon-reload
   sudo systemctl enable --now meta-proxy
   ```
3. Поставьте перед ним Caddy (`deploy/Caddyfile.example`) или Nginx для автоматического HTTPS.
4. После добавления новых API-ключей в `config.yaml`:
   ```bash
   sudo systemctl reload meta-proxy
   ```
