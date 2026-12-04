# 🧩 Chunkly — Chunks in Motion (B1+)

Интерактивная платформа по PDF-портфолио *Chunks in Motion*: 5 модулей × 7 навыков (Reading, Listening, Pronunciation, Grammar, Vocabulary, Speaking, Writing), Chunk Bank и финальный видео-модуль с вопросами. Открытые ответы (письмо, речь, перефразирование, вопросы по видео) оценивает ИИ (Google Gemini): балл, CEFR, критерии, подсветка ошибок прямо в тексте, исправления, улучшенная версия и советы.

**Стек:** React 19 + TypeScript + Vite (frontend) · Go `net/http` без внешних зависимостей + Gemini REST API (backend).

## Запуск

```bash
# 1. Ключ для ИИ-оценки (без него работает офлайн-проверка по правилам)
export GEMINI_API_KEY=...        # PowerShell: $env:GEMINI_API_KEY="..."
# Бесплатный ключ: https://aistudio.google.com/apikey

# 2. Сборка фронтенда
cd frontend && npm install && npm run build && cd ..

# 3. Сервер (API + собранный фронтенд) → http://localhost:8080
cd backend && go run .
```

Разработка с hot-reload: `cd backend && go run .` и параллельно `cd frontend && npm run dev` → http://localhost:5173 (запросы `/api` проксируются на :8080).

## Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `GEMINI_API_KEY` | — | Включает ИИ-оценку через Google Gemini |
| `GEMINI_MODEL` | `gemini-flash-latest` | Модель-оценщик (любая модель Gemini API) |
| `GEMINI_FALLBACK_MODELS` | `gemini-flash-lite-latest,gemini-2.5-flash` | Запасные модели, если основная перегружена или не ответила за 25 с |
| `GEMINI_THINKING_BUDGET` | `512` | Лимит «размышлений» модели (токены); меньше — быстрее |
| `AI_CHECKS_PER_HOUR` | `40` | Лимит ИИ-проверок в час с одного IP |
| `CHUNKLY_OFFLINE` | — | `1` = принудительно офлайн-оценка |
| `ADDR` | `:8080` | Адрес сервера |

Если Gemini недоступен (нет ключа, исчерпана бесплатная квота, ошибка сети), сервер автоматически отдаёт офлайн-оценку (поиск чанков, лимиты слов, запрещённые слова, типичные ошибки).

> На бесплатном тарифе Gemini API Google может использовать запросы (ответы учеников) для улучшения своих продуктов. Если это важно — подключите платный тариф в Google AI Studio.

## API

- `GET /api/course` — весь контент курса (`backend/data/course.json`)
- `POST /api/evaluate` — `{ "taskId": "u1-writing", "answer": "...", "lang": "en"|"ru", "durationSec": 0 }` → оценка
- `GET /api/health` — `{ engine: "gemini" | "offline" }`

## Структура

```
backend/
  main.go          HTTP-сервер, раздача фронтенда
  gemini.go        ИИ-оценщик (Gemini REST API, JSON по схеме)
  prompt.go        инструкция для оценщика + описание задания
  ratelimit.go     лимит ИИ-проверок на IP
  grader.go        детектор чанков + офлайн-оценщик
  course.go        загрузка заданий
  data/course.json контент: 5 модулей + видео и 6 вопросов
frontend/src/
  App.tsx, lib.ts (API, прогресс в localStorage, TTS/STT)
  components/  Home, UnitView, Tasks, Feedback, VideoLab, ChunkBank
```

Контент правится в `backend/data/course.json` (встраивается в бинарник — после правки перезапустите сервер). Для вопросов по видео можно добавить поле `reference` с ключевыми фразами из видео — оценщик будет сверяться с ним.

## Заметки

- Распознавание речи (микрофон) — Web Speech API: Chrome / Edge. В других браузерах ответ можно напечатать.
- Аудио для Listening озвучивается синтезом речи браузера (в PDF аудио нет — диалоги написаны по темам модулей).
- Прогресс, XP и серия дней хранятся в `localStorage`.
