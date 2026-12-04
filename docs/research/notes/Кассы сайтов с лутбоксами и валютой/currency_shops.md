# Какие кассы у магазинов игровой валюты для русскоязычных покупателей (3 ноября 2026)

Как читать таблицу. Все страницы открыты 03.11.2026, только публично: без входа, покупок, начала оплаты и обхода защиты. Страницы с ответом 401/403 или Cloudflare не обходились. Steam и Minecraft не повторялись; строки с пометкой «старый обзор» взяты из [sites_survey.md](../Оплата%20на%20сайтах%20игровых%20ценностей/sites_survey.md).

Оценки относятся к провайдеру, а не к продавцу:
- **A** — назван в оферте, реквизитах или в рабочем коде оплаты.
- **B** — логотип, FAQ, проверочный meta-тег провайдера на странице или список провайдеров в коде. Это след подключения, но не доказательство работы сегодня.
- **C** — только сторонний источник.
- **D** — неизвестно.

Размер: «крупный» — международная сеть или площадка из обзоров; «малый» — один магазин или одна игра. Это оценка на глаз, оборотов нет. Способы оплаты указаны со страницы; работают ли они сегодня, без начала оплаты проверить нельзя.

## Какой провайдер у каждого магазина

### Takeaway
Из 40 строк провайдер виден у 19 (A или B), ещё у 3 только сторонний источник, у 18 не определён. Русскоязычные магазины валюты работают через агрегаторов второго эшелона (Overpay, Pally, Lava, Enot, Cardlink) и крипто-шлюзы. ЮKassa и Робокасса как рабочая касса не встретились ни разу: они есть только в списке провайдеров в коде Playerok.

### Cited Findings

#### Русскоязычные магазины валюты

