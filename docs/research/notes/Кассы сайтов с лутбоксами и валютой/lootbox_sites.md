# Кассы сайтов с лутбоксами для русскоязычных покупателей (проверено 3 ноября 2026)

Как читать. Дата всех строк — 03.11.2026, если не сказано иное. Только публичные страницы и публичные JS-файлы, которые страница сама подгружает; без входа, регистрации и начала оплаты. Страницы с Cloudflare-проверкой (403) не обходились, такие строки держатся на сторонних данных или помечены D. Продолжение [sites_survey.md](../Оплата%20на%20сайтах%20игровых%20ценностей/sites_survey.md); cs2case и ForceDrop/GGDrop там были почти пустыми, здесь закрыты.

Оценки:
- **A** — провайдер или метод назван в условиях, реквизитах или в коде оплаты самого сайта (конфиг, JS-файл кассы).
- **B** — логотип, FAQ, проверочная мета-метка провайдера, флаг в коде.
- **C** — только третьи лица (обзоры, часто партнёрские).
- **D** — неизвестно.

Важно про оценку A по коду: имя в коде доказывает интеграцию, а не то, что метод работает сегодня для российского покупателя. Часть веток прямо скрыта условиями (пример — ForceDrop, строка 1). «Статус» — ответ сервера на обычный запрос с этой машины, а не доступность из РФ; маршрут запроса (VPN или нет) я не проверял.

## Какой провайдер у каждого проекта

### Takeaway
Таблица ниже: 44 проекта. Провайдер или метод с оценкой A/B есть у 21; у 10 только сторонние данные (C), у 13 провайдер неизвестен (D). Главная находка: у двух семейств юрлицо и домен различаются для России и остального мира, а кассу сайт показывает по стране и доверию к пользователю.

### Cited Findings

Сокращения: «код» — публичный JS сайта; «вывод» — как забрать ценность.

