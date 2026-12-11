# Бекенд для интернет-магазина (JS)

[![hexlet-check](https://github.com/TiltStable/middle-nodejs-project-437/actions/workflows/hexlet-check.yml/badge.svg)](https://github.com/TiltStable/middle-nodejs-project-437/actions)
[![main](https://github.com/TiltStable/middle-nodejs-project-437/actions/workflows/main.yml/badge.svg)](https://github.com/TiltStable/middle-nodejs-project-437/actions/workflows/main.yml)

**Живой магазин:** <https://bp437-store.onrender.com>

Реализуйте бекенд интернет-магазина комплектующих: регистрацию и авторизацию, каталог с
фильтрами и пагинацией, промо-блоки главной, оформление заказа и личный кабинет с историей.
Фреймворк выбираете сами, данные храните в PostgreSQL. Фронтенд предоставляет Хекслет —
готовое приложение, которое подключается к вашему API и работает только тогда, когда API
отвечает по описанному контракту.

Учебный проект Хекслета: https://ru.hexlet.io/programs/middle-nodejs
Как это должно работать: https://files.hexlet.app/a/qf7bsq

## Стек

- JavaScript (ESM), [Fastify](https://fastify.dev/) 5, [node-postgres](https://node-postgres.com/) (pg)
- PostgreSQL 18 (в разработке — Docker-контейнер); схема — SQL-миграции
  (`migrations/*.sql`, применяются при старте), каталог заливается
  идемпотентным сидом (`make migrate`, `make seed`)
- Тесты: [Vitest](https://vitest.dev/) на [PGlite](https://github.com/electric-sql/pglite)
  (тот же SQL, база в памяти); линтер: [oxc](https://oxc.rs/) (oxlint + oxfmt)

## Установка

Требуется Node.js >= 22 и доступный PostgreSQL. Подключение к базе и порт
приложения берутся из переменных окружения `DATABASE_URL` и `PORT`
(можно держать в локальном `.env`).

```bash
git clone https://github.com/TiltStable/middle-nodejs-project-437.git
cd middle-nodejs-project-437
make install
```

## Использование

```bash
# Запуск: сервер слушает 0.0.0.0 на порту из PORT (по умолчанию 8080)
make start

# Проверка живости (не зависит от базы)
curl http://localhost:8080/api/health
# {"status":"ok"}

# Линтер и тесты
make lint
make test

# Миграции и заливка каталога (при старте сервера выполняются сами)
make migrate
make seed
```

---

<details>
<summary>Автоматические тесты Хекслета</summary>

Тесты запускаются на каждый коммит. За запуск отвечает файл `.github/workflows/hexlet-check.yml` — не удаляйте и не переименовывайте ни его, ни репозиторий.

</details>

## О Хекслете

[Хекслет](https://ru.hexlet.io/) — школа программирования: авторские программы обучения с практикой, поддержкой наставников и реальными проектами, которые остаются в резюме. Этот репозиторий — один из таких проектов.