| # | Магазин | Что продаёт | Провайдер | Оценка | Методы | Продавец и страна | Размер | Источники |
|---|---------|-------------|-----------|--------|--------|-------------------|--------|-----------|
| 1 | UC-Shop | PUBG UC | Не назван: «платёжный сервис», «сертифицированный провайдер» | D | СБП, Сбер, Т-Банк, Альфа, ВТБ, карта | **ИП Абдуллин А.А.**, ОГРНИП 323861700018071, агент; РФ | Малый (сам заявляет 125 000+ клиентов) | [главная](https://uc-shop.ru/), [контакты](https://uc-shop.ru/contacts), [оферта](https://uc-shop.ru/terms) |
| 2 | Code-Top | Коды, донат, подписки | **Overpay** | A | Не перечислены на странице; СБП QR только в рекламном гиде | ТОО «NAVAT PAY», БИН 261040008298, Алматы; банк Фридом Банк Казахстан; Казахстан | Средний | [оферта, п. 6.2](https://code-top.shop/ru/content/public-offer), [контакты](https://code-top.shop/ru/content/contacts), [гид vc.ru](https://vc.ru/services/2747081-kupit-v-bucks-v-fortnite-rossiya) |
| 3 | RBXFAIL | Robux | **Pally, Kaspi** включены в настройках страницы. В коде также PALYCH, FREEKASSA, LAVA, PALLY_UA | A | Не перечислены | ООО «Айсейил», 307065-3301-ООО, Бишкек; Кыргызстан | Малый | [HTML главной](https://rbxfail.io/), [контакты](https://rbxfail.io/legal/contact-us), [соглашение](https://rbxfail.io/legal/user-agreement) |
| 4 | RobuxShop | Robux | Не назван; список приходит с сервера | D | СБП, карта банка РФ; в коде есть подпись SberPay | ООО «Альянс Торг Компани», 310076-3301-ООО, 9909710244, Бишкек; Кыргызстан | Малый | [главная](https://robuxshop.gg/), [FAQ](https://robuxshop.gg/faq) |
| 5 | RBX.Market | Robux | Не назван; «комиссия 6% платёжной системы» | D | Карта, СБП и QR | SHOPY LTD, рег. 15377340, Сток-он-Трент; Великобритания | Малый | [главная](https://rbx.market/), [соглашение](https://rbx.market/user-agreement/) |
| 6 | FNFUN Shop | V-Bucks, наборы Fortnite | Бренд не назван; получатель указан так: «Мы принимаем к оплате: ООО "Мобильный кошелек"» | A (получатель) | Мир и СБП (только обзор) | Продавец: «администрация сайта». Получатель: рег. 461107606109, Бишкек; Кыргызстан | Малый | [оферта](https://fnfun.shop/public_offer), [обзор vc.ru](https://vc.ru/services/2654916-gde-kupit-robuksy-v-rossii) |
| 7 | BattlePass | Коды и донат, Robux | **Lava** (meta-тег); также тег apay-tag, чей он — не установлено. Соглашение: «сторонние платёжные сервисы» | B | Рубли, карта (обзор); тенге, USDT (обзор) | **ООО «Б-Пасс»**, ОГРН 1237700580072, ИНН 9703154201, Москва; РФ | Крупный | [HTML](https://battlepass.ru/), [соглашение](https://battlepass.ru/info/agreement), [контакты](https://battlepass.ru/info/contacts), [обзор](https://vc.ru/services/2654916-gde-kupit-robuksy-v-rossii) |
| 8 | Kupikod | Пополнения, игровая валюта, коды | Не найден; в коде страницы есть стиль банков СБП (НСПК) | D | СБП (стиль и жалоба 2024 года) | На открытых страницах нет. Автор DTF (2024) пишет про лондонскую Oneup LP; без документов | Крупный | [главная](https://kupikod.com/), [условия](https://kupikod.com/terms) (текст оферты не загрузился), [DTF, 02.08.2024](https://dtf.ru/p/2864852) |
| 9 | Playerok | Маркетплейс валюты | В коде 30 с лишним шлюзов: **B2Pay, Cardlink, Cryptomus, Cypix, Enot, Evypay, Exnode, FreeKassa, Getpay, Heleket, Itpay, Lava, Mivion, OnePayment, Overpay, Paymart, Paymaster, Paypalych, Payselection, QPayments, Robokassa, Rurupay, Tome, Unitpay, YMoney, YooKassa** и др. Какие включены, не видно | B | Подписи в коде: карты РФ, Беларуси, Казахстана и зарубежные, СБП, Apple Pay, Google Pay, мобильный счёт, ЮMoney, USDT, TON, Webmoney | Не найден: тексты правил закрыты скриптом | Крупный | [главная](https://playerok.com/), код в `_next/static`; [партнёрка](https://partnerkin.com/blog/articles/playerok-partnerka) |
| 10 | Donatov | Донат, валюта, коды | Meta-теги **PayOK, B2Pay, tpay-verification** (чей последний — не установлено) | B | Mastercard, Visa, UZCARD, UZUM, HUMO (старый обзор); карты РФ и СБП (обзор) | DONATOV_PROJECT LIMITED, рег. 77748390; Гонконг | Крупный | [HTML](https://donatov.net/), [возвраты](https://donatov.net/refund), [обзор](https://wotpack.ru/kak-kupit-uc-v-pubg-mobile-deshevo-v-rossii) |
| 11 | GGPay | Мобильные игры, Steam | Не назван | D | Карты, СБП, USDT, BTC, TON | ОсОО «НОВАПЭЙ», ИНН 9909710276, Бишкек; Кыргызстан | Крупный | [соглашение](https://ggpay.gg/agreement), [главная](https://ggpay.gg/) |
| 12 | IGM.gg | Ключи, подарки, игровые наборы | **CloudPayments, Smart Glocal, Cardlink, Wata** | A | СБП, карты РФ, карты Мир СНГ, Visa/Mastercard мира, крипта, ссылка | Drigmatic DMCC, № DMCC193623 (оферта от 26.12.2024); ОАЭ | Средний | [оферта](https://igm.gg/documents/offer.pdf), [главная](https://igm.gg/), код оплаты в `_next/static` |
| 13 | DonatBank | Цифровые товары | Не назван (совпадение «tbank» в коде — это просто «donaTBANK») | D | Не видны | GUPP Pte, Ltd, агент; Сингапур | Малый | [агентское соглашение](https://donatbank.com/legal/agreement) |
| 14 | Telegram-Stars.org | Stars, Premium | **Enot** (meta-тег) | B | СБП, крипта | ОсОО «Пэй Флоу», 326149-3301-ООО, ИНН 9909762323, Бишкек; Кыргызстан | Малый | [главная](https://telegram-stars.org/), [условия](https://telegram-stars.org/terms.html) |
| 15 | StarLux (бот) | Stars | **CryptoBot, xRocket, CrystalPay** | C | Крипта, СБП с наценкой 3–9% | Не найден | Малый | [обзор](https://okhlopkov.com/ru/articles/gde-deshevle-kupit-telegram-stars/) |
| 16 | BuyStarsOfficial (бот) | Stars | **Heleket** | C | СБП, крипта | Не найден | Малый | [обзор](https://okhlopkov.com/ru/articles/gde-deshevle-kupit-telegram-stars/) |
| 17 | StarsBoost (бот) | Stars | **CryptoBot, Heleket** | C | СБП, зарубежные карты, крипта | Не найден | Малый | [обзор](https://okhlopkov.com/ru/articles/gde-deshevle-kupit-telegram-stars/) |
| 18 | Split.tg | Stars | Не назван | D | Mini App; способы не указаны | Сайт дал 403 | Средний | [обзор](https://okhlopkov.com/ru/articles/gde-deshevle-kupit-telegram-stars/) |

#### Маркетплейсы и партнёры операторов

| # | Магазин | Что продаёт | Провайдер | Оценка | Методы | Продавец и страна | Размер | Источники |
|---|---------|-------------|-----------|--------|--------|-------------------|--------|-----------|
| 19 | Plati.market | Маркетплейс | **Digiseller / oplata.info** (128 упоминаний в HTML) | A | Не проверены | Fincom Teh Ltd; DigiCore Solutions LTD, ИНН 9909773220; ООО «Вебмани.ру» для ПДн (старый обзор) | Крупный | [HTML](https://plati.market/), [соглашение](https://plati.market/selleragreement/) |
| 20 | WMCentre | Маркетплейс; наличие валюты не проверено | **Digiseller / oplata.info** | A | Не проверены | DigiCore Solutions LTD, рег. 247369 | Средний | [главная](https://wmcentre.su/), [соглашение](https://wmcentre.su/info/buyer-agreement) |
| 21 | FunPay | Маркетплейс | Не виден | D | Не видны | Не назван (старый обзор) | Крупный | [главная](https://funpay.com/) |
| 22 | GGSel | Маркетплейс, голда Standoff 2 | Не виден; сайт дал 401 | D | Не видны | Не виден | Крупный | [обзор vc.ru](https://vc.ru/services/3041011-kak-zadonatit-v-standoff-2) |
| 23 | Giftery | Подарочные карты; наличие игровых не проверено | **CloudPayments, Yandex Pay** (код страницы) | B | Не перечислены | **ООО «ГИФТЕРИ.РУ»**, ОГРН 5107746072836, ИНН 7707741006, Москва; РФ | Крупный | [главная](https://www.giftery.ru/), [соглашение](https://www.giftery.ru/user-agreement) |
| 24 | МТС Оплата | Раздел «Игры» | Свой сервис оператора | B | Не проверены | Не прочитан; РФ | Крупный | [главная](https://payment.mts.ru/hub) |

#### Международные витрины и официальные магазины

| # | Магазин | Что продаёт | Провайдер | Оценка | Методы | Продавец и страна | Размер | Источники |
|---|---------|-------------|-----------|--------|--------|-------------------|--------|-----------|
| 25 | LootBar | Genshin, Honkai, Brawl и др. | В коде **Dukpay (карта, СБП, Tinkoff Pay)**, Adyen, Checkout, PingPong, TripleA, Paymentwall, LianLian; отдельно RU_CARD и SBP | B | Карты РФ, СБП, T-Pay, Apple/Google Pay, PayPal | Не прочитан (страницы закрыты); в коде Apple Pay страна HK | Крупный | [главная](https://www.lootbar.com/ru/), код `static.lootbar.com`, [обзор](https://landofgames.ru/articles/guides/30868-genshin-donat-cherez-lootbar-russia-luchshij-sposob-v-2026-godu.html) |
| 26 | Midasbuy | PUBG UC и др. | Домены pay.harvestsharp.com и centauriglobal.com в HTML, значение не подтверждено | B | Для РФ: Мир, СБП и российские карты не приняты (сторонний источник, дата неясна) | High Morale Developments Limited; Гонконг | Крупный | [условия](https://cdn.midasbuy.com/static_page/terms/TermsofService.html), [FAQ](https://cdn.midasbuy.com/oversea_web/faq/faq.html), [Marix](https://marix.app/library/troubleshoot/midasbuy-unsupported-payment-method) |
| 27 | Codashop | Free Fire, MLBB и др. | Методы для РФ не видны; свой Codacash | D | Не видны | Coda Payments Pte. Ltd.; Сингапур. Страница «Россия» есть | Крупный | [страница РФ](https://www.codashop.com/ru-ru/), [условия](https://www.coda.co/terms-conditions/) |
| 28 | UniPin | MLBB, Free Fire и др. | Не определён | D | России нет в списке регионов | UniPay Holdings Pte. Ltd.; Сингапур | Крупный | [регионы](https://www.unipin.com/services/payment-channels), [условия](https://www.unipin.com/website-terms-and-conditions) |
| 29 | SEAGM | Коды, прямое пополнение | **Paysera** (meta verify-webtopay; WebToPay — старое имя Paysera, это моё знание) | B | Не видны | SEA Gamer Mall Sdn Bhd, 201201016057; Малайзия | Крупный | [HTML](https://www.seagm.com/ru), [условия](https://www.seagm.com/ru/document/termsofsale) |
| 30 | Razer Gold | Кошелёк, коды | **Worldpay** (Apple Pay в коде) | B | Для РФ: российские карты не проходят (рекламные гиды) | Не прочитан | Крупный | [главная](https://gold.razer.com/), [гид DTF](https://dtf.ru/howto/4788251-kak-kupit-razer-gold-v-rossii) |
| 31 | Smile.One | MLBB, Free Fire | Не определён; есть бразильские Pix и Lotérica | D | Для РФ не проверены | PAGSMILE LIMITED, Гонконг; право Бразилии в условиях. Страница /ru есть | Крупный | [страница РФ](https://www.smile.one/ru), [условия](https://www.smile.one/message/about/reula) |
| 32 | MooGold | Валюты мобильных игр | Не определён | D | Не видны; сторонний поиск пишет, что сайт не работает | MooGold Sdn Bhd; Малайзия | Средний | [условия](https://moogold.com/terms-and-conditions/) |
| 33 | Eneba | Коды, мобильные игры | **Paysera** (meta verify-paysera) | B | Не видны | Не прочитан | Крупный | [HTML](https://www.eneba.com/ru/) |
| 34 | G2G | Маркетплейс | Не назван | D | Карта, кошельки, крипта, банкинг; рубля нет в списке из 19 валют | Не прочитан | Крупный | [гид по оплате](https://www.g2g.com/payment-guide/) |
| 35 | JollyMax | Пополнения | Не определён | D | Не видны | CYBERSHELL TECHNOLOGY LIMITED, Гонконг; JOYPULSE TECHNOLOGIES LTD, Великобритания | Средний | [условия](https://www.jollymax.com/terms-conditions) |
| 36 | Buffget | Пополнения | Не определён | D | Не видны | KAMAGEN LIMITED, рег. 76888246, Гонконг | Средний | [главная](https://buffget.com/) |
| 37 | Fragment | Stars, Premium | **TON**, без посредника-кассы | A | TON-кошелёк; KYC (обзор) | Fragment Corp., рег. 221287; Сейшелы | Крупный | [условия](https://fragment.com/terms), [обзор](https://okhlopkov.com/ru/articles/gde-deshevle-kupit-telegram-stars/) |
| 38 | Supercell Store | Гемы Brawl Stars, Clash | **Paddle** (получатель платежей), в настройках также Adyen, FastSpring, служба Xsolla | A | Для РФ не проверены | Supercell; Paddle.com Market Ltd, Лондон | Крупный | [HTML](https://store.supercell.com/) |
| 39 | Магазин Standoff 2 | Голда, Battle Pass | Не определён | D | Не видны | AxleBolt (meta); юрлицо не прочитано | Крупный | [магазин](https://store.standoff2.com/) |
| 40 | LDShop, AR-Pay, Cods | Пополнения, коды | Закрыто: 403, Cloudflare, таймаут | D | Не видны | Не видны | Не оценён | [LDShop](https://www.ldshop.gg/), [AR-Pay](https://ar-pay.com/ru/product/pubg-mobile-60-uc), Cods — домен cods.io из обзоров не открылся |

### Inferences
- Строки 1–6 и 14 — самая близкая к StickerWall группа: маленький магазин одной игры. Там имя кассы чаще скрыто, а продавец чаще за рубежом.
- Строка 40 объединяет три закрытых магазина, поэтому отдельных магазинов в таблице 42. Без них, без WMCentre и Giftery (их игровой товар не проверен) и без строки МТС остаётся 36.
- Официальные витрины (Supercell, Razer, Midasbuy) используют мировых провайдеров. Для России они служат источником кодов для посредников, а не кассой.

### Gaps
- **Bazar** найти не удалось: bazar.club оказался американской доской объявлений, а поиск не дал магазина с таким именем. Нужна точная ссылка.
- **Kupikod и Playerok**: юрлицо не найдено, а оферта не отдаётся без исполнения скрипта. Отзывы Т-Банка о Kupikod не открылись.
- Провайдера на последнем шаге оплаты видно только после начала платежа, а это запрещено условиями работы.
- Страница Midasbuy /ru перенаправила на /am, значит часть сайтов меняет содержимое по стране. На другом адресе картина может быть иной.

## Какие маленькие русскоязычные магазины работают как ИП или самозанятый

### Takeaway
ИП найден один: UC-Shop. Самозанятых нет ни одного. Обычная схема маленького магазина — юрлицо в Бишкеке, а не российский ИП.

### Cited Findings
- UC-Shop прямо называет себя агентом покупателя: он принимает оплату и передаёт ценность на игровой ID — [оферта, п. 3.3](https://uc-shop.ru/terms). Провайдера при этом не называет — [главная](https://uc-shop.ru/).
- Российское ООО есть у BattlePass — [соглашение](https://battlepass.ru/info/agreement) и Giftery — [соглашение](https://www.giftery.ru/user-agreement).
- Кыргызстан: RBXFAIL — [контакты](https://rbxfail.io/legal/contact-us); RobuxShop — [главная](https://robuxshop.gg/); Telegram-Stars.org — [условия](https://telegram-stars.org/terms.html); GGPay — [соглашение](https://ggpay.gg/agreement); получатель FNFUN — [оферта](https://fnfun.shop/public_offer).
- Казахстан: Code-Top — [контакты](https://code-top.shop/ru/content/contacts). Великобритания: RBX.Market — [соглашение](https://rbx.market/user-agreement/). Гонконг: Donatov — [возвраты](https://donatov.net/refund).
- Самозанятый в прежнем обзоре встретился только как получатель выплат у конструктора EasyDonate — [договор](https://legal.easyx.ru/ru/easydonate/agency).
- FNFUN запрашивает в форме заказа почту и пароль Xbox-аккаунта — [главная](https://fnfun.shop/). То есть часть магазинов работает через вход в аккаунт покупателя, а не через код.

### Inferences
- Номера RobuxShop 9909710244, GGPay 9909710276 и cs2case 9909710251 идут очень близко. Это может указывать на общего регистратора; родство не доказано.
- БИН Code-Top начинается с 2610. Обычно в начале БИН стоят год и месяц регистрации, тогда компании около месяца. Это догадка по формату, реестр не проверялся.
- Для самозанятого прямого примера в этом рынке нет. Отсутствие в выборке не значит запрет: выборка неслучайная.

### Gaps
- Реестры Кыргызстана, Казахстана, Гонконга и ФНС не проверялись; реквизиты взяты со страниц магазинов.
- Каким образом ИП из UC-Shop принимает платежи: какой провайдер и какие правила у него были при подключении, неизвестно.

## Какие провайдеры повторяются и что используют после ухода зарубежных систем в 2022 году

### Takeaway
Самые частые имена: Overpay, Lava, Enot, Pally, Cardlink, CloudPayments, Heleket и CryptoBot. Опоры рынка: СБП через агрегатора, крипта, казахстанские и киргизские юрлица. Вместо Visa, Mastercard и PayPal для России работают эти посредники.

### Cited Findings
Счёт по строкам с рабочим или следовым упоминанием. К Stars-ботам относится оценка C. Список Playerok считается отдельно, потому что неизвестно, что в нём включено.

| Провайдер | Где встречен | Также в коде Playerok |
|-----------|-------------|----------------------|
| Digiseller | Plati, WMCentre (A) | нет |
| Heleket | BuyStarsOfficial, StarsBoost (C) | да |
| CryptoBot | StarLux, StarsBoost (C) | нет |
| CloudPayments | IGM.gg (A), Giftery (B) | нет |
| Paysera | SEAGM, Eneba (B) | нет |
| Adyen | Supercell (A), LootBar (B) | нет |
| Lava | BattlePass (B), прежний в коде RBXFAIL | да |
| FreeKassa | только прежний след в коде RBXFAIL | да |
| Overpay | Code-Top (A) | да |
| Pally | RBXFAIL (A); также Cristalix в старом обзоре | нет |
| Cardlink | IGM.gg (A) | да |
| Enot | Telegram-Stars.org (B) | да |
| PayOK, B2Pay | Donatov (B) | B2Pay — да |
| ЮKassa, Робокасса | нигде как рабочая касса | да |

- Прямая оплата закрыта: российские Visa и Mastercard не работают для международных платежей — [vc.ru](https://vc.ru/services/2760534-kak-kupit-uc-v-pubg-mobile-iz-rossii); Epic Games Store не принимает российские карты, PayPal тоже недоступен — [vc.ru](https://vc.ru/services/2731369-kupit-v-baksy-na-pk-v-fortnite). Оба источника рекламные, вывод совпадает с [Marix](https://marix.app/library/troubleshoot/midasbuy-unsupported-payment-method).
- Магазины берут за оплату заметный процент: RBX.Market показывает 6% на карту и на СБП — [главная](https://rbx.market/); в Stars-боте StarLux СБП дороже на 3–9% — [обзор](https://okhlopkov.com/ru/articles/gde-deshevle-kupit-telegram-stars/).
- Поиск проверил, закрывает ли Робокасса продажу игровой валюты: прямых правил не нашёл; Робокасса пишет только о соответствии законам РФ и правилам систем — [подготовка сайта](https://robokassa.com/content/podgotovka-sayta.php).
- Запрет РКН и закрытие FreeKassa в феврале 2026 уже описаны в [старом обзоре](../Оплата%20на%20сайтах%20игровых%20ценностей/sites_survey.md). FreeKassa и QIWI здесь видны только как след в коде RBXFAIL и Playerok.

### Inferences
- Код RBXFAIL читается как история смены касс: PALYCH, FREEKASSA, LAVA, потом PALLY и KASPI. Дат нет, порядок может быть случайным.
- Список Playerok показывает, что большая площадка подключает кассы десятками, вероятно как страховку от отключений. Прямого подтверждения от площадки нет.
- Отсутствие ЮKassa и Робокассы как рабочей кассы — предупреждение для StickerWall, а не доказательство запрета. Магазины валюты могут скрывать имя кассы, и UC-Shop с ИП мог бы оказаться таким случаем. Но примера «магазин валюты + Робокасса» не найдено ни одного.
- Звёзды Telegram продаются иначе, чем Robux: почти везде видны крипто-шлюзы и СБП, российских эквайеров в этой группе нет.

### Gaps
- Доли провайдеров неизвестны: выборка неслучайная, большинство строк найдено через рекламные обзоры vc.ru и DTF.
- Кто стоит за Pally, Overpay и Cardlink, какая у них юрисдикция и какие условия — не проверено. Поиск по Pally ничего не дал.
- Правила ЮKassa о внутриигровой валюте не найдены; для решения по StickerWall их нужно читать отдельно.
- Значение тегов apay-tag и tpay-verification, а также доменов harvestsharp и centauriglobal не подтверждено.
