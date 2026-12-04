# 🧩 Chunkly — Chunks in Motion (B1+)

Интерактивная платформа по PDF-портфолио *Chunks in Motion*: 5 модулей × 7 навыков (Reading, Listening, Pronunciation, Grammar, Vocabulary, Speaking, Writing), Chunk Bank и финальный видео-модуль с вопросами. Открытые ответы (письмо, речь, перефразирование, вопросы по видео) оценивает ИИ (Claude): балл, CEFR, критерии, подсветка ошибок прямо в тексте, исправления, улучшенная версия и советы.

**Стек:** React 19 + TypeScript + Vite (frontend) · Go 1.22+ `net/http` + официальный Anthropic Go SDK (backend).

## Запуск

```bash
# 1. Ключ для ИИ-оценки (без него работает офлайн-проверка по правилам)
export ANTHROPIC_API_KEY=sk-ant-...        # PowerShell: $env:ANTHROPIC_API_KEY="sk-ant-..."

# 2. Сборка фронтенда
cd frontend && npm install && npm run build && cd ..

# 3. Сервер (API + собранный фронтенд) → http://localhost:8080
cd backend && go run .
```

Разработка с hot-reload: `cd backend && go run .` и параллельно `cd frontend && npm run dev` → http://localhost:5173 (запросы `/api` проксируются на :8080).

## Переменные окружения

| Переменная | По умолчанию | Назначение |
|---|---|---|
| `ANTHROPIC_API_KEY` | — | Включает ИИ-оценку через Claude |
| `CLAUDE_MODEL` | `claude-opus-5-5` | Модель-оценщик |
| `CLAUDE_EFFORT` | `medium` | `low` — быстрее/дешевле, `high` — тщательнее |
| `CHUNKLY_OFFLINE` | — | `1` = принудительно офлайн-оценка |
| `ADDR` | `:8080` | Адрес сервера |

Если Claude временно недоступен, сервер автоматически отдаёт офлайн-оценку (поиск чанков, лимиты слов, запрещённые слова, типичные ошибки). Запросы к Claude идут с серверным fallback (`fallbacks: "default"`) на случай отказа модели.

## API

- `GET /api/course` — весь контент курса (`backend/data/course.json`)
- `POST /api/evaluate` — `{ "taskId": "u1-writing", "answer": "...", "lang": "en"|"ru", "durationSec": 0 }` → оценка
- `GET /api/health` — `{ engine: "claude" | "offline" }`

## Структура

```
backend/
  main.go          HTTP-сервер, раздача фронтенда
  claude.go        ИИ-оценщик (Claude, structured JSON output)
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
