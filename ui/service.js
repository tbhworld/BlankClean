window.serviceUI = (() => {
  const t = (ru, en) => (bcLanguage === 'ru' ? ru : en)
  function browser(root, { element, button }) {
    const nav = element('nav'),
      content = element('div')
    nav.className = 'serviceNav'
    nav.setAttribute('aria-label', t('Разделы сервиса', 'Service sections'))
    content.className = 'serviceContent'
    root.replaceChildren(nav, content)
    const pages = new Map()
    let current
    function open(page, focus = true) {
      const previous = current
      if (previous && previous !== page) previous.node.dispatchEvent(new Event('leave'))
      current = page
      for (const item of pages.values()) {
        item.node.hidden = item !== page
        if (item === page?.top) item.link.setAttribute('aria-current', 'page')
        else item.link.removeAttribute('aria-current')
      }
      root.classList.toggle('serviceIndex', page == null)
      root.dataset.page = page?.top.key ?? ''
      if (page) {
        page.node.dispatchEvent(new Event('enter'))
        page.node.scrollTop = 0
      }
      if (focus) {
        const target = previous?.parent === page ? previous.link : page?.title
        target?.focus({ preventScroll: true })
        target?.scrollIntoView({ block: 'nearest' })
      }
    }
    function section(parent, label, name, glyph) {
      const top = parent === root
      const key = name || 'page-' + pages.size
      const node = element('section'),
        title = element('h3', label)
      node.className = 'servicePage'
      node.hidden = true
      node.setAttribute('aria-label', label)
      title.tabIndex = -1
      const owner = top ? null : pages.get(parent)
      const link = button('', () => open(page))
      link.className = top ? 'serviceTab' : 'serviceLink'
      link.dataset.service = key
      if (glyph) link.innerHTML = icon(glyph)
      link.append(element('span', label))
      link.insertAdjacentHTML('beforeend', icon('chevron-right'))
      const page = { key, node, link, title, parent: owner }
      page.top = owner?.top ?? page
      const back = button('', () => open(owner))
      back.className = top ? 'serviceBack mobileBack' : 'serviceBack'
      back.innerHTML = icon('arrow-left')
      back.append(owner?.title.textContent ?? t('Сервис', 'Service'))
      node.append(back, title)
      pages.set(node, page)
      ;(top ? nav : parent).append(link)
      content.append(node)
      return node
    }
    function go(target) {
      const page = pages.get(target)
      if (page) open(page)
    }
    function start(key) {
      const home = pages.values().next().value
      const chosen = [...pages.values()].find((item) => item.key === key)
      open(chosen ?? (matchMedia('(max-width: 680px)').matches ? null : home), false)
      const media = matchMedia('(max-width: 680px)')
      const resize = () => {
        if (media.matches === false && current == null) open(home, false)
      }
      media.addEventListener('change', resize)
      const stop = new MutationObserver(() => {
        if (root.contains(nav)) return
        stop.disconnect()
        current?.node.dispatchEvent(new Event('leave'))
        media.removeEventListener('change', resize)
      })
      stop.observe(root, { childList: true })
    }
    return { section, go, start }
  }

  function overview(box, { element, tasks = {} }) {
    const intro = element('div'),
      info = element('div'),
      preview = element('div')
    intro.className = 'serviceIntro'
    preview.className = 'servicePreview'
    const title = box.querySelector('h3')
    box.addEventListener('enter', () => showroom.show(preview, modelId()))
    box.addEventListener('leave', () => showroom.clear(preview))
    const status = element('div')
    const unit = data.unit,
      epoch = version
    status.className = 'serviceStatus'
    status.addEventListener('refresh', (event) => {
      if (epoch === version && data.unit === unit) return
      event.stopImmediatePropagation()
      $('#advancedPanel').close()
    })
    const state = element('span'),
      battery = element('span')
    const totals = element('p'),
      warning = element('p')
    warning.className = 'warning'
    warning.setAttribute('role', 'status')
    status.append(state, battery)
    function paint() {
      title.textContent = $('#robotName').textContent || profile().name
      state.textContent = online
        ? tasks[data.dockTask] || states[data.status] || tr('Неизвестный режим')
        : tr('Нет связи')
      battery.hidden = online === false || Number.isFinite(data.battery) === false
      battery.innerHTML = icon(data.status === 2 ? 'battery-charging' : 'battery-full')
      battery.append(data.battery + '%')
      const stats = []
      const runs = data.totalRuns ?? data.lifetime?.count
      const area = data.totalArea ?? data.lifetime?.area
      const seconds = data.totalSeconds ?? data.lifetime?.seconds
      if (runs != null) stats.push(t('Уборок', 'Cleans') + ' · ' + runs)
      if (area != null) stats.push(areaText(area, 2))
      if (seconds != null) stats.push(Math.round(seconds / 360) / 10 + t(' ч', ' h'))
      totals.textContent = stats.join('  ·  ')
      const faults = activeFaultCodes()
      warning.textContent = faults.length ? faultSummary(faults) : ''
    }
    status.addEventListener('refresh', paint)
    paint()
    info.append(title, status, totals)
    intro.append(info, preview)
    box.append(intro, warning)
    return status
  }

  function element(tag, text = '') {
    const node = document.createElement(tag)
    node.textContent = text
    return node
  }
  function button(label, click) {
    const node = element('button', label)
    node.onclick = click
    return node
  }
  function link(box, label, action) {
    const node = button('', action)
    node.className = 'serviceLink'
    node.append(element('span', label))
    node.insertAdjacentHTML('beforeend', icon('chevron-right'))
    box.append(node)
    return node
  }

  // Reuse the same counters as Analytics. Missing readings are not zeroes.
  function resources(box, status, showHealth) {
    const group = element('div')
    const rows = new Map()
    const heading = element('h4', t('Ресурс расходников', 'Consumable life'))
    const empty = element(
      'p',
      t('Робот не передал данные о расходниках.', 'No consumable readings received.'),
    )
    box.append(heading, group, empty)
    function paint() {
      const readings = healthUI.readings().filter((r) => r.pct != null || r.hours != null)
      const visible = new Set(readings.map((r) => r.k))
      for (const [k, row] of rows) row.link.hidden = !visible.has(k)
      empty.hidden = readings.length > 0
      for (const { k, n, pct, hours } of readings) {
        if (!rows.has(k)) {
          const item = link(group, n, showHealth)
          item.dataset.service = k
          const meter = element('progress'),
            value = element('strong')
          meter.max = 100
          meter.setAttribute('aria-label', n)
          item.lastElementChild.before(meter, value)
          rows.set(k, { link: item, meter, value })
        }
        const { meter, value } = rows.get(k)
        meter.hidden = pct == null
        if (pct != null) meter.value = pct
        meter.classList.toggle('low', pct != null && pct <= 10)
        value.textContent = pct == null ? hours + tr(' ч') : pct + '%'
      }
    }
    status.addEventListener('refresh', paint)
    paint()
  }

  function open() {
    const root = $('#robotService'),
      panel = $('#advancedPanel'),
      p = profile()
    const { section, start } = browser(root, { element, button })
    const home = section(root, t('Состояние', 'Status'), 'status', 'activity')
    const status = overview(home, { element })
    const provider = data.viaXiaomi ? 'Xiaomi Home' : isAccount(p.kind) ? vendorName(p.kind) : 'Wi-Fi'
    const leave = (action) => () => {
      panel.close()
      return action()
    }
    const showHealth = leave(async () => {
      await tabTo('insights')
      if (current === 'insights') $('[data-lens=health]').click()
    })
    if (healthUI.hasCounters()) resources(home, status, showHealth)
    else {
      home.append(element('h4', t('Сведения о роботе', 'Robot details')))
      facts(home, [
        [t('Подключение', 'Connection'), () => (demo ? tr('Демо') : provider)],
        [t('Прошивка', 'Firmware'), () => data.fw],
        [t('Площадь', 'Area'), () => (Number.isFinite(data.area) ? areaText(data.area / 100) : null)],
        [
          t('Время', 'Time'),
          () => (Number.isFinite(data.time) ? Math.round(data.time / 60) + t(' мин', ' min') : null),
        ],
      ])
      link(
        home,
        tr('Возможности'),
        leave(() => $('#healthProfile').click()),
      )
    }
    function facts(page, entries) {
      const grid = element('div')
      grid.className = 'serviceFacts'
      page.append(grid)
      for (const [label, read] of entries) {
        const name = element('span', label),
          value = element('strong')
        grid.append(name, value)
        function render() {
          const result = read()
          name.hidden = value.hidden = result == null || result === ''
          value.textContent = result ?? ''
        }
        status.addEventListener('refresh', render)
        render()
      }
    }
    if (p.map || supports('rooms')) {
      const map = section(
        root,
        p.mapViewOnly ? tr('Карта') : t('Карта и комнаты', 'Map and rooms'),
        'maps',
        'map',
      )
      facts(map, [
        [
          p.mapViewOnly ? t('Доступ', 'Access') : t('Комнаты', 'Rooms'),
          () =>
            p.mapViewOnly
              ? t('Только просмотр', 'View only')
              : data.rooms?.map((r) => r.name).join(' · ') || t('Нет данных', 'No data'),
        ],
        [t('Этаж', 'Floor'), () => data.floor],
      ])
      if (p.map)
        link(
          map,
          t('Открыть карту', 'Open map'),
          leave(() => tabTo('map')),
        )
    }
    if (!$('#station').hidden) {
      const dock = section(root, tr('Станция'), 'dock', 'house')
      const actions = dockCommands(p)
      dock.append(
        element(
          'p',
          Object.keys(actions)
            .filter(supports)
            .map((k) => actions[k])
            .join(' · '),
        ),
      )
      const manage = link(
        dock,
        t('Управление станцией', 'Station controls'),
        leave(() => $('#station').click()),
      )
      const update = () => {
        manage.disabled = $('#station').disabled
      }
      status.addEventListener('refresh', update)
      update()
    }
    const connection = section(
      root,
      t('Подключение', 'Connection'),
      'connection',
      isAccount(p.kind) || data.viaXiaomi ? 'cloud' : 'wifi',
    )
    facts(connection, [
      [t('Подключение', 'Connection'), () => (demo ? tr('Демо') : provider)],
      [t('Состояние', 'Status'), () => (online ? t('На связи', 'Connected') : tr('Нет связи'))],
      [
        t('Управление', 'Control'),
        () => {
          if (demo) return t('Симуляция', 'Simulation')
          if (data.viaXiaomi) return 'Xiaomi Home'
          if (!isAccount(p.kind)) return t('Домашняя сеть', 'Home network')
          if (p.kind === 'roborock' && data.local)
            return t('Домашняя сеть и облако', 'Home network and cloud')
          return t('Облако производителя', 'Vendor cloud')
        },
      ],
      [t('Протокол', 'Protocol'), () => (isAccount(p.kind) ? data.protocol : protocolName(p))],
      [t('Карты', 'Maps'), () => (p.map && !isAccount(p.kind) && data.cloud ? 'Xiaomi Home' : null)],
    ])
    if (!demo)
      connection.append(
        element(
          'p',
          data.xiaomiMode ? xiaomiUI.descriptions[data.xiaomiMode] : isAccount(p.kind)
            ? t(
                'Можно управлять из другой сети. Компьютер и робот должны быть подключены к интернету.',
                'You can control the robot from another network when both devices have internet access.',
              )
            : t(
                'Команды идут напрямую на пылесос. Для управления из другой сети нужен доступ к домашней сети, например через VPN.',
                'Commands go directly to the robot. Away from home, connect to your home network through a VPN.',
              ),
        ),
      )
    link(
      connection,
      t('Настроить подключение', 'Connection settings'),
      leave(() => $('#connect').click()),
    )
    const volume = $('#set-volume')
    const device = section(
      root,
      volume ? t('Голос и устройство', 'Voice and device') : tr('Устройство'),
      'device',
      volume ? 'speaker' : 'robot-vacuum',
    )
    facts(device, [
      [t('Модель', 'Model'), () => p.name],
      [t('Профиль', 'Profile'), () => rawModel(modelId())],
      [t('Прошивка', 'Firmware'), () => data.fw],
      [tr('Громкость'), () => (Number.isFinite(data.volume) ? data.volume + '%' : null)],
    ])
    if (!$('[data-pane=tune]').hidden) {
      link(device, t('Настройки пылесоса', 'Robot settings'), () => {
        $('[data-pane=tune]').click()
        volume?.focus()
      })
    }
    link(
      device,
      tr('Возможности'),
      leave(() => $('#healthProfile').click()),
    )
    const diagnostics = section(root, t('Диагностика', 'Diagnostics'), 'diagnostics', 'cpu')
    facts(diagnostics, [
      [
        t('Ошибки', 'Faults'),
        () => {
          const codes = activeFaultCodes()
          return codes.length
            ? faultSummary(codes)
            : wasRead('faults')
              ? t('Нет активных ошибок', 'No active faults')
              : t('Нет данных', 'No data')
        },
      ],
    ])
    link(diagnostics, t('Здоровье робота', 'Robot health'), showHealth)
    if (!isAccount(p.kind) && !data.viaXiaomi)
      link(
        diagnostics,
        tr('Инженерный режим'),
        leave(() => tabTo('engineering')),
      )
    start()
  }

  function refresh() {
    $('#robotService .serviceStatus')?.dispatchEvent(new Event('refresh'))
  }
  return { browser, overview, open, refresh }
})()
