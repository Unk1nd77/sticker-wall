# Кассы кейс-сайтов: проверка через путь оплаты (5 ноября 2026)

Продолжение [lootbox_sites.md](../Кассы%20сайтов%20с%20лутбоксами%20и%20валютой/lootbox_sites.md). Там читали только публичные страницы. Здесь каждый сайт открыт во встроенном браузере и пройден путь «пополнить» до входа или до страницы оплаты. Ничего не оплачено, вход, регистрация и подключение Steam не делались, капчи не решались.

**Откуда смотрели.** Cloudflare на всех сайтах видел браузер как Армению (`loc=AM`, узел EVN). Рубли сайты показывали, но российскому покупателю методы могут показываться другие. Например, в коде ForceDrop карта и СБП прячутся по признакам страны и «доверенного» пользователя.

**Главный итог.**
- Почти все CS2-сайты не показывают кассу без входа через Steam. До страницы оплаты удалось дойти только на GenshinDrop: там вход не нужен, нужен только UID игрока.
- Новое по сравнению с прошлыми заметками: у всего семейства ForceDrop (EasyDrop, csgo.net, MyCSGO, TopSkin) форма пополнения картой отправляет данные прямо на `https://pay.gmpays.com/api/terminal/create`. Это **GameMoney (gmpays)**, касса в коде. GameMoney встречается ещё у CaseHunt, BloodyCase и Farmskins.
- Новый способ находить провайдера: в Google Analytics сайты прописывают «исключения из рефералов» — домены касс, откуда покупатель возвращается после оплаты. Этот список лежит в публичном скрипте `googletagmanager`. Так нашлись списки у GGDrop, CSGORun, Farmskins, Hellcase и Petuh. Список копится годами (там есть QIWI, хотя он закрыт в 2024), поэтому он показывает и прошлые кассы, не только нынешние.

Оценки: **A** — увидено на странице оплаты или в сетевых запросах; **B** — в HTML/JS сайта (код кассы, конфиг, список GA); **C** — только сторонние источники; **D** — неизвестно.

## Таблица

