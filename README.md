# chattoseat-yookassa

Проект для трека 2 «Интегратор» хакатона «Агентизация платежей с MCP ЮKassa». Покупатель выбирает мероприятие, бронирует места и получает ссылку на оплату. Администратор видит брони и оплаты в `/admin`. Один сайт обслуживает несколько клиентов. Новый клиент подключается JSON-файлом профиля, без изменения кода.

Сейчас готов каркас: каталог из API, переключение профилей и пустая таблица броней. Клиентский чат, MCP ЮKassa и агент админки входят в следующий этап.

## Структура

| Папка | Что внутри | Стек |
| --- | --- | --- |
| `web/` | Витрина (`/`) и админка (`/admin`) | React Router 8 (SSR), React 19, Vite 7, Tailwind CSS 4, Base UI |
| `api/` | Профили, каталог, брони | NestJS 11, Prisma 7, PostgreSQL 17 |
| `api/profiles/` | Конфигурация клиентов: бренд, оформление, каталог, платёжные настройки | JSON |

Профиль выбирается параметром `?profile=studio`. Без параметра открывается `dvizh`.

| Запрос | Ответ |
| --- | --- |
| `GET /api/profiles` | Список профилей для переключателя |
| `GET /api/events?profileId=dvizh` | Бренд, правила брони и каталог со свободными местами |
| `GET /api/admin/bookings?profileId=dvizh` | Брони профиля и счётчики по мероприятиям |
| `GET /api/health` | `{"status":"ok"}` |

## Запуск

Нужны Node.js 22, pnpm 10, Bun 1.4 и Docker. База слушает `127.0.0.1:5434`, API — порт `3001`, витрина — `5173`. Если порт `5173` занят, Vite выберет следующий свободный и выведет его адрес.

```bash
# Терминал 1, из api/
cp .env.example .env.development
bun install --frozen-lockfile
docker compose -f docker-compose.dev.yml up -d db
bun run prisma:generate
bun run prisma:deploy:dev
bun run start:dev
```

```bash
# Терминал 2, из web/
cp .env.development.example .env.development
pnpm install --frozen-lockfile
pnpm dev
```

## Проверки

```bash
# api/
bun run lint
bun run test
bun run build

# web/
pnpm typecheck
pnpm lint
pnpm test
pnpm build
```

## Новый клиент

1. Скопируй `api/profiles/studio.json` под новым `id`. Задай бренд, цвет, шрифт (`unbounded` или `lora`), логотип и мероприятия.
2. Положи логотип в `web/public/brands/`. Подойдёт одноцветный SVG, сайт перекрашивает его под тему.
3. В `payment.mcpTokenEnv` укажи имя переменной окружения с MCP-токеном магазина клиента. Сам токен хранится только в окружении API.
4. Перезапусти API. Профиль появится в переключателе. При ошибке в конфигурации API не запустится и укажет путь к неверному полю.
