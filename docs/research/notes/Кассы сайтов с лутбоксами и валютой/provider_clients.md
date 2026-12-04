# Кассы со стороны провайдеров: кого из игр, лутбоксов и игровой валюты они обслуживают

Все страницы просмотрены 03.11.2026, если рядом не указана другая дата. Только публичные страницы: ничего не регистрировалось, не покупалось, скрипты не скачивались и не запускались. Дополняет `research_notes/Оплата на сайтах игровых ценностей/providers.md`, тарифы и P2P оттуда здесь не повторяются.

Обозначения надёжности:
- **[док]** — текст прочитан в самом документе или на странице провайдера.
- **[сниппет]** — видно только в выдаче поиска, сама страница не открылась или не проверялась.
- **[вторично]** — чужой обзор, часто партнёрский.
- **не проверено** — подтверждения нет.

Не открылись 03.11.2026: getscripts.ru, teroni.ru, casinoscripts.net, payselection.com, www.tbank.ru, secrets.tbank.ru (нет соединения); skinify.io (403); coinbase.com/legal (403); тема на zismo.biz (404). Страницы skinsback.com и nowpayments.io/terms текста условий не дали.

## Сводная таблица: провайдер → игры → правила → Россия

| Провайдер | Кого называет из игр | Правило про кейсы, азарт, валюту | РФ-покупатель, СБП/карты 2026 |
|---|---|---|---|
| Robokassa | клиентов не проверяли | **запрет: «Азартные игры», «Розыгрыши и лотереи»**; случайный товар не назван [док] | да (из заметок проекта) |
| Prodamus | кейсы — эксперты и онлайн-школы, игр нет | запрет «услуг по организации и проведению азартных игр» [док] | да (из заметок проекта) |
| ЮKassa | не проверено | официальный список не найден | да (из заметок проекта) |
| CloudPayments | никого, только отрасль «цифровые товары» | отсылает к перечню Т-Банка: азарт, лотереи, «продажа виртуальной валюты» [док] | да, СБП в меню сайта |
| Т-Касса | не проверено | общий запрет, свой текст не прочитан; вероятно тот же перечень (вывод) | да |
| PayKeeper | игр в логотипах не видно | на странице требований слов про азарт нет | да, QR СБП |
| Payselection | нет; e-commerce, SaaS, маркетплейсы [вторично] | не проверено | да [вторично] |
| Antilopay | нет | слов «азарт», «лотере», «казино», «игров» в правилах нет [док] | да, только ИП/ЮЛ |
| ENOT / Morune | нет | «Программное обеспечение для игр», «Телефонные розыгрыши» — запрет [док] | да, ENOT только ИП/ЮЛ |
| Unitpay | нет | ключевых слов в оферте нет [док, PDF] | не проверено |
| FreeKassa | нет, зато **по умолчанию в скриптах кейсов** | не прочитаны | СБП в методах API |
| Paypalych, PayOK | нет, но есть в истории GameCMS | не проверено | не проверено |
| GoDonate | Minecraft, CS, донаты | валюта разрешена, лотереи запрещены, казино в стоп-листе [док] | да |
| EasyDonate | Minecraft, «21 000 серверов» | не проверено | да |
| Tebex | Minecraft, Space Engineers | **прямой запрет лутбоксов** [док, страница одной игры] | не проверено |
| Xsolla | Mytona, Resident Evil, MechWarrior и другие | в General Terms слов loot, gambl нет; Publisher Terms не прочитаны | не подтверждено |
| Paymentwall | Wargaming, Black Desert (Kakao) | в списке ограничений слов gambl, casino, lotter нет; условия ссылаются на него | не проверено |
| SkinPay | 1 067 сайтов, без имён | на главной слов нет | оплата скинами, не деньгами |
| Skinsback | на сайте текста нет | не проверено | скины |
| Skinify | CSGOCases [сниппет] | не проверено | скины/крипта |
| Waxpeer | маркетплейс, не касса | в Terms (2022) слов gambl, casino нет | скины/крипта |
| NOWPayments | **Tradeit.gg**; BCRAFT, BAZEDBET | **продаёт себя казино** [док, раздел сайта] | только крипта; Россия не проверена |
| Triple-A | SEAGM, OffGamers | азарт: «Restricted» мерчанту, «Prohibited» посреднику [док] | крипта; Россия не проверена |
| Coinbase Commerce | — | условия 403 | закрыт 31.03.2026 [вторично] |
| Skrill / Neteller | казино-сайты | не проверено | новые регистрации из РФ закрыты [вторично] |
| Paysafecard | — | не проверено | не проверено |