| Сайт | Как далеко дошёл | Способы и минимум | Домен страницы оплаты | Провайдер | Получатель на странице оплаты | P2P или юрлицо | Оц. | Дата |
|---|---|---|---|---|---|---|---|---|
| **GenshinDrop** (genshindrop.io), магазин гемов по UID | **До страницы оплаты** (СБП QR и карта), дальше не шёл. UID — заглушка 700000001: сайт сам проверил его и показал ник чужого игрока; заказ не оплачен | СБП QR от 10 ₽, карты от 10 ₽ (две кнопки), СБП, SberPay от 50 ₽, T-Pay от 1 ₽, ЕРИП (Беларусь) от 10 ₽, крипта от 100 ₽, «Мора» | `itpay.app/transfer/…` | **ITPAY** (itpay.app). QR СБП — ссылка `qr.nspk.ru/AD10…`, то есть настоящий магазинный QR (C2B), а не перевод по номеру карты | «Вы совершаете оплату в пользу https://genshindrop.io», номер заказа. Юрлица на странице нет | По оферте ITPAY делает «ссылки для инициации Донатов» и адресована **физлицу-получателю**. Банк-провайдер не назван. Значит, оплата оформлена как донат частному лицу, хотя QR магазинный | A | 05.11 |
| ForceDrop (forcedrop.gg) | Нужен вход (Steam); кнопки пополнения без входа нет | В коде: карта, СБП, `sbp_vw` (только для «доверенных»), `card_p2p`, `card_p2p_1`, nicepay, legitpay (скрыты), Apple Pay, скины, G2A/Kinguin | В коде: форма POST на `pay.gmpays.com/api/terminal/create` | **GameMoney** (карта); SkinsBack, Skinify, SkinPay; Nicepay, LegitPay | — | Код: юрлица по стране (SENEVEXITI TECH / Crystal Future OÜ); p2p-ветки есть | B | 05.11 |
| EasyDrop (easydrop.bar) | Нужен вход | Карта, СБП, `card_p2p`, nicepay (только RUB), скины, G2A | `pay.gmpays.com` (форма в коде) | **GameMoney** (провайдер `gmapi`, 211 упоминаний); SkinsBack, Skinify, SkinPay; Nicepay | — | Как ForceDrop | B | 05.11 |
| csgo.net | Нужен вход | Как у ForceDrop + `sbp_vw`, overpay | `pay.gmpays.com` (код) | **GameMoney**; Overpay; SkinsBack, Skinify, SkinPay, Kinguin, G2A | — | Как ForceDrop | B | 05.11 |
| MyCSGO (mycsgoo.cc) | Нужен вход | Тот же код, что у csgo.net | `pay.gmpays.com` (код) | **GameMoney** и то же, что у csgo.net | — | — | B | 05.11 |
| TopSkin (topskins.me) | Нужен вход | Карта, `card_p2p`, скины, подарочные карты | `pay.gmpays.com` (код) | **GameMoney** (282 упоминания); SkinsBack, Skinify, SkinPay, Kinguin, G2A | — | Код: ОсОО «Ай Ти Партнерсшип» (РФ) / Crystal Future OÜ | B | 05.11 |
| CaseHunt (casehunt.red) | Нужен вход | Конфиг методов в коде (минимум — сырые числа из кода, похоже, в копейках): antilopay СБП RUB 2500, GameMoney карта RUB 2500, Aurapay СБП RUB 2500, FreeKassa RUB 1000, SkinsBack RUB 10000, b2pay EUR/USD/KZT/UAH/UZS/BYN, Betatransfer (UZS, KZT, UAH, QR), Overpay карта и ЕРИП BYN 100 | — | **Antilopay, GameMoney, Aurapay**, FreeKassa (закрылась в 02.2026, а в коде осталась), b2pay, Betatransfer, Overpay, Exnode, SkinsBack | — | Продавец Транстрейд (Бишкек) | B | 05.11 |
| GGDrop (ggdrop.red → ggdrop.link) | Нужен вход | Скины (SkinPay) | Список GA: `pay.gamemoney.com`, `pay.gmpays.com`, `pay.api-pay.net`, `payment-page.netdevtech.xyz`, `checkout.interkassa.com`, `acquiring.lava.ru`, `pay.lava.ru`, `secure.brpay.io`, `yoomoney.ru`, `paypalych.com`, `pay.cryptomus`, `p2pkassa`, `cardforpay`, `payselection`, `oplata.qiwi.com`, `online.sberbank.ru`, `checkout.stripe.com` | Вероятно **GameMoney**; в разное время Lava, Interkassa, PayPalych, Payselection, p2pkassa, cardforpay, Cryptomus, BRPay | — | Транстрейд | B | 05.11 |
| Petuh (petuh.net) | Нужен вход | Скины (SkinPay) | Список GA: `cardpay.com` | **Cardpay** (ныне Unlimint); SkinPay | — | Транстрейд | B | 05.11 |
| cs2case (cs2case.gg) | Нужен вход | Скины, Kinguin | — | SkinsBack, Kinguin; карточная касса не видна | — | Транстрейд | B (только скины) / D (карты) | 05.11 |
| Skinbox (skinbox.gg) | Нужен вход | — | — | Skinify (1 упоминание); остальное не видно | — | Транстрейд | D | 05.11 |
| GiftsBattle (giftsbattle.com) | Нужен вход (Telegram). Ссылка «Купить Stars» ведёт на отдельный магазин yoostars.io | В коде: `antilopay_sbp`, `processing_center_sbp/card/euro_card`, `stars_tg`, крипта через exnode | — | **Antilopay** (СБП), безымянный `processing_center`, Exnode, Telegram Stars | — | Транстрейд | B | 05.11 |
| CSFail (12cs.fail) | Нужен вход: API `/api/payments/regions` отвечает «Токен авторизации не передан» | Касса по регионам, вкладки Crypto, Skins, подарочные коды; есть открытие счёта Telegram (`web_app_open_invoice`); `minDepositUsd` | — | Не видно | — | — | D | 05.11 |
| Case-Battle (case-battle.tax) | Нужен вход (Steam) | — | — | Не видно ни в коде, ни в GA | — | Логистикс Экспресс (Бишкек) | D | 05.11 |
| BloodyCase (bloodycase.com) | Нужен вход | Подписи в коде: «GM (SBP)», Monetix, Unitpay, Piastrix, PayOp, Interkassa, YooMoney, Kinguin, SkinPay, SkinsBack | — | **GameMoney СБП**, Monetix, Unitpay, Piastrix, PayOp, Interkassa | — | Aghanim Group (Литва) / Sky Apex (Кипр) | B | 05.11 |
| Hellcase (hellcase.com) | Сайт открылся в браузере (curl получает 403). Нужен вход; FAQ: «войдите, нажмите Пополнить, выберите способ, введите данные карты» | Карта; в коде Skrill | Список GA: `zen.com`, `payabl.com`, `smart2pay.com`, `payssion.com`, `cardpay` | **ZEN, Payabl, Smart2Pay, Payssion, Cardpay** | — | Molteon Pte. Ltd (Сингапур); Yomoly LTD (Кипр, поддержка ЕС) | B | 05.11 |
| Key-Drop (key-drop.com) | Нужен вход (Steam); `?modal=deposit` без входа ничего не открывает | Карта, кошельки, скины, крипта | — | PayOK, Nicepay, Interkassa, ECOMMPAY, Paymentwall, Cryptomus, SkinsBack, SkinPay, Kinguin, G2A | — | Не найдено | B | 05.11 |
| Farmskins (farmskins.com) | Нужен вход | Карта, крипта, скины | Список GA: `secure.zen.com`, `payssion.com`, `checkout.pay.g2a.com`, `pay.gmpays.com`, `pay.gamemoney.com`, `paymentpage.ecommpay.com`, `unitradeprod.alipay.com` | **ZEN, GameMoney, ECOMMPAY, Payssion**, G2A, Alipay, Coinbase | — | ARPS LOOP LTD (Кипр) | B | 05.11 |
| DaddySkins (daddyskins.com) | Нужен вход | Подарочные карты G2A, крипта (daddycrypto.com) | Список GA: «G2A Payment», `daddycrypto.com` | G2A, PayOp, Trustly, Waxpeer, Kinguin | — | MIXABIT LTD (Кипр) | B | 05.11 |
| CSGORun (csgorun.gg) | Нужен вход | — | Список GA: `payment.wata.pro`, `connect.senpay.tech`, `gate.flexpayment.tech`, `card.valtor.me`, `payment-page.notiluspay.com`, `secure.genesispay.ru`, `masson.money`, `card.f-icard.com`, `pay.piastrix.com`, `unitpay.ru`, `sci.interkassa.com`, `free-kassa.ru`, `yoomoney.ru`, `pay.skins.cash`, `skinsback.com`, `payment-3ds.com`, `acs.privatbank.ua` | Много касс за годы: **Wata, Senpay, FlexPayment, Valtor, NotilusPay, GenesisPay**, Piastrix, Unitpay, Interkassa, FreeKassa, YooMoney, skins.cash, SkinsBack | — | LATECNOLOGIA LIMITED (Кипр) | B | 05.11 |
| BullDrop (bulldrop.mobi) | Не открывал в браузере, только код через curl | — | В коде API `/api/payments/payselection/status/` | **Payselection**, PayOK, SkinsBack, Telegram Stars | — | — | B | 05.11 |
| Hyperdrop (hyper-drop.org) | Домен не открывается (`ERR_NAME_NOT_RESOLVED`) | — | — | — | — | — | D | 05.11 |
| EpicDrop (epicdrop.im) | Только curl: страница-заглушка 5 КБ, в браузере не проверял | — | — | — | — | — | D | 05.11 |