| # | Проект (домен сейчас) | Тип | Провайдер / агрегатор | Методы | Продавец, страна | Вывод ценности | Статус | Оц. | Источник |
|---|---|---|---|---|---|---|---|---|---|
| 1 | ForceDrop (forcedrop.gg, .vip) | Кейсы CS2 | Скины: SkinsBack, Skinify, SkinPay. Подарочные карты G2A, Kinguin. В коде ветки nicepay, legitpay, card_p2p, sbp_vw; часть скрыта условиями | СБП, карта Visa/MC/Мир для RU, Apple Pay, скины, подарочные карты | Для РФ: SENEVEXITI TECH LTD, HE461484, Кипр. Иначе: Crystal Future OÜ, 14198230, Эстония | Скины в Steam (сторонне) | Живой, 200 | A | [код](https://forcedrop.gg/), [.vip](https://forcedrop.vip/) |
| 2 | EasyDrop (easydrop.bar) | Кейсы | SkinsBack, Skinify, SkinPay, G2A; nicepay только для RUB; СБП | СБП, карта, p2p-карта, скины | Как у ForceDrop: SENEVEXITI TECH LTD / Crystal Future OÜ | Скины в Steam | Живой, домен менялся | A | [код](https://easydrop.vip/) |
| 3 | csgo.net | Кейсы | SkinsBack, Skinify, SkinPay, Kinguin, G2A; ветки card_overpay, sbp_vw, card_p2p_1 | СБП, карта, крипта BTC/ETH/TRON/USDT, скины | Для РФ: HMS GLOBAL COMPANY LIMITED, Вьетнам. Иначе: Crystal Future OÜ | Скины в Steam | Живой | A | [код](https://csgo.net/) |
| 4 | MYCSGO (mycsgoo.cc) | Кейсы | Тот же JS-файл, что у csgo.net (размер совпал, ссылки Kinguin ведут на csgo-net) | Как у csgo.net | Как у csgo.net; отдельное имя не найдено | Через обмен Steam | Живой | A | [код](https://mycsgoo.cc/), [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 5 | TopSkin (topskins.me) | Кейсы | SkinsBack, Skinify, SkinPay, Kinguin, G2A; кнопка СБП | СБП, скины, подарочные карты | Для РФ: ООО «Ай Ти Партнерсшип», 312768-3301-ООО, Бишкек. Иначе: Crystal Future OÜ | Скины в Steam | Живой, домен менялся | A | [код](https://topskin.run/) |
| 6 | Key-Drop (key-drop.com) | Кейсы | Метки: Interkassa, Enot. Код кассы: ecommpay, zen, skrill, paypal, paymentwall, payok, nicepay, skinpay, skinsback, cryptomus, Kinguin, G2A | Карта, BLIK, кошельки, локальные, скины, подарки, крипта | Не прочитано (страница условий 404, entity не найдена) | Не прочитано | Живой | A | [главная и код](https://key-drop.com/en/) |
| 7 | Skin.Club | Кейсы | Перечень в коде: alphapo, ecommpay, g2apay, zen, payretailers, skinsback, skinstrade, skinplace, depstack, unlimint, binance, whitepay, interac, norbr, paymentwall, paysafe, paypal, alipayplus. Скрипт zen.com на странице | Карта, крипта, скины, подарочные карты | MOONTAIN LIMITED, HE410299, Кипр | Скины в Steam; [FAQ](https://skin.club/en/faq) | Живой | A | [главная и код](https://skin.club/en) |
| 8 | Farmskins | Кейсы | **ZEN** назван в условиях; Coinbase для крипты, Skin2pay в FAQ; в коде SkinsBack, Cash4Skins, SkinPlace; Klarna Sofort | Карта, крипта, Klarna, скины | ARPS LOOP LTD, HE 477040, Кипр | Скины в Steam; нужен депозит от $4 | Живой | A | [условия](https://farmskins.com/terms), [FAQ](https://farmskins.com/faq) |
| 9 | G4Skins | Кейсы | В конфиге страницы: BLIK, Przelewy24, ZEN (zenCps), ecommpay, Apple Pay, Pix, Boleto, paysafecard, SimPay, подарочные карты, SkinsBack, SkinPlace, Skinify | Польша, ЕС, Бразилия; РФ-методов не видно | Не извлечено | Скины; «вывести баланс на банковский счёт нельзя» | Живой | A | [главная](https://g4skins.com/), [FAQ](https://g4skins.com/faq/1), [условия](https://g4skins.com/terms) |
| 10 | BloodyCase | Кейсы | Логотипы: **Piastrix, PayOp, ZEN**, Visa, Mastercard | Карты, кошельки | Aghanim Group, MB, 305704381, Литва; Sky Apex Group Ltd, HE491931, Кипр | Скины; нужен хотя бы один депозит | Живой | B | [главная](https://bloodycase.com/), [FAQ](https://bloodycase.com/faq) |
| 11 | DaddySkins | Кейсы | В коде: PayOp, Kinguin, G2A, флаг skinsback; условия перечисляют Paysafecard, Alipay, Trustly, Giropay, PayPal, Przelewy24, Apple Pay, Wise, крипту | Карты ЕС, крипта, подарочные карты | MIXABIT LTD, ΗΕ 470887, Кипр; для крипто-сайта B SGNY LLC | Есть строка «Payop cashout forbidden», смысл не проверен | Живой | A | [код](https://daddyskins.com/en) |
| 12 | DatDrop | Кейсы | В коде: NowPayments, Waxpeer, значки Coinbase, Eneba, Kinguin, MoonPay | Крипта, скины, подарочные карты | Не найдено | Не найдено | Живой | A | [код](https://datdrop.com/) |
| 13 | CSGOEmpire | Скин-казино с кейсами | Файлы кассы: skrill, interac, ezeewallet, nicheclear, swapped, paymentiq, kinguin, zen_trustly; текст: «PayOp... можно платить в рублях» | Карта, крипта, кошельки | Не найдено | Вывод есть (раздел withdraw) | Живой | A | [код](https://csgoempire.com/) |
| 14 | CSGORoll | Скин-сайт с кейсами | Логотипы Skrill, Neteller, PayPal, Kinguin (могут быть логотипами обменников) | Не уточнено | Max Stacks Limited, C 64304, Невис | Не прочитано | Живой | B | [главная](https://www.csgoroll.com/) |
| 15 | cs2case | Кейсы | В CSS кассы: SkinsBack, Kinguin; оферта Uzum по старым заметкам; остальное D | Скины; текст условий про карты выглядит устаревшим | **ОсОО «Транстрейд»**, ИНН 9909710251, Бишкек | Скин, после 72 ч авто-продажа в баланс | Живой | B | [FAQ](https://cs2case.gg/faq), [условия](https://cs2case.gg/terms) |
| 16 | GGDrop (ggdrop.link для RU, ggdrop.place) | Кейсы | Касса в подгружаемых частях не видна; ggdrop.com показывает GGCS2 | Только бонусы в обзоре | **Транстрейд** (в коде firstCompany) | Быстро в Steam (обзор) | Живой, отдельный RU-домен | D по провайдеру | [код](https://ggdrop.red/), [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 17 | Petuh (petuh.net, RU) | Кейсы | Не виден | Не найдено | **Транстрейд** (код); тот же шаблон, что GGDrop; депозит-домены petuh.vip, cock.club, petuh.net | Торговый бот 3–15 мин (обзор) | Живой | D | [код](https://petuh.club/), [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 18 | CaseHunt (casehunt.red) | Кейсы | В коде кассы: **freekassa-sbp, nicepay-sbp, betatransfer, exnode, overpay-card-by, overpay-erip-by, skinsback** | СБП, карта, белорусский ЕРИП, скины, крипта по обзору | **Транстрейд** (подвал) | Скины | Живой | A | [главная и код](https://casehunt.red/) |
| 19 | Skinbox (skinbox.gg) | Кейсы | Не виден | Не найдено | **Транстрейд** (подвал) | Скины | Живой, домен менялся | D | [главная](https://skinbox.club/) |
| 20 | GiftsBattle | Telegram-подарки, кейсы | В коде: **antilopay_sbp**, processing_center_sbp/card/euro_card, stars_tg, TON, USDT, BTC, ETH, LTC | СБП, Visa/MC/Мир, карта евро, Stars, крипта | **Транстрейд** (оферта в коде). Mini-app заявлен только для авторизации | Предметы на аккаунт Telegram; при оплате Stars вывод может быть ограничен 21 днём | Живой | A | [код](https://giftsbattle.com/), [обзор](https://www.findmini.app/read/review_giftsbattle_bot) |
| 21 | Case-Battle (case-battle.tax) | Кейсы | Не виден | Не найдено | ООО «Логистикс Экспресс», 213965-3301-000, Бишкек, ул. Акиева 95 | Скины; кредиты не деньги; возврат через платёжку | Живой, домен менялся | D | [условия](https://case-battle.tax/terms) |
| 22 | BullDrop (bulldrop.mobi) | Кейсы, Standoff 2, Roblox | Обработчики в коде: **payok, passimpay, smartfastpay, getpay, iwon, thanos, telegram_stars**; вывод: Skinsback, Roblox, Standoff, другие | Карта, кошельки, крипта (обзор), Stars | Не найдено | Вывод в игровые предметы нескольких игр | Живой, домен менялся | A | [код](https://bulldrop.club/) |
| 23 | OpenStars, бывш. BountyStars (openstars.gg) | Кейсы | Метка **Enot**, SkinsBack в API, значок Kinguin | Карты, подарочные карты, крипта (обзор) | Не найдено | Есть payout/KYC в API; «скины можно продать на сайте» (обзор) | Живой, домен менялся | B | [код](https://bountystars.com/), [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 24 | CSGOFast | Кейсы, рулетка | Не виден | Не найдено | Lumigrid OÜ, 17589540, Эстония; PAYPLAYSOFT LIMITED, HE 454356, Кипр | Скины | Живой; домен с 2017 в реестре РКН (см. раздел блокировок) | D | [главная](https://csgofast.com/) |
| 25 | CSGORun | Кейсы | Касса не видна; в конфиге пустой coinbaseCheckoutId | Не найдено | LATECNOLOGIA LIMITED, Кипр; в коде ещё Blackhole Limitada (Коста-Рика) и QROQO Limited для «западных» сборок | Предметы; лицензия внутри сайта | Живой | D | [условия](https://csgorun.gg/terms) |
| 26 | CSFail (12cs.fail) | Кейсы | Не виден (страницы пустые без JS) | СБП, карты, крипта (обзор) | Не найдено | Обмен скинов | Живой на 12cs.fail; csfail.gg Cloudflare пометил как подозрение на фишинг | C | [csfail.com](https://csfail.com/), [csfail.gg](https://csfail.gg/), [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 27 | Hellcase | Кейсы | ZEN для Google/Apple Pay; карты, Skrill, Neteller, PayPal, крипта, G2A, Kinguin, скины (2024) | См. провайдера | Не найдено | Только скины, на карту нельзя (2024) | Страница под Cloudflare, 403 | C | [Profilerr, 19.07.2024](https://profilerr.net/ru/hellcase-obzor-sajta/) |
| 28 | EpicDrop (epicdrop.im) | Кейсы | Не виден | Депозит иногда нужен для вывода (обзор) | Не найдено | Скины | Живой, домен менялся | D | [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 29 | Hyperdrop (hyper-drop.org) | Кейсы | Не виден | МИР/СБП, WebMoney/ЮMoney, USDT (обзор) | Не найдено | Торговый бот; авто-продажа через 30 дней | Не ответил | C | [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 30 | Caser (caser.gg) | Кейсы | Не виден | Не найдено | Не найдено | Не найдено | 403 Cloudflare | D | [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 31 | 100skins | Кейсы | Не виден | Не найдено | Не найдено | Обмен скинов (обзор) | 403 Cloudflare | D | [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 32 | Upgrader | Кейсы, апгрейды | Не виден | Не найдено | Не найдено | Мгновенный, по обзору | 403 Cloudflare | D | [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 33 | Upgrade-Battle | Кейсы | Не виден | Не найдено | Не найдено | Не найдено | 403 Cloudflare | D | [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 34 | Cyber Case | Кейсы | Не виден | Не найдено | Не найдено | В Steam (обзор) | Ошибка 521 | D | [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2) |
| 35 | RillaBox | Мистери-боксы | В коде G2A, Kinguin; логотип Visa | Карта, подарочные карты; крипта не подтверждена | TechNexus Ltd, HE 449023, Кипр | Товар или кредиты; физический возврат в кредиты | Живой | A | [код](https://rillabox.com/) |
| 36 | PackDraw | Мистери-боксы | Провайдер не назван | Крипта; карты, Apple/Google Pay, Skrill — обзоры расходятся | Не найдено | Обмен призов на крипту | 429 и проверка Vercel | B по крипте | [справка](https://intercom.help/packdraw/en/articles/11081908-crypto-deposit), [обмен](https://intercom.help/packdraw/en/articles/11733367-how-to-exchange-prizes-to-crypto) |
| 37 | HypeDrop | Мистери-боксы | Провайдер не назван | Крипта, карты (обзоры) | Не найдено | Крипта от $15 (обзор) | 403 Cloudflare | C | [thegamehaus](https://thegamehaus.com/igaming/reviews/hypedrop/) |
| 38 | Lootie | Мистери-боксы | Не найдено | Не найдено | Не найдено | По обзору денег нет, только товар или кредиты | Источники спорят, работает ли; страница 403 | C | [обзор](https://tech-insider.org/lootie-review/) |
| 39 | Gorilla Case | Telegram | Telegram Stars; «реальные деньги», провайдер не назван | Stars, билеты | Не найдено | Не сказано | Найдено только в обзоре | C | [findmini](https://www.findmini.app/read/review_gorillacasebot) |
| 40 | Rolls | Telegram, рулетка подарков | TON, ставки подарками | TON | Не найдено | Не найдено | rolls.tg 403 | C | [канал](https://t.me/s/TopTapEn/2107) |
| 41 | Mint (Stars Mint Bot) | Telegram | Stars и TON | Stars, TON | Не найдено | Не сказано | Не проверено | C | [vc.ru](https://vc.ru/telegram/2948409-simulyator-podarkov-v-telegram) |
| 42 | Starsly | Telegram | Stars и TON | Stars, TON | Не найдено | Не сказано | Не проверено | C | [vc.ru](https://vc.ru/telegram/2948409-simulyator-podarkov-v-telegram) |
| 43 | GenshinDrop | Кейсы, Genshin, HSR, ZZZ | Провайдер не назван; PayOK только у соседнего Donatov | Не прочитано | DONATOV_PROJECT LIMITED, 77748390, Гонконг; ТОО Argoz, БИН 230640035685, Казахстан | Кристаллы по UID от 60; возврата нет | Живой | D по провайдеру | [главная](https://genshindrop.io/), [FAQ](https://genshindrop.io/faq) |
| 44 | ggimpact.com | Кейсы Genshin (2 источника разной давности) | Сейчас домен ведёт на GGPay | Раньше QIWI, карты, крипта | Сейчас ОсОО «НОВАПЭЙ», Бишкек | В прошлом гемы по UID | Кейсов на домене больше нет | C | [Landofgames](https://landofgames.ru/articles/feature/22110-kak-bystro-poluchit-primogemy-v-genshin-impact-kejsy-magazin-i-igrovye-sposoby.html), [ggimpact.com](https://ggimpact.com/) |

Проверены и исключены как закрытые или не по теме: casebattle.gg («Unboxing Soon»), pvpro.com (обслуживание), hellstore.com (домен продаётся), cs2run.app (404). Под Cloudflare без данных: cases.gg, csgocases.com, RustClash, CSGOBig, Stake.

Проверочные выводы по продавцам:
- У шести проектов один продавец — ОсОО «Транстрейд», ИНН 9909710251: [cs2case](https://cs2case.gg/), [GGDrop](https://ggdrop.red/), [Petuh](https://petuh.club/), [CaseHunt](https://casehunt.red/), [Skinbox](https://skinbox.club/), [GiftsBattle](https://giftsbattle.com/). Это шесть брендов, а не шесть независимых компаний.
- На той же улице Акиева в Бишкеке записан [Case-Battle](https://case-battle.tax/terms). Рядом по номерам другие бишкекские продавцы цифровых товаров: [ggpay.gg](https://ggpay.gg/) ИНН 9909710276, [robuxshop.ru](https://robuxshop.ru/) ИНН 9909710244.
- Код ForceDrop, EasyDrop, csgo.net и TopSkin выбирает реквизиты по признаку `isCountryRussia`: разное юрлицо для РФ и единое Crystal Future OÜ для остальных — [ForceDrop](https://forcedrop.gg/), [csgo.net](https://csgo.net/), [TopSkin](https://topskin.run/).
- В коде GGDrop и Petuh есть поля `ruDomain`, `globalDomain`, `depositDomains` — [GGDrop](https://ggdrop.red/), [Petuh](https://petuh.club/). Пополнение привязано к отдельным доменам.
- Проверка доверия: ветка `sbp_vw` у ForceDrop и `card_overpay` у csgo.net скрыта, пока пользователь не «trusted» — [ForceDrop](https://forcedrop.gg/), [csgo.net](https://csgo.net/).

### Inferences
- ForceDrop, EasyDrop, csgo.net, MYCSGO и TopSkin похожи на одну группу или один движок: общий Crystal Future OÜ и почти одинаковый код кассы. Владельца это не доказывает.
- Отдельное юрлицо для РФ при едином западном говорит, что российский поток денег намеренно отделён. Это мой вывод, не заявление сайтов.
- Строка 6, Key-Drop: мета-метки провайдера значат, что домен подтверждали у этого провайдера, но не что касса работает сейчас.

### Gaps
- Какой из методов реально показывается российскому пользователю: без входа не видно.
- У 11 строк под Cloudflare или без ответа данных нет; это ограничение метода, не отсутствие кассы.
- Продавцы взяты со страниц сайтов; реестры Кипра, Эстонии, Кыргызстана не проверялись.
- Чем именно является `processing_center_*` у GiftsBattle — неизвестно. Похоже на внутренний посредник.

## Какие провайдеры повторяются, международные или российские

### Takeaway
Чаще всего повторяются не банковские кассы, а «приём скинов» и подарочные карты: SkinsBack в 14 проектах, Kinguin примерно в 13, G2A примерно в 9. Из карточных/кошельковых — ZEN (6). Рублёвый СБП-поток идёт через малоизвестных посредников: Nicepay, Antilopay, Enot, PayOK, Betatransfer, Overpay, Exnode и безымянные p2p-ветки.

### Cited Findings
Подсчёт по таблице (строки с оценками A/B; цифры по этой выборке, а не по рынку):

| Провайдер | Проектов | Кто | Что делает |
|---|---|---|---|
| SkinsBack | 14 | ForceDrop, EasyDrop, csgo.net, MYCSGO, TopSkin, Key-Drop, Skin.Club, Farmskins, G4Skins, DaddySkins, cs2case, CaseHunt, OpenStars, BullDrop (вывод) | Приём скинов; сам себя называет [B2B Skin Hub Infrastructure](https://skinsback.com/) |
| Kinguin | ~13 | ForceDrop, csgo.net, MYCSGO, TopSkin, Key-Drop, DaddySkins, DatDrop, RillaBox, G4Skins, cs2case, CSGOEmpire, CSGORoll, OpenStars | Подарочные карты на баланс; можно купить вне сайта |
| G2A | ~9 | ForceDrop, csgo.net, MYCSGO, TopSkin, Key-Drop, DaddySkins, RillaBox, Skin.Club (g2apay), Farmskins | Подарочные карты, G2A Pay |
| ZEN | 6 | Farmskins, Skin.Club, BloodyCase, Key-Drop, G4Skins, CSGOEmpire | Карточная касса; прямо названа в [условиях Farmskins](https://farmskins.com/terms) |
| Skinify | 6 | ForceDrop, EasyDrop, csgo.net, MYCSGO, TopSkin, G4Skins | Приём скинов |
| Nicepay | 4 | ForceDrop (скрыта), EasyDrop, Key-Drop, CaseHunt | У [CaseHunt](https://casehunt.red/) как СБП, у [EasyDrop](https://easydrop.vip/) только для RUB |
| ECOMMPAY | 3 | Skin.Club, Key-Drop, G4Skins | Карты |
| PayOp | 3 | BloodyCase, DaddySkins, CSGOEmpire | У [CSGOEmpire](https://csgoempire.com/) текст про оплату в рублях |
| SkinPlace | 3 | Skin.Club, Farmskins, G4Skins | Приём скинов |
| PayOK | 2 | Key-Drop, BullDrop | В обоих коде кассы |
| Enot | 2 | Key-Drop, OpenStars | Мета-метка |
| Paymentwall | 2 | Skin.Club, Key-Drop | Код |
| Telegram Stars | 3 | GiftsBattle, BullDrop, Gorilla Case | Внутри Telegram |

Единичные: Interkassa, Cryptomus (Key-Drop); Piastrix (BloodyCase); NowPayments (DatDrop); Antilopay (GiftsBattle); FreeKassa, Betatransfer, Exnode, Overpay (CaseHunt, Overpay ещё csgo.net); Passimpay, SmartFastPay (BullDrop); Coinbase (Farmskins); AlphaPo, Unlimint, Whitepay, Norbr, PayRetailers (Skin.Club).

СБП как метод подтверждён кодом у семи: ForceDrop, EasyDrop, csgo.net, MYCSGO, TopSkin, CaseHunt, GiftsBattle.

Разбивка по типу:
- Международные витрины (Skin.Club, Farmskins, G4Skins, DaddySkins, CSGOEmpire) — много методов ЕС и мира.
- Российский контур (семейство ForceDrop, Транстрейд, BullDrop) — СБП, p2p-ветки, скины, подарки, Stars.
- Telegram — Stars и TON, у GiftsBattle ещё рублёвая СБП вне Telegram: оферта говорит, что mini-app используется только для авторизации.

### Inferences
- Приём скинов и подарочные карты дают депозит без прямой привязки к банку продавца. Это объясняет их лидерство, но это мой вывод.
- Разделение «международный / российский» здесь по рублёвым методам в коде. Страну регистрации Nicepay, Antilopay, PayOK, Enot, Betatransfer, Overpay, Exnode я не проверял; Overpay в коде CaseHunt связан с Беларусью (ЕРИП, суффикс -by).

### Gaps
- Официальных клиентских списков провайдеров не нашлось: страницы SkinsBack и Antilopay ничего не дали; поиск по Antilopay вернул только ИИ-сводку без клиентов.
- Доли потока по провайдерам неизвестны.

## Есть ли чистый российский провайдер

### Takeaway
Нет. Ни в одном из 44 проектов не найдены Robokassa, Prodamus, ЮKassa, CloudPayments или Т-Касса — ни в HTML, ни в проверенных JS-файлах. Это «не найдено», а не «доказано отсутствует»: 11 сайтов закрыты Cloudflare, а часть кода могла не загрузиться.

### Cited Findings
- Поиск шёл по именам robokassa, prodamus, yookassa/yoomoney, cloudpayments, tinkoff по всем сохранённым страницам и файлам; совпадений в лутбокс-строках нет. Единственное упоминание ЮMoney — обзор Hyperdrop, «WebMoney/ЮMoney» — [vc.ru](https://vc.ru/opinions/2806908-top-17-saytov-s-kaysami-cs2), оценка C, провайдер не подтверждён.
- Для сравнения: те же слова находятся у нелутбоксовых магазинов, например CloudPayments у [101XP](https://101xp.com/) и [Giftery](https://giftery.ru/); значит, поиск такие имена ловит.
- Ближе всего к российскому рублёвому каналу — Enot, PayOK, Nicepay, Antilopay, FreeKassa (см. раздел выше).
- Из прошлых заметок: ЮKassa — логотип только у магазина ключей GabeStore, а Unitpay и CloudPayments — у Minecraft-проектов с ИП — [sites_survey.md](../Оплата%20на%20сайтах%20игровых%20ценностей/sites_survey.md). Ни один из них не лутбокс-сайт.

### Inferences
- Для StickerWall (обычный покупатель платит Robokassa) из этой выборки нет примера сайта со случайной механикой, работающего на такой кассе. Это не запрет, а отсутствие примера; условия самой Robokassa по случайным механикам здесь не проверялись.
- Все продавцы, которых удалось назвать, — иностранные юрлица (Кыргызстан, Кипр, Эстония, Литва, Вьетнам, Гонконг, Невис). Российского ИП или ООО среди названных нет; у части строк продавец неизвестен.

### Gaps
- Прямых заявлений провайдеров об отказе таким сайтам не нашлось.

## Блокировки и потеря платежей в 2025–2026

### Takeaway
Подтверждённой блокировки конкретного кейс-сайта РКН в 2025–2026 или случая «провайдер отключил сайт» не найдено. Зато видны следы постоянной смены доменов и один прямой кассовый риск: FreeKassa закрылась в феврале 2026, а её имя остаётся в коде CaseHunt.

### Cited Findings
- Старый прецедент: csgofast.com внесён в реестр в июле 2017 по предписанию ФНС как казино, вовлекающее детей — [Мел](https://mel.fm/novosti/948173-izvestiya); в 2017 блокировали и другие такие сайты — [Медиазона](https://zona.media/news/2017/10/01/csgo), [SecurityLab](https://www.securitylab.ru/news/488831.php). Тематика уже один раз признавалась азартной.
- Сегодня CSGOFast отвечает с прежнего домена — [csgofast.com](https://csgofast.com/) — но это не значит, что он доступен из РФ.
- Смена доменов, наблюдаемая 03.11.2026 по редиректам: csfail.com → [12cs.fail](https://12cs.fail/ru/), bountystars.com → [openstars.gg](https://openstars.gg/), bulldrop.club → [bulldrop.mobi](https://bulldrop.mobi/ru), case-battle.us → [case-battle.tax](https://case-battle.tax/), epicdrop.org → [epicdrop.im](https://epicdrop.im/), easydrop.vip → [easydrop.bar](https://easydrop.bar/), skinbox.club → [skinbox.gg](https://skinbox.gg/), topskin.run → [topskins.me](https://topskins.me/). Причины сайты не называют.
- csfail.gg помечен Cloudflare как подозрение на фишинг — [csfail.gg](https://csfail.gg/). Владелец домена не проверялся.
- FreeKassa перестала работать 5 февраля 2026 после расследования «Известий» — [Известия](https://iz.ru/2037902/sviatoslav-petrov/ishchem-kassirov-servis-freekassa-zakrylsia-posle-rassledovaniia-izvestii); ветка `freekassa-sbp` всё ещё в коде [CaseHunt](https://casehunt.red/). Жива ли она, неясно.
- Милонов в апреле 2026 предложил приравнять кейсы CS2 и паки FC к азартным играм и обратился в РКН; это обращение, не решение — [esports.ru](https://esports.ru/igrovaya-industriya/news/v-rossii-mogut-zapretit-keysy-v-cs2-i-paki-fifa/).
- Иск генпрокурора Нью-Йорка к Valve (25.02.2026) и федеральный класс-иск (март 2026) — про кейсы самой Valve; источники спорят, затрагивает ли он сторонние сервисы — [Gosugamers](https://www.gosugamers.net/news/78041-valve-sued-by-new-york-attorney-general-over-cs2-and-dota-2-loot-boxes-alleging-illegal-gambling), [finalboss](https://finalboss.io/new-york-sues-valve-over-cs2-loot-boxes).
- Valve в Германии показывает содержимое кейса до покупки ключа с 16.03.2026 — [esports.ru](https://esports.ru/news/igroki-iz-germanii-smogut-otkryvat-kejsy-cherez-x-ray-skanner/).
- Сингапур: MAS в марте 2026 предупредил лицензированных платёжных провайдеров о телеграм-азартных сервисах — [Bright Side of News, 18.04.2026](https://brightsideofnews.com/gambling/news/telegram-crypto-gambling-bots-regulation-2026/). Один слабый источник, первоисточник не читан.
- GiftsBattle ограничивает вывод на 21 день при оплате Stars — [код оферты](https://giftsbattle.com/). Оферта объясняет это требованиями к обработке платежей и защитой от злоупотреблений.
- Genshin ввёл региональные ограничения в 2025, поэтому GenshinDrop разделил пополнения по регионам — [FAQ](https://genshindrop.io/faq). Это потеря канала поставки, не платежа.
- Lootie: один обзор описывает как работающий (июль 2026), другие источники говорят о закрытии — [обзор](https://tech-insider.org/lootie-review/). Не решено.

### Inferences
- Постоянная смена доменов и отдельные домены для депозита говорят о подготовке к блокировкам, но не доказывают их: это может быть и реклама, и защита от Valve.
- Для кейс-сайтов риск потери кассы закрывают несколькими провайдерами и подарочными картами — картина та же, что в Minecraft-проектах из прошлых заметок.

### Gaps
- Реестр РКН по доменам не проверялся; статьи и жалобы о блокировках конкретных сайтов в 2025–2026 поиск не дал.
- Случаев «провайдер отказал кейс-сайту» с датой и именем не найдено; это отсутствие публикаций, а не отсутствие случаев.
- Trustpilot и Şikayetvar по Hellcase дают только жалобы на отдельные платежи, системной причины нет — [Şikayetvar](https://www.sikayetvar.com/en/hellcase-us).
