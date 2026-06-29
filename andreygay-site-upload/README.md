# Messenger — Андрей & Влад

Приватный мессенджер с сообщениями и звонками (аудио/видео).

## Стек

- **Next.js 14** (App Router)
- **Firebase Realtime Database** — сообщения, статусы, сигналинг
- **WebRTC** — аудио/видеозвонки
- **Tailwind CSS** — стили
- **Lucide React** — иконки

## Настройка

### 1. Firebase

1. Создай проект на [Firebase Console](https://console.firebase.google.com/)
2. Включи **Realtime Database** (в режиме test rules для начала)
3. Скопируй конфиг приложения

### 2. Environment

Скопируй `.env.local.example` в `.env.local` и заполни данные Firebase:

```bash
cp .env.local.example .env.local
```

### 3. Установка и запуск

```bash
npm install
npm run dev
```

Открой [http://localhost:3000](http://localhost:3000)

### 4. Деплой на Vercel

```bash
npx vercel
```

Или подключи репозиторий на [vercel.com](https://vercel.com). Не забудь добавить env переменные в настройках проекта на Vercel.

## Firebase Rules (для продакшена)

```json
{
  "rules": {
    "messages": {
      ".read": true,
      ".write": true
    },
    "status": {
      ".read": true,
      ".write": true
    },
    "calls": {
      ".read": true,
      ".write": true
    },
    "rooms": {
      ".read": true,
      ".write": true
    }
  }
}
```

## Фичи

- Выбор пользователя (Андрей / Влад)
- Real-time сообщения
- Онлайн-статус
- Аудиозвонки
- Видеозвонки (WebRTC)
- Входящий звонок с принятием/отклонением
- Адаптивный UI