Без проверки остались: Telegram-открыватели кроме GiftsBattle (Rolls, Mint, Starsly — только внутри Telegram, вход через Telegram), другие Genshin-кейс-сайты.

## Какие провайдеры видны и у скольких сайтов

Считал по этой проверке, оценки A и B. Списки GA могут содержать старые кассы.

| Провайдер | Сайтов | Где |
|---|---|---|
| SkinsBack (приём скинов) | 13 | ForceDrop, EasyDrop, csgo.net, MyCSGO, TopSkin, CaseHunt, cs2case, BloodyCase, Key-Drop, Farmskins, BullDrop, GGDrop, CSGORun |
| **GameMoney / gmpays** (карта, СБП) | 10 | ForceDrop, EasyDrop, csgo.net, MyCSGO, TopSkin, CaseHunt, BloodyCase, Farmskins, GGDrop, CSGORun |
| Kinguin / G2A (подарочные карты) | ~10 | семейство ForceDrop, Key-Drop, Farmskins, DaddySkins, cs2case, CSGORun |
| Interkassa | 4 | GGDrop, Key-Drop, BloodyCase, CSGORun |
| Nicepay | 4 | ForceDrop (скрыт), EasyDrop, Key-Drop, CaseHunt |
| YooMoney (только в списках GA и подписях, похоже на старое) | 3 | GGDrop, BloodyCase, CSGORun |
| Antilopay (СБП) | 2 | CaseHunt, GiftsBattle |
| ZEN | 2 | Farmskins, Hellcase |
| Payssion | 2 | Farmskins, Hellcase |
| Cardpay / Unlimint | 2 | Petuh, Hellcase |
| PayOK | 2 | Key-Drop, BullDrop |
| Payselection | 2 | BullDrop, GGDrop |
| ECOMMPAY | 2 | Farmskins, Key-Drop |
| PayOp | 2 | BloodyCase, DaddySkins |
| Piastrix | 2 | BloodyCase, CSGORun |
| Unitpay | 2 | BloodyCase, CSGORun |
| FreeKassa (закрыта в 02.2026) | 2 | CaseHunt, CSGORun |
| Cryptomus | 2 | GGDrop, Key-Drop |
| Overpay, Exnode | 2 | CaseHunt, GiftsBattle (+ csgo.net Overpay) |
| Telegram Stars | 2 | GiftsBattle, BullDrop |
| **ITPAY (itpay.app)** | 1, **A** | GenshinDrop |

