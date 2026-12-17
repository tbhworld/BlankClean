// Roborock-only actions are scoped to one signed-in robot and a live map.
window.rrPanelUI = (() => {
  const t = phrase
  const panel = $('#rrPanel'),
    canvas = $('#rrCanvas'),
    ctx = canvas.getContext('2d')
  const note = $('#rrNote'),
    save = $('#rrSave'),
    undo = $('#rrUndo'),
    open = $('#rrPlan')
  const settings = $('#rrSettings'),
    dockOpen = $('#rrDockOpen')
  const importButton = $('#rrImport'),
    importNote = $('#rrImportNote')
  const active = () => !demo && data.provider === 'roborock' && !privacyUI.blocked
  const ready = () => active() && online && !busy && !authBusy && !awaiting
  const idle = () => ready() && [1, 2, 9].includes(data.status)
  const mapOK = () =>
    active() &&
    data.cloud &&
    data.protocol !== 'B01' &&
    !offline.shown &&
    !atlas.showingHistory &&
    !atlas.editing &&
    !!mapSrc
  let owner,
    frame,
    snapshot,
    kind = 'zone',
    points = [],
    dragging = false,
    wallIndex = -1,
    grab,
    scale = 1,
    ox = 0,
    oy = 0,
    pending = false
  const errorText = t(
    'Не удалось получить данные Roborock. Попробуйте обновить их.',
    'Could not load Roborock data. Try refreshing.',
  )
  const uncertain = t(
    'Проверьте результат в приложении Roborock перед повтором.',
    'Check the result in the Roborock app before retrying.',
  )
  const importHint = t(
    'До 20 последних уборок без карт. Повторы пропускаются.',
    'Up to 20 recent runs, without maps. Duplicates are skipped.',
  )
  const changed = t('Карта изменилась. Откройте её заново.', 'The map changed. Reopen it.')
  const labels = {
    zone: t('Запретная зона', 'No-go zone'),
    wall: t('Виртуальная стена', 'Virtual wall'),
  }
  const title = t('Этажи и зоны', 'Floors & zones')
  $('#rrTitle').textContent = title
  open.textContent = title
  undo.textContent = t('Сбросить', 'Reset')
  save.textContent = t('Сохранить на роботе', 'Save to robot')
  dockOpen.textContent = t('Настройки станции', 'Dock settings')
  importButton.textContent = t('Импорт из Roborock', 'Import from Roborock')
  canvas.setAttribute('aria-label', t('План этажа. Выберите две точки.', 'Floor plan. Select two points.'))
  function button(text, fn) {
    const b = document.createElement('button')
    b.textContent = text
    b.onclick = fn
    return b
  }
  function paint() {
    const id = active() ? data.unit : null
    if (id !== owner) {
      owner = id
      frame = snapshot = null
      panel.close()
      settings.hidden = true
      settings.replaceChildren()
      importNote.textContent = importHint
    }
    if (!data.cloud) frame = null
    if (panel.open && !mapOK()) panel.close()
    open.hidden = !mapOK()
    open.disabled = pending || !ready() || mapBusy
    $('#rrImportRow').hidden = !id
    importButton.disabled = pending || !ready()
    dockOpen.hidden = !id || !data.dockSettings
    dockOpen.disabled = pending || !ready()
    save.disabled =
      pending ||
      !idle() ||
      !snapshot?.revision ||
      points.length !== 2 ||
      snapshot?.revision !== frame?.revision
    undo.disabled = pending || !points.length
    for (const b of $('#rrFloors').children)
      b.disabled = pending || !idle() || b.classList.contains('selected')
    for (const s of settings.querySelectorAll('select')) s.disabled = pending || !idle()
  }
  async function call(op, args = {}) {
    if (pending || !ready()) throw new Error()
    const unit = data.unit,
      epoch = version
    pending = true
    paint()
    try {
      const result = await invoke('roborock_tool', { op, unit, args })
      if (!active() || data.unit !== unit || version !== epoch) throw new Error()
      return result
    } finally {
      pending = false
      paint()
    }
  }
  importButton.onclick = async () => {
    const unit = owner
    importNote.textContent = t('Получаю историю уборок…', 'Loading cleaning history…')
    try {
      const { runs, skipped } = await call('rrHistory')
      const n = brain.importRoborock(unit, runs)
      importNote.textContent =
        (n
          ? t('Добавлено уборок · ', 'Runs added · ') + n
          : t('Новых записей не добавлено.', 'No new records added.')) +
        (skipped ? '  ·  ' + t('Пропущено ', 'Skipped ') + skipped : '')
    } catch {
      if (owner === unit) importNote.textContent = errorText
    }
  }
  const off = t('Выкл.', 'Off'),
    on = t('Вкл.', 'On'),
    smart = t('Авто', 'Smart'),
    light = t('Лёгкая', 'Light'),
    normal = t('Стандартная', 'Balanced')
  const options = {
    auto: [t('Автоочистка', 'Auto-empty'), { 0: off, 1: on }],
    empty: [t('Автоочистка', 'Auto-empty'), { 0: off, 1: on, 2: t('Чаще', 'Frequent') }],
    interval: [
      t('Опустошать контейнер', 'Empty bin'),
      {
        1: t('Каждый раз', 'Every run'),
        2: t('Раз в 2 уборки', 'Every 2 runs'),
        3: t('Раз в 3 уборки', 'Every 3 runs'),
      },
    ],
    power: [
      t('Мощность очистки', 'Emptying power'),
      { 0: smart, 1: light, 2: normal, 4: t('Максимальная', 'Maximum') },
    ],
    wash: [
      t('Промывка салфеток', 'Mop washing'),
      { 0: light, 1: normal, 2: t('Тщательная', 'Deep'), 8: t('Интенсивная', 'Intensive'), 10: smart },
    ],
    dry: [t('Автосушка', 'Automatic drying'), { 0: off, 1: on }],
  }
  $('#stationPanel').addEventListener('close', () => {
    settings.hidden = true
    settings.replaceChildren()
  })
  async function dock() {
    const unit = owner
    settings.hidden = false
    settings.textContent = t('Читаю настройки…', 'Loading settings…')
    try {
      const info = await call('rrDock')
      if (!$('#stationPanel').open || unit !== owner) return
      settings.replaceChildren()
      for (const row of info.settings) {
        const [title, names] = options[row.key] || []
        if (!names?.[row.value]) continue
        const label = document.createElement('label')
        label.textContent = title
        const select = document.createElement('select')
        select.dataset.setting = row.key
        for (const v of row.choices) if (names[v]) select.add(new Option(names[v], v, false, row.value === v))
        if (select.length < 2) continue
        label.append(select)
        settings.append(label)
        select.onchange = async () => {
          const value = Number(select.value)
          select.value = row.value
          if (
            !(await window.confirmAction(title, profile().name + ' · ' + names[value])) ||
            unit !== owner ||
            !idle()
          )
            return
          try {
            await call('rrSetDock', { key: row.key, value })
            select.value = value
            row.value = value
          } catch {
            if (unit === owner) settings.textContent = uncertain
          }
        }
      }
      if (!settings.children.length)
        settings.textContent = t('Станция не сообщила доступные настройки.', 'The dock reported no settings.')
      else if (!idle())
        settings.append(t('Изменения доступны в режиме ожидания.', 'Make changes while the robot is idle.'))
      paint()
    } catch {
      if (unit === owner) settings.textContent = errorText
    }
  }
  dockOpen.onclick = dock

  function clearFloor() {
    frame = snapshot = null
    panel.close()
    selected = []
    some = false
    data.rooms = []
    atlas.reset()
    mapSrc = ''
    offline.reset()
    mapView()
  }
  async function switchFloor(f) {
    const selectedFrame = snapshot
    if (!idle() || !selectedFrame || !mapOK()) return
    const name = f.name || t('Этаж ', 'Floor ') + f.id
    if (
      !(await window.confirmAction(
        t('Переключить карту робота?', 'Switch robot map?'),
        name +
          ' · ' +
          t(
            'Убедитесь, что робот на этом этаже. Выбор комнат сбросится.',
            'Check that the robot is on this floor. The room selection will reset.',
          ),
      ))
    )
      return
    if (!idle() || !mapOK() || selectedFrame !== snapshot || data.floor !== snapshot.floor) return
    const unit = owner
    try {
      await call('rrFloor', { from: snapshot.floor, id: f.id })
      data.floor = f.id
    } catch {
      if (unit === owner) toast(uncertain, 5500)
    }
    if (unit !== owner) return
    clearFloor()
    await refreshMap(true)
    update()
  }
  function render() {
    if (!snapshot) return
    const g = snapshot.scene,
      w = canvas.width,
      h = canvas.height
    scale = Math.min((w - 52) / g.width, (h - 52) / g.height)
    ox = (w - g.width * scale) / 2
    oy = (h - g.height * scale) / 2
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, w, h)
    ctx.setTransform(scale, 0, 0, scale, ox, oy)
    const colors = ['#294565', '#29566a', '#384d69', '#344669', '#2f606b']
    for (const [x, y, a, b, r] of g.blocks) {
      ctx.fillStyle = r < 0 ? '#99b3ce' : colors[r % colors.length]
      ctx.fillRect(x, y, a + 0.18, b + 0.18)
    }
    function shape(ps, preview = false) {
      ctx.strokeStyle = preview ? '#ffd36a' : '#ff6576'
      ctx.fillStyle = preview ? '#ffbf4244' : '#ff425337'
      ctx.lineWidth = 4 / scale
      ctx.beginPath()
      ps.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)))
      if (ps.length > 2) {
        ctx.closePath()
        ctx.fill()
      }
      ctx.stroke()
    }
    for (const p of [...g.restricted, ...g.walls]) shape(p)
    function dot(point, color, r = 8) {
      if (!point) return
      ctx.fillStyle = color
      ctx.beginPath()
      ctx.arc(point[0], point[1], r / scale, 0, 2 * Math.PI)
      ctx.fill()
    }
    dot(g.dock, '#54e6b5', 12)
    dot(g.bot, '#ffffff')
    if (points.length === 2) {
      const [[x, y], [a, b]] = points
      shape(
        kind === 'zone'
          ? [
              [x, y],
              [a, y],
              [a, b],
              [x, b],
            ]
          : points,
        true,
      )
    }
    for (const p of points) dot(p, '#ffd36a')
    for (const b of $('#rrKinds').children) b.classList.toggle('selected', b.dataset.kind === kind)
    const canEdit = !!snapshot.revision && snapshot.revision === frame?.revision
    canvas.classList.toggle('drawing', canEdit)
    note.textContent = !snapshot.revision
      ? t(
          'Эта карта доступна только для просмотра. Измените ограничения в Roborock.',
          'Read-only map. Edit restrictions in Roborock.',
        )
      : !canEdit
        ? changed
        : !idle()
          ? t('Дождитесь окончания уборки.', 'Wait for the robot to finish.')
          : wallIndex >= 0
            ? t(
                'Жёлтым показано новое положение стены. Проверьте путь к базе.',
                'Yellow shows the new wall position. Keep the dock accessible.',
              )
            : points.length === 2
              ? t(
                  'Жёлтым показано новое ограничение. Не перекрывайте путь к базе.',
                  'New restriction in yellow. Keep the path to the dock clear.',
                )
              : kind === 'zone'
                ? t('Укажите два противоположных угла зоны.', 'Choose two opposite corners of the zone.')
                : t(
                    'Перетащите красную стену или укажите две точки для новой.',
                    'Drag a red wall or select two points for a new one.',
                  )
    paint()
  }
  function resetDrawing() {
    points = []
    dragging = false
    grab = null
    wallIndex = -1
  }
  function nearbyWall([x, y]) {
    const tolerance = (10 * canvas.width) / canvas.getBoundingClientRect().width / scale
    let best = tolerance,
      index = -1
    snapshot.scene.walls.forEach(([[a, b], [c, d]], i) => {
      const dx = c - a,
        dy = d - b
      const u = Math.max(0, Math.min(1, ((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1)))
      const distance = Math.hypot(x - a - u * dx, y - b - u * dy)
      if (distance < best) {
        best = distance
        index = i
      }
    })
    return index
  }
  function point(e) {
    const r = canvas.getBoundingClientRect()
    const x = Math.round((((e.clientX - r.left) * canvas.width) / r.width - ox) / scale)
    const y = Math.round((((e.clientY - r.top) * canvas.height) / r.height - oy) / scale)
    if (x >= 0 && y >= 0 && x < snapshot.scene.width && y < snapshot.scene.height) return [x, y]
  }
  canvas.onpointerdown = (e) => {
    if (!snapshot?.revision || !idle() || pending || snapshot.revision !== frame?.revision) return
    const p = point(e)
    if (!p) return
    if (points.length === 1) {
      points.push(p)
      dragging = false
    } else {
      resetDrawing()
      if (kind === 'wall') grab = { start: p, index: nearbyWall(p) }
      points = [p]
      dragging = true
      canvas.setPointerCapture(e.pointerId)
    }
    render()
  }
  canvas.onpointermove = (e) => {
    if (!dragging || !snapshot || !e.buttons) return
    const p = point(e)
    if (p && grab?.index >= 0) {
      const dx = p[0] - grab.start[0],
        dy = p[1] - grab.start[1]
      if (wallIndex < 0 && Math.hypot(dx, dy) < 2) return
      const g = snapshot.scene
      const next = g.walls[grab.index].map(([x, y]) => [x + dx, y + dy])
      if (next.some(([x, y]) => x < 0 || y < 0 || x >= g.width || y >= g.height)) return
      wallIndex = grab.index
      points = next
      render()
      return
    }
    if (p && Math.hypot(p[0] - points[0][0], p[1] - points[0][1]) >= 2) {
      points[1] = p
      render()
    }
  }
  canvas.onpointerup = () => {
    dragging = false
    grab = null
  }
  canvas.onpointercancel = () => {
    resetDrawing()
    render()
  }
  for (const [key, text] of Object.entries(labels)) {
    const b = button(text, () => {
      kind = key
      resetDrawing()
      render()
    })
    b.dataset.kind = key
    $('#rrKinds').append(b)
  }
  undo.onclick = () => {
    resetDrawing()
    render()
  }
  save.onclick = async () => {
    const before = snapshot,
      unit = owner
    if (!before?.revision || !idle() || points.length !== 2) return
    const args = { floor: before.floor, revision: before.revision, kind, coords: points.flat() }
    if (wallIndex >= 0) args.wallIndex = wallIndex
    const [x, y, x2, y2] = args.coords
    if (kind === 'zone' ? Math.min(Math.abs(x2 - x), Math.abs(y2 - y)) < 4 : Math.hypot(x2 - x, y2 - y) < 4) {
      note.textContent = t('Минимальный размер 20 см.', 'Minimum size is 20 cm.')
      return
    }
    if (
      !(await window.confirmAction(
        labels[kind],
        wallIndex >= 0
          ? t(
              'Переместить выбранную стену на карте робота? Старое положение будет заменено.',
              'Move this wall on the robot map? Its old position will be replaced.',
            )
          : t(
              'Добавить ограничение на текущую карту робота? Удалить его можно в Roborock.',
              'Add this restriction to the current robot map? Remove it in Roborock.',
            ),
      ))
    )
      return
    if (!idle() || !mapOK() || unit !== owner || before !== snapshot || frame?.revision !== before.revision)
      return
    try {
      await call('rrBarrier', args)
      toast(t('Ограничение подтверждено на карте.', 'Restriction verified on the map.'))
    } catch {
      if (unit === owner) toast(uncertain, 5500)
    }
    if (unit === owner) {
      panel.close()
      frame = null
      await refreshMap(true)
    }
  }
  panel.addEventListener('close', () => {
    snapshot = null
    dragging = false
    resetDrawing()
    ctx.setTransform(1, 0, 0, 1, 0, 0)
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    $('#rrFloors').replaceChildren()
  })
  open.onclick = async () => {
    if (!ready() || !mapOK() || !frame || frame.floor !== data.floor) return toast(changed)
    snapshot = frame
    const before = snapshot
    kind = 'zone'
    resetDrawing()
    panel.showModal()
    const list = $('#rrFloors')
    list.textContent = t('Проверяю этажи…', 'Checking floors…')
    render()
    try {
      const info = await call('rrFloors')
      if (before !== snapshot || !panel.open) return
      if (info.current !== snapshot.floor) {
        panel.close()
        toast(changed)
        return
      }
      list.replaceChildren()
      for (const f of info.floors) {
        const b = button(f.name || t('Этаж ', 'Floor ') + f.id, () => switchFloor(f))
        b.dataset.floor = f.id
        if (f.id === info.current) b.classList.add('selected')
        list.append(b)
      }
      paint()
    } catch {
      if (before === snapshot)
        list.textContent = t(
          'Текущая карта · список этажей недоступен',
          'Current map · floor list unavailable',
        )
    }
  }
  return {
    paint,
    clearFloor,
    barrierAt(type, point, revision) {
      if (!mapOK() || pending || !idle() || !revision || frame?.revision !== revision) return toast(changed)
      open.click()
      if (panel.open && snapshot === frame) {
        kind = type
        points = [point]
        render()
      }
    },
    map(scene, floor, revision) {
      if (!active()) return
      if (owner !== data.unit) paint()
      frame = { scene, floor, revision }
      if (panel.open && snapshot) render()
    },
  }
})()
