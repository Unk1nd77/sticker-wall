# Sticker Curator

Автоматическая визуальная очистка большого JSON-каталога стикеров.

Pipeline:

1. скачать/проверить изображения;
2. выявить битые, пустые и явные дубликаты;
3. сделать нумерованные contact sheets;
4. прогнать массовую vision-классификацию;
5. повторно прогнать только спорные элементы крупнее и более сильной моделью;
6. открыть локальный HTML для финального отсмотра;
7. применить решения к исходному JSON.

## Что уже учтено именно для текущего catalog.json

- 25 025 записей;
- 25 000 URL 7TV + 25 локальных legacy `/assets/...`;
- визуальные family: `pepe`, `cats`, `doge`, `wojak`, `troll`, `classic`, `genesis`;
- текущие `Vol. 1...N` не используются как визуальные категории: AI проверяет family, а не номер тома;
- animated WebP не оценивается слепо по frame 0: скрипт выбирает наиболее информативный кадр;
- прозрачные/почти пустые и не декодируемые изображения помечаются до AI;
- если 7TV `4x_static.webp` оказывается полностью прозрачным, автоматически пробуется `4x.webp` и выбирается информативный кадр;
- отсутствие `--asset-root` для legacy-файлов считается `unavailable`, а не доказательством битого стикера, поэтому такие записи не удаляются автоматически;
- AI не пытается идентифицировать людей на мемах — только описывает визуальное содержимое.

## Установка

```bash
cd sticker_curator
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

Для AI-классификации:

```bash
export OPENAI_API_KEY="..."
```

Модели задаются в `config.json`. По умолчанию первый дешёвый проход использует `gpt-6-luna`, второй уточняющий — `gpt-6-sol`.

## 0. Проверить каталог

```bash
python sticker_curator.py inspect
```

Отчёт сохранится в `catalog_report.json`.

## 1. Скачать и проверить изображения

Сначала удобно проверить 100 элементов:

```bash
python sticker_curator.py download --limit 100
```

Полный прогон:

```bash
python sticker_curator.py download
```

В конце команда также печатает сводку по `status` и количество восстановленных 7TV static→animated fallback.

Результат:

- `cache/originals/` — исходные файлы;
- `cache/representatives/` — нормализованные 256×256 кадры для анализа;
- `image_meta.json` — HTTP/decode/status/hash/frames и т. п.

### 25 legacy-файлов

Их URL относительные (`/assets/stickers/...`). Чтобы они не считались отсутствующими, укажи корень проекта, где реально лежит `assets`:

```bash
python sticker_curator.py download --asset-root /Users/you/path/to/project
```

Если не указать `--asset-root`, только эти 25 записей будут отмечены как `missing_local_root` / `unavailable`; они попадут в ручную проверку как `UNCERTAIN`, а не будут автоматически считаться мусором. 7TV обрабатываются независимо.

## 2. Дубликаты

```bash
python sticker_curator.py dedupe
```

Создаст `duplicates.json` с точными SHA-256 дубликатами и консервативными pHash-парами.

Дубликаты автоматически не удаляются — это специально, чтобы не потерять разные записи с одной картинкой без проверки.

## 3. Первый массовый проход

Собрать sheets по текущему visual family:

```bash
python sticker_curator.py sheets
```

По умолчанию 8×8 = 64 стикера на одном изображении. Получится примерно 392 contact sheet для 25k записей (минус заранее битые/пустые).

Перед полным прогоном проверить один sheet:

```bash
python sticker_curator.py classify --limit 1
```

Затем весь первый проход:

```bash
python sticker_curator.py classify
```

Каждый стикер получает:

- короткое визуальное описание;
- `visual_family`;
- `is_meme_or_emote`;
- `fits_current_collection`;
- `suggested_category`;
- `decision`: `KEEP | WRONG_COLLECTION | REJECT | BROKEN | UNCERTAIN`;
- `confidence`;
- `flags`.

Результаты пишутся по одному JSON на sheet в `results/pass1/`, поэтому процесс можно безопасно перезапускать: готовые sheets пропускаются.

## 4. Второй проход только по спорным

Создать более крупные sheets 4×4 для:

- `WRONG_COLLECTION`;
- `REJECT`;
- `UNCERTAIN`;
- confidence ниже 0.85.

```bash
python sticker_curator.py refine-sheets
```

Затем прогнать их более сильной моделью:

```bash
python sticker_curator.py classify \
  --manifest sheets_refine/manifest.json \
  --out-dir results/pass2 \
  --model gpt-6-sol
```

## 5. Финальный ручной отсмотр

Pass 2 должен перекрывать решения Pass 1:

```bash
python sticker_curator.py review \
  --manifest sheets/manifest.json \
  --results-dir results/pass1 results/pass2
```

Открыть:

```bash
open review/index.html
```

По умолчанию включён фильтр «только спорные». Можно фильтровать по решению/family и искать по ID/имени/описанию.

На каждой карточке есть:

- KEEP;
- MOVE;
- DELETE;
- UNCERTAIN.

Кнопка **«Скачать решения JSON»** сохраняет `review-decisions.json`.

## 6. Получить очищенный catalog

Перемести скачанный `review-decisions.json` в папку проекта и выполни:

```bash
python sticker_curator.py apply --decisions review-decisions.json
```

На выходе:

- `catalog.cleaned.json` — оставшиеся записи;
- `catalog.rejected.json` — удалённые записи с `reviewDecision`.

`WRONG_COLLECTION` пока не меняет `collectionId` автоматически: запись сохраняется. Это сознательно — сначала стоит посмотреть распределение suggested categories, после чего можно отдельно сделать безопасный remap томов.

## Рекомендуемый первый запуск

```bash
python sticker_curator.py inspect
python sticker_curator.py download --limit 100
python sticker_curator.py sheets
python sticker_curator.py classify --limit 1
```

Если эти 100 картинок и один AI-sheet выглядят нормально — убираем `--limit` и запускаем весь каталог.
