# Account integrations in BlankClean 1.5

In **Add robot**, choose the app the robot is already paired with. Nearby discovery and direct miIO pairing remain available without a cloud account. The local-only privacy switch blocks cloud sign-in.

| App | How to connect | Beta features |
| --- | --- | --- |
| TROUVER | Select the account region and sign in | Catalog match required. Profiles marked “View-only map” support whole-home cleaning. Enable maps in Connection to view the floor plan. |
| ECOVACS HOME | Choose the country of registration and sign in. Enter the email code if requested | Compatible MQTT DEEBOT vacuums with status and command support in deebot-client. No XMPP or mowers. |
| Eufy Clean | Sign in with email and password | MQTT vacuum models using the newer 152/153 command and state protocol. Tuya-only Eufy models are excluded. |
| Smart Life / Tuya Smart | Enter the user code from Account and Security, scan the QR code in the mobile app and confirm | Uses the Home Assistant sharing channel. The authorization screen can say Home Assistant and the grant can include the entire home. BlankClean lists only vacuum devices (category `sd`) and uses the selected device’s command schema. |

ECOVACS HOME, Eufy Clean and Smart Life support status and basic cleaning controls. The available commands depend on the device. Maps are unavailable on those three adapters. The app can store a session in the OS credential store when the user opts in. A revoked or expired session may require a new sign-in. Account passwords are excluded from saved sessions.

## Counting profiles

The searchable directory contains local profiles in `src/models.json` and cloud profiles from `bridge/{dreame,mova,trouver}_models.json`. A regional device ID and a different connection method can each have their own entry. The count excludes devices learned at sign-in by Roborock, ECOVACS, Eufy and Tuya. See [the MIoT spec catalog](https://miot-spec.org/) and [the Dreame device list](https://dv.tasshack.com/guide/more/supported-devices) for model identifiers. BlankClean applies its own feature checks. Directory entries and simulator tests do not establish hardware compatibility.

See [build checks](build.md), [Eufy attribution](../licenses/eufy.txt) and [cloud dependency notices](../licenses/cloud-adapters.txt). The adapter tests use simulated responses. See [source archives and build instructions](../licenses/cloud-sources.txt) for the packaged helper and its dependencies.

## Русский

В окне «Добавить робота» выберите приложение, в котором уже зарегистрирован пылесос. Для подключения по локальной сети через IP и токен miIO вход в облако не нужен. Режим «Только локальная сеть» отключает вход в облачные сервисы.

- **TROUVER.** Выберите регион аккаунта и войдите. Для моделей с пометкой «Просмотр карты» доступна уборка всей квартиры. Загрузку плана можно включить в настройках подключения.
- **ECOVACS HOME.** Выберите страну регистрации и войдите с помощью почты и пароля. Если сервис запросит подтверждение, введите код из письма. Поддерживаются совместимые DEEBOT с MQTT.
- **Eufy Clean.** Нужны почта и пароль от аккаунта. Поддерживаются модели с новым протоколом MQTT. Роботы Eufy, которые работают только через Tuya, пока недоступны.
- **Smart Life / Tuya.** В мобильном приложении откройте «Я → Настройки → Учётная запись и безопасность». Введите код пользователя в BlankClean и отсканируйте QR-код телефоном. Подтверждение может отображаться от имени **Home Assistant** и открывать доступ ко всем устройствам дома. Перед подтверждением проверьте разрешения. BlankClean показывает только пылесосы.

У ECOVACS, Eufy и Tuya пока нет карт. Доступные команды зависят от модели. Если включить сохранение подключения, BlankClean запишет данные сеанса в системное хранилище без пароля. После отзыва или истечения срока доступа нужно будет войти заново.
