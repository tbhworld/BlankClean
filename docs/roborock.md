# Roborock · BlankClean

[Русский](#русский)

## Connect

1. Check that the vacuum appears in the Roborock mobile app. For robots linked to Xiaomi Home, the Xiaomi Home and manual IP and miIO token options remain available.
2. Open **Connect → Roborock**, enter your account email and request a code. Enter it in BlankClean. You can turn off saving before selecting the robot.
3. Choose a supported vacuum and compare its battery and status with the mobile app before sending a command. V1 and B01 use different controls. B01 support covers the Q7 and Q10 protocol families recognized by the SDK. Q7 requires device serial metadata from the account. A marketing name alone cannot establish compatibility.

The account connection requires internet access. V1 commands can use local Wi-Fi or the vendor cloud. B01 uses the vendor cloud. **Local only** ends the Roborock session. With auto sign-in enabled, the OS credential store holds the email and session data for the selected robot. The one-time code is discarded. If the session expires, sign in again. Use **Forget** to remove a saved login.

## Features

- **Insights → History → Import from Roborock** requests up to 20 recent cleaning summaries for this robot. Completed runs update the rings, calendar and monthly report. Import skips duplicates and leaves existing local routes intact. The local ledger holds 250 runs. Imported records contain counters without maps or routes.
- **Dock → Dock settings** requests the settings offered by the dock. Options can include automatic emptying, emptying power or frequency, mop washing and automatic drying. B01 exposes a subset of automatic emptying settings. Confirm changes while idle and verify the result in Roborock.
- **Map → Map point** on compatible V1 robots lets you preview a cleaning zone or choose **Go here** to move without cleaning. Check the floor and marker before confirming. You can also right-click the map or save a favorite spot on this computer. Select it again if the map layout changes.
- **Overview → Features → Check now** refreshes device readings. On supported V1 robots you can adjust volume, button lights, child lock or collision avoidance in **Advanced controls → Robot**.
- **Map → Rooms** requires V1 and a live, segmented map with matching room IDs. Turn off map loading in **Connection** if desired.
- **Map → Floors & zones** switches between existing V1 maps. Check the physical floor before confirming. This changes the active map on the robot and clears selected rooms.
- To add a no-go zone or a virtual wall, choose two points or drag on the plan. Yellow shows the draft. Red shows existing restrictions. Keep a clear route to the dock. **Save to robot** asks for confirmation, then rechecks the map. The V1 command replaces the restriction list, so BlankClean sends the existing walls and zones along with the new one and checks the result. Maps with unsupported restrictions such as no-mop areas are read-only. Check the result in Roborock before retrying an unconfirmed change. Remove saved restrictions in the Roborock app.

Testing used simulated responses and a synthetic V1 map. Physical device validation is pending. When reporting problems, share the model, OS and affected step. Keep codes, credentials, device IDs, addresses and floor plans private.

## Русский

1. Убедитесь, что робот виден в мобильном приложении Roborock. Для устройств, привязанных к Xiaomi Home, остаются варианты Xiaomi Home и ручное подключение по IP и токену miIO.
2. Откройте **Подключить → Roborock**, введите почту аккаунта и запросите код. Введите его в BlankClean. Для входа на один сеанс снимите галочку сохранения до выбора робота.
3. Выберите пылесос и сверьте статус и заряд с мобильным приложением. В бете доступны V1 и варианты B01 семейств Q7 и Q10, которые распознаёт библиотека Roborock. Для Q7 нужен серийный номер в данных аккаунта. У разных вариантов одной модели протоколы могут отличаться.

Для работы с аккаунтом Roborock нужен интернет. Команды V1 могут передаваться по домашней сети или через облако производителя. B01 использует облако Roborock. Режим **Только локальная сеть** завершает сеанс. При автовходе почта и данные сеанса выбранного робота хранятся в системном хранилище. Одноразовый код не сохраняется. Если сеанс истёк, войдите заново. Удалить сохранённый вход можно в окне подключения.

- **Аналитика → История → Импорт из Roborock** запрашивает до 20 недавних сводок выбранного робота. Завершённые уборки попадают в кольца, календарь и отчёт за месяц. Повторы пропускаются. Существующие маршруты остаются на компьютере. Лимит истории составляет 250 записей. Карты и маршруты из Roborock не импортируются.
- **Станция → Настройки станции** запрашивает доступные параметры. В зависимости от станции можно менять автоочистку, её мощность или частоту, промывку и автосушку салфеток. На B01 доступны отдельные параметры автоочистки. Подтверждайте изменения в режиме ожидания и сверяйте результат в Roborock.
- **Карта → Точка на карте** на совместимых моделях V1 позволяет наметить зону уборки или выбрать «Поехать сюда» для движения без уборки. Перед подтверждением сверьте этаж и метку. Меню открывается и по правому клику. Точки в избранном хранятся на компьютере. После изменения плана выберите точку заново.
- В разделе **Обзор → Возможности → Проверить** можно обновить показания. На совместимых V1 в разделе **Расширенное управление → Пылесос** доступны громкость, подсветка, блокировка кнопок или бережный объезд препятствий.
- **Карта → Комнаты** работает для V1. Нужна актуальная карта с разбивкой по комнатам и совпадающими номерами комнат. Загрузку карты можно выключить в настройках подключения.
- **Карта → Этажи и зоны** позволяет переключать сохранённые карты V1. Сначала убедитесь, что робот находится на нужном этаже. При подтверждении меняется активная карта робота и сбрасывается выбор комнат.
- Для запретной зоны или виртуальной стены укажите две точки или протяните мышью по плану. Жёлтым показан черновик, красным отмечены действующие ограничения. Оставьте свободный проход к базе. При выборе **Сохранить на роботе** приложение попросит подтверждение и повторно проверит карту. Команда V1 заменяет список ограничений целиком, поэтому BlankClean передаёт существующие стены и зоны вместе с новой и проверяет результат. Карты с неподдерживаемыми ограничениями, например зонами без влажной уборки, доступны только для просмотра. Если подтверждения нет, сверьтесь с Roborock перед повторной попыткой. Удалить сохранённое ограничение можно в приложении Roborock.

Проверено на имитаторе и тестовой карте V1. Проверка на физическом роботе ещё нужна. В отзыве достаточно указать модель, ОС и шаг, на котором возникла проблема. Не публикуйте коды, данные входа, идентификаторы устройств, адреса и планы квартиры.
