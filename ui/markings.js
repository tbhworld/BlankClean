const markings = (() => {
  const t = (ru, en) => (bcLanguage === 'ru' ? ru : en)
  const el = (id) => document.getElementById(id)
  const panel = el('markingPanel'), launcher = el('editMarkings')
  const canvas = svg('svg', { id: 'markingCanvas', 'aria-hidden': true })
  const active = () => panel.hidden === false
  const layer = el('markingLayer'), select = el('markingItem'), mode = el('carpetMode')
  const add = el('markingAdd'), remove = el('markingDelete'), undo = el('markingUndo')
  const note = el('markingNote'), save = el('markingSave')
  const roomList = el('markingRooms')
  const toolsRow = panel.querySelector('.markingTools')
  const icons = {
    roomSettings: 'settings-2', roomOrder: 'list-checks',
    mergeRooms: 'layers-2', splitRoom: 'panels-top-left', carpets: 'grid-2x2', thresholds: 'scan-line',
    walls: 'route', restricted: 'square-dashed', dry: 'droplet-off',
  }
  const names = {
    roomSettings: t('Настройки комнат', 'Room settings'),
    roomName: t('Имя и тип', 'Name and type'),
    roomOrder: t('Порядок уборки', 'Cleaning order'),
    mergeRooms: t('Объединить', 'Merge rooms'),
    splitRoom: t('Разделить', 'Split room'),
    carpets: t('Ковры', 'Carpets'),
    thresholds: t('Пороги', 'Thresholds'),
    walls: t('Виртуальные стены', 'Virtual walls'),
    restricted: t('Запретные зоны', 'No-go zones'),
    dry: t('Без влажной уборки', 'No-mop zones'),
  }
  const colors = { carpets: '#7554c8', thresholds: '#008b82', walls: '#ec4644', restricted: '#ec4644', dry: '#e98913' }
  const colorFor = kind => kind === 'splitRoom' ? '#f57924' : colors[kind]
  const action = (key) => colors[key] == null ? key : 'set' + key[0].toUpperCase() + key.slice(1)
  const same = (a, b) => JSON.stringify(a) === JSON.stringify(b)
  const isLine = (pts) => pts.length === 2 || (same(pts[0], pts[3]) && same(pts[1], pts[2]))
  const max = () => key === 'carpets' ? 20 : 10
  const flat = svg('svg', { class: 'floorMarkings', 'aria-hidden': true })
  const roomHits = svg('svg', { class: 'roomHits', 'aria-hidden': true })
  let source, unit, epoch, floor, key, items, selectedIndex, adding, drag, saving = false
  let rooms, geometry, chosen, pan
  let pending = false, retriesLeft = 0, quickPending = null
  const history = []
  const title = t('Редактор карты', 'Map editor')
  el('markingTitle').textContent = launcher.title = title
  launcher.setAttribute('aria-label', title)
  launcher.querySelector('span').textContent = t('Редактор', 'Edit map')
  layer.setAttribute('aria-label', t('Инструменты', 'Tools'))
  select.setAttribute('aria-label', t('Объект', 'Object'))
  add.querySelector('span').textContent = t('Добавить', 'Add')
  add.setAttribute('aria-label', add.querySelector('span').textContent)
  for (const [button, label] of [
    [undo, t('Отменить действие', 'Undo')], [remove, t('Удалить', 'Delete')],
    [el('markingPan'), t('Перемещать карту', 'Pan map')],
  ]) {
    button.title = label
    button.setAttribute('aria-label', label)
  }
  const labels = el('carpetSettings').querySelectorAll('span')
  labels[0].textContent = t('Уборка', 'Cleaning')
  labels[1].textContent = t('Усиление', 'Boost')
  labels[2].textContent = t('Два прохода', 'Two passes')
  const modes = [t('Общие настройки', 'Use global settings'), tr('Автоматически'),
    tr('Объехать'), t('Только проход', 'Pass through only'), tr('Игнорировать')]
  modes.forEach((name, i) => mode.add(new Option(name, i - 1)))

  function svg(tag, attrs) {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag)
    for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v)
    return node
  }
  function shape(root, kind, item, index, active) {
    const pts = item.points || item, color = colorFor(kind), line = isLine(pts)
    const attrs = {
      points: (line ? pts.slice(0, 2) : pts).join(' '),
      fill: line ? 'none' : color, 'fill-opacity': active ? 0.46 : 0.24,
      stroke: color, 'stroke-width': line ? 5 : active ? 3 : 1.8,
      'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'vector-effect': 'non-scaling-stroke',
    }
    if (kind === 'carpets') attrs['stroke-dasharray'] = '6 3'
    if (index != null) attrs['data-index'] = index
    root.append(svg(line ? 'polyline' : 'polygon', attrs))
    if (line && index != null) {
      root.append(svg('polyline', { ...attrs, stroke: 'transparent', 'stroke-width': 20 }))
    }
  }
  function viewBox(scene) {
    const pad = scene.pngPadding || 0
    return [-pad, -pad, scene.width + pad * 2, scene.height + pad * 2].join(' ')
  }
  // Match the PNG's contain fit. The common plane handles zoom, rotation and pan.
  function syncRoomHits(scene, visible) {
    if (!visible || !isHomeCloud(data.provider) || !supports('rooms') || !data.rooms?.length ||
        !scene?.blocks?.length || scene.offline || !Number.isInteger(scene.floor) ||
        scene.floor !== data.floor || !data.cloud || !mapSrc) {
      roomHits.remove()
      return
    }
    // mapView replaces the image and its overlays on a new frame or room selection.
    if (roomHits.isConnected) return
    const paths = new Map(data.rooms.map(room => [room.id, []]))
    for (const [x, y, w, h, id] of scene.blocks) {
      if (id > 0) paths.get(id)?.push(`M${x} ${y}h${w}v${h}h-${w}Z`)
    }
    roomHits.setAttribute('viewBox', viewBox(scene))
    roomHits.replaceChildren()
    for (const [id, blocks] of paths) {
      if (!blocks.length) continue
      const path = svg('path', { d: blocks.join(''), 'data-room': id })
      path.classList.toggle('chosen', some && selected.includes(id))
      roomHits.append(path)
    }
    el('plane').append(roomHits)
  }
  function sync(scene, tilted, live, ground = true) {
    syncRoomHits(scene, live && !tilted && !active())
    if (active()) {
      if (live === false || data.unit !== unit || version !== epoch || offline.active || demo) reset()
      else {
        if (drag == null) draw()
        return
      }
    }
    const editable = roomOptions(scene).length > 0 || roomTools(scene).length > 0 || scene?.editable?.some((k) => names[k] && supports(action(k)))
    launcher.hidden = !(live && editable && data.floorSaved && data.cloud && !scene.offline)
    if (tilted || live === false || (ground === false && scene?.vectorMarkings !== true) || (scene?.carpets == null && scene?.thresholds == null)) {
      flat.remove()
      return
    }
    if (flat.parentNode === el('plane') && flat.dataset.ground === String(ground)) return
    flat.dataset.ground = String(ground)
    flat.setAttribute('viewBox', viewBox(scene))
    flat.replaceChildren()
    const keys = scene.offline || scene.vectorMarkings ? Object.keys(colors) : ['carpets', 'thresholds']
    for (const kind of keys) {
      if (ground === false && (kind === 'carpets' || kind === 'thresholds')) continue
      for (const item of scene[kind] || []) shape(flat, kind, item)
    }
    el('plane').append(flat)
  }

  function roomTools(scene) {
    if (scene?.blocks?.length > 0 && data.rooms?.length > 0 && profile()?.controls?.roomEditor) {
      return ['mergeRooms', 'splitRoom'].filter(op =>
        supports(op) && (op === 'mergeRooms' ? data.rooms.length > 1 : data.rooms.length < 15))
    }
    return []
  }
  const details = el('markingDetails'), fields = el('markingFields'), fill = el('markingFill')
  const tabs = el('markingTabs'), back = el('markingBack')
  const settingsMode = () => key === 'roomSettings' || key === 'roomName'
  const reshaping = () => key === 'mergeRooms' || key === 'splitRoom'
  const roomMode = () => settingsMode() || key === 'roomOrder' || reshaping()
  const roomSnapshot = () => (data.rooms || []).map(({ id, name, neighbors, category, count, mode, wind, water, drag, order }) =>
    ({ id, name, neighbors, category, count, mode, wind, water, drag, order })).sort((a, b) => a.id - b.id)
  const roomNames = () => chosen.map(id => geometry.regions.get(id).name).join(' → ')
  const roomFields = () => profile().controls.roomFields
  const preferences = list => Object.fromEntries(list.map(room => [room.id, roomFields().read(room)]))
  function savedOrder(list) {
    const positions = list.map(room => room.order)
    if (positions.some(n => Number.isInteger(n) === false || n < 0) || new Set(positions).size !== list.length) return []
    return [...list].sort((a, b) => a.order - b.order).map(room => room.id)
  }
  let drafts, identity
  const changedRooms = () => rooms.filter(room => same(drafts[room.id], roomFields().read(room)) === false)
  const missing = (setting, n) => profile().writes[setting]?.includes(n) !== true
  const incomplete = (list = rooms, settings = drafts) => list.filter(room =>
    Object.entries(settings[room.id]).some(([setting, n]) => missing(setting, n)))
  const dirty = () => {
    if (key === 'roomSettings') return changedRooms().length > 0
    if (key === 'roomName') {
      if (identity == null) return false
      const room = geometry.regions.get(chosen[0])
      const { name, category } = identity()
      return name !== room.name || category !== Number(room.category ?? 0)
    }
    if (key === 'roomOrder') return chosen.length > 0 && same(chosen, savedOrder(rooms)) === false
    return roomMode() ? chosen.length > 0 : same(items, source[key]) === false
  }
  function ready() {
    if (key === 'mergeRooms') return geometry.connected(chosen)
    if (key === 'splitRoom') return items.length === 1 && geometry.crosses(chosen[0], items[0])
    if (key === 'roomOrder') return chosen.length === rooms.length && dirty()
    if (key === 'roomSettings') return dirty() && incomplete().length === 0
    if (key === 'roomName') return dirty() && identity().name.length > 0 && identity().category != null
    return dirty()
  }
  back.querySelector('span').textContent = t('Инструменты', 'Tools')
  fill.textContent = t('Заполнить пропуски по типу комнат', 'Fill missing settings by room type')
  tabs.children[0].textContent = t('Уборка', 'Cleaning')
  tabs.children[1].textContent = t('Имя и тип', 'Name and type')
  async function changeDetails(next, id) {
    if (pending || saving || await discard() === false || active() === false) return
    loadLayer(next, id)
  }
  back.onclick = () => changeDetails('roomSettings')
  for (const tab of tabs.children) {
    tab.onclick = () => {
      if (tab.dataset.tool !== key) changeDetails(tab.dataset.tool, chosen[0])
    }
  }
  function fillMissing(list, settings) {
    for (const room of list) {
      const defaults = roomFields().recommended(Number(room.category))
      const current = settings[room.id]
      for (const [setting, n] of Object.entries(current)) {
        if (missing(setting, n)) current[setting] = defaults[setting]
      }
    }
  }
  fill.onclick = () => {
    remember()
    fillMissing(incomplete(), drafts)
    showDetails()
    render()
  }
  function showDetails() {
    fields.replaceChildren()
    fields.oninput = fields.onchange = identity = null
    const visible = settingsMode() && chosen.length > 0
    details.hidden = back.hidden = visible === false
    layer.hidden = el('markingTitle').hidden = visible
    if (visible === false) return
    const room = geometry.regions.get(chosen[0])
    for (const tab of tabs.children) {
      tab.hidden = supports(tab.dataset.tool) === false
      tab.classList.toggle('selected', key === tab.dataset.tool)
      tab.setAttribute('aria-pressed', key === tab.dataset.tool)
    }
    if (key === 'roomName') {
      identity = roomFields().identity(fields, room)
      fields.oninput = fields.onchange = render
    } else {
      const read = roomFields().preferences(fields, drafts[room.id])
      fields.onchange = () => {
        const next = read()
        if (same(drafts[room.id], next)) return
        remember()
        drafts[room.id] = next
        render()
      }
    }
    fields.scrollTop = 0
  }
  function choose(id) {
    if (saving || drag || pending) return
    if (pan) {
      pan = false
      syncPan()
    }
    if (settingsMode()) {
      if (chosen[0] === id) return
      if (key === 'roomName') return changeDetails(key, id)
      chosen = [id]
      showDetails()
      render()
      return
    }
    remember()
    if (key === 'mergeRooms' || key === 'roomOrder') {
      chosen = chosen.includes(id) ? chosen.filter(other => other !== id) : [...chosen, id]
    } else {
      chosen = chosen.includes(id) ? [] : [id]
      items = []
      selectedIndex = -1
      adding = chosen.length > 0
    }
    render()
  }
  function drawRooms(scale) {
    const labels = svg('g', { 'pointer-events': 'none' })
    const occupied = []
    const order = key === 'roomOrder' && chosen.length === 0 ? savedOrder(rooms) : chosen
    for (const room of geometry.regions.values()) {
      if (room.area === 0) continue
      const active = chosen.includes(room.id)
      room.shape.setAttribute('fill', active ? '#1275ef' : 'white')
      room.shape.setAttribute('fill-opacity', active ? 0.55 : 0.04)
      canvas.append(room.shape)
      if (items.length) continue
      const [x, y] = room.center
      if (key === 'roomOrder' && order.includes(room.id)) {
        const badge = svg('g', { transform: `translate(${x} ${y}) rotate(${-flatAngle}) scale(${1 / scale})` })
        badge.append(svg('circle', { r: 13, fill: active ? '#096ce0' : '#485e77', stroke: 'white', 'stroke-width': 2 }))
        const number = svg('text', { 'text-anchor': 'middle', 'dominant-baseline': 'central',
          'font-size': 14, 'font-weight': 700, fill: 'white', 'data-position': room.id })
        number.textContent = order.indexOf(room.id) + 1
        badge.append(number)
        labels.append(badge)
        continue
      }
      const name = room.name.length > 18 ? room.name.slice(0, 17) + '…' : room.name
      const radius = (name.length * 4 + 10) / scale
      if (occupied.some(label => Math.abs(x - label.x) < radius + label.radius && Math.abs(y - label.y) < 20 / scale)) continue
      occupied.push({ x, y, radius })
      const text = svg('text', {
        x, y, transform: `rotate(${-flatAngle} ${x} ${y})`, 'text-anchor': 'middle', 'dominant-baseline': 'central',
        fill: active ? 'white' : '#203852', 'font-size': 13 / scale, 'font-weight': 600,
        stroke: active ? '#146bd6' : '#e5eef7', 'stroke-width': 3 / scale, 'paint-order': 'stroke',
      })
      text.textContent = (active ? '✓ ' : '') + name
      labels.append(text)
    }
    if (items.length === 0) canvas.append(labels)
    else if (ready()) {
      const [[x, y], [u, v]] = items[0]
      const angle = Math.atan2(v - y, u - x) * 180 / Math.PI
      const span = source.width + source.height
      const half = svg('clipPath', { id: 'markingHalf' })
      half.append(svg('rect', {
        x: -span, y: 0, width: 2 * span, height: span,
        transform: `translate(${x + 0.5} ${y + 0.5}) rotate(${angle})`,
      }))
      canvas.append(half, svg('path', {
        d: geometry.regions.get(chosen[0]).path, fill: '#0ca18a', 'fill-opacity': 0.58, 'clip-path': 'url(#markingHalf)',
      }))
    }
  }
  function draw() {
    canvas.replaceChildren()
    const matrix = canvas.getScreenCTM()
    if (matrix == null) return
    const scale = Math.hypot(matrix.a, matrix.b)
    if (scale <= 0) return
    if (roomMode()) drawRooms(scale)
    else {
      for (const kind of Object.keys(colors)) {
        if (kind === key) continue
        for (const item of source[kind] || []) shape(canvas, kind, item)
      }
    }
    const overlay = svg('g', { transform: key === 'splitRoom' ? 'translate(.5 .5)' : 'translate(0 0)' })
    canvas.append(overlay)
    items.forEach((item, index) => shape(overlay, key, item, index, index === selectedIndex))
    const item = items[selectedIndex]
    if (item == null || adding) return
    const pts = item.points || item
    const radius = (matchMedia('(pointer: coarse)').matches ? 9 : 7) / scale
    const handles = isLine(pts) ? pts.slice(0, 2) : pts
    handles.forEach(([cx, cy], i) => overlay.append(svg('circle', {
      cx, cy, r: radius, fill: 'white', stroke: colorFor(key), 'stroke-width': 2,
      'vector-effect': 'non-scaling-stroke', 'data-index': selectedIndex, 'data-handle': i,
    })))
  }
  function roomHint() {
    if (key === 'roomOrder') {
      if (chosen.length === 0) return t('Нажимайте на комнаты в нужном порядке. Первое нажатие начнёт новую очередь.',
        'Tap rooms in cleaning order. The first tap starts a new sequence.')
      if (chosen.length === rooms.length) return dirty() ? roomNames() : t('Этот порядок уже сохранён.', 'This order is already saved.')
      return chosen.length + ' / ' + rooms.length + t(' · Выберите остальные комнаты. Повторное нажатие убирает номер.',
        ' · Choose the remaining rooms. Tap again to remove a number.')
    }
    if (settingsMode()) {
      if (chosen.length === 0) return t('Выберите комнату на карте, чтобы изменить её настройки.', 'Select a room on the map to edit its settings.')
      if (key === 'roomName') return t('Имя и тип сохраняются отдельно от режима уборки.', 'Name and type are saved separately from cleaning settings.')
      const count = incomplete().length
      if (count) return t('Неполные настройки комнат · ', 'Rooms with missing settings · ') + count
      const changed = changedRooms()
      return changed.length ? t('Изменено комнат · ', 'Rooms changed · ') + changed.length
        : t('Выберите параметры уборки для этой комнаты.', 'Choose cleaning settings for this room.')
    }
    if (key === 'mergeRooms') {
      if (rooms.some(r => chosen.includes(r.id) && Array.isArray(r.neighbors) === false))
        return t('На карте нет данных о смежности комнат.', 'Room adjacency is missing from the map.')
      if (chosen.length < 2) return t('Нажмите на две или больше соседних комнат.', 'Tap two or more adjoining rooms.')
      if (ready() === false) return t('Выберите комнаты с общей границей.', 'Choose rooms that share a boundary.')
      return roomNames()
    }
    if (chosen.length === 0) return t('Нажмите на комнату, которую хотите разделить.', 'Tap the room you want to split.')
    if (items.length === 0) return t('Проведите линию через комнату. Продлим её до стен.', 'Draw a line across the room. It will extend to the walls.')
    return ready() ? t('Потяните за концы линии, чтобы уточнить границу.', 'Drag the endpoints to adjust the boundary.')
      : t('Линия должна пересекать всю выбранную комнату.', 'The line must cross the whole selected room.')
  }
  function render() {
    undo.disabled = key === 'roomName' ? dirty() === false : history.length === 0
    fill.hidden = key !== 'roomSettings' || incomplete().length === 0
    save.disabled = ready() === false
    save.textContent = roomMode() ? profile().controls.tools[key] : t('Сохранить на роботе', 'Save to robot')
    select.hidden = add.hidden = remove.hidden = roomMode()
    roomList.hidden = roomMode() === false
    el('carpetSettings').hidden = key !== 'carpets' || selectedIndex < 0 || adding
    canvas.classList.toggle('picking', roomMode() && (key !== 'splitRoom' || chosen.length === 0))
    if (roomMode()) {
      const order = key === 'roomOrder' && chosen.length === 0 ? savedOrder(rooms) : chosen
      for (const button of roomList.children) {
        const id = Number(button.dataset.room)
        const position = key === 'roomOrder' ? order.indexOf(id) + 1 : 0
        button.textContent = (position ? position + '. ' : '') + geometry.regions.get(id).name
        button.setAttribute('aria-pressed', chosen.includes(id))
      }
      if (settingsMode() && chosen.length) {
        const current = roomList.querySelector('[aria-pressed=true]')
        if (current) roomList.scrollLeft = current.offsetLeft - roomList.offsetLeft - (roomList.clientWidth - current.offsetWidth) / 2
      }
      note.textContent = roomHint()
      draw()
      return
    }
    const item = items[selectedIndex]
    select.replaceChildren(...items.map((_, i) => new Option((i + 1) + ' / ' + items.length, i)))
    if (items.length === 0) select.add(new Option('—'))
    select.disabled = items.length === 0
    select.selectedIndex = Math.max(0, selectedIndex)
    remove.disabled = item == null
    add.setAttribute('aria-pressed', adding)
    add.disabled = items.length >= max()
    mode.value = item?.prefer?.[0] ?? -1
    for (const [id, i] of [['carpetBoost', 1], ['carpetTwice', 2]]) {
      el(id).checked = item?.prefer?.[i] === 1
      el(id).parentNode.hidden = mode.value !== '0'
    }
    note.textContent = adding
      ? (key === 'walls' || key === 'thresholds'
        ? t('Проведите линию на карте.', 'Draw a line on the map.')
        : t('Потяните по диагонали, чтобы выделить прямоугольник.', 'Drag diagonally to draw a rectangle.'))
      : t('Перетащите объект или потяните за белые точки. ', 'Drag an item or its white handles. ') +
        items.length + ' / ' + max()
    draw()
  }
  function loadLayer(next, roomId) {
    key = next
    for (const button of layer.children) button.setAttribute('aria-pressed', button.dataset.layer === key)
    chosen = settingsMode() && geometry.regions.has(roomId) ? [roomId] : []
    drafts = key === 'roomSettings' ? preferences(rooms) : null
    showDetails()
    items = roomMode() ? [] : structuredClone(source[key])
    history.length = 0
    selectedIndex = items.length ? 0 : -1
    adding = roomMode() === false && items.length === 0
    pan = false
    syncPan()
    render()
  }
  function syncPan() {
    el('markingPan').setAttribute('aria-pressed', pan)
    canvas.classList.toggle('panning', pan)
  }
  el('markingPan').onclick = () => {
    pan = pan === false
    syncPan()
  }
  function remember() {
    history.push({ items: structuredClone(items), selectedIndex, chosen, adding, drafts: structuredClone(drafts) })
    if (history.length > 50) history.shift()
  }
  function revert() {
    const last = history.pop()
    chosen = last.chosen
    items = last.items
    selectedIndex = last.selectedIndex
    adding = last.adding
    drafts = last.drafts
    if (settingsMode()) showDetails()
    render()
  }
  undo.onclick = () => {
    if (key === 'roomName') {
      showDetails()
      render()
    } else if (drag == null && history.length) revert()
  }
  select.onchange = () => {
    selectedIndex = select.selectedIndex
    adding = false
    render()
  }
  add.onclick = () => {
    adding = items.length === 0 || adding === false
    render()
  }
  remove.onclick = () => {
    remember()
    items.splice(selectedIndex, 1)
    selectedIndex = Math.min(selectedIndex, items.length - 1)
    adding = items.length === 0
    render()
  }
  mode.onchange = () => {
    remember()
    const n = Number(mode.value)
    items[selectedIndex].prefer = n < 0 ? null : [n, n === 0 && data.boost ? 1 : 0, n === 0 && data.deep ? 1 : 0, items[selectedIndex].prefer?.[3] ?? 0]
    render()
  }
  for (const [id, i] of [['carpetBoost', 1], ['carpetTwice', 2]]) {
    el(id).onchange = () => {
      remember()
      items[selectedIndex].prefer[i] = el(id).checked ? 1 : 0
      render()
    }
  }
  function pointer(event) {
    const { x, y } = new DOMPoint(event.clientX, event.clientY).matrixTransform(canvas.getScreenCTM().inverse())
    if (key === 'splitRoom') return [clamp(Math.floor(x), 0, source.width - 1), clamp(Math.floor(y), 0, source.height - 1)]
    return [Math.round(x), Math.round(y)]
  }
  const clamp = (n, low, high) => Math.min(high, Math.max(low, n))
  function rect([x, y], [a, b]) {
    const l = Math.min(x, a), r = Math.max(x, a), top = Math.min(y, b), bottom = Math.max(y, b)
    return [[l, top], [r, top], [r, bottom], [l, bottom]]
  }
  function reshape(end) {
    const { start, original, handle } = drag
    if (adding) {
      if (key === 'walls' || key === 'splitRoom') return [start, end]
      if (key === 'thresholds') return [start, end, end, start]
      return rect(start, end)
    }
    if (handle == null) {
      const shifts = end.map((n, i) => {
        const axis = original.map((p) => p[i])
        return clamp(n - start[i], -Math.min(...axis), (i ? source.height : source.width) - 1 - Math.max(...axis))
      })
      return original.map(([x, y]) => [x + shifts[0], y + shifts[1]])
    }
    const pts = structuredClone(original)
    if (isLine(pts)) {
      if (pts.length === 4) pts[3 - handle] = end
    } else {
      for (const neighbor of [(handle + 1) % 4, (handle + 3) % 4]) {
        for (const axis of [0, 1]) {
          if (pts[neighbor][axis] === pts[handle][axis]) pts[neighbor][axis] = end[axis]
        }
      }
    }
    pts[handle] = end
    return pts
  }
  canvas.onpointerdown = (event) => {
    if (event.button !== 0 || drag || saving || pending) return
    if (pan || event.shiftKey) return
    event.stopPropagation()
    if (roomMode() && (key !== 'splitRoom' || chosen.length === 0)) {
      if (event.target.dataset.room != null) choose(Number(event.target.dataset.room))
      return
    }
    const start = pointer(event)
    if (adding && (start[0] < 0 || start[1] < 0 || start[0] >= source.width || start[1] >= source.height)) return
    const { index, handle } = event.target.dataset
    if (adding === false && index == null && key !== 'splitRoom') return
    remember()
    if (key === 'splitRoom' && index == null) {
      items = []
      adding = true
    }
    selectedIndex = adding ? items.length : Number(index)
    const item = items[selectedIndex]
    drag = {
      start, pointer: event.pointerId, tappedRoom: event.target.dataset.room, original: item?.points || item,
      handle: handle == null ? null : Number(handle),
    }
    canvas.setPointerCapture(event.pointerId)
    toolsRow.inert = el('carpetSettings').inert = true
    if (adding) {
      const pts = reshape(start)
      items.push(key === 'carpets' ? { points: pts, prefer: null } : pts)
    }
    draw()
  }
  canvas.onpointermove = (event) => {
    if (drag?.pointer !== event.pointerId) return
    const [x, y] = pointer(event)
    const pts = reshape([clamp(x, 0, source.width - 1), clamp(y, 0, source.height - 1)])
    if (key === 'carpets') items[selectedIndex].points = pts
    else items[selectedIndex] = pts
    draw()
  }
  canvas.onpointerup = (event) => {
    if (drag?.pointer !== event.pointerId) return
    canvas.onpointermove(event)
    const { tappedRoom } = drag
    drag = null
    toolsRow.inert = el('carpetSettings').inert = false
    const item = items[selectedIndex], pts = item.points || item
    if (same(pts[0], pts[1]) || (key !== 'thresholds' && pts.length === 4 && same(pts[1], pts[2]))) {
      revert()
      if (key === 'splitRoom' && tappedRoom != null && Number(tappedRoom) !== chosen[0]) choose(Number(tappedRoom))
      return
    }
    if (key === 'splitRoom') items[0] = geometry.extend(chosen[0], pts)
    if (same(history.at(-1).items, items)) history.pop()
    adding = false
    render()
  }
  canvas.onlostpointercapture = (event) => {
    if (drag?.pointer === event.pointerId) {
      drag = null
      toolsRow.inert = el('carpetSettings').inert = false
      revert()
    }
  }
  new ResizeObserver(() => {
    if (active() && source) draw()
  }).observe(canvas)

  const discard = () => pending || dirty() === false || confirmAction(
    t('Отменить изменения?', 'Discard changes?'), names[key])
  async function leave() {
    if (saving || drag || await discard() === false) return false
    reset()
    mapView()
    launcher.focus()
    return true
  }
  el('markingClose').onclick = leave
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && active() && document.querySelector('dialog[open]') == null) {
      event.preventDefault()
      leave()
    }
  })
  function reset() {
    quickPending = null
    el('roomPicker').close()
    panel.hidden = el('markingPan').hidden = true
    el('map').classList.remove('marking')
    canvas.remove()
    canvas.replaceChildren()
    pending = details.inert = layer.inert = toolsRow.inert = el('carpetSettings').inert = false
    source = items = drag = geometry = rooms = chosen = drafts = identity = null
    fields.oninput = fields.onchange = null
    fields.replaceChildren()
    roomList.replaceChildren()
    history.length = 0
    roomHits.replaceChildren()
    roomHits.remove()
    flat.replaceChildren()
    flat.remove()
  }
  function roomOptions(scene) {
    if (scene?.blocks?.length > 0 && data.rooms?.length > 0 && profile()?.controls?.roomEditor && profile().controls.roomFields) {
      return ['roomSettings', 'roomOrder'].filter(op =>
        supports(op) && (op !== 'roomOrder' || data.rooms.length > 1))
    }
    return []
  }
  function availableTools(scene) {
    const layers = Object.keys(colors).filter(k => scene.editable?.includes(k) && supports(action(k)))
    return [...roomOptions(scene), ...roomTools(scene), ...layers]
  }
  function loadScene(scene, tools, preferred, roomId) {
    source = scene
    rooms = roomSnapshot()
    geometry = profile().controls?.roomEditor?.(scene, rooms)
    roomList.replaceChildren()
    for (const room of geometry?.regions.values() || []) {
      const button = document.createElement('button')
      room.shape = svg('path', { d: room.path, 'data-room': room.id })
      button.textContent = room.name
      button.dataset.room = room.id
      button.disabled = room.area === 0
      button.onclick = () => choose(room.id)
      roomList.append(button)
    }
    layer.replaceChildren()
    for (const tool of tools) {
      const button = document.createElement('button')
      button.dataset.layer = tool
      button.innerHTML = icon(icons[tool])
      if (colors[tool]) button.firstElementChild.style.color = colors[tool]
      button.append(names[tool])
      button.onclick = async () => {
        if (key !== tool && saving === false && drag == null && await discard() && active()) loadLayer(tool)
      }
      layer.append(button)
    }
    canvas.setAttribute('viewBox', viewBox(scene))
    const keepName = preferred === 'roomName' && tools.includes('roomSettings') && supports('roomName')
    const fallback = preferred === 'mergeRooms' && tools.includes('splitRoom') ? 'splitRoom' : tools[0]
    loadLayer(keepName || tools.includes(preferred) ? preferred : fallback, roomId)
  }
  function receive(scene) {
    if (pending === false || epoch !== version || unit !== data.unit || scene?.offline || offline.active || demo ||
        scene?.blocks == null || floor !== data.floor || scene.floor !== floor || data.floorSaved !== true ||
        data.mapStamp == null || scene.stamp !== data.mapStamp) return false
    // Xiaomi Home может ещё несколько раз вернуть старую карту с новой меткой кадра.
    if (key === 'roomOrder') {
      if (same(savedOrder(data.rooms), chosen) === false) return false
    } else if (key === 'roomSettings') {
      if (same(preferences(data.rooms), drafts) === false) return false
    } else if (key === 'roomName') {
      const expected = identity()
      const current = data.rooms.find(room => room.id === expected.room)
      if (current?.name !== expected.name || Number(current.category ?? 0) !== expected.category) return false
    } else if (roomMode()) {
      const expected = key === 'mergeRooms' ? rooms.length - chosen.length + 1 : rooms.length + 1
      if (data.rooms?.length !== expected || same(scene.blocks, source.blocks)) return false
    } else if (scene.editable?.includes(key) !== true || same(scene[key], source[key])) return false
    const tools = availableTools(scene)
    if (tools.length === 0) return false
    pending = details.inert = layer.inert = toolsRow.inert = el('carpetSettings').inert = false
    loadScene(scene, tools, key, settingsMode() ? chosen[0] : null)
    return true
  }
  function retryDelay() {
    if (quickPending) {
      const edit = quickPending
      const scene = atlas.floorPlan
      if (edit.epoch !== version || edit.unit !== data.unit || edit.floor !== data.floor || offline.active || demo) {
        quickPending = null
      } else if (data.floorSaved && data.mapStamp != null && scene?.stamp === data.mapStamp &&
          scene.floor === edit.floor && same(preferences(data.rooms), edit.settings)) {
        quickPending = null
        toast(edit.summary)
      } else if (edit.retries > 0) {
        edit.retries--
        return 1800
      } else {
        quickPending = null
        toast(t('Карта пока не подтвердила изменение. Обновите карту.', 'Change not confirmed yet. Refresh the map.'))
      }
    }
    if (pending === false) return
    if (retriesLeft > 0) {
      retriesLeft--
      return 1800
    }
    note.textContent = t('Новая карта пока не получена. Обновите карту без повторной отправки команды.',
      'The updated map is not available yet. Refresh without sending the command again.')
    save.disabled = false
  }
  function beginEdit(preferred) {
    const scene = atlas.floorPlan
    if (active()) return
    if (quickPending) return toast(t('Жду обновлённую карту Xiaomi Home…', 'Waiting for the updated Xiaomi Home map…'))
    if (demo || mapSrc === '' || atlas.showingHistory || atlas.editing || scene?.offline || scene?.blocks == null ||
        data.floorSaved !== true || data.mapStamp == null || scene.stamp !== data.mapStamp ||
        data.cloud === false || offline.active || scene.floor !== data.floor) return toast(tr('Карта изменилась.'))
    if (mapBusy || busy || saving || armed || awaiting || authBusy || data.dockTask || data.pausedJob || online === false || [1, 2, 9].includes(data.status) === false) {
      return toast(t('Дождитесь обновления карты и окончания работы робота.', 'Wait for the map to load and the robot to finish.'))
    }
    const tools = availableTools(scene)
    if (tools.length === 0 || (preferred && tools.includes(preferred) === false)) return toast(tr('Карта изменилась.'))
    return { scene, tools }
  }
  function open(preferred, roomId) {
    const edit = beginEdit(preferred)
    if (edit == null) return
    const { scene, tools } = edit
    epoch = version
    unit = data.unit
    floor = data.floor
    el('advancedPanel').close()
    window.worldUI?.close()
    if (current !== 'map') tabTo('map')
    flat.remove()
    el('plane').append(canvas)
    panel.hidden = el('markingPan').hidden = false
    el('map').classList.add('marking')
    layer.scrollLeft = roomList.scrollLeft = 0
    loadScene(scene, tools, preferred, roomId)
    transform()
    const focus = layer.hidden ? back : layer.querySelector('[aria-pressed="true"]')
    focus.focus({ preventScroll: true })
  }
  launcher.onclick = () => open()
  function writableMap(op, session, robot, level) {
    return version === session && robot === data.unit && data.cloud && data.floorSaved &&
      online && !demo && !offline.active && !data.dockTask && !data.pausedJob && !armed && !awaiting && !authBusy && !mapBusy &&
      [1, 2, 9].includes(data.status) && level === data.floor && supports(op)
  }
  function available() {
    return active() && writableMap(action(key), epoch, unit, floor)
  }
  function samePlan(fresh, original) {
    return fresh?.stamp != null && fresh.stamp === data.mapStamp && fresh.floor === original.floor &&
      same(fresh.bounds, original.bounds) && same(fresh.blocks, original.blocks)
  }
  function settingsRows(list, settings) {
    const order = savedOrder(list)
    const ids = order.length ? order : list.map(room => room.id)
    return ids.map(id => ({ id, ...settings[id] }))
  }
  function quickSetting(roomId, setting) {
    const op = 'roomSettings'
    const edit = beginEdit(op)
    if (edit == null) return
    const session = version, robot = data.unit, level = data.floor
    const list = roomSnapshot()
    const settings = preferences(list)
    const valid = () => current === 'map' && active() === false && atlas.editing === false &&
      atlas.showingHistory === false && writableMap(op, session, robot, level)
    return async (choice, summary) => {
      if (busy || quickPending || valid() === false || settings[roomId] == null || missing(setting, choice))
        return toast(tr('Карта изменилась.'))
      if (settings[roomId][setting] === choice) return
      settings[roomId][setting] = choice
      const gaps = incomplete(list, settings)
      if (gaps.length) {
        const question = t('Заполнить пропуски и сохранить?', 'Fill gaps and save?')
        const detail = t('Роботу нужны настройки всех комнат. Заполнить пропуски по типу для следующих комнат — ',
          'The robot needs settings for every room. Fill gaps by room type for ')
        if (await confirmAction(question, summary + '\n' + detail + gaps.map(room => room.name).join(', ') + '?') === false) return
        if (busy || quickPending || valid() === false) return toast(tr('Карта изменилась.'))
        fillMissing(gaps, settings)
      }
      busy = true
      update()
      try {
        const fresh = await refreshMap(true)
        if (valid() === false || samePlan(fresh, edit.scene) === false || same(list, roomSnapshot()) === false)
          return toast(tr('Карта изменилась.'))
        const args = settingsRows(list, settings)
        await engineering.request(op, 'deerma_tool', { unit: robot, op, args, stamp: fresh.stamp })
        if (session !== version || data.unit !== robot) return
        delete data.mapStamp
        quickPending = { epoch: session, unit: robot, floor: level, settings, summary, retries: 2 }
        toast(t('Сохраняю настройки комнаты…', 'Saving room settings…'))
        scheduleMap(1200)
      } catch (error) {
        if (session !== version || data.unit !== robot) return
        toast(localizedError(error))
      } finally {
        if (session === version) {
          busy = false
          update()
        }
      }
    }
  }
  function editRequest() {
    if (key === 'roomOrder') return { args: chosen.map(id => ({ id })), msg: roomNames() }
    if (key === 'roomName') {
      const { label, ...args } = identity()
      return { args, msg: roomNames() + ' → ' + args.name + ' · ' + label }
    }
    if (key === 'roomSettings') {
      return {
        args: settingsRows(rooms, drafts),
        msg: t('Изменить параметры уборки для комнат · ', 'Change cleaning settings for · ') +
          changedRooms().map(room => room.name).join(', '),
      }
    }
    if (key === 'mergeRooms') return { args: { floor, rooms: chosen }, msg: roomNames() }
    if (key === 'splitRoom') return { args: { floor, room: chosen[0], points: items[0] }, msg: roomNames() }
    const msg = items.length
      ? t('Заменить слой на роботе? Объектов после записи — ', 'Replace this layer on the robot? Final item count — ') + items.length
      : t('Удалить все объекты этого слоя с карты робота?', 'Delete all items in this layer from the robot map?')
    return { args: { layer: key, floor, before: source[key], items }, msg }
  }
  save.onclick = async () => {
    if (saving || drag) return
    if (pending) {
      if (mapBusy === false && busy === false) {
        save.disabled = true
        await refreshMap(true)
        if (pending) save.disabled = false
      }
      return
    }
    if (ready() === false) return
    const { args, msg } = editRequest()
    if (available() === false || busy) {
      note.textContent = tr('Карта изменилась.')
      return
    }
    const title = roomMode() ? profile().controls.tools[key] + '?' : names[key]
    if (await confirmAction(title, msg) === false) return
    if (available() === false || busy) {
      note.textContent = tr('Карта изменилась.')
      return
    }
    const session = epoch
    saving = busy = panel.inert = true
    note.textContent = t('Сверяю карту с роботом…', 'Checking the latest map…')
    update()
    try {
      const fresh = await refreshMap(true)
      if (session !== version || available() === false || samePlan(fresh, source) === false) {
        if (active()) note.textContent = tr('Карта изменилась.')
        return
      }
      if (roomMode() ? same(rooms, roomSnapshot()) === false
        : fresh.editable?.includes(key) !== true || same(fresh[key], source[key]) === false) {
        note.textContent = roomMode() ? tr('Карта изменилась.')
          : t('Не удалось сверить слой. Откройте редактор заново.', 'Could not verify this layer. Reopen the editor.')
        return
      }
      const call = (op, args) => invoke('deerma_tool', { unit, op, args, stamp: fresh.stamp })
      const valid = () => version === session && active() && data.unit === unit
      const result = await engineering.track(action(key), async () => {
        const response = await call(roomMode() ? key : 'markings', args)
        if (valid() === false) return
        note.textContent = t('Жду ответа робота…', 'Waiting for the robot…')
        return reshaping() && response?.timestamp
          ? profile().controls.roomResult(key, response.timestamp, call, valid)
          : { message: tr('Команда принята. Проверьте состояние пылесоса.') }
      })
      if (valid() === false) return
      if (result.rejected) {
        note.textContent = result.message
        return
      }
      if (reshaping()) {
        selected = []
        some = false
      }
      delete data.mapStamp
      pending = details.inert = layer.inert = toolsRow.inert = el('carpetSettings').inert = true
      retriesLeft = 2
      save.disabled = true
      save.textContent = tr('Обновить карту')
      note.textContent = t('Жду обновлённую карту Xiaomi Home…', 'Waiting for the updated Xiaomi Home map…')
      toast(result.message)
      scheduleMap(1200)
    } catch (error) {
      if (version === session && active()) {
        note.textContent = localizedError(error)
      }
    } finally {
      saving = panel.inert = false
      if (session === version) {
        busy = false
        update()
      }
    }
  }
  return {
    sync, reset, colors, isLine, open, leave, quickSetting, roomTools, roomSnapshot, receive, retryDelay,
    get active() { return active() },
    get panning() { return active() && pan },
  }
})()