У одного сайта каждый: Aurapay, b2pay, Betatransfer (CaseHunt); Monetix (BloodyCase); Lava, PayPalych, BRPay, p2pkassa, cardforpay, api-pay.net, netdevtech (GGDrop); Wata, Senpay, FlexPayment, Valtor, NotilusPay, GenesisPay, masson.money, skins.cash (CSGORun); Payabl, Smart2Pay, Skrill (Hellcase); Paymentwall (Key-Drop); Trustly, Waxpeer (DaddySkins); LegitPay (ForceDrop).

## Что это значит для StickerWall

- Robokassa, ЮKassa (как касса), CloudPayments, Prodamus, Т-Касса у кейс-сайтов не встретились и в этот раз.
- Чаще всех повторяется рублёвая касса **GameMoney (gmpays)**: у 10 сайтов, у пяти она прямо в коде формы оплаты.
- Единственная страница оплаты, до которой удалось дойти (ITPAY у GenshinDrop), оформляет платёж как **донат физлицу** через неназванного «провайдера». Такой схемой обходят обычный эквайринг; для честного продавца с самозанятостью она не подходит.
- Проверка из Армении; из России методы могут быть другими. Чтобы увидеть реальную кассу CS2-сайтов, нужен вход через Steam, а это запрещено условиями проверки.
