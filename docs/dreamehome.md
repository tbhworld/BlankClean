# BlankClean · Dreamehome & MOVAhome

[Русский](#русский)

## Mop moisture in 1.6.1

If your robot reports a value from 1 to 32, open **Advanced controls → Robot → Mop moisture** and select **Apply**. The three water levels on the main screen are shortcuts for the same setting. This option is available on compatible Gen 5 profiles in Dreamehome, MOVAhome and TROUVER.

## Catalog in 1.5.1

There are 560 [Dreamehome](../bridge/dreame_models.json) and 149 [MOVAhome](../bridge/mova_models.json) profiles, including regional IDs. Entries marked `basic` have no maps, room selection, station settings or remote control. Check your robot’s capabilities after connecting. [TROUVER and other accounts](accounts.md) have separate sign-in options.

## Maps and remote control in 1.5.1

**L50s Pro Ultra docking.** An owner reported that the robot took an unexpected route and may have entered a restricted area on its way back to the dock. The cause remains unconfirmed. Use the robot’s own dock button or Dreamehome for now and supervise the return. BlankClean now asks for confirmation, checks the latest robot and station state, and blocks duplicate requests for 15 seconds. The robot plans its route. These checks do not verify its location or path.

- **Map** keeps the same rotation in 2D, 3D and Zone. Select the angle to enter a value from −360° to 360°. Save one angle per robot and floor and use **Recall** to restore it. Pan with Shift + drag or the middle mouse button.
- **Zone** lets you adjust supported cleaning settings after drawing a rectangle. The start button follows the robot’s current state. If the floor or map layout changes, check the map and draw the zone again.
- **Remote** is experimental on the L50s Pro Ultra and Complete. Keep the idle robot off the dock and in sight. Tap W, A or D for one step, or hold a direction for up to 15 seconds. Each step waits for the previous stop acknowledgement. Releasing stops further requests. A step already sent may finish later. S or Esc exits.
- **Follow and Free** show the 3D map when a live position is available. The timestamp shows when BlankClean received the data. Cloud positions may lag behind the robot.

## Changes in 1.4.3

Choose the service that already lists your robot. **MOVAhome** has a separate sign-in and saved session. Select the account region (Europe, US, Singapore, China or South Korea). The [119 MOVA profiles](../bridge/mova_models.json) cover 57 names and variants, including P10, P50, V50, Z60 and MOBIUS 60. The new integrations have been tested with simulated devices.

- **D9 Max** adds six Dreamehome codes, bringing the total to 43. The original and White use `p2259`, `r2312` and `r2312a`. Gen 2 and Gen 2 SE use `r2422`, `r2422a` and `r2422b`. Water uses the robot's tank setting. The separate Xiaomi Home profile for `p2259` keeps its previous local controls.
- **Map → Zone** lets you drag a rectangle of at least 50 × 50 cm on a compatible live map, including D9 Max via Dreamehome. Check the selection before confirming. The robot must report suction and water levels. During cleaning, an open 3D map requests positions about every three seconds. The cloud may return older data. You can rotate the 2D plan in 30° increments.
- **Resume** continues a paused room job even with no rooms selected. After Pause, Resume or Stop, BlankClean checks for a state change without resending the command.
- **Remote** is experimental for the L50s Pro Ultra and Complete. Keep the idle robot off the dock and in sight. Confirm control, then tap W, A or D for one step. S or Esc exits. Cloud delays can affect motion.

## Earlier models

The [37 original Dreamehome profiles](../bridge/dreame_models.json) match exact device IDs. Version 1.2 shipped with eight profiles for L50s Pro Ultra and Complete. Version 1.3 adds L10 Ultra (`dreame.vacuum.r2257o`), L10s Ultra (original, CE, Gen 2 and Gen 3), L40 Ultra, X40 Ultra and X40 Ultra Complete. [Device IDs and variants](https://dv.tasshack.com/guide/more/supported-devices) may differ by region.

The L10 Ultra and original L10s Ultra have three cleaning modes. BlankClean reads their combined mode and moisture setting before changing either value. It uses a different map format for each family. For robots already linked to Xiaomi Home, the existing local profile remains available.

A user [confirmed basic controls in 1.1.5](https://github.com/tbhworld/BlankClean/issues/2). Tests for the new profiles use simulated cloud responses. Firmware and account regions may behave differently.

## Connect and resume

1. Open **Connect → Dreamehome**, select the account region, sign in and choose your robot. The robot must already be linked to Dreamehome. If the tab is missing, check **Settings → Privacy → Local only**.
2. Keep the save option checked to store a refresh token in macOS Keychain, Windows Credential Manager or Linux Secret Service. BlankClean sends the sign-in request to Dreame. It does not save the password or send the token to the WebView. With saving off, the new session lasts until you quit, disconnect or switch robots.
3. Restart BlankClean and check that the same robot reconnects. A temporary outage does not delete the saved connection. A revoked or expired refresh token or an inaccessible credential store can require signing in again.
4. **Connection** lets you disable automatic sign-in or remove the saved connection. Removing the saved record leaves the current session open. Disconnect to end it immediately. **Local only** ends the active cloud session and blocks reconnection.

## Check the robot

- Compare status and battery with Dreamehome. Pairing never starts cleaning. MQTT indicates a subscription and HTTPS indicates periodic polling.
- **Map → Rooms** shows rooms reported by the active floor. Check names and outlines before selecting one or more rooms. BlankClean reads a fresh frame or the current saved floor, then rechecks the floor ID and room list before sending a room command. A missing or ambiguous map will not trigger whole-home cleaning. Whole-home controls remain available separately. A reference image cannot supply room IDs.
- The **Map from Dreamehome** switch controls map requests. Turning it off disables room selection. Control and status still require the Dreame cloud. Saving local copies and recording routes are separate choices.
- Check **Cleaning** for suction, water level and mode. Settings appear when the device returns the corresponding values. The **Dock** dialog asks for confirmation before dust collection, mop washing, pausing or resuming washing, and starting or stopping drying. Availability depends on robot state.
- **Insights → Health** shows reported counters for brushes, filter, mop pads and detergent, including remaining hours where available. The 3D illustration is approximate.

Check state in the official app before repeating a command that timed out. Departure automation and local diagnostics are outside this integration. To report an issue, share the model code, region, OS, app version and failing step. Keep passwords, tokens, device IDs, signed links, maps and raw responses private.

[Device reference](https://dv.tasshack.com/guide/more/supported-devices) · [Protocol and map formats](https://github.com/Tasshack/dreame-vacuum/tree/fec086caf064f2681e8bcc7be20a0d0ef54f444d) · [MIT notice](../licenses/dreame-vacuum.txt) · [Eclipse Paho notice](../licenses/paho-mqtt.txt)

## Русский

### Влажность салфеток в 1.6.1

Если робот передаёт значение от 1 до 32, откройте **Расширенное управление → Пылесос → Влажность салфеток**, выберите уровень и нажмите **Применить**. Три уровня подачи воды на главном экране меняют тот же параметр. Точная настройка доступна на совместимых профилях Gen 5 в Dreamehome, MOVAhome и TROUVER.

### Каталог в версии 1.5.1

В каталоге 560 профилей [Dreamehome](../bridge/dreame_models.json) и 149 профилей [MOVAhome](../bridge/mova_models.json), включая региональные варианты. У профилей с пометкой `basic` нет карт, выбора комнат, настроек станции и пульта. Проверьте возможности робота после подключения. У [TROUVER и других сервисов](accounts.md#русский) отдельные способы входа.

### Карта и пульт в 1.5.1

**Возврат на базу у L50s Pro Ultra.** Владелец сообщил, что по пути к станции робот отклонился от маршрута и мог заехать в запретную зону. Причина пока неизвестна. Пока используйте кнопку на самом роботе или Dreamehome и следите за движением. Теперь BlankClean запрашивает подтверждение, проверяет состояние робота и станции и блокирует повторную команду на 15 секунд. Маршрут строит сам робот. Эти проверки не подтверждают его местоположение и путь до станции.

- **Карта** сохраняет общий поворот при переключении между 2D, 3D и «Зоной». Нажмите на угол и введите значение от −360° до 360°. Для каждого этажа и робота можно сохранить один угол и восстановить его кнопкой «Вернуть». Чтобы сдвинуть карту, перетаскивайте её с зажатым Shift или средней кнопкой мыши.
- **Зона** позволяет менять доступные настройки уборки после выделения. Кнопка запуска реагирует на изменение состояния робота. Если этаж или план изменился, проверьте карту и выделите зону заново.
- **Пульт** доступен в экспериментальном режиме для L50s Pro Ultra и Complete. Робот должен быть вне базы, в режиме ожидания и в поле зрения. Нажмите W, A или D для одного шага либо удерживайте направление до 15 секунд. Перед каждым следующим шагом приложение ждёт подтверждения остановки. После отпускания новые команды не отправляются, но уже отправленный шаг может завершиться с задержкой. Для выхода нажмите S или Esc.
- **«За роботом» и «Свободная»** показывают 3D-карту, когда доступны координаты робота. Отметка времени показывает, когда BlankClean получил данные. Положение на карте может запаздывать.

### Что нового в 1.4.3

Выберите сервис, к которому уже привязан робот. Для **MOVAhome** предусмотрены отдельный вход и сохранение сеанса. Доступны регионы Европа, США, Сингапур, Китай и Южная Корея. В [119 профилях MOVA](../bridge/mova_models.json) учтено 57 названий и модификаций, включая линейки P10, P50, V50, Z60 и MOBIUS 60. Новые подключения проверены на симуляторе.

- **D9 Max** получил шесть кодов моделей в Dreamehome. В версии 1.4.3 было 43 профиля. У обычной версии и White встречаются `p2259`, `r2312` и `r2312a`, у Gen 2 и Gen 2 SE — `r2422`, `r2422a` и `r2422b`. Подача воды настраивается через бак робота. В Xiaomi Home для `p2259` сохранилось прежнее локальное управление.
- **Карта → Зона** позволяет выделить прямоугольник от 50 × 50 см на поддерживаемой карте, в том числе у D9 Max через Dreamehome. Проверьте границы и подтвердите уборку. Робот должен сообщать мощность и подачу воды. Во время уборки открытая 3D-карта запрашивает координаты примерно раз в три секунды. Свежесть данных зависит от облака. План в 2D поворачивается с шагом 30°.
- **Продолжить** возобновляет уборку комнат, даже если выделение уже снято. После паузы, продолжения и остановки программа проверяет состояние робота без повторной отправки команды.
- **Пульт** экспериментально доступен для L50s Pro Ultra и Complete. Робот должен быть в режиме ожидания вне базы и в поле зрения. Подтвердите управление. Нажмите W, A или D для одного шага, S или Esc для выхода. Возможны задержки из-за связи с облаком.

### Предыдущие модели

В версии 1.3 доступно [37 профилей Dreamehome](../bridge/dreame_models.json). Восемь профилей L50s Pro Ultra и Complete есть с версии 1.2. Добавлены L10 Ultra (`dreame.vacuum.r2257o`), L10s Ultra (первое поколение, CE, Gen 2 и Gen 3), L40 Ultra, X40 Ultra и X40 Ultra Complete. У одной модели бывает несколько региональных кодов. BlankClean проверяет точное совпадение кода.

На L10 Ultra и первом L10s Ultra доступны три режима уборки. Робот хранит режим и влажность в одном параметре. Перед изменением BlankClean считывает оба значения. Для каждой из этих моделей используется свой формат карты. Для устройств, привязанных к Xiaomi Home, сохраняется локальный профиль.

Владелец робота [подтвердил базовые команды в 1.1.5](https://github.com/tbhworld/BlankClean/issues/2). Новые функции проверены на симуляторе. Работа с конкретным регионом и прошивкой требует проверки на роботе.

1. В меню **Подключить → Dreamehome** укажите регион, логин и пароль от Dreamehome. Выберите уже привязанного робота. В режиме **Только локальная сеть** вкладка скрыта.
2. Оставьте галочку сохранения подключения. Запрос на вход отправляется в Dreame. Программа сохраняет токен продления сеанса в системном хранилище. Пароль на диск не записывается. После перезапуска должен подключиться тот же робот. Если Dreame отзовёт токен, срок его действия закончится или хранилище окажется недоступным, может потребоваться повторный вход.
3. В **Подключении** можно отключить автовход или удалить сохранённую запись. Для завершения текущего сеанса нажмите **Отключить и вернуться в демо**. Режим **Только локальная сеть** завершает облачный сеанс и блокирует повторное подключение.
4. Откройте **Карта → Комнаты**. Сравните план с официальным приложением, затем выберите одну или несколько комнат. Перед запуском BlankClean повторно проверит этаж и список комнат. При расхождении команда не уйдёт. Если карта недоступна, можно отдельно запустить уборку всей квартиры. Выключатель **Карта из Dreamehome** останавливает запросы карт и отключает выбор комнат. Командам и показаниям по-прежнему нужен интернет.
5. Проверьте режим уборки, мощность и подачу воды. Настройки появляются по ответам робота. В разделе **Станция** доступны выгрузка пыли, промывка салфеток с паузой и продолжением, запуск и остановка сушки. Команды требуют подтверждения.
6. В **Аналитике → Здоровье** отображаются доступные счётчики щёток, фильтра, салфеток и моющего средства. Часы остатка выводятся, если их сообщает робот. 3D-модель схематическая.

Если подтверждения команды нет, проверьте состояние в Dreamehome перед повтором. Уборка при уходе и локальная диагностика для Dreamehome недоступны. Для обратной связи укажите код модели, регион, ОС, версию программы и на каком шаге возникла ошибка. Не публикуйте пароли, токены, идентификаторы робота, ссылки на облачные файлы, карты или полные ответы сервера.
