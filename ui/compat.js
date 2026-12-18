// Display the registry alongside successful poll fields. No action probes.
window.compatUI = (() => {
  const t = phrase,
    modal = $('#compat'),
    list = $('#capList'),
    scrollButton = $('#capScroll'),
    check = $('#capCheck')
  let checking = false
  function syncCheck() {
    if (!modal.open) return
    check.hidden = demo
    check.disabled = demo || checking || authBusy || busy || polling || armed || engineering.reading
    check.textContent = checking ? t('Проверяю…', 'Checking…') : t('Проверить', 'Check now')
  }
  function scrollState() {
    if (!modal.open) return
    const end = list.scrollHeight - list.clientHeight
    scrollButton.hidden = end <= 1
    const bottom = list.scrollTop >= end - 1
    scrollButton.classList.toggle('atEnd', bottom)
    scrollButton.title = bottom ? t('К началу списка', 'Back to top') : t('Показать ещё', 'Show more')
    scrollButton.setAttribute('aria-label', scrollButton.title)
  }
  scrollButton.onclick = () => {
    list.scrollTop = scrollButton.classList.contains('atEnd')
      ? 0
      : list.scrollTop + Math.max(1, list.clientHeight - 48)
    scrollState()
  }
  list.addEventListener('scroll', scrollState, { passive: true })
  new ResizeObserver(scrollState).observe(list)
  const baseFields = {
    status: t('Состояние', 'State'),
    battery: t('Заряд', 'Charge'),
    area: t('Площадь', 'Area'),
    time: t('Время', 'Duration'),
    faults: t('Коды ошибок', 'Fault codes'),
    charging: t('Зарядка', 'Charging'),
    voltage: t('Напряжение', 'Voltage'),
    pads: t('Установка салфеток', 'Mop pads installed'),
    positioning: t('Ориентация', 'Positioning'),
    sleep: t('Сон', 'Sleep'),
    lock: t('Блокировка', 'Lock'),
    locked: t('Состояние блокировки', 'Lock state'),
    job: t('Задание', 'Task'),
    brush: tr('Основная щётка'),
    side: tr('Боковая щётка'),
    filter: tr('Фильтр'),
    mop: tr('Салфетки'),
    detergent: t('Моющее средство', 'Detergent'),
    dock: t('Состояние станции', 'Dock state'),
    dustState: t('Выгрузка пыли', 'Dust collection'),
    mode: t('Режим уборки', 'Cleaning mode'),
    fan: tr('Мощность'),
    water: tr('Подача воды'),
    times: t('Проходы', 'Passes'),
    volume: tr('Громкость'),
    led: t('Подсветка кнопок', 'Button lights'),
    childLock: t('Блокировка кнопок', 'Child lock'),
    gentle: t('Бережный объезд препятствий', 'Collision avoidance'),
    wetness: t('Влажность салфеток', 'Mop moisture'),
    carpet: tr('Ковры'),
    boost: tr('Усиление на коврах'),
    detect: tr('Распознавание ковров'),
    showCarpet: tr('Ковры на карте'),
    avoid: tr('Обход препятствий'),
    first: tr('Сначала ковры'),
    deep: tr('Глубокая чистка ковров'),
    brushSwing: tr('Выдвигать боковую щётку'),
    padSwing: tr('Выдвигать салфетку'),
    route: tr('Маршрут'),
    rooms: t('Список комнат', 'Room list'),
    object: t('Ссылка на карту', 'Map reference'),
  }
  let page = 'control'
  const row = (name, value, level = '', id = '') => {
    const div = document.createElement('div')
    if (id) div.dataset.key = id
    div.className = 'capRow'
    const label = document.createElement('span'),
      status = document.createElement('b')
    label.textContent = name
    status.textContent = value
    status.className = level
    div.append(label, status)
    list.append(div)
  }
  function paint() {
    if (!modal.open) return
    const p = profile(),
      fields = { ...p.controls?.labels, ...baseFields },
      blocked = privacyUI.blocked
    $('#compatHead h3').textContent = p.name
    $('#compatHead p').textContent =
      modelId().replace('.cloud.', '.vacuum.') + ' · ' + protocolName(p) + (data.fw ? ' · ' + data.fw : '')
    $('#compatHead b').textContent = demo
      ? tr('Демо')
      : online
        ? isAccount(p.kind)
          ? vendorName(p.kind)
          : data.viaXiaomi
            ? 'Xiaomi Home'
            : 'Wi-Fi'
        : tr('Нет связи')
    for (const b of $$('[data-cap]')) {
      const on = page === b.dataset.cap
      b.classList.toggle('selected', on)
      b.setAttribute('aria-pressed', String(on))
    }
    const known = Object.keys(p.writes)
    const received = known.filter((k) => writable(k))
    const live = !demo && online
    syncCheck()
    $('#capSummary').textContent = demo
      ? t('Демо · по профилю', 'Demo · profile only')
      : !online
        ? t('Последний опрос', 'Last poll')
        : t('Получено показаний', 'Readings received') +
          ' · ' +
          Object.keys(p.read).filter((k) => wasRead(k) && data[k] != null).length +
          (known.length
            ? '   ·   ' + t('Настройки', 'Settings') + ' ' + received.length + '/' + known.length
            : '')
    const scroll = list.scrollTop
    list.replaceChildren()
    const no = t('Нет в профиле', 'Not in profile'),
      profileOnly = t('По профилю', 'In profile'),
      missing = t('Нет данных', 'No reading'),
      local = data.viaXiaomi ? 'Xiaomi Home' : t('По Wi-Fi', 'Local Wi-Fi')
    list.dataset.page = page
    const section = (glyph, name) => {
      const header = document.createElement('h4')
      header.innerHTML = icon(glyph)
      header.append(name)
      list.append(header)
    }
    const group = (title, keys, glyph) => {
      const names = Object.entries(keys)
        .filter(([k]) => supports(k))
        .map(([, label]) => label)
      if (!names.length) return
      section(glyph, title)
      const tags = document.createElement('div')
      tags.className = 'capTags'
      for (const name of names) {
        const tag = document.createElement('span')
        tag.textContent = name
        tags.append(tag)
      }
      list.append(tags)
    }
    if (page === 'control') {
      group(
        t('Основные команды', 'Basic controls'),
        {
          start: t('Старт', 'Start'),
          pause: tr('Пауза'),
          resume: tr('Продолжить'),
          stop: tr('Стоп'),
          home: tr('На базу'),
        },
        'play',
      )
      group(
        t('Другие команды', 'Other controls'),
        {
          ...p.controls?.jobs,
          ...p.controls?.tools,
          locate: t('Поиск', 'Locate'),
          drive: t('Пульт', 'Remote'),
          goto: t('Поездка к точке', 'Go to point'),
          zone: t('Уборка зоны', 'Zone cleaning'),
          spot: t('Точечно', 'Spot clean'),
          skip: t('Пропуск комнаты', 'Skip room'),
        },
        'gamepad-2',
      )
      group(t('Станция', 'Dock'), dockCommands(p), 'house')
      if (known.length) section('sliders-horizontal', t('Настройки', 'Settings'))
      for (const key of known) {
        const ready = writable(key)
        const value = data[key]
        const detail = window.settingTitle?.(key, value)
        const status = demo
          ? profileOnly
          : !ready
            ? missing
            : !live
              ? t('Последний опрос', 'Last poll')
              : detail || t('Получено', 'Received')
        row(fields[key] || key, status, demo ? 'listed' : !ready ? 'pending' : live ? 'available' : '', key)
      }
      $('#capNote').textContent = demo
        ? t(
            'В деморежиме показаны возможности профиля. Подключите робота для проверки.',
            'Demo shows the model profile. Connect a robot to check its settings.',
          )
        : t(
            'Команды взяты из профиля. Проверка только считывает настройки и показания.',
            'Commands are listed by profile. Checking only reads settings and sensor values.',
          )
    } else if (page === 'read') {
      const keys =
        p.kind === 'miio'
          ? ['status', 'battery', 'area', 'time', 'faults']
          : Object.keys(fields).filter((k) => k in p.read)
      for (const k of keys) {
        const reading = online && demo === false && p.controls?.reading?.(k)
        if (reading) {
          row(fields[k], reading.text, reading.level, k)
          continue
        }
        const measured = wasRead(k)
        const value = demo
          ? profileOnly
          : !measured
            ? missing
            : online
              ? t('Получено', 'Received')
              : t('Последний опрос', 'Last poll')
        row(fields[k], value, demo ? 'listed' : !measured ? 'pending' : online ? 'available' : '', k)
        if (k + 'Hours' in p.read)
          row(
            fields[k] + t(' · часы', ' · hours'),
            demo
              ? profileOnly
              : wasRead(k + 'Hours')
                ? online
                  ? t('Получено', 'Received')
                  : t('Последний опрос', 'Last poll')
                : missing,
            demo ? 'listed' : wasRead(k + 'Hours') && online ? 'available' : '',
            k + 'Hours',
          )
      }
      $('#capNote').textContent = demo
        ? t(
            'Демо показывает поля профиля. Подключите устройство, чтобы проверить реальные ответы.',
            'Demo lists profile fields. Connect the robot to see actual responses.',
          )
        : t(
            'Ответы последнего опроса. Отсутствие значения не доказывает, что в роботе нет такого датчика.',
            'Latest poll results. A missing value does not mean the sensor is absent.',
          )
    } else if (isPartner(p.kind) || (isHomeCloud(p.kind) && !p.map)) {
      row(t('Управление', 'Control'), vendorName(p.kind), blocked ? 'pending' : 'available')
      row(t('Показания', 'Readings'), data.mqtt ? 'MQTT / HTTPS' : 'HTTPS')
      row(tr('Карта'), t('Пока недоступна', 'Not available yet'), 'pending')
      $('#capNote').textContent = t(
        'Базовое управление через облако. Набор команд зависит от робота.',
        'Basic cloud controls. Available commands depend on the robot.',
      )
    } else if (p.kind === 'roborock') {
      row(
        t('Управление и показания', 'Controls and readings'),
        data.local ? 'Wi-Fi / MQTT' : 'MQTT',
        online ? 'available' : 'pending',
      )
      row(
        tr('Карта'),
        data.cloud ? 'Roborock' : t('Отключена', 'Disabled'),
        data.cloud ? 'available' : 'pending',
      )
      row(tr('Комнаты'), String(data.rooms?.length || 0), data.rooms?.length ? 'available' : 'pending')
      $('#capNote').textContent = t(
        'Для входа и карт нужен интернет. Набор команд зависит от робота и станции.',
        'Sign-in and maps require internet. Commands depend on your robot and dock.',
      )
    } else if (isHomeCloud(p.kind)) {
      row(t('Управление', 'Control'), vendorName(p.kind) + ' · HTTPS', blocked ? 'pending' : 'available')
      row(t('Показания', 'Readings'), demo ? 'MQTT / HTTPS' : data.mqtt ? 'MQTT' : 'HTTPS')
      row(
        tr('Карта'),
        data.cloud ? vendorName(p.kind) : t('Отключена', 'Disabled'),
        data.cloud ? 'available' : 'pending',
      )
      if (p.mapViewOnly) row(t('Уборка по комнатам', 'Room cleaning'), no, '')
      else row(tr('Комнаты'), String(data.rooms?.length || 0), data.rooms?.length ? 'available' : 'pending')
      if (supports('zone'))
        row(
          tr('Зоны'),
          data.cloud ? t('На карте', 'On the map') : t('Нужна карта', 'Map required'),
          data.cloud ? 'available' : 'pending',
        )
      $('#capNote').textContent = p.mapViewOnly
        ? t(
            'Карта доступна только для просмотра. Уборка запускается для всей квартиры.',
            'The map is view-only. Cleaning covers the whole home.',
          )
        : t(
            'Нужны аккаунт Dreamehome и интернет. Поддержка модели экспериментальная.',
            'Requires a Dreamehome account and internet. Experimental model support.',
          ).replace('Dreamehome', vendorName(p.kind))
    } else {
      row(t('Управление и показания', 'Controls and readings'), local, 'available')
      row(
        t('Уборка по комнатам', 'Room cleaning'),
        !supports('rooms')
          ? no
          : roomsFromMap(p) && !data.cloud
            ? t('Нужен Xiaomi Home', 'Needs Xiaomi Home')
            : data.rooms?.length
              ? local
              : t('Нет списка комнат', 'No room list'),
        supports('rooms') && data.rooms?.length ? 'available' : '',
      )
      row(
        t('Зоны', 'Zones'),
        !supports('zone') ? no : t('Нужна актуальная карта', 'Needs a live map'),
        supports('zone') ? 'listed' : '',
      )
      row(
        t('Локальный план', 'Offline plan'),
        !p.map ? no : offline.savedPlan ? t('Сохранён', 'Saved') : t('Можно добавить', 'Can be imported'),
        p.map ? 'available' : '',
      )
      row(
        t('Свежая карта', 'Live map'),
        !p.map
          ? no
          : blocked
            ? t('Облако заблокировано', 'Cloud blocked')
            : data.cloud
              ? t('Xiaomi Home включён', 'Xiaomi Home enabled')
              : t('Нужен Xiaomi Home', 'Needs Xiaomi Home'),
        p.map ? 'listed' : '',
      )
      row(
        t('Вход по QR-коду', 'QR sign-in'),
        blocked ? t('Заблокирован', 'Blocked') : 'Xiaomi Home',
        blocked ? 'pending' : 'listed',
      )
      $('#capNote').textContent = t(
        'Для прямого управления нужен локальный токен. Поддержка карт зависит от формата карты и региона аккаунта.',
        'Direct control requires a local token. Map availability depends on the map format and account region.',
      )
    }
    list.scrollTop = scroll
    scrollState()
  }
  function show() {
    if (!modal.open) {
      page = 'control'
      modal.showModal()
    }
    paint()
    list.scrollTop = 0
  }
  check.onclick = async () => {
    checking = true
    syncCheck()
    try {
      await poll(false, true)
    } finally {
      checking = false
      paint()
    }
  }
  $('#featuresBtn').onclick = show
  for (const b of $$('[data-cap]'))
    b.onclick = () => {
      page = b.dataset.cap
      paint()
      list.scrollTop = 0
    }
  return { paint, show, syncCheck }
})()
