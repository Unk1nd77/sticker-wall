# Вход через Google: что сделать владельцу

Нужно одно значение — **Client ID**. Оно публичное: его видит каждый браузер, прятать не нужно.
**Client secret в проекте не используется.** Google покажет его рядом — никуда не копируй.

Пока `GOOGLE_CLIENT_ID` не задан, входа нет вообще: кнопки не видно, `/api/login/google` отвечает 404.

## 1. Google Cloud

1. Открой <https://console.cloud.google.com/> под своим аккаунтом Google. Вверху: список проектов → **New project** → имя `sticker-wall` → **Create**. Убедись, что вверху выбран этот проект.
2. Меню → **APIs & Services** → **OAuth consent screen** (в новой консоли это **Google Auth Platform** → **Get started**):
   - App name: `СтикерСтена`; User support email: твоя почта;
   - Audience: **External**;
   - Contact information: твоя почта; согласиться с правилами → **Create**.
3. Там же раздел **Audience** → **Publish app** → **Confirm**. Статус должен стать **In production**. Иначе войти смогут только адреса, вписанные вручную в «Test users». Проверка Google не нужна: мы не просим ничего, кроме самого входа.
4. Раздел **Clients** (в старой консоли **Credentials**) → **Create client** / **Create credentials → OAuth client ID**:
   - Application type: **Web application**; Name: `sticker-wall web`;
   - **Authorized JavaScript origins** — добавить три строки, без косой черты в конце:
     - `https://memesticker.win`
     - `https://sticker-wall.d-a-shahov1.workers.dev` (первый адрес, пока он открыт)
     - `http://localhost`
     - `http://localhost:4173`
   - **Authorized redirect URIs** — оставить пустым;
   - **Create**.
5. Скопируй **Client ID**. Он выглядит так: `1234567890-abc...xyz.apps.googleusercontent.com`.

## 2. Куда положить значение

6. Боевой сайт. В папке проекта:
   ```
   npx wrangler secret put GOOGLE_CLIENT_ID
   ```
   Вставь Client ID, Enter. Значение хранится в Cloudflare, в репозиторий не попадает и переживает выкатки. Проверить: `npx wrangler secret list`.
7. Локально. В файл `.dev.vars` в корне проекта (он не попадает в git) добавь строку:
   ```
   GOOGLE_CLIENT_ID=1234567890-abc...xyz.apps.googleusercontent.com
   ```
   Локально открывай сайт по адресу `http://localhost:4173`, а не `127.0.0.1`: Google принимает только `localhost`.

## 3. Выкатка

8. Сначала база, потом код:
   ```
   npx wrangler d1 migrations apply sticker-wall --remote
   npx wrangler deploy
   ```
   То же одной командой: `npm run deploy`. В обратном порядке нельзя: новый код на старой базе не открывает кейсы и не создаёт игроков.
   Миграция `0008_identities.sql` добавляет две таблицы и ничего не меняет в существующих.
9. Проверка: на сайте рядом с ником появилось «Сохранить прогресс» → войти → надпись сменилась на «Прогресс сохранён». Открой сайт в другом браузере, войди тем же аккаунтом Google — там тот же ник, монеты и стикеры.

## Если что-то не так

- Кнопки «Сохранить прогресс» нет — значение не задано или сайт не перевыкачен после `secret put`.
- Окно Google пишет `origin_mismatch` или кнопка пустая — адрес сайта не совпадает со строками из шага 4 (проверь `https`, лишнюю косую черту, порт). Изменения в Google применяются до нескольких минут.
- «Google не подтвердил вход» — Client ID в Cloudflare не тот, что в Google Cloud: повтори шаг 6.
- Появится свой домен — добавь его в **Authorized JavaScript origins** (шаг 4), больше ничего менять не нужно.
- Выключить вход: `npx wrangler secret delete GOOGLE_CLIENT_ID`. Привязки остаются в базе; после возврата значения всё работает как было. Пока выключено, браузеры, вошедшие на втором устройстве, видят свой гостевой прогресс.

## Что хранится

Только номер аккаунта Google (`sub`) и к какому игроку он привязан — таблица `identities`. Почта, имя и фото не сохраняются и не пишутся в журнал.
