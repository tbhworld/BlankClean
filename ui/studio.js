const studio = (() => {
  const byId = (id) => document.getElementById(id)
  const chooseTheme = (dark) => {
    document.documentElement.dataset.scheme = dark ? 'night' : 'day'
    const button = byId('theme')
    button.title = dark ? tr('Светлая тема') : tr('Тёмная тема')
    button.setAttribute('aria-label', button.title)
    button.innerHTML =
      '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + glyphs[dark ? 'sun' : 'moon'] + '</svg>'
  }
  let dark = false
  try {
    dark = localStorage.getItem('blankclean.appearance') === 'night'
  } catch {}
  chooseTheme(dark)
  byId('theme').onclick = () => {
    dark = !dark
    chooseTheme(dark)
    try {
      localStorage.setItem('blankclean.appearance', dark ? 'night' : 'day')
    } catch {}
  }
  function s40Info(index) {
    return [
      [
        tr('Лазерная навигация LDS'),
        phrase(
          'Лидар помогает строить карту и определять положение робота.',
          'LiDAR helps map your home and locate the robot.',
        ),
      ],
      [
        tr('Вращающиеся салфетки'),
        phrase(
          'Настройте подачу воды и выдвижение салфетки вдоль стен.',
          'Adjust water flow and mop extension along walls.',
        ),
      ],
      [
        tr('Боковая щётка'),
        phrase(
          'Выдвижная щётка собирает пыль в углах и вдоль стен.',
          'The extending brush sweeps dust out of corners and along walls.',
        ),
      ],
      [
        tr('ИК-датчик и структурированный свет'),
        phrase(
          'Передний датчик помогает объезжать препятствия. Доступа к ИК-кадрам нет.',
          'The front sensor helps the robot avoid obstacles. Infrared images are unavailable.',
        ),
      ],
    ][index]
  }
  const panel = byId('partsDialog'),
    viewer = byId('partView')
  let selectedPart, owner, signature
  function details() {
    const t = phrase,
      p = profile(),
      main = modelId() === baseModel
    const has = (key) => Object.hasOwn(p.read, key) || Object.hasOwn(p.writes, key)
    // The illustrations are schematic. Parts and shortcuts depend on the active profile.
    return [
      ['lidar', main ? t('Лидар', 'LiDAR') : t('Навигация', 'Navigation'), 'radar', p.map, ['route'], 'map'],
      [
        'mop',
        tr('Салфетки'),
        'droplet',
        has('mop') || has('water'),
        ['mop', 'water', 'wetness', 'padSwing'],
        'water',
      ],
      ['side', tr('Боковая щётка'), 'wind', has('side') || has('brushSwing'), ['side', 'brushSwing']],
      [
        'sensor',
        main ? t('ИК-датчик', 'IR sensor') : t('Объезд препятствий', 'Obstacle avoidance'),
        'scan',
        main || has('avoid') || has('gentle'),
        ['avoid', 'gentle'],
      ],
      [
        'brush',
        tr('Основная щётка'),
        'settings-2',
        has('brush') || has('fan'),
        ['brush', 'fan', 'boost'],
        'fan',
      ],
      ['battery', tr('Заряд'), 'battery-full', true, ['battery'], 'health'],
      ['wheels', t('Колёса', 'Wheels'), 'gamepad-2', supports('drive'), [], 'remote'],
      [
        'speaker',
        t('Звук и кнопки', 'Sound and buttons'),
        'audio-lines',
        has('volume') || has('led') || has('childLock'),
        ['volume', 'led', 'childLock'],
      ],
      [
        'dock',
        t('Станция', 'Dock'),
        'house',
        data.dockSettings || Object.keys(dockCommands(p)).some(supports),
        ['detergent'],
        'station',
      ],
    ]
  }
  const key = () => [modelId(), data.unit, demo, version].join(':')
  function open(part) {
    owner = key()
    panel.querySelector('h2').textContent = profile().name
    panel.setAttribute('aria-label', profile().name)
    byId('partTip').textContent = phrase('3D-схема · тяните для поворота', '3D illustration · drag to rotate')
    panel.showModal()
    showroom.show(viewer, modelId())
    select(part)
  }
  function select(part) {
    const rows = details()
    const active =
      rows.find((row) => row[0] === part && row[3]) || (part ? rows[5] : rows.find((row) => row[3]))
    selectedPart = active[0]
    const buttons = rows
      .map(([id, title, glyph, show], index) => {
        if (!show) return
        const b = document.createElement('button')
        b.dataset.hardware = index
        b.dataset.part = id
        b.innerHTML = icon(glyph)
        b.append(title)
        b.setAttribute('aria-pressed', String(part === id || active[0] === id))
        b.onclick = () => select(id)
        return b
      })
      .filter(Boolean)
    const oldFocus = document.activeElement?.dataset.part
    byId('hotSelect').replaceChildren(...buttons)
    buttons.find((b) => b.dataset.part === selectedPart)?.scrollIntoView({ block: 'nearest' })
    if (oldFocus) buttons.find((b) => b.dataset.part === oldFocus)?.focus()
    showroom.focus(viewer, selectedPart)
    renderDetail()
  }
  function renderDetail() {
    if (!panel.open) return
    if (key() !== owner) return panel.close()
    const rows = details(),
      index = rows.findIndex((r) => r[0] === selectedPart && r[3])
    if (index < 0) return select('battery')
    const [part, title, , , keys, action] = rows[index]
    const t = phrase
    const seen = keys.filter((k) => wasRead(k) && data[k] != null)
    const state = JSON.stringify([
      index,
      online,
      busy,
      authBusy,
      awaiting,
      seen.map((k) => [k, data[k], writable(k)]),
      data.status,
    ])
    if (state === signature) return
    signature = state
    const h = document.createElement('h3'),
      p = document.createElement('p'),
      actions = byId('partActions')
    const original = modelId() === baseModel && s40Info(index)
    h.textContent = original ? original[0] : title
    const descriptions = {
      battery: states[data.status],
      wheels: t('Откройте пульт, чтобы управлять движением.', 'Open Remote to drive the robot.'),
      dock: t(
        'Команды станции зависят от состояния робота и базы.',
        'Dock controls depend on robot and station status.',
      ),
      lidar: t('Карта и параметры навигации для этой модели.', 'Map and navigation for this model.'),
    }
    const names = {
      brush: tr('Основная щётка'),
      side: tr('Боковая щётка'),
      mop: tr('Салфетки'),
      detergent: t('Средство', 'Detergent'),
      battery: tr('Заряд'),
      fan: tr('Мощность'),
      water: tr('Подача воды'),
      wetness: t('Влажность', 'Moisture'),
      volume: tr('Громкость'),
      route: tr('Маршрут'),
      led: t('Подсветка', 'Lights'),
      childLock: t('Блокировка', 'Child lock'),
      boost: tr('Усиление на коврах'),
      avoid: tr('Обход препятствий'),
      gentle: t('Бережный объезд', 'Collision avoidance'),
      padSwing: tr('Выдвигать салфетку'),
      brushSwing: tr('Выдвигать боковую щётку'),
    }
    const readings = seen.map((k) => names[k] + ' · ' + (settingTitle(k, data[k]) ?? data[k] + '%'))
    p.textContent = original
      ? original[1]
      : descriptions[part] || (seen.length ? '' : t('Нет показаний', 'No readings'))
    const lines = document.createElement('div')
    lines.className = 'partValues'
    for (const text of readings) {
      const span = document.createElement('span')
      span.textContent = text
      lines.append(span)
    }
    if (!online || demo) h.append(' · ' + (!online ? tr('Нет связи') : tr('Демо')))
    byId('explanation').replaceChildren(h, p, lines)
    actions.replaceChildren()
    const button = (label, handler, disabled = false) => {
      const b = document.createElement('button')
      b.textContent = label
      b.disabled = disabled
      b.onclick = () => {
        if (owner !== key()) return panel.close()
        panel.close()
        handler()
      }
      actions.append(b)
    }
    const unavailable = !online || busy || authBusy || armed || awaiting
    const setting = keys.find((k) => !['water', 'fan'].includes(k) && writable(k))
    if (setting)
      button(
        t('Настроить', 'Adjust'),
        () => {
          byId('advanced').click()
          const field = byId('set-' + setting)
          if (field) {
            field.scrollIntoView({ block: 'center' })
            field.focus()
          }
        },
        unavailable,
      )
    if (action === 'map') button(tr('Карта'), () => tabTo('map'))
    if (action === 'remote') button(t('Открыть пульт', 'Open remote'), () => tabTo('remote'), unavailable)
    if (action === 'station')
      button(t('Управление станцией', 'Dock controls'), () => byId('station').click(), unavailable)
    if (['water', 'fan'].includes(action) && writable(action))
      button(
        names[action],
        () => {
          const el = byId(action).querySelector('button:not([hidden]):not(:disabled)')
          el?.focus()
          byId(action).animate?.([{ opacity: 0.35 }, { opacity: 1 }], { duration: 500 })
        },
        unavailable || (action === 'fan' && data.mode === 2) || (action === 'water' && data.mode === 1),
      )
    if (action === 'health' || keys.some((k) => ['mop', 'side', 'brush'].includes(k) && seen.includes(k)))
      button(t('Здоровье', 'Health'), async () => {
        await tabTo('insights')
        document.querySelector('[data-lens=health]').click()
      })
    if (isPartner(profile().kind) || profile().kind === 'roborock')
      button(t('Возможности', 'Capabilities'), () => compatUI.show())
    else button(t('Профиль', 'Profile'), () => fleet.open(true), unavailable)
  }
  byId('partsBtn').onclick = () => open()
  panel.addEventListener('close', () => {
    signature = null
    showroom.clear(viewer)
  })
  byId('closeParts').onclick = () => byId('partsDialog').close()
  byId('quickMap').onclick = byId('target').onclick = () => tabTo('map')
  function update(d, online, cleaning, byRoom, picked) {
    document.body.dataset.motion =
      online && cleaning
        ? 'active'
        : !online || d.status === 15
          ? 'fault'
          : d.status === 5
            ? 'paused'
            : 'idle'
    renderDetail()
    byId('heroStatus').textContent = byId('status').textContent
    byId('miniCharge').textContent = d.battery == null ? '' : ' · ' + d.battery + '%'
    byId('target').querySelector('span').textContent = byRoom
      ? picked.length
        ? tr('Выбрано комнат · ') + picked.length
        : tr('Выбрать комнаты')
      : tr('Вся квартира')
    const stats = [
      ['battery-full', tr('Заряд'), d.battery, '%'],
      [
        'scan',
        tr('Площадь'),
        d.area == null
          ? null
          : ((d.area / 100) * areaFactor).toLocaleString(bcLocale, { maximumFractionDigits: 2 }),
        areaUnit,
      ],
      ['clock-3', tr('Время'), d.time == null ? null : Math.floor(d.time / 60), tr('мин')],
    ]
    const metrics = stats.map(([glyph, label, value, unit]) => {
      const block = document.createElement('div'),
        num = document.createElement('strong'),
        suffix = document.createElement('small'),
        caption = document.createElement('span')
      num.textContent = value ?? '—'
      suffix.textContent = value == null ? '' : unit
      num.append(suffix)
      caption.innerHTML = icon(glyph) + label
      block.append(num, caption)
      return block
    })
    byId('stats').replaceChildren(...metrics)
  }
  return { update, open, select }
})()