## Какие игры и лутбокс-проекты провайдеры называют публично

### Takeaway
Лицензированные кассы и эквайеры игровых клиентов почти не называют, а сайты с кейсами не называет никто из российских. Открыто с игрой работают Xsolla и Paymentwall (издатели), донат-движки (серверы) и NOWPayments, который единственный прямо продаёт себя казино и торговцам скинами.

### Cited Findings
**Игры и издатели**
- Xsolla на главной: «Mytona scales web shops with Xsolla», «How Resident Evil powered global payments», MechWarrior Games, Hoosegow: Prison Boss, Kakele; в отзывах JTG Games, GIIKU GAMES, ZeptoLab, Wishlist Games, Maqna Interactive — [xsolla.com](https://xsolla.com/)
- Xsolla как merchant of record продаёт «in-game items, subscriptions, and virtual currency» — [General Terms](https://xsolla.com/general-terms)
- Paymentwall: магазин Wargaming (World of Tanks, Warplanes, Warships), новость 2016 года — [блог](https://blog.paymentwall.com/news/wargaming-and-paymentwall-team-up-to-bring-more-payment-methods-for-in-game-purchases). Black Desert Online от Kakao Games — [блог](https://blog.paymentwall.com/news/kakao-games-join-forces-with-paymentwall-to-simplify-in-game-purchases-for-black-desert-online). Подтверждения за 2026 год нет.
- Triple-A: SEAGM (пополнения и цифровые товары) [сниппет](https://triple-a.io/newsroom/leading-gaming-e-commerce-platform-seagm-enables-digital-currency-payments-through-triplea); OffGamers (игровые кредиты), пресс-релиз мая 2022 — [Triple-A](https://triple-a.io/newsroom/offgamers-offers-digital-currency-payment-for-customers-with-triplea)

**Скины и казино**
- NOWPayments, кейс **Tradeit.gg** (трейдинг и обналичивание внутриигровых предметов): «Banks often block gaming-related transactions», статья от 16.03.2026, обновлена 14.09.2026 — [кейс](https://nowpayments.io/blog/case-study-tradeit)
- NOWPayments: в меню разделы «For Casinos» и «For Gaming» — [gaming](https://nowpayments.io/all-solutions/gaming). Кейсы казино BCRAFT и BAZEDBET — [BCRAFT](https://nowpayments.io/blog/case-study-bcraft), [BAZEDBET](https://nowpayments.io/blog/case-study-bazedbet) [сниппет]; ставка 0,5 % на депозиты — [casinos](https://nowpayments.io/casinos) [сниппет]
- SkinPay: «Accept skins from CS2 and Dota 2 as payment», 0 % комиссии, 1 067 подключённых сайтов, 11 430 692 пользователя, имён нет — [skinpay.com](https://skinpay.com/en/)
- Skinsback называет себя «B2B Skin Hub Infrastructure», остальное на JS — [skinsback.com](https://skinsback.com/). Есть неофициальные SDK с `shop_id` и подписью — [npm](https://npmjs.com/package/skinsback-api)
- CSGOCases принимает скины через Skinsback, Skinify, Waxpeer — [CSDB](https://csdb.gg/csgocases/review) [сниппет, партнёрский сайт]
- Waxpeer: неофициальный клиент API показывает мерчант-вызовы и историю депозитов мерчанта — [npm](https://npmjs.com/package/waxpeer). Официальных условий для мерчантов не найдено.
- Tradeit.gg, CS.Money, Skin.Land и другие торговые площадки перечислены с методами оплаты; процессор назван только у CSFloat (Stripe), SkinBaron (Adyen), BUFF Market (Airwallex), White Market (WhiteBIT) — [CSDB, обновлено 02.08.2026](https://csdb.gg/reviews/csgocasescom)

**Донат-движки и CMS с серверами**
- GameCMS называет клиентов: «Здесь задроты!» (zdeszadroti.ru), «CS-RULIT» (cs-rulit.ru), «СССР» (cs16cccp.ru) — [gamecms.ru](https://gamecms.ru/)
- EasyDonate: «лидер в сфере монетизации Minecraft проектов» — [easydonate.ru](https://easydonate.ru/). Чужой сайт на её основе с анимацией рулетки — [GitHub](https://github.com/topics/case-opening)

**Российские кассы**
- CloudPayments: клиентов и логотипов на главной нет — [cloudpayments.ru](https://cloudpayments.ru/)
- Prodamus: все кейсы на главной про психолога, декрет, рассрочку, эксперты, игр нет — [prodamus.ru](https://prodamus.ru/)
- PayKeeper: «более 45 000 организаций»; в подписях картинок автозапчасти, клининг, школы, игровых имён нет, но часть логотипов без подписи — [клиенты](https://paykeeper.ru/clients/)

### Inferences
- Кассы с лицензией не показывают игровых клиентов, потому что для них это риск, а не реклама.
- Tradeit.gg подтверждает логику рынка: банки режут игровые платежи, и площадка уходит в крипту.

### Gaps
- Кто из крупных сайтов с кейсами (GGDrop, ForceDrop, MyCSGO) пользуется какой кассой: ни один провайдер этого не подтверждает. GGDrop заявляет СБП, карты, крипту только в партнёрском обзоре — [vc.ru](https://vc.ru/offline/2884408-promokody-ggdrop-dlya-popolneniya-i-barabana).
- Клиентские страницы Robokassa, ЮKassa, Т-Кассы, FreeKassa, Unitpay, Antilopay не просмотрены или не найдены.

## Скрипты сайтов кейсов и движки: какие кассы вшиты

### Takeaway
В российских скриптах кейсов почти везде стоит FreeKassa, рядом Unitpay, InterKassa и пополнение скинами. Западные движки держатся Stripe, PayPal, Paymentwall, а российские методы подключают отдельными модулями. Большая часть данных о скриптах из сниппетов, а это заявления продавцов.

### Cited Findings
**Скрипты кейсов (все [сниппет], страницы не открылись или не подтверждены)**
- OpCash v1.2: «Используется платежная система: Free-Kassa» — [teroni.ru](https://teroni.ru/skripty-ruletki/222-skript-sajta-po-otkrytiju-kejsov-opcash-v12.html)
- GetScripts.ru: от 12 000 ₽, автооплата через FreeKassa и InterKassa — [getscripts.ru](https://getscripts.ru/services/csgocases)
- StoreGamer: «настройка платежной системы(фрикасса)» [сниппет]; на самой странице подтверждены только «несколько платежных систем», а также «подкрутка и антиминус» — [storegamer.ru](http://www.storegamer.ru/)
- ZiSMO, продавец: «UnitPay, FreeKassa, Robokassa, Пополнение скинами» — [форум](https://zismo.biz/topic/743563-prodam-sajt-otkrytiia-kejsov/). Упоминание Robokassa — слова продавца, и они расходятся с договором Robokassa.
- Ranbox: «Оплата(пополнение баланса) фрикасса» — [v-h.guru](https://v-h.guru/tags/skript-kejsov/)
- Западный продавец: пакет CS2 с кейсами, коинфлипом, джекпотом, $129,99–399,99; кассы не названы — [casinoscripts.net](https://casinoscripts.net/product/MM2STASH-CS2-Casino-Script-Source-Code/)
- GitHub: 14 репозиториев темы case-opening, ни в одном описании касса не названа. caseforge выводит предметы через market.csgo.com, несколько репозиториев рекламируют продажу исходников — [GitHub](https://github.com/topics/case-opening)

**Движки донатов и CMS (открыты сами страницы, если не указано иное)**
- GameCMS, форма: карты, СБП, SberPay, T-Pay, Я.Pay, ЮMoney. В истории обновлений: PayAnyWay, FreeKassa, PayPalych, QIWI, Lava, PrimePayments, ЮKassa, Payok, Enot, Paysera, RoboKassa, WebMoney, UnitPay, ЮMoney — [gamecms.ru](https://gamecms.ru/)
- MineStoreCMS: Stripe, PayPal, Skrill (Paysafecard), Terminal3 (Paymentwall), Coinbase, CoinPayments, Interkassa, **Unitpay, Enot.io, Free-Kassa, Qiwi**, Mollie, MercadoPago, PayU, dLocal Go и другие — [индекс документации](https://docs.minestorecms.com/llms.txt)
- LeaderOS: Tebex Checkout, Stripe, PayPal, Mercado Pago, Paymentwall, Cryptomus, Coinbase, Mollie, PayU, ручная оплата; российских нет — [индекс документации](https://docs.leaderos.net/llms.txt)
- Azuriom Shop: PayPal, Mollie, Xsolla, Paysafecard, Stripe, PaymentWall; плагинами Dedipass, Cryptomus, WayForPay, Toncoin, FreeKassa, NOWPayments — [market.azuriom.com](https://market.azuriom.com/resources/1) [сниппет]
- NamelessMC Store, платные модули: FreeKassa, Morune, Aaio, Enot, Lava, AnyPay — [BuiltByBit](https://builtbybit.com/tags/payment-gateway/page-2) [сниппет]

### Inferences
- FreeKassa, Unitpay и Enot — это рынок «сервера и кейсы» по частоте в скриптах, а не доказательство их согласия: продавец скрипта вписывает то, что у него работало или легко подключается.
- Наличие в списке не значит, что касса живая: MineStore и LeaderOS всё ещё держат Coinbase, закрытый в марте 2026, а LeaderOS и Azuriom — Cryptomus под санкциями UK.
- Сочетание «подкрутка и антиминус» в продаже — признак того, что эти скрипты не годятся как образец для честной игры.

### Gaps
- Списки касс внутри платных скриптов прочитать нельзя: их не покупали и не скачивали.
- Даты страниц скриптов не видны, часть может быть из времён CS:GO.

## Кто в правилах разрешает или запрещает лутбоксы, кейсы и игровую валюту

### Takeaway
Единственный прямой запрет именно лутбоксов нашёлся у Tebex. Единственное прямое разрешение игровой валюты — у GoDonate, из прошлых заметок. Российские договоры запрещают азартные игры и лотереи, а у Robokassa есть ещё пункт **«Розыгрыши и лотереи»**, и случайный кейс может попасть под него.

### Cited Findings
**Robokassa, договор от 12.10.2026 [док]**
- Список: «9.1.1. ТОВАРЫ, ЗАПРЕЩЕННЫЕ ЗАКОНОДАТЕЛЬСТВОМ», там «Азартные игры», «Розыгрыши и лотереи»; сноска: перечень «не является исчерпывающим» — [договор](https://robokassa.com/media/dogovori/dogovor_robokassa12102026.pdf)
- Там же в 9.1.3 «Криптовалюты и криптобиржи», в определении «услуг по организации и проведению азартных игр».
- Основание признать товар запрещённым — поступившая в компанию информация, включая СМИ; получатель возмещает расходы (приложение о запрещённых товарах, п. 2, 7) — там же. Слов «лутбокс», «кейс», «игровая валюта» нет.

**Prodamus, оферта ред. 13.2 от 13.10.2026 [док]**
- Запрещены «услуг по организации и проведению азартных игр»; для самозанятых дополнительно товары из ч. 2 ст. 4 422-ФЗ — [Оферта, приложение 2](https://prodamus.ru/documents)

**CloudPayments и перечень Т-Банка [док]**
- Договор: «С перечнем Товаров/Услуг, запрещенных к продаже можно ознакомиться» по ссылке — [Offer.pdf](https://static.cloudpayments.ru/docs/Offer.pdf)
- Перечень, п. 33: «Игровое оборудование, используемое для проведения азартных игр, лотерейное оборудование, оказание услуг по приему ставок для участия в азартных играх в сети Интернет, прием платежей за лотерейные билеты», «а также продажа виртуальной валюты и др.»; метка ПЕР_ЗАП_ТОВАРОВ_240527 — [перечень](https://acdn.t-static.ru/static/documents/bc8d874b-99d0-436c-b556-9d6b313110b8.pdf)
- Договор требует не вести деятельность, недопустимую по правилам платёжных систем, включая «Мир» — [Offer.pdf](https://static.cloudpayments.ru/docs/Offer.pdf)

**Т-Касса**
- Справка: нельзя продавать запрещённые товары, примеры без азарта; при подключении через посредников требования те же — [Т-Бизнес](https://www.tbank.ru/business/help/business-payments/internet-acquiring/how-work/working-conditions/), [secrets.tbank.ru](https://secrets.tbank.ru/voprosy-otvety/otkaz-ehkvajring/) [сниппет].

**ЮKassa**
- Списка не нашли. Страницы справки слов «азарт», «лотере» не содержат — [документы](https://yookassa.ru/docs/support/merchant/payments/implement/docs). В модуле для Битрикса есть теги чека «Платеж казино», «Ставка в азартной игре» — [маркетплейс](https://marketplace.1c-bitrix.ru/solutions/slytek.yookassa/) [сниппет]. Это теги 54-ФЗ, а не разрешение.

**Банки для сравнения**
- Русский Стандарт: запрещены «Азартные игры (включая оплату фишек казино, сервисы азартных игр, сайты интернет-казино, Бинго)» и лотереи — [перечень](https://business.rsb.ru/upload/iblock/917/zapreshchennye-vidy-deyatelnosti-_internet_ekvayring_.pdf) [сниппет]

**Донат-сервисы**
- ENOT, полный список подтверждён: «Программное обеспечение для игр», «Телефонные розыгрыши», «Продажа ПО без наличия договоров» — [требования](https://enot.io/site-requirements)
- GoDonate: на главной «Не работаем с казино», и там же «Аукцион ставок», где «Азарт — двигатель донатов» — [godonate.ru](https://godonate.ru/). Разрешение валюты и запрет лотерей — в прошлых заметках.
- **Tebex**: запрещено «Any form of gambling (e.g., loot boxes, skin gambling, random cash prizes)»; на вопрос «Can I sell loot boxes or randomized rewards?» ответ «No», все товары должны быть «clearly labeled and deterministic»; магазин снимают, при повторах бан — [Tebex Docs](https://docs.tebex.io/creators/tebex-control-panel/game-servers/space-engineers/mod-guidelines-and-faqs). Это правила для Space Engineers, обновлены около года назад; для Minecraft, где ящики с ключами обычны, такого текста не нашли.

**Международные**
- Triple-A: «Gambling products and services» — Restricted для мерчанта, Prohibited для посредников — [политика](https://www.triple-a.io/restricted-prohibited-businesses). В условиях мерчант не проводит сделки, запрещённые законом или её политиками, «including activities relating to sanctioned countries, weapons, gambling, or adult content» — [Terms](https://www.triple-a.io/terms)
- Paymentwall: условия запрещают «Prohibited Businesses» — [Terms](https://www.paymentwall.com/en/terms); в самом списке поиск по gambl, lotter, casino совпадений не дал, игры только в пункте о контрафакте — [список](https://www.paymentwall.com/en/faq/restricted-business-models). Страница могла подгрузиться не полностью.
- Xsolla: слов loot, gambl в General Terms нет — [General Terms](https://xsolla.com/general-terms). Publisher Account Terms от 30.06.2026 есть в [перечне](https://xsolla.com/legal-agreements), но не прочитаны.
- Waxpeer: Terms от 11.11.2022, слов gambl, casino, Russia нет — [Terms](https://waxpeer.com/terms)

### Inferences
- Для Robokassa кейс с платным случайным предметом по буквальному тексту ближе всего к «Розыгрыши и лотереи». Договор не определяет эти слова. Мнение юриста и письменный ответ Robokassa нужны до включения кассы в проекте с кейсами.
- Покупка монет и детерминированных товаров под эти запреты не попадает по тексту. Риск начинается с механики случайности.
- «Продажа виртуальной валюты» в п. 33 перечня стоит в пункте про азарт и лотереи, рядом с п. 52 про цифровые валюты. Вероятнее всего это крипта и игровые ставки, но текст не уточняет, и внутриигровые монеты можно под него подвести. Спросить письменно.
- Перечень лежит на домене Т-Банка, и CloudPayments принадлежит к его группе (на сайте «сервисов банка», T-Soft), поэтому он, вероятно, действует и для Т-Кассы. Прямого подтверждения нет.

### Gaps
- Официальный запретный список ЮKassa и текст оферты Т-Кассы не получены.
- FreeKassa, Paypalych, PayOK, Skinsback, Skinify, SkinPay, Paysafecard: правила не прочитаны. У NOWPayments (`/terms` — 404), Coinbase Business и Tebex для Minecraft тоже.
- Antilopay и Unitpay: запрета нет, но нет и разрешения.

## Кто принимает российских покупателей в 2026 и кто только международный

### Takeaway
Рублёвый покупатель с СБП и картами есть только у российских касс и донат-агентов. Международные каналы для него закрыты или не подтверждены, из них остаются крипта и скины.

### Cited Findings
- СБП заявлены: PayKeeper — [сайт](https://paykeeper.ru/), CloudPayments — [сайт](https://cloudpayments.ru/), GameCMS в форме оплаты — [сайт](https://gamecms.ru/), Payselection — [Yandex Cloud](https://yandex.cloud/ru/cases/payselection) [вторично], GoDonate, Antilopay, ENOT, FreeKassa — см. `providers.md`. Robokassa, Prodamus, ЮKassa — `docs/payments-research.md` проекта.
- Skrill: с Россией новых регистраций нет, для существующих счетов ограничены депозиты, входящие деньги, вывод на российские карты — [eWallet Optimizer, 29.10.2026](https://www.ewallet-optimizer.com/ewallets/skrill/skrill-serviced-and-restricted-countries/) [вторично]
- Coinbase Commerce закрыт 31.03.2026, Coinbase Business только в США и Сингапуре — [MoonPay](https://www.moonpay.com/newsroom/coinbase-commerce-shutdown-guide-for-merchants) [вторично, конкурент]
- Xsolla: прямая оплата рублёвой картой не подтверждена, см. `providers.md`. Статуса приостановки СБП тоже не нашли — [vc.ru](https://vc.ru/services/2964015-xsolla-kak-oplatit-v-rossii) [вторично]
- NOWPayments: Сейшелы, США закрыты, Россия упомянута лишь как возможная по санкциям — [обзор](https://learnwithhasan.com/payment-gateways/nowpayments/) [вторично]
- Paymentwall: есть список санкционных стран — [страница](https://www.paymentwall.com/faq/sanctioned-countries-and-entities); положение России автопоиском не выделено, **не проверено**.
- Закон конца июня 2026 позволяет банкам блокировать подозрительные переводы, включая СБП, на срок до 6 часов — [vc.ru](https://vc.ru/ai/2889314-oplata-kriptovalyutoy-cherez-sbp) [сниппет, вторично]

### Inferences
- Для российского игрока рабочие каналы сводятся к трём: кассы РФ с запретами на азарт, серые агрегаторы, скины или крипта. Международный процессор проблему не решает.
- Оплата скинами обходит банк, но не решает правовой вопрос, и холды бывают длинными: у Aaio 7 дней, см. `providers.md`.

### Gaps
- Paysafecard в России: **не проверено**. Найдены только старые источники: Роскомнадзор преследовал Skrill и QIWI в 2016 году — [SBC News](https://sbcnews.co.uk/europe/2016/07/18/roskomnadzor-russia-penalises-payment-providers-qiwi-skrill/).
- HighLoad-агрегаторы: публичных данных не найдено, искать отдельно.
- Tebex и Россия: **не проверено**.
