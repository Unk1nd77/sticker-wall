# Кассы онлайн-игр с собственным веб-магазином для игроков из РФ (проверено 3 ноября 2026)

Правила чтения. Все страницы открыты 03.11.2026, только публично: без входа, покупки, начала оплаты. Страницы с JS-проверкой от ботов (Arizona, Black Russia, Radmir, Grand RP SAMP, Rodina, Amazing) и ответы 403/429 не обходились, такие строки остаются D. Это дополнение к [sites_survey.md](../Оплата%20на%20сайтах%20игровых%20ценностей/sites_survey.md); Minecraft-проекты оттуда не проверялись заново.

Оценка относится к **провайдеру**: A — назван в условиях/реквизитах или в HTML страницы оплаты; B — логотип/FAQ; C — только третьи лица; D — неизвестно. Продавец оценён отдельно в тексте ячейки.

Ограничение метода: запросы шли с выхода, который сайты определяют как Армению ([store.pixstorm.ru](https://store.pixstorm.ru/storefront.php?category=WarThunder) и [asterios.tm](https://asterios.tm/index.php?cmd=donate) показывают код страны AM). Набор кнопок для российского IP может отличаться. Переменная в коде или старый PDF доказывают подключение, но не то, что метод работает сегодня.

Ловушка: домен astrum.ru — это жилой комплекс «Аструм», а не игровая компания ([страница](https://astrum.ru/documents)). Его ООО «Аструм» в таблицу не вошло.

## Какой провайдер у каждой игры

### Takeaway
Провайдер открыто виден (A) у 9 из 36 строк таблицы: UnitPay (4 строки), Xsolla (4), CloudPayments (2), а также Pally, Robokassa, Inwizo, Antilopay, BetaTransfer. Большие российские издатели (Lesta, Astrum, 4game, Tanki Online) пишут только «платёжные системы и агенты» и имён за вход не показывают.

### Cited Findings

Сокращение в колонке «Кейсы»: да / нет данных; «нет данных» не значит «нет кейсов».

| # | Игра | Провайдер | Оц. | Методы | Продавец, страна | Случайные коробки | Источник |
|---|------|-----------|-----|--------|------------------|-------------------|----------|
| 1 | Мир танков (Lesta) | Не назван: «перечень... следует из интерфейса» магазина | D | Карта, СБП, кошелёк (C, гайд) | ООО «Леста Геймс Эдженси», ОГРН 1217700553080, РФ; для РБ — ООО «ЛестаГеймз Лайн»; для Узбекистана — ООО «EAST-GAMES» | **Да, по документу**: «Лутбокс (кейс/сундук/коробка...)», права получают в том числе «приобретением» | [EULA](https://legal.lesta.ru/eula/), [политика возвратов](https://legal.lesta.ru/refund-policy/), [гайд](https://pikabu.ru/story/_13953065) |
| 2 | Мир кораблей (Lesta) | То же, магазин страницей не виден | D | нет данных | Тот же, документы общие | Общая политика возвратов; по самой игре не проверено | [реестр документов](https://legal.lesta.ru/), [korabli.su](https://korabli.su/) |
| 3 | VK Play (магазин) | VK Pay + карта/СБП, только гайд | C | VK Pay, карта, СБП | Не найден; страница без JS пуста | нет данных | [гайд cubiq](https://cubiq.ru/gayd-vk-play-kak-popolnit-vk-play/), [vkplay.ru](https://vkplay.ru/) |
| 4 | MY.GAMES | нет данных | D | нет данных | Не проверено: страница пустая без JS | нет данных | [my.games](https://my.games/) |
| 5 | Warface (Astrum) | Не назван; страница «Пополнение счёта» без JS пуста; рядом торговая площадка market.vkplay.ru | D | нет данных | ООО «АСТРУМ ЛАБ», РФ (подвал) | Да: «коробки удачи» (C, старые обзоры) | [оплата](https://ru.warface.com/billing/payment/), [обзор iXBT](https://www.ixbt.com/live/comments/15592) |
| 6 | Wargaming (вне РФ) | нет данных | D | нет данных | Не проверено | нет данных | [wargaming.net](https://wargaming.net/en) |
| 7 | 4game / Innova (Aion Classic и др.) | Не назван: «платежные системы и/или платежных агентов» | D | нет данных | ООО «Мир Хобби», ИНН 7708812210, РФ; РБ — ООО СТАРФОРСВЕБ, УНП 193905051 | В наборах магазина есть сундуки; случайность содержимого не подтверждена | [условия от 03.07.2026](https://ru.4game.ru/legal/4game/2738/), [cookie-политика](https://ru.4game.ru/legal/4game/526/), [магазин](https://ru.4game.ru/webshop/) |
| 8 | Perfect World RU | Сайт дал 403, не обходился | D | нет данных | нет данных | нет данных | [pwonline.ru](https://pwonline.ru/) |
| 9 | Allods | Сайт дал 403 | D | нет данных | нет данных | нет данных | [allods.ru](https://allods.ru/) |
| 10 | Arizona RP | JS-проверка, не обходилась | D | нет данных | нет данных | «Рулетки» (C, блог 2024) | [сайт](https://arizona-rp.com/donate), [блог](https://teletype.in/@cheeze/l7kbSNkTjCC) |
| 11 | Black Russia | JS-проверка; есть покупки в RuStore по рекламному материалу (страница не читалась) | D | нет данных | BLACKHUB GAMES – FZCO (C, карточка BlueStacks) | нет данных | [сайт](https://blackrussia.online/donate), [BlueStacks](https://www.bluestacks.com/apps/role-playing/black-russia-launcher-on-pc.html) |
| 12 | Radmir | Ответ 522 и JS-проверка | D | нет данных | нет данных | нет данных | [radmir.games](https://radmir.games/), [radmir.online](https://radmir.online/) |
| 13 | Матрёшка RP | **inwizo, antilopay, unitpay** в коде кассы (массив рядом с окном выбора оператора; смысл — моё прочтение) | A | СБП, SberPay, T-Pay, карта | ООО «VIBE GAMES», ИНН 1685001484, ОГРН 1221600011060, РФ | Нет данных: в оферте и коде кассы слов нет | [код магазина](https://store.matrp.online/assets/index-wXuHE18j.js), [оферта](https://cdn-ec.matreshka.gg/docs/legal/ru/terms_offer/en.pdf) |
| 14 | GTA5RP | Не найден в 23 скриптах страницы | D (методы B) | Карта, СБП с QR, «больше методов» | Не найден | нет данных | [донат](https://gta5rp.com/donate) |
| 15 | Majestic RP | **Unitpay** | A | Карты Visa, MasterCard, Мир; Apple Pay, Яндекс.Деньги, QIWI, PayPal (текст явно устарел) | ООО «Маджестик Девелопмент», ИНН 9703149875, ОГРН 1237700457862, РФ. Мерч — другое лицо: ООО «Маджестик Фабрик» | **Да**: официальная вики ведёт каталог кейсов с содержимым и ценами | [оплата PDF](https://majestic-rp.ru/payments.pdf), [оферта](https://majestic-rp.ru/user-agreement.pdf), [вики](https://wiki.majestic-rp.ru/ru/), [мерч](https://majestic.store/) |
| 16 | Advance RP (SAMP) | **Pally, BetaTransfer, UnitPay, CloudPayments** | A | СБП, карты РФ, иностранные карты, крипта | Не найден на странице | нет данных | [донат](https://adv-rp.com/donate/) |
| 17 | Samp-Rp | **UnitPay, Robokassa**, плюс Binance Pay и Bybit Pay | A | Карты РФ и СНГ, EUR, UAH, крипта | ИП Галай В.О., ИНН 392102537587, Калининградская обл. | Нет: список товаров без случайных позиций | [донат](https://samp-rp.ru/donate), [условия](https://samp-rp.ru/donate/conditions) |
| 18 | CCDPlanet (MTA) | Не назван; логотип СБП, счёт в Т-Банке | B | СБП | ИП Руденко Н.А., ИНН 519056347900, ОГРНИП 321519000022580, РФ | нет данных | [магазин](https://mta.ccdplanet.com/shop) |
| 19 | Province (MTA) | Не назван | D | нет данных | ИП Власенко Д.А., ИНН 780222364009, РФ | нет данных | [соглашение](https://gtaprovince.ru/agreement), [донат](https://gtaprovince.ru/donate) |
| 20 | SMOTRA Rage | Не назван; ссылка на оферту не открылась | D | нет данных | Не найден | нет данных | [сайт](https://smotrarage.ru/) |
| 21 | Grand RP / NextRP / Sunrise / Rodina / Amazing | Не названы; Rodina, Amazing и grand-rp.su за JS-проверкой | D | нет данных | Не найден ([NextRP](https://nextrp.ru/agreement) — юрлица в соглашении нет) | нет данных | [Grand](https://gta5grand.com/), [Sunrise](https://sunrise-rp.ru/), [Rodina](https://rodina-rp.com/) |
| 22 | War Thunder (РФ, Pixel Storm) | **Xsolla** в коде магазина (`secure.xsolla.com`); условия — «системы и/или агенты» | A | нет данных | ООО «Пиксель Шквал», ИНН 7813657966, РФ | Нет данных | [магазин](https://store.pixstorm.ru/storefront.php?category=WarThunder), [условия](https://legal.pixstorm.ru/termsofservice), [warthunder.ru](https://warthunder.ru/) |
| 23 | Gaijin.net Store (вне РФ) | **Xsolla**: «global authorized distributor» | A | нет данных | Gaijin Network Ltd, Кипр, HE 312702 | Нет данных | [магазин](https://store.gaijin.net/), [условия](https://legal.gaijin.net/termsofservice) |
| 24 | Crossout | Xsolla, те же витрины | A | нет данных | Тот же, что в строках 22–23 | Нет данных: страницы магазина слова «контейнер» не дали | [РФ](https://store.pixstorm.ru/storefront.php?category=Crossout), [вне РФ](https://store.gaijin.net/storefront.php?category=Crossout) |
| 25 | Escape from Tarkov | Страницы покупки без JS пусты | D | нет данных | нет данных | нет данных | [покупка](https://www.escapefromtarkov.com/purchase) |
| 26 | Tanki Online | Не назван: «Платёжные агенты» | D | нет данных | ООО «Альтернатива Гейм», ИНН 5906071031, Пермь; вне РФ APL Publishing Ltd, Кипр | Контейнеры заменены ключами в 2023 (C, Wikipedia) | [EULA от 05.03.2026](https://tankionline.com/ru/eula/), [англ. справка](https://tankionline.com/en/help/buycrystals), [Wikipedia](https://en.wikipedia.org/wiki/Tanki_Online) |
| 27 | Drakensang, Farmerama, Seafight (Bigpoint) | Не назван | D | нет данных | Bigpoint GmbH, Германия | нет данных | [реквизиты](https://legal.bigpoint.com/AM/imprint/en), [условия](https://legal.bigpoint.com/AM/terms-and-conditions/en) |
| 28 | Война племён (InnoGames) | Не назван | D | нет данных | InnoGames GmbH, Германия | нет данных | [правовая страница](https://legal.innogames.com/), [сайт](https://www.voynaplemyon.com/ru-ru/) |
| 29 | Plarium | Не назван | D | нет данных | Plarium Global Ltd, Израиль | нет данных | [документы](https://company.plarium.com/en/legal/en/) |
| 30 | 101XP | **CloudPayments**: `ruPaymentMethod":"cloudpayments"`, `ecommpay:false` | A | нет данных | Не найден | нет данных | [HTML](https://101xp.com/) |
| 31 | Nival | нет данных | D | нет данных | Не проверено | нет данных | [nival.com](https://nival.com/) |
| 32 | Stay Out (браузерный «Сталкер») | Не назван. WebMoney в тексте — запрет торговли, не касса | D | нет данных | ООО «МОБИТЕХ» | нет данных | [соглашение](https://stalker.so/pages/license-agreement) |
| 33 | Грани Реальности (браузерная) | **Xsolla** (ссылка paystation `projectid=60`); метка верификации Interkassa | A | нет данных | ООО «СтаркГеймз», УНП 192585427, Минск | нет данных | [главная](https://www.ereality.ru/) |
| 34 | Overmobile: Битва титанов, Танки (мобильный веб) | Страница оплаты только после входа | D | нет данных | ООО «Овермобайл», ИНН 5408290672, ОГРН 1115476129603, Новосибирск, счёт в Альфа-Банке | нет данных | [реквизиты](https://overmobile.ru/), [tiwar.ru](https://tiwar.ru/), [wartank.ru](https://wartank.ru/) |
| 35 | Малые старые браузерные: Ботва, Бойцовский клуб, Арена, ГВД, Разрушители, Шарарам, Clones World | Магазины за входом | D | нет данных | Clones World: Fleasoft LLC; остальные не указаны на главных | нет данных | [Ботва](https://botva.ru/), [combats.com](https://www.combats.com/), [apeha.ru](https://apeha.ru/), [heroeswm.ru](https://www.heroeswm.ru/), [mrush.mobi](https://mrush.mobi/), [shararam.ru](https://www.shararam.ru/), [Clones](https://www.clonesworld.com/about/contacts) |
| 36 | Приватные L2/PW: pwclassic, ElmoreLab, Asterios, Comeback, Asgard, Scryde | pwclassic — логотип WebMoney Merchant (B); остальные за входом | D/B | нет данных | pwclassic: GLOGAMING LLC, Делавэр, США; ElmoreLab: LLC 'Taganay Group' (страна не названа) | нет данных | [pwclassic](https://pwclassic.ru/), [Elmore](https://elmorelab.com/user_agreement.html), [Asterios](https://asterios.tm/), [Comeback](https://comeback.pw/), [Asgard](https://asgard.pw/), [Scryde](https://scryde.game/) |

Из прошлого обзора: Cristalix (ИП, Pally, UnitPay, Enot, Morune, Cryptomus, CloudPayments) и FunTime (ИП, Unitpay) — [sites_survey.md](../Оплата%20на%20сайтах%20игровых%20ценностей/sites_survey.md). В их офертах и открытом HTML слов «кейс» и «сундук» нет ([Cristalix](https://cristalix.gg/policy/oferta.pdf), [FunTime](https://funtime.su/Dogovor-oferta.pdf)).

- Xsolla назван дистрибьютором магазина Gaijin прямо в подвале — [store.gaijin.net](https://store.gaijin.net/). Российская витрина Pixel Storm в коде указывает `secure.xsolla.com` — [store.pixstorm.ru](https://store.pixstorm.ru/storefront.php?category=WarThunder).
- Отзывы о Xsolla из России: окно оплаты может открыться, а платёж не пройти; источники рекламные — [DTF](https://dtf.ru/howto/4895940-sposoby-oplaty-xsolla-iz-rossii), [vc.ru](https://vc.ru/services/2964015-xsolla-kak-oplatit-v-rossii).
- Inwizo в каталоге описан как платёжный провайдер из Лондона, среди отраслей указаны азартные игры — [PayAtlas](https://payatlas.com/company/inwizo-432). Antilopay: только ИП/ЮЛ, раскрытая цепочка до Т-Банка — [providers.md](../Оплата%20на%20сайтах%20игровых%20ценностей/providers.md).

### Inferences
- Pixel Storm рядом с Gaijin Network показывает схему «отдельное российское ООО и отдельная витрина для РФ». У Lesta, 4game и Tanki Online похожее деление по странам. Это чтение реквизитов, не слова компаний.
- Чем крупнее издатель, тем меньше он называет кассу. Значит, «D» здесь — это молчание, а не отсутствие договора.

### Gaps
- Arizona, Black Russia, Radmir, Tarkov, Lesta, VK Play: касса видна только после входа или за проверкой от ботов.
- Подтверждение рабочих методов на сегодня: нигде не проводилась оплата, и это запрещено заданием.

## Что используют малые и инди-проекты, какая у них форма

### Takeaway
Найденные малые проекты работают как ИП или маленькое ООО. **Ни одной игры, которая продаёт от самозанятого, не найдено.** Прямо рядом с нами стоят Samp-Rp (ИП + UnitPay + Robokassa) и CCDPlanet (ИП + счёт в Т-Банке + СБП). Одиночный браузерный проект с монетами и сундуками, раскрывающий кассу публично, не найден.

### Cited Findings
- ИП: Samp-Rp, ИП Галай В.О. — [условия](https://samp-rp.ru/donate/conditions); CCDPlanet, ИП Руденко Н.А. — [магазин](https://mta.ccdplanet.com/shop); Province, ИП Власенко Д.А. — [соглашение](https://gtaprovince.ru/agreement).
- Малое ООО: Овермобайл — [реквизиты](https://overmobile.ru/); СтаркГеймз, Минск — [Грани Реальности](https://www.ereality.ru/); ООО «VIBE GAMES» — [оферта](https://cdn-ec.matreshka.gg/docs/legal/ru/terms_offer/en.pdf).
- Robokassa провела вебинар с GamePush о приёме платежей в играх — [блог Robokassa](https://robokassa.com/blog/news/vebinar-robokassa-x-gamepush-snizhaem-komissii-do-80-effektivnyy-priem-platezhey-v-igrakh/), есть отдельная [инструкция GamePush](https://docs.gamepush.com/docs/purchases/providers/robokassa/). На сайте Robokassa сказано, что она работает с самозанятыми — [там же](https://robokassa.com/blog/news/vebinar-robokassa-x-gamepush-snizhaem-komissii-do-80-effektivnyy-priem-platezhey-v-igrakh/).
- Самозанятые в договорах — только как получатели у агентов GoDonate и EasyDonate — [providers.md](../Оплата%20на%20сайтах%20игровых%20ценностей/providers.md).
- Налог: сайты-консультанты считают плату за валюту и привилегии доходом НПД 4% с физлиц, официального разъяснения ФНС не найдено — [Точка](https://allo.tochka.com/question/q/oplata-naloga-pri-prodaze-igrovyx-privelegii).

### Inferences
- Отсутствие самозанятых может быть эффектом метода: продавец с малым оборотом мог не публиковать реквизиты. Но и как пример для копирования такого проекта нет.
- Интерес Robokassa к играм виден, но вебинар не говорит ничего о случайных коробках.

### Gaps
- Обороты и история подключения малых проектов неизвестны. Рассказов разработчика-одиночки об отказе или одобрении провайдера не найдено.

## Работают ли игры с лутбоксами через чистых российских провайдеров

### Takeaway
**Один прямой пример подтверждён: Majestic RP** (российское ООО, Unitpay, официальный каталог кейсов). Второй, крупнее и сильнее по документу: Lesta пишет слово «Лутбокс» в политике возвратов, но кассу не называет. Примера «кейсы + Robokassa или ЮKassa» не найдено. Это слабая опора: один проект с устаревшим PDF, без подтверждения, что провайдер знает о кейсах.

### Cited Findings
- Majestic: «чтобы оплатить покупку, вы будете перенаправлены на сервер платежной системы Unitpay» — [payments.pdf](https://majestic-rp.ru/payments.pdf). Продавец — ООО «Маджестик Девелопмент» — [оферта](https://majestic-rp.ru/user-agreement.pdf).
- Там же вики: «Открывайте кейсы и получайте уникальные награды», каталог с содержимым, ценами и наградами — [вики Majestic](https://wiki.majestic-rp.ru/ru/). Покупка кейсов за донат-валюту в тексте вики прямо не прочитана; кейсы за коины показаны в [видео игрока](https://rutube.ru/video/ad1935d166febbf9195a4b946eec609e/).
- В оферте Majestic слов «кейс», «рулетка», «случайн» нет — [оферта](https://majestic-rp.ru/user-agreement.pdf). То же в оферте Матрёшки — [оферта](https://cdn-ec.matreshka.gg/docs/legal/ru/terms_offer/en.pdf).
- Lesta: п. 1.5 определяет лутбокс как набор предметов, права получают «путем игровых достижений или путем обмена/приобретения»; п. 2.1 отсылает к интерфейсу магазина — [политика возвратов](https://legal.lesta.ru/refund-policy/).
- Слова «лутбокс» и «кейс» нет ни в одном документе провайдеров из прошлого обзора, запреты общие — [providers.md](../Оплата%20на%20сайтах%20игровых%20ценностей/providers.md).
- Samp-Rp с UnitPay и Robokassa продаёт список без случайных позиций — [условия](https://samp-rp.ru/donate/conditions).
- Rockstar в 2022 запретил RP-серверам GTA V платные лутбоксы и продажу виртуальной валюты — [Gamepressure](https://www.gamepressure.com/newsroom/rockstar-sets-rules-for-rp-servers-in-gta-5-ban-on-nfts-and-lootb/z24cf5). Это правило правообладателя, не российский закон; при этом Majestic кейсы держит.
- Российского решения суда о кейсах не найдено; предложения Милонова апреля 2026 не закон — [SecurityLab](https://www.securitylab.ru/news/571741.php), [Sports.ru](https://cyber.sports.ru/cs/blogs/3398423.html).
- Ответ на юрфоруме считает сайт с рулеткой на валюте, пополняемой деньгами, азартной деятельностью; это мнение, не позиция регулятора — [vseadvokaty.ru](https://vseadvokaty.ru/questions/trudovoe-i-sotsialnoe-pravo/sotsialnye-prava-i-lgoty/1893).

### Inferences
- Рабочая формула крупных: российское ООО, кейс как «набор предметов» или объект интеллектуальной собственности, нет вывода в деньги. Lesta записывает это прямо, Majestic просто не упоминает кейсы в оферте.
- Формула не проверена на нашем случае: у нас ещё ТОН-выплата победителю из отдельной концепции. Игры из таблицы, судя по документам, выплат не делают; Cristalix даже запрещает обмен на деньги. Вывод в деньги лежит вне всех найденных примеров.
- Unitpay заметно чаще других рядом с RP-проектами, но разрешением это считать рано: в его открытой оферте игры и кейсы не упомянуты, а «не заметили» и «разрешили» — разные риски.

### Gaps
- Знает ли Unitpay о кейсах Majestic: не выяснить без ответа провайдера.
- Чеки по кейсам и формулировка позиции в чеке: не видны без покупки.
- ЮKassa и Robokassa у игр с кейсами: не найдено, что не доказывает отсутствия. Письменный вопрос провайдеру закроет это быстрее, чем обзор сайтов.

## Как принимают деньги RP-серверы и приватные серверы

### Takeaway
RP-серверы с открытыми страницами ставят 2–4 кассы сразу, чаще всего UnitPay плюс запасная, и добавляют крипту. Крупные мобильные RP закрыты проверками от ботов. Приватные серверы почти ничего не показывают и оформлены на зарубежные LLC.

### Cited Findings
- Advance RP: Pally, BetaTransfer, UnitPay, CloudPayments — [донат](https://adv-rp.com/donate/).
- Samp-Rp: UnitPay, Robokassa, крипта, Binance Pay, Bybit Pay, отдельные кнопки EUR и UAH — [донат](https://samp-rp.ru/donate). В условиях названа только unitpay.ru — [условия](https://samp-rp.ru/donate/conditions).
- Матрёшка: inwizo, antilopay, unitpay в коде; SberPay и T-Pay — [код](https://store.matrp.online/assets/index-wXuHE18j.js).
- Majestic: Unitpay — [PDF](https://majestic-rp.ru/payments.pdf). GTA5RP: карта и СБП с QR — [донат](https://gta5rp.com/donate).
- На Хабре пользователь называл Unitpay типичным выбором «пиратских и не очень» игровых серверов; мнение старое и личное — [Habr Q&A](https://qna.habr.com/q/331928).
- pwclassic: логотип WebMoney Merchant, GLOGAMING LLC, Делавэр — [сайт](https://pwclassic.ru/). ElmoreLab: LLC 'Taganay Group' — [соглашение](https://elmorelab.com/user_agreement.html).

### Inferences
- Несколько касс повторяют картину Cristalix: страховка на случай отключения. Текст условий отстаёт от кнопок (Samp-Rp), значит, оферта не полный список.
- Для приватных серверов выборка почти пуста, вывод о зарубежных LLC держится на двух сайтах.

### Gaps
- Arizona, Black Russia, Radmir и Rodina: не открылись без прохождения проверки, поисковая выдача ничего надёжного не дала.
- Asterios, Scryde, Comeback: касса за входом. BetaTransfer как провайдер отдельно не исследовался.
