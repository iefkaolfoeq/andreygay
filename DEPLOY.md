# Деплой на Vercel

Это чистая папка проекта (без `node_modules`, `.next`, `out`). Готова к загрузке и деплою.

## Вариант 1 — через GitHub + Vercel (рекомендуется)

1. Создай новый пустой репозиторий на GitHub.
2. В этой папке выполни:
   ```bash
   git init
   git add .
   git commit -m "messenger"
   git branch -M main
   git remote add origin <URL_твоего_репозитория>
   git push -u origin main
   ```
3. Зайди на https://vercel.com → **Add New → Project** → выбери этот репозиторий.
4. Framework Preset определится сам как **Next.js**. Ничего менять не надо.
5. Добавь переменные окружения (см. ниже) в **Settings → Environment Variables**.
6. Нажми **Deploy**.

## Вариант 2 — через Vercel CLI (без GitHub)

```bash
npm i -g vercel
vercel        # первый деплой (preview)
vercel --prod # прод-деплой
```
Переменные окружения можно добавить командой `vercel env add` или в дашборде.

## Переменные окружения (обязательно)

Значения лежат в `vercel-env.txt`. Нужно добавить их все в Vercel:

| Ключ | Где взять |
|------|-----------|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Firebase Console |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Firebase Console |
| `NEXT_PUBLIC_FIREBASE_DATABASE_URL` | Firebase Console |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Firebase Console |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Firebase Console |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Firebase Console |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Firebase Console |

Без этих переменных звонки и чат не заработают (Firebase не инициализируется).

## Локальный запуск (проверить перед деплоем)

```bash
npm install
npm run dev     # http://localhost:3000
npm run build   # проверить, что прод-сборка проходит
```

## Что было исправлено в звонках

- 1-на-1 звонок больше не превращается в групповой из-за «висяка» в базе.
- Участник автоматически удаляется из голосового канала при обрыве связи (`onDisconnect`).
- Перед новым звонком чистятся старые WebRTC-сигналы → не залипает на «Подключение...».
- Убраны мусорные узлы `groupCall/*`, групповой звонок из чата идёт в стабильную комнату.

> Совет: для стабильных звонков за строгим NAT / мобильным интернетом добавь TURN-сервер в `ICE_SERVERS` (файлы `src/components/VideoCall.tsx` и `GroupCall.tsx`). Сейчас используется только STUN.
