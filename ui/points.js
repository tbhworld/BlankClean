// Pick a point only on the current live plan. No motion is sent when placing a pin.
window.pointUI = (() => {
  const t = phrase,
    launch = $('#mapPoint'),
    menu = $('#pointMenu'),
    pin = $('#pointMarker')
  const label = t('Точка на карте', 'Map point')
  const changed = t('Карта изменилась. Укажите точку заново.', 'Map changed. Select the point again.')
  launch.title = label
  launch.setAttribute('aria-label', label)
  launch.setAttribute('aria-expanded', 'false')
  menu.setAttribute('aria-label', label)
  let picking = false,
    picked = null,
    session
  const canEdit = (k) =>
    data.cloud &&
    data.floorSaved &&
    !demo &&
    atlas.floorPlan?.editable?.includes(k) &&
    supports(k === 'walls' ? 'setWalls' : 'setRestricted')
  const ready = () =>
    atlas.pointReady && (supports('zone') || supports('goto') || canEdit('walls') || canEdit('restricted'))
  const identity = () => [version, data.unit, modelId(), demo, data.floor, atlas.floorPlan?.stamp].join(':')
  const valid = () => ready() && session === identity()
  const idle = () =>
    online &&
    !armed &&
    !authBusy &&
    !busy &&
    !awaiting &&
    !mapBusy &&
    !data.faults?.length &&
    [1, 2, 9].includes(data.status)
  const close = () => {
    menu.hidden = pin.hidden = true
    launch.setAttribute('aria-expanded', 'false')
    $('#map').classList.remove('pickingPoint')
    picking = false
    picked = null
    menu.replaceChildren()
  }
  function sync() {
    launch.hidden = !ready()
    if (!menu.hidden && !valid()) close()
    for (const b of menu.querySelectorAll('[data-idle]')) b.disabled = !idle()
  }
  function button(text, glyph, action, id) {
    const b = document.createElement('button')
    b.type = 'button'
    if (id) b.id = id
    b.innerHTML = icon(glyph)
    b.append(text)
    b.onclick = () => {
      if (valid()) return action()
      close()
      toast(changed)
    }
    return b
  }
  function head(name) {
    const row = document.createElement('div')
    const h = document.createElement('strong')
    h.textContent = name
    const end = button('', 'x', close)
    end.title = t('Закрыть', 'Close')
    end.setAttribute('aria-label', end.title)
    row.append(h, end)
    menu.replaceChildren(row)
    menu.hidden = false
    launch.setAttribute('aria-expanded', 'true')
  }
  function hint(text) {
    const note = document.createElement('small')
    note.textContent = text
    menu.append(note)
  }
  // Local favourites are scoped by robot, level and grid. No pixels or credentials are stored.
  const storage = () => 'bc.points.' + (demo ? 'demo.' + modelId() : data.unit)
  function planKey(g) {
    let h = 2166136261
    const content = JSON.stringify([
      data.floor,
      g.mm,
      g.bounds,
      g.width,
      g.height,
      g.blocks,
      g.restricted,
      g.walls,
    ])
    for (let i = 0; i < content.length; i++) h = Math.imul(h ^ content.charCodeAt(i), 16777619)
    return (h >>> 0).toString(36)
  }
  function favorites() {
    try {
      return JSON.parse(localStorage.getItem(storage()) || '[]')
        .filter(
          (v) =>
            v &&
            typeof v.name === 'string' &&
            Array.isArray(v.point) &&
            v.point.length === 2 &&
            v.point.every(Number.isInteger),
        )
        .slice(0, 30)
    } catch {
      return []
    }
  }
  function store(items) {
    try {
      localStorage.setItem(storage(), JSON.stringify(items))
      return true
    } catch {
      toast(t('Не удалось сохранить точки', 'Could not save points'))
      return false
    }
  }
  function choose() {
    close()
    window.worldUI?.close()
    session = identity()
    picking = true
    $('#map').classList.add('pickingPoint')
    head(label)
    hint(
      t('Нажмите на пол или вызовите меню правой кнопкой мыши.', 'Click the floor or right-click the map.'),
    )
    const items = favorites(),
      key = planKey(atlas.floorPlan)
    for (const [i, v] of items.entries()) {
      const row = document.createElement('div')
      const pick = button(v.name, 'map-pin', () => show(v.point, null, v.name))
      if (key !== v.plan) {
        pick.disabled = true
        pick.title = changed
      }
      const del = button('', 'trash-2', () => {
        items.splice(i, 1)
        if (store(items)) choose()
      })
      del.title = t('Удалить', 'Delete') + ' · ' + v.name
      del.setAttribute('aria-label', del.title)
      row.append(pick, del)
      menu.append(row)
    }
  }
  function save(point, name) {
    const input = document.createElement('input')
    input.maxLength = 36
    input.value = name
    input.placeholder = t('Например, у стола', 'e.g. Dining table')
    input.setAttribute('aria-label', t('Название точки', 'Point name'))
    const add = button(
      t('Сохранить', 'Save'),
      'plus',
      () => {
        const title = input.value.trim()
        if (!title) return input.focus()
        const items = favorites(),
          plan = planKey(atlas.floorPlan)
        if (items.length >= 30) return toast(t('Сохранено 30 точек', '30 saved points'))
        if (store([{ name: title, plan, point }, ...items])) choose()
      },
      'pointSave',
    )
    input.onkeydown = (e) => {
      if (e.key === 'Enter') add.click()
    }
    head(t('В избранное', 'Add to favorites'))
    menu.append(input, add)
    hint(
      t(
        'Только на этом компьютере. При изменении плана выберите точку заново.',
        'Stored on this computer. Select a new point if the layout changes.',
      ),
    )
    input.focus()
    input.select()
  }
  async function go(point) {
    const unit = data.unit,
      epoch = version,
      floor = data.floor,
      revision = atlas.floorPlan.stamp
    if (!idle() || !supports('goto') || !revision || data.provider !== 'roborock' || !data.cloud) return
    if (
      !(await confirmAction(
        t('Поехать в выбранную точку?', 'Drive to this point?'),
        t(
          'Робот начнёт движение без уборки. Убедитесь, что путь свободен.',
          'The robot will move without cleaning. Check that the path is clear.',
        ),
      ))
    )
      return
    if (
      !valid() ||
      picked !== point ||
      !idle() ||
      unit !== data.unit ||
      epoch !== version ||
      revision !== atlas.floorPlan.stamp ||
      floor !== data.floor ||
      !data.cloud ||
      !supports('goto')
    )
      return toast(changed)
    close()
    busy = true
    commandCycle++
    update()
    try {
      await invoke('roborock_tool', {
        unit,
        op: 'rrTarget',
        args: { kind: 'goto', coords: point, floor, revision },
      })
      toast(tr('Команда принята. Проверьте движение робота.'))
    } catch (e) {
      toast(localizedError(e))
    } finally {
      busy = false
      update()
      if (epoch === version) poll(false, true)
    }
  }
  function show(point, event, saved) {
    if (!ready()) return close()
    if (!point)
      return toast(t('Карта загружается. Выберите точку ещё раз.', 'Map is loading. Select the point again.'))
    const g = atlas.floorPlan
    const [x, y] = point.map(Math.round)
    const cell = g.blocks.find(([u, v, w, h]) => x >= u && x < u + w && y >= v && y < v + h)
    const blocked = (g.restricted || []).some((poly) => {
      const xx = poly.map((p) => p[0]),
        yy = poly.map((p) => p[1])
      return x >= Math.min(...xx) && x <= Math.max(...xx) && y >= Math.min(...yy) && y <= Math.max(...yy)
    })
    if (!cell || cell[4] < 0 || blocked) {
      if (!picking) close()
      return toast(t('Выберите доступный участок пола', 'Choose a reachable floor area'))
    }
    close()
    window.worldUI?.close()
    session = identity()
    picked = [x, y]
    const pt = picked
    const room = data.rooms?.find((r) => r.id === cell[4])?.name
    head(saved || room || label)
    event ??= atlas.projectPoint(pt)
    if (event) {
      const r = $('#map').getBoundingClientRect()
      const px = event.clientX - r.left,
        py = event.clientY - r.top
      pin.style.left = px + 'px'
      pin.style.top = py + 'px'
      menu.classList.toggle('onLeft', px > r.width / 2)
      pin.hidden = px < 15 || px > r.width - 15 || py < 110 || py > r.height - 60
    }
    const add = (name, glyph, fn, id, requireIdle = false) => {
      const b = button(name, glyph, fn, id)
      if (requireIdle) {
        b.dataset.idle = ''
        b.disabled = !idle()
      }
      menu.append(b)
    }
    if (supports('goto') && data.provider === 'roborock' && !pin.hidden)
      add(t('Поехать сюда', 'Go here'), 'navigation', () => go(pt), 'pointGo', true)
    if (supports('zone')) {
      add(
        t('Убрать вокруг', 'Clean around here'),
        'crosshair',
        () => {
          close()
          atlas.previewPointZone(pt)
        },
        'pointSpot',
      )
      add(
        t('Выделить зону', 'Draw a zone'),
        'square-dashed',
        () => {
          close()
          $('#zone').click()
        },
        'pointZone',
      )
    }
    for (const [kind, k, name] of [
      ['wall', 'walls', t('Виртуальная стена', 'Virtual wall')],
      ['zone', 'restricted', t('Запретная зона', 'No-go zone')],
    ]) {
      const rr = data.provider === 'roborock' && !!g.stamp && !$('#rrPlan').hidden
      if (rr || canEdit(k))
        add(
          name,
          kind === 'wall' ? 'minus' : 'square',
          () => {
            close()
            if (rr) rrPanelUI.barrierAt(kind, pt, g.stamp)
            else markings.open(k)
          },
          'point-' + kind,
          true,
        )
    }
    if (!saved) add(t('В избранное', 'Add to favorites'), 'plus', () => save(pt, room || ''), 'pointFavorite')
    hint(t('Сначала проверьте точку и границы зоны.', 'Check the point and zone boundaries first.'))
  }
  function pick(e) {
    if (!ready()) return
    e.preventDefault()
    e.stopPropagation()
    show(atlas.pointAt(e), e)
  }
  for (const node of [$('#arena'), $('#viewport')]) {
    node.addEventListener('contextmenu', pick, true)
    node.addEventListener(
      'pointerdown',
      (e) => {
        if (!picking && !menu.hidden && e.button === 0) close()
        if (picking && e.button === 0) e.stopPropagation()
      },
      true,
    )
    node.addEventListener(
      'click',
      (e) => {
        if (picking) pick(e)
      },
      true,
    )
    node.addEventListener('wheel', close, { passive: true })
  }
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && !$('dialog[open]')) close()
  })
  document.addEventListener(
    'pointerdown',
    (e) => {
      if (
        !menu.hidden &&
        !menu.contains(e.target) &&
        !launch.contains(e.target) &&
        !e.target.closest('#viewport,#arena,dialog')
      )
        close()
    },
    true,
  )
  launch.onclick = () => (menu.hidden ? choose() : close())
  window.addEventListener('resize', close)
  return { sync, close }
})()
