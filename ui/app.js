const $ = (s) => document.querySelector(s),
  $$ = (s) => [...document.querySelectorAll(s)]
const icon = (n) => '<svg class="ico" viewBox="0 0 24 24" aria-hidden="true">' + glyphs[n] + '</svg>'
$$('i').forEach((e) => (e.outerHTML = icon(e.textContent)))
let awaiting = false,
  current = 'overview',
  demo = true,
  online = true,
  selected = [],
  some = false,
  armed = false,
  busy = false
const initial = () => ({
  status: 5,
  fan: 2,
  water: 2,
  mode: 3,
  times: 1,
  battery: 82,
  route: 2,
  avoid: 0,
  carpet: 0,
  boost: true,
  deep: false,
  first: false,
  brushSwing: true,
  padSwing: true,
  volume: 55,
  lock: false,
  detect: true,
  showCarpet: true,
  brushHours: 264,
  sideHours: 148,
  filterHours: 93,
  mopHours: 164,
  job: 1,
  time: 1092,
  area: 1640,
  brush: 88,
  side: 74,
  filter: 62,
  mop: 91,
  rooms: rooms.map(([id, name]) => ({ id, name })),
})
let data = initial()
const states = [
  tr('Неизвестный режим'),
  tr('Ожидание'),
  tr('Заряжается'),
  tr('Подзарядка'),
  tr('Уборка'),
  tr('На паузе'),
  tr('Едет на базу'),
  tr('Промывка'),
  tr('Ручное управление'),
  tr('На базе'),
  tr('Строит карту'),
  tr('Обновление'),
  tr('Работа станции'),
  tr('На подзарядке'),
  tr('Работа станции'),
  tr('Ошибка'),
  tr('Сухая и влажная'),
  tr('Влажная уборка'),
  tr('Пауза карты'),
  tr('Едет на зарядку'),
  tr('Промывка'),
  tr('Едет на базу'),
  tr('Станция помогает уборке'),
  tr('Станция завершила работу'),
  tr('Едет на базу'),
]
const levels = {
  fan: ['', tr('Тихо'), tr('Стандарт'), tr('Сильно'), tr('Турбо')],
  water: [tr('Выкл.'), tr('Низкая'), tr('Средняя'), tr('Высокая')],
}
const modes = [
  ['wind', tr('Сухая')],
  ['droplet', tr('Влажная')],
  ['layers-2', tr('Сухая + влажная')],
  ['waves', tr('По очереди')],
]
function levelIcon(setting, level) {
  if (setting === 'water') return level ? icon('droplet').repeat(level) : icon('droplet-off')
  const bars = [0, 1, 2, 3].map(index =>
    '<b style="height:' + (7 + index * 3) + 'px;opacity:' + (index < level ? 1 : 0.24) + '"></b>')
  return '<span class="fanLevel">' + bars.join('') + '</span>'
}
function settings() {
  $('#mode').innerHTML = modes
    .map(([g, name], i) => '<button data-value="' + (i + 1) + '">' + icon(g) + name + '</button>')
    .join('')
  $('#times').innerHTML = [1, 2, 3].map((i) => '<button data-value="' + i + '">' + i + '×</button>').join('')
  for (const k in levels)
    $('#' + k).innerHTML = levels[k]
      .map((n, i) =>
        n
          ? '<button title="' +
            n +
            '" aria-label="' +
            n +
            '" data-value="' +
            i +
            '">' +
            levelIcon(k, i) +
            '</button>'
          : '',
      )
      .join('')
}
let zoom = 1,
  tilted = true,
  dx = 0,
  dy = 0,
  mapSrc = '',
  flatAngle = 0
function transform() {
  const plane = $('#plane')
  const w = plane.clientWidth,
    h = plane.clientHeight
  const { fit } = flatProjection(w, h)
  plane.style.transform =
    'translate(' + dx + 'px,' + dy + 'px) rotate(' + flatAngle + 'deg) scale(' + zoom * fit + ')'
  $('#scale').textContent = Math.round(zoom * 100) + '%'
  atlas.sync()
}
function flatProjection(w, h) {
  const rad = (flatAngle * Math.PI) / 180
  const c = Math.abs(Math.cos(rad)),
    s = Math.abs(Math.sin(rad))
  const fit = flatAngle && w && h ? Math.min(w / (w * c + h * s), h / (w * s + h * c)) : 1
  return { rad, fit }
}
function mapView() {
  const plane = $('#plane')
  if (markings.active && markings.receive(atlas.floorPlan) === false) {
    transform()
    return
  }
  if (demo) {
    plane.innerHTML = plan(selected, some)
    paintRobot()
  } else if (mapSrc) {
    const img = new Image()
    img.draggable = false
    img.src = mapSrc
    img.alt = offline.active ? tr('План с Mac') : mapLabel('Карта из Xiaomi Home')
    if (markings.active) plane.querySelector('img').replaceWith(img)
    else plane.replaceChildren(img)
  } else plane.replaceChildren()
  $('#empty').hidden = !!(demo || mapSrc)
  $('.mapbar').hidden = !$('#empty').hidden
  $('#title').textContent = demo ? tr('Моя квартира') : tr('Карта уборки')
  $('#subtitle').textContent = profile()?.mapViewOnly
    ? phrase('Только просмотр · уборка всей квартиры', 'View only · whole-home cleaning')
    : some
      ? selected.length
        ? tr('Выбрано комнат · ') + selected.length
        : tr('Выберите комнаты')
      : demo
        ? areaText(67.6) +
          (bcLanguage === 'ru' ? '  ·  5 комнат  ·  Демо-карта' : '  ·  5 rooms  ·  Demo map')
        : data.rooms?.length
          ? tr('Комнат · ') + data.rooms.length
          : ''
  offline.paint()
  $$('#scope button').forEach((e) => e.classList.toggle('selected', (e.dataset.scope === 'some') === some))
  $('#roomlist').hidden = demo || !some
  $('#map').classList.toggle('picking', !demo && some)
  $('#map').classList.toggle('nomap', !demo && !mapSrc)
  $('#roomlist').replaceChildren()
  if (!demo && some)
    for (const { id, name, category } of data.rooms || []) {
      const e = document.createElement('button')
      e.textContent = profile()?.controls?.roomLabel?.(name, category) ?? name
      e.dataset.room = id
      e.classList.toggle('selected', selected.includes(id))
      $('#roomlist').append(e)
    }
  transform()
}
const running = () => [4, 16, 17].includes(data.status)
function primaryAction() {
  if (running()) return 'pause'
  if (some === false) {
    if (data.returnPaused && supports('home')) return 'home'
    if (data.pausedJob && supports('resume')) return 'resume'
  }
  if (data.status === 5 && (!some || isHomeCloud(data.provider))) return 'resume'
  return 'start'
}
function update() {
  $('main').classList.toggle('diagnostic', current === 'engineering')
  document.body.dataset.screen = current
  const s = data.status,
    resume = ['resume', 'home'].includes(primaryAction()),
    can = online && !busy && !armed && !awaiting && !authBusy
  const dockTask = profile().controls?.dock?.tasks[data.dockTask]
  $('#status').textContent = online ? dockTask || states[s] || tr('Состояние ') + s : tr('Нет связи')
  studio.update(data, online, running(), some, selected)
  for (let k of ['mode', 'fan', 'water', 'times']) {
    $$('#' + k + ' button').forEach((e) => {
      e.classList.toggle('selected', +e.dataset.value === data[k])
      e.setAttribute('aria-pressed', String(+e.dataset.value === data[k]))
      e.disabled = !can || (k === 'water' && data.mode === 1) || (k === 'fan' && data.mode === 2)
    })
    if (levels[k]) $('#' + k + 'Text').textContent = levels[k][data[k]] || '—'
  }
  $('#go').innerHTML =
    icon(running() ? 'pause' : 'play') +
    (running() ? tr('Пауза') : resume ? tr('Продолжить') : tr('Начать уборку'))
  $('#go').disabled =
    !can || (!running() && !resume && ((some && !selected.length) || ![1, 2, 3, 5, 9].includes(s)))
  const cancel = profile().controls?.dock?.stop[data.dockTask]
  $('#stop').disabled = !can || (cancel ? supports(cancel) === false : [1, 2, 9, 11].includes(s))
  $('#stop').title = cancel ? dockCommands(profile())[cancel] : ''
  $('#home').disabled = !can || [2, 6, 9, 11].includes(s)
  if (!demo && isHomeCloud(data.provider) && supports('drive'))
    $('#home').disabled ||= ![1, 4, 5, 16, 17].includes(s) || !!data.faults?.length || !!data.dock
  $('#locate').disabled = !can
  $('#advanced').disabled = !can
  $('main').classList.toggle('analysisPage', current === 'insights')
  $('aside').inert = current === 'map' && atlas.showingHistory
  $('#badge').textContent = demo ? tr('Демо') : online ? 'Wi-Fi' : tr('Нет связи')
  $('#badge').classList.toggle('live', online && !demo)
  $('#connect span').textContent = demo ? tr('Подключить') : tr('Подключение')
  $$('#nav button').forEach((e) => {
    e.classList.toggle('selected', e.dataset.page === current)
    e.setAttribute('aria-pressed', String(e.dataset.page === current))
  })
  $$('.page').forEach((e) => (e.hidden = e.id !== current))
  $('#arm').textContent = armed ? tr('Выйти из режима') : tr('Включить пульт')
  $('#arm').disabled = busy || awaiting || !online || (!armed && !demo && ![1, 8].includes(s))
  const padBusy = busy && !window.pilot?.stepping
  for (const e of $$('.pad button'))
    e.disabled = !armed || (padBusy && e.dataset.dir !== 'stop' && !e.classList.contains('held'))
  window.pilot?.sync()
  $('#direction').textContent = armed
    ? tr('Пульт активен')
    : demo
      ? tr('Демонстрация')
      : s === 8
        ? tr('Пульт включён на роботе')
        : s !== 1
          ? tr('Нужен режим ожидания')
          : tr('Пульт выключен')
  fleet.paint()
  window.compatUI?.paint()
  lanUI.paint()
  window.brain?.update()
  window.rrPanelUI?.paint()
  window.macUI?.update()
  window.worldUI?.checkRoom()
  atlas.zoneState()
  window.updateUI?.stateChanged()
}

const invoke = (name, args = {}) =>
  window.__TAURI__?.core?.invoke(name, args) ?? Promise.reject(tr('Откройте приложение BlankClean на Mac.'))
const command = (op, value = 0, rooms = []) => {
  const key = op === 'start' && rooms.length ? 'rooms' : ['left', 'right', 'forward'].includes(op) ? 'drive' : op
  return engineering.request(key, 'device', {
    op, value, rooms,
    ...(op === 'start' && rooms.length && roomsFromMap(profile()) ? { stamp: data.mapStamp } : {}),
    ...(data.unit ? { unit: data.unit } : {}),
  })
}
let toastTimer,
  authTimer,
  loadTimer,
  version = 0,
  authVersion = 0,
  authBusy = false,
  polling = false,
  mapBusy = false,
  driveStop = false,
  remoteTimer,
  tab = 'nearby'
function toast(msg, timeout = 3500) {
  clearTimeout(toastTimer)
  $('#toast').textContent = localizedError(msg)
  $('#toast').hidden = false
  toastTimer = setTimeout(() => ($('#toast').hidden = true), timeout)
}
function response(text) {
  $('#response').textContent = localizedError(text || '')
}
function rotateFlat() {
  flatAngle = (Math.round(flatAngle) + 30) % 360
  transform()
}
new ResizeObserver(() => {
  if ((!tilted || markings.active) && flatAngle) transform()
}).observe($('#plane'))
function resetView() {
  flatAngle = 0
  dx = dy = 0
  zoom = 1
  atlas.center()
  transform()
}
function setZoom(z) {
  zoom = Math.min(3, Math.max(0.65, z))
  if (zoom <= 1) {
    dx = dy = 0
  }
  transform()
}
// Reframing the current map must not reset its orientation or camera mode.
function recenterMap() {
  atlas.resetPan()
  setZoom(1)
}
$('#center').onclick = recenterMap
$('#tilt').onclick = () => atlas.toggle()
$$('[data-zoom]').forEach(
  (b) =>
    (b.onclick = () =>
      b.dataset.zoom === 'reset' ? recenterMap() : setZoom(zoom + (b.dataset.zoom === 'out' ? -0.2 : 0.2))),
)
const vp = $('#viewport')
vp.addEventListener(
  'wheel',
  (e) => {
    e.preventDefault()
    setZoom(zoom - e.deltaY * 0.003)
  },
  { passive: false },
)
let drag = null,
  moved = false
vp.onpointerdown = (e) => {
  moved = false
  const pan = e.button === 1 || (e.button === 0 && (e.shiftKey || markings.panning))
  if (!pan && (zoom <= 1 || e.button !== 0)) return
  if (pan) {
    e.preventDefault()
    vp.setPointerCapture(e.pointerId)
    moved = true
  }
  drag = [e.clientX, e.clientY, dx, dy, e.pointerId]
  $('#plane').style.transition = 'none'
}
vp.onpointermove = (e) => {
  if (!drag || drag[4] !== e.pointerId) return
  const x = e.clientX - drag[0],
    y = e.clientY - drag[1]
  if (Math.hypot(x, y) > 4 && !moved) {
    moved = true
    vp.setPointerCapture(e.pointerId)
  }
  if (!moved) return
  const maxX = (vp.clientWidth * Math.max(0.55, zoom - 0.7)) / 2,
    maxY = (vp.clientHeight * Math.max(0.55, zoom - 0.7)) / 2
  dx = Math.min(maxX, Math.max(-maxX, drag[2] + x))
  dy = Math.min(maxY, Math.max(-maxY, drag[3] + y))
  transform()
}
vp.onpointerup =
  vp.onpointercancel =
  vp.onlostpointercapture =
    () => {
      drag = null
      $('#plane').style.transition = ''
    }
$('#map').onclick = (e) => {
  if (atlas.showingHistory || atlas.editing || markings.active) return
  const b = e.target.closest('[data-room]')
  if (!b || !supports('rooms') || (moved && vp.contains(b))) return
  const id = +b.dataset.room
  if (b.closest('.roomHits') && (!online || !data.cloud || atlas.floorPlan?.floor !== data.floor ||
      !data.rooms?.some((room) => room.id === id))) return
  some = true
  selected = selected.includes(id) ? selected.filter((v) => v !== id) : [...selected, id]
  mapView()
  update()
  window.worldUI?.closeCard()
  if (selected.includes(id) && b.classList.contains('mapTag')) window.worldUI?.openRoom(id)
}
$$('[data-scope]').forEach(
  (b) =>
    (b.onclick = () => {
      if (b.dataset.scope === 'some' && !data.rooms?.length) {
        toast(mapLabel('Робот пока не передал список комнат. Сохраните карту в Xiaomi Home.'))
        return
      }
      window.worldUI?.closeCard()
      some = b.dataset.scope === 'some'
      if (!some) selected = []
      mapView()
      update()
    }),
)
const panel = $('#modal')
async function tabTo(name) {
  if (name === 'map' && !profile().map) return toast(tr('Для этой модели пока нет декодера карты.'))
  if (name === 'engineering' && (isAccount(profile().kind) || data.viaXiaomi)) return
  if (name === 'remote' && !supports('drive')) return
  if (current === 'remote' && name !== 'remote' && (armed || busy)) {
    window.pilot?.release()
    await run('exit')
    if (armed) return
  }
  if (name === 'engineering' && (busy || awaiting || authBusy)) {
    toast(tr('Дождитесь завершения команды.'))
    return
  }
  if (current === 'map' && name !== 'map') {
    if (markings.active && await markings.leave() === false) return
    atlas.leave()
  }
  current = name
  if (name === 'map' && running() && isHomeCloud(data.provider) && data.cloud && !mapBusy) scheduleMap(400)
  update()
  engineering.show(name)
  atlas.sync()
}
$$('[data-page]').forEach((b) => (b.onclick = () => tabTo(b.dataset.page)))

// Simulation is separate from the transport. Only pair() switches to a real device.
let demoBox = null,
  demoPos = [151, 267],
  angle = 0,
  stage = 0,
  demoTimer,
  trail = walk,
  demoOrder = [10]
function paintRobot() {
  if (!demo) return
  $('#bot')?.setAttribute('transform', 'translate(' + demoPos.join(' ') + ') rotate(' + angle + ')')
  $('#trace')?.setAttribute('d', trail)
  atlas.moved()
}
function moveDemo() {
  const id = demoOrder[0]
  if (!id) return
  const [x, y, w, h] =
    demoBox ||
    {
      10: [93, 126, 259, 160],
      11: [444, 123, 224, 90],
      12: [115, 354, 160, 79],
      13: [352, 356, 112, 74],
      14: [546, 307, 74, 89],
    }[id]
  const row = Math.floor(stage / 13),
    col = stage % 13
  demoPos = [x + ((row % 2 ? 12 - col : col) * w) / 12, y + ((row % 7) * h) / 6]
  angle = row % 2 ? 225 : 45
  trail += (stage ? 'L' : 'M') + demoPos.join(' ')
  stage++
  paintRobot()
  if (stage === 91) {
    stage = 0
    demoOrder.shift()
    if (Array.isArray(demoOrder[0])) demoBox = demoOrder[0]
    if (!demoOrder.length) simulate('home')
  }
}
function simulate(op, v = 0, list = []) {
  if (['water', 'fan', 'mode', 'times'].includes(op)) {
    data[op] = v
    if (op === 'water' && writable('wetness')) data.wetness = [0,5,16,27][v]
    return
  }
  if (op === 'locate') {
    toast(tr('Демо · Сигнал поиска'))
    return
  }
  if (op === 'home') {
    data.status = 6
    clearTimeout(demoTimer)
    demoTimer = setTimeout(() => {
      if (!demo || data.status !== 6) return
      data.status = 2
      demoPos = [94, 257]
      paintRobot()
      update()
    }, 2000)
  }
  if (op === 'start' || op === 'resume') {
    if (op === 'start') {
      demoBox = null
      data.area = data.time = stage = 0
      demoOrder = list.length ? [...list] : rooms.map((r) => r[0])
      trail = ''
    }
    data.status = [4, 4, 17, 16, 16][data.mode] || 4
  }
  if (op === 'pause') data.status = 5
  if (op === 'stop' && profile().controls?.dock?.stop[data.dockTask]) {
    data.dockTask = null
    data.status = 9
  } else if (op === 'stop' || op === 'exit') data.status = 1
  if (op === 'enter') data.status = 8
  if (['left', 'right', 'forward'].includes(op)) {
    if (op === 'left') angle -= 25
    if (op === 'right') angle += 25
    if (op === 'forward') {
      const a = ((angle - 90) * Math.PI) / 180
      demoPos = [
        Math.min(390, Math.max(76, demoPos[0] + Math.cos(a) * 13)),
        Math.min(305, Math.max(62, demoPos[1] + Math.sin(a) * 13)),
      ]
    }
    paintRobot()
  }
}
setInterval(() => {
  if (!demo || !running()) return
  data.time++
  data.area += 2
  moveDemo()
  window.brain?.sample(data)
  update()
}, 1000)
let commandCycle = 0
async function poll(manual = false, force = false) {
  if (demo || authBusy || polling || busy || armed || engineering.reading) return
  const epoch = version,
    cycle = commandCycle,
    started = performance.now()
  polling = true
  window.compatUI?.syncCheck()
  if (data.viaXiaomi) lastCloudPoll = Date.now()
  lanUI.paint()
  try {
    const fresh = normalizeRooms(
      await command((manual || force) && isAccount(data.provider) ? 'refresh' : 'poll'),
    )
    if (demo || cycle !== commandCycle || epoch !== version || busy || armed || authBusy) return
    if (roomsFromMap(profile()) && fresh.cloud && fresh.relocated !== true) {
      fresh.floor = data.floor
      fresh.floorSaved = data.floorSaved
      fresh.rooms = data.rooms
      fresh.mapStamp = data.mapStamp
    }
    if (isAccount(fresh.provider) && fresh.floor !== data.floor) {
      selected = []
      if (fresh.provider === 'roborock') window.rrPanelUI?.clearFloor()
    }
    const changed = JSON.stringify(fresh.rooms) !== JSON.stringify(data.rooms)
    const wasRunning = running()
    const previousCloud = data.viaXiaomi
    data = registerRobot(fresh)
    xiaomiUI.sync(previousCloud)
    if (!wasRunning && running() && isHomeCloud(data.provider) && data.cloud && !mapBusy) scheduleMap(1400)
    window.brain?.sample(fresh)
    ease.record(true, performance.now() - started, manual, fresh.relocated)
    const back = !online || fresh.relocated
    if (back) engineering.connection(true)
    online = true
    lanUI.resetRetry()
    if (back) {
      if (fresh.relocated && atlas.editing) atlas.leave()
      const message = fresh.relocated
        ? tr('Робот найден по новому адресу. Связь восстановлена.')
        : isAccount(fresh.provider)
          ? phrase('Связь с Dreamehome восстановлена.', 'Dreamehome reconnected.').replace(
              'Dreamehome',
              vendorName(fresh.provider),
            )
          : data.viaXiaomi ? phrase('Связь с Xiaomi Home восстановлена.', 'Xiaomi Home reconnected.') : tr('Связь восстановлена по Wi-Fi.')
      if (panel.open) response(message)
      else toast(message)
      if (fresh.cloud) refreshMap()
    } else if (profile().mapIntervalMs && fresh.cloud && running() !== wasRunning && mapBusy === false) {
      // Fetch both the initial position and the completed route after a state change.
      scheduleMap(500)
    }
    if (fresh.saveFailed)
      toast(
        isAccount(fresh.provider)
          ? tr('Подключено. Сохранить вход в Связке ключей не удалось.')
          : tr('Адрес изменился. Не удалось обновить запись в Связке ключей.'),
      )
    if (changed) {
      selected = selected.filter((id) => data.rooms.some((r) => r.id === id))
      if (!data.rooms.length && !isAccount(data.provider)) some = false
      mapView()
    }
    if (manual && !back) response(tr('Получены свежие данные.'))
    window.macUI?.faultToast()
    return true
  } catch (err) {
    if (epoch !== version || cycle !== commandCycle || authBusy || armed || busy) return
    ease.record(false, 0, manual, false, err)
    if (manual) response(err)
    else if (online)
      toast(isAccount(data.provider) || data.viaXiaomi || data.xiaomiMode === 'auto' ? localizedError(err) : tr('Нет ответа. Восстанавливаю связь по Wi-Fi…'))
    if (online) engineering.connection(false)
    online = false
    lanUI.retry()
  } finally {
    polling = false
    update()
  }
}
let lastCloudPoll = 0
setInterval(() => {
  if (online && !engineering.reading && !awaiting && !isHomeCloud(data.provider)) {
    if (data.viaXiaomi && Date.now() - lastCloudPoll < (running() ? 15000 : 40000)) return
    poll()
  }
  else if (!demo && !online) lanUI.ensureRetry()
}, 8500)
// Drain MQTT changes promptly. The bridge coalesces HTTPS reads independently.
setInterval(() => {
  if (online && !awaiting && isHomeCloud(data.provider)) poll()
}, 2000)

async function settleAction(op) {
  const cycle = commandCycle,
    epoch = version
  const home = isHomeCloud(data.provider)
  const dock = profile().controls?.dock
  const stopping = dock && op.startsWith('stop')
  const starting = dock && dockCommands(profile())[op] && stopping === false
  const confirmed = () => {
    if (stopping) return data.dockTask == null && (op !== 'stop' || [1, 2, 6, 9].includes(data.status))
    if (starting) return data.dockTask != null
    if (op === 'pause') return data.status === 5
    if (op === 'stop') return [1, 2, 6, 9].includes(data.status)
    if (op === 'home') return [2, 6, 9].includes(data.status)
    return running()
  }
  const delays = home ? [500, 950, 1750, 2800] : stopping || starting ? [350, 650, 1200, 1800] : [700]
  for (const ms of delays) {
    await new Promise((resolve) => setTimeout(resolve, ms))
    if (cycle !== commandCycle || epoch !== version || !online) return
    // Re-read the status only. A successful RPC doesn't mean the state has changed yet.
    await poll(false, home)
    if (cycle !== commandCycle || epoch !== version || !online || confirmed()) return
  }
  if (stopping && data.dockTask)
    toast(phrase('Станция ещё работает. Остановка не подтверждена.', 'The dock is still running. Stop not confirmed.'), 6000)
  else if (home || stopping)
    toast(
      phrase(
        'Робот ещё не подтвердил смену состояния. Проверьте его перед повтором.',
        'The robot has not confirmed the change. Check its status before trying again.',
      ),
      6000,
    )
}
async function run(op, val = 0, ids = []) {
  if (op === 'exit') window.pilot?.release()
  const zoneBlocked = atlas.editing && !['mode', 'fan', 'water', 'times', 'stop'].includes(op)
  if ((current === 'engineering' || authBusy || atlas.showingHistory || zoneBlocked) && op !== 'exit') return
  if (busy) {
    if (op === 'exit') driveStop = true
    return
  }
  if ((!online || awaiting) && op !== 'exit') return
  if (op === 'home' && !demo && isHomeCloud(data.provider) && supports('drive')) {
    const unit = data.unit,
      epoch = version
    if (
      $('#home').disabled ||
      !(await confirmAction(
        phrase('Отправить на базу?', 'Return to dock?'),
        phrase(
          'На L50s сообщали об отклонении от маршрута. Следите за роботом. Если путь вызывает сомнения, отмените команду и используйте Dreamehome.',
          'Unexpected routing was reported on the L50s. Keep the robot in sight. If in doubt, cancel and use Dreamehome.',
        ),
      ))
    )
      return
    if (
      version !== epoch ||
      data.unit !== unit ||
      $('#home').disabled ||
      busy ||
      authBusy ||
      armed ||
      awaiting ||
      !online ||
      atlas.editing ||
      atlas.showingHistory ||
      current === 'engineering'
    )
      return
  }
  commandCycle++
  busy = true
  update()
  let ok = false
  try {
    if (demo) simulate(op, val, ids)
    else await command(op, val, ids)
    if (op === 'enter') {
      armed = true
      data.status = 8
      if (current !== 'remote') driveStop = true
    }
    if (op === 'exit') {
      armed = false
      clearTimeout(remoteTimer)
      if (!isHomeCloud(data.provider)) data.status = 1
    }
    if (isHomeCloud(data.provider) && armed) {
      clearTimeout(remoteTimer)
      remoteTimer = setTimeout(() => {
        if (armed) run('exit')
      }, 25000)
    }
    if (!demo && dockCommands(profile())[op]) {
      if (profile().controls?.dock) awaiting = true
      toast(tr('Команда станции принята'))
    }
    if (!demo && op === 'locate') toast(tr('Команда поиска принята'))
    if (!demo && ['mode', 'water', 'fan', 'times'].includes(op)) data[op] = val
    if (!demo && ['start', 'stop', 'home', 'pause', 'resume'].includes(op)) {
      awaiting = true
      toast(tr('Команда принята. Обновляю статус…'), 1500)
    }
    ok = true
  } catch (err) {
    toast(err, 6000)
    if (['left', 'right', 'forward'].includes(op) || (op === 'exit' && isHomeCloud(data.provider))) {
      armed = false
      clearTimeout(remoteTimer)
      if (op !== 'exit' && isHomeCloud(data.provider)) {
        // Exit only retries an unacknowledged neutral write, never a movement.
        try {
          await command('exit')
        } catch {
          toast('remote.unconfirmed', 9000)
        }
      } else if (op === 'exit') toast('remote.unconfirmed', 9000)
    }
  } finally {
    busy = false
    update()
    if (driveStop) {
      driveStop = false
      if (armed) await run('exit')
    }
    if (!demo && !armed) {
      if (awaiting) {
        await settleAction(op)
        awaiting = false
        update()
      } else if (!ok || (op === 'exit' && isHomeCloud(data.provider))) poll(false, true)
      else setTimeout(poll, 640)
    }
  }
  return ok
}
for (const k of ['mode', 'fan', 'water', 'times']) {
  $('#' + k).onclick = (e) => {
    const b = e.target.closest('button')
    if (b && !b.disabled) run(k, +b.dataset.value)
  }
}
$('#go').onclick = () => {
  const action = primaryAction()
  run(action, 0, action === 'start' && some ? selected : [])
}
for (const op of ['stop', 'home', 'locate']) $('#' + op).onclick = () => run(op)
$('#arm').onclick = async () => {
  if (!armed && !demo && isHomeCloud(data.provider)) {
    const unit = data.unit
    if (
      !(await confirmAction(
        phrase('Включить пульт?', 'Enable remote control?'),
        phrase(
          'Проверьте, что робот перед вами и на полу нет препятствий. Облачные команды могут запаздывать. Пульт отключится через 25 секунд бездействия.',
          'Keep the robot in sight and clear its path. Cloud commands may be delayed. The remote turns off after 25 seconds of inactivity.',
        ),
      ))
    )
      return
    if (data.unit !== unit || current !== 'remote' || $('#arm').disabled || armed) return
  }
  run(armed ? 'exit' : 'enter')
}
function mapMessage(msg) {
  $('#empty p').textContent = localizedError(msg)
  $('#loadMap').textContent = data.cloud ? tr('Обновить карту') : tr('Настроить подключение')
  $('#loadMap').disabled = mapBusy
}
function normalizeRooms(d) {
  if (isAccount(d.provider) || roomsFromMap(models[d.model]))
    for (const r of d.rooms || []) if (!r.name) r.name = tr('Комната') + ' ' + (r.number ?? r.id)
  return d
}
function mapLabel(text) {
  return isAccount(data.provider) ? tr(text).replace('Xiaomi Home', vendorName(data.provider)) : tr(text)
}
function scheduleMap(ms) {
  clearTimeout(loadTimer)
  loadTimer = setTimeout(() => refreshMap(), ms)
}
let poseBusy = false,
  nextPose = 0
function livePoseAllowed() {
  return (
    ((current === 'map' && tilted && running() && !armed) || (current === 'remote' && supports('drive'))) &&
    !document.hidden &&
    !demo &&
    online &&
    isHomeCloud(data.provider) &&
    data.cloud &&
    !window.privacyUI?.blocked &&
    atlas.acceptsPose &&
    !busy &&
    !awaiting &&
    !authBusy &&
    !mapBusy &&
    !polling
  )
}
// Only request live positions in an active map or remote view. No extrapolation.
async function refreshPose() {
  if (poseBusy || performance.now() < nextPose || !livePoseAllowed()) return
  const session = version
  poseBusy = true
  nextPose = performance.now() + 3000
  try {
    const point = await command('pose')
    if (session === version && livePoseAllowed()) atlas.moveLive(point)
  } catch (e) {
    if (session === version) {
      nextPose = performance.now() + 12000
      if (String(e).includes('изменились') && livePoseAllowed()) scheduleMap(100)
    }
  } finally {
    poseBusy = false
  }
}
setInterval(() => {
  if (!window.pilot?.holding) refreshPose()
}, 500)
async function refreshMap(manual = false) {
  if (window.privacyUI?.blocked || demo || !profile().map || !data.cloud || mapBusy) return
  const interval = profile().mapIntervalMs
  if (
    !manual &&
    (isHomeCloud(data.provider) || interval) &&
    (armed || busy || awaiting || atlas.deferZoneRefresh || poseBusy)
  ) {
    scheduleMap(2200)
    return
  }
  const started = performance.now()
  mapBusy = true
  atlas.zoneState()
  const epoch = version
  clearTimeout(loadTimer)
  mapMessage(mapLabel('Загружаю карту из Xiaomi Home…'))
  let msg = ''
  try {
    const { png, scene, rooms, floor, revision, saved } = await engineering.request('currentMap', 'fetch_map', { unit: data.unit })
    if (demo || version !== epoch) return
    if (Array.isArray(rooms)) {
      if (roomsFromMap(profile())) {
        data.mapStamp = scene.stamp
        data.floorSaved = saved
      }
      if (floor !== data.floor) selected = []
      if (data.provider === 'roborock') {
        scene.stamp = revision
        scene.floor = floor
        window.rrPanelUI?.map(scene, floor, revision)
      }
      data.floor = floor
      data.rooms = rooms
      normalizeRooms(data)
      selected = selected.filter((id) => rooms.some((r) => r.id === id))
      if (!rooms.length && some)
        toast(
          phrase(
            'Нет комнат на карте. Выберите всю квартиру или обновите карту.',
            'No rooms on the map. Choose All or refresh the map.',
          ),
        )
      update()
    }
    nextPose = performance.now() + 2800
    mapSrc = 'data:image/png;base64,' + png
    offline.live(scene)
    atlas.load(scene)
    window.brain?.track(scene)
    mapView()
    return scene
  } catch (err) {
    if (version !== epoch) return
    msg = String(err)
    if (mapSrc) {
      if (!offline.active) $('#subtitle').textContent = tr('Последняя карта · обновление не удалось')
      if (manual || msg.includes('истёк')) toast(msg)
    }
  } finally {
    if (version === epoch) {
      mapBusy = false
      if (roomsFromMap(profile())) update()
      else window.updateUI?.stateChanged()
      atlas.zoneState()
      mapMessage(msg)
      window.worldUI?.checkRoom()
      window.rrPanelUI?.paint()
      const retry = markings.retryDelay()
      if (retry != null) scheduleMap(retry)
      // When the map supplies the robot position, count download time toward the polling interval.
      else if (running() && interval && !msg) scheduleMap(Math.max(1000, interval - (performance.now() - started)))
      else scheduleMap(running() && mapSrc ? 18000 : 65000)
    }
  }
}
$('#loadMap').onclick = () => {
  if (data.cloud) return refreshMap(true)
  openPanel(!data.hasCloud)
  if (panel.open && !data.hasCloud) changeTab('qr')
}
function cancelQR() {
  authVersion++
  window.dreameUI?.reset()
  window.roborockUI?.reset()
  window.partnerUI?.reset()
  clearTimeout(authTimer)
  $('#qrPic').hidden = true
  $('#qrPic').replaceChildren()
  $('#devices').replaceChildren()
  $('#qrRoute').hidden = true
  $('#getQR').disabled = false
  $('#getQR').textContent = tr('Получить QR-код')
  invoke('cancel').catch(() => {})
}
function changeTab(next) {
  if (authBusy) return
  if ((next === 'qr' || accountTab(next)) && window.privacyUI?.blocked) next = 'local'
  cancelQR()
  response('')
  tab = next
  ease.tab(next)
  for (let b of $$('[data-tab]')) b.classList.toggle('selected', b.dataset.tab === tab)
  lanUI.resetChoice()
  $('#nearby').hidden = tab !== 'nearby'
  $('#local').hidden = tab !== 'local'
  $('#qr').hidden = tab !== 'qr'
  $('#dreame').hidden = !isHomeCloud(homeProvider(tab))
  if (!$('#dreame').hidden) dreameUI.configure(tab)
  $('#roborock').hidden = tab !== 'roborock'
  partnerUI.configure(tab)
  if (tab === 'nearby' && panel.open && !$('#pairing').hidden) lanUI.search()
}
function openPanel(add = false) {
  if (authBusy) {
    toast(tr('Проверяю подключение…'))
    return
  }
  if (busy || armed || awaiting) {
    toast(tr('Завершите управление перед подключением.'))
    return
  }
  const pairing = demo || add
  $('#modalTitle').textContent = pairing ? tr('Добавить робота') : profile().name
  $('#pairing').hidden = !pairing
  $('#paired').hidden = pairing
  $('#forget').hidden = pairing || !savedLogin
  $('#recall').hidden = add
  $('#autoLogin').checked = savedLogin && autoEnabled()
  $('#autoLogin').disabled = !savedLogin
  $('#nearbyCard').hidden = true
  if (!pairing) ease.editName()
  panel.showModal()
  changeTab('nearby')
  lanUI.paint()
}
$('#connect').onclick = () => openPanel()
panel.oncancel = (e) => {
  if (authBusy) e.preventDefault()
}
panel.onclose = () => {
  cancelQR()
  lanUI.resetChoice()
  response('')
}
$('#close').onclick = () => {
  if (!authBusy) panel.close()
}
$$('[data-tab]').forEach((b) => (b.onclick = () => changeTab(b.dataset.tab)))
$('#region').onchange = () => changeTab('qr')
async function readQR(epoch) {
  if (epoch !== authVersion || !panel.open) return
  try {
    const info = await invoke('qr_read')
    if (epoch !== authVersion) return
    if (isPartner(info?.provider)) {
      if (info.provider !== tab) throw tr('Сеанс подключения завершён.')
      partnerUI.show(info)
      return
    }
    if (info?.provider === 'roborock') {
      if (tab === 'roborock') roborockUI.show(info)
      return
    }
    if (isHomeCloud(info?.provider)) {
      if (info.provider !== homeProvider(tab)) throw tr('Сеанс подключения завершён.')
      dreameUI.show(info.devices)
      return
    }
    if (accountTab(tab) && info) throw tr('Сеанс подключения завершён.')
    if (info?.qr) {
      let img = new Image()
      img.src = 'data:image/png;base64,' + info.qr
      img.alt = tr('QR-код Xiaomi Home')
      $('#qrPic').replaceChildren(img)
      $('#qrPic').hidden = false
      response(tr('Ожидаю подтверждения на телефоне…'))
      $('#getQR').textContent = tr('Запросить новый код')
      $('#getQR').disabled = false
    }
    if (info?.devices) {
      $('#qrPic').hidden = true
      xiaomiUI.choices(info.devices)
      response(phrase('Выберите робота из списка.', 'Choose a robot from the list.'))
      info.devices.forEach((d, i) => {
        const label = document.createElement('label'),
          ip = document.createElement('input'),
          b = document.createElement('button')
        label.textContent = (d.name || tr('Робот')) + (d.model ? ' · ' + d.model : '')
        label.prepend(ease.thumb(d.model))
        ip.value = lanUI.address(d.unit) || d.ip || ''
        if (d.cloudControl) ip.dataset.cloud = '1'
        else if (d.supported !== false) label.append(phrase(' · Только Wi-Fi', ' · Wi-Fi only'))
        ip.autocomplete = 'off'
        ip.placeholder = tr('IP-адрес')
        b.textContent = d.supported === false ? tr('Нет профиля для этой модели') : tr('Подключить')
        if (d.supported === false) {
          b.disabled = true
          b.dataset.unsupported = '1'
          ip.hidden = true
        }
        b.className = 'primary'
        b.onclick = () => pair('qr', i, ip.value, false, null, d.cloudControl ? xiaomiUI.qrMode : 'local')
        label.append(ip)
        $('#devices').append(label, b)
      })
      return
    }
    authTimer = setTimeout(() => readQR(epoch), 650)
  } catch (err) {
    if (epoch === authVersion) {
      cancelQR()
      ease.failure(err, tab)
    }
  }
}
$('#getQR').onclick = async () => {
  if (window.privacyUI?.blocked) return
  cancelQR()
  const epoch = authVersion
  $('#getQR').disabled = true
  response(tr('Запрашиваю QR-код у Xiaomi…'))
  try {
    await invoke('qr_begin', { region: $('#region').value })
    readQR(epoch)
  } catch (err) {
    if (epoch === authVersion) {
      response(err)
      $('#getQR').disabled = false
    }
  }
}
function pausePanel(flag) {
  authBusy = flag
  $$('#modal button,#modal input,#modal select').forEach(
    (e) => (e.disabled = flag || !!e.dataset.unsupported),
  )
  $('#autoLogin').disabled = flag || !savedLogin
  lanUI.renderSearch()
  window.privacyUI?.paint()
}
let savedLogin = false,
  restoreTimer,
  retries = 0
function autoEnabled() {
  try {
    if (!demo && fleet.bots.has(data.unit)) return fleet.bots.get(data.unit).auto
    if (fleet.bots.size) return !!fleet.preferred()
    return localStorage.getItem('bc.auto') !== 'off'
  } catch {
    return true
  }
}
function setAuto(v) {
  clearTimeout(restoreTimer)
  try {
    if (!demo) fleet.setAuto(v)
    localStorage.setItem('bc.auto', (fleet.bots.size ? !!fleet.preferred() : v) ? 'on' : 'off')
  } catch {}
}
$('#autoLogin').onchange = () => setAuto($('#autoLogin').checked)
function retryLater() {
  clearTimeout(restoreTimer)
  restoreTimer = setTimeout(restore, Math.min(60000, 4000 * 2 ** Math.min(4, retries++)))
}
function restore() {
  if (!demo || !autoEnabled() || !window.__TAURI__?.core) return
  if (
    document.querySelector('dialog[open]') ||
    busy ||
    armed ||
    running() ||
    authBusy ||
    current === 'engineering'
  )
    return retryLater()
  if (privacyUI.blocked && cloudSlot(fleet.preferred()?.slot)) return
  pair('saved', 0, '', true, fleet.preferred()?.slot)
}
async function pair(method, index = 0, ip = '', automatic = false, slot = null, mode = null) {
  if (authBusy) return
  clearTimeout(restoreTimer)
  pausePanel(true)
  if (automatic) {
    update()
    $('#badge').textContent = tr('Вход…')
  }
  response(tr('Проверяю модель и читаю состояние…'))
  try {
    const result = await invoke('pair', {
      method,
      ...(mode ? {mode} : {}),
      index,
      ip: ip.trim(),
      token: method === 'local' ? $('#token').value.trim() : '',
      save: $('#save').checked,
      slot,
    })
    if (method === 'saved' && result.offerXiaomi) {
      const bot = fleet.bots.get(result.unit)
      if (!bot || bot.slot !== (slot || 'legacy') || privacyUI.blocked) throw result.error
      bot.offerXiaomi = true
      throw phrase(
        'Wi-Fi недоступен. Откройте «Мои роботы» для входа через Xiaomi Home.',
        'Wi-Fi is unavailable. Open My robots to connect through Xiaomi Home.',
      )
    }
    registerRobot(result)
    await lanUI.restoreMap(result, method)
    lanUI.resetRetry()
    fleet.remember(result, method, method === 'saved' || ($('#save').checked && !result.saveFailed))
    savedLogin =
      !!fleet.bots.get(result.unit)?.slot ||
      (!result.unit && (method === 'saved' || ($('#save').checked && !result.saveFailed)))
    retries = 0
    version++
    clearTimeout(demoTimer)
    data = result
    ease.begin(result)
    $('#nearbyCard').hidden = true
    demo = false
    mapBusy = false
    clearTimeout(loadTimer)
    selected = []
    some = false
    if (method !== 'switch') setAuto(savedLogin && (!accountTab(method) || $('#save').checked))
    window.brain?.sample(result)
    online = true
    const keepEngine = current === 'engineering' && !isAccount(profile().kind) && !data.viaXiaomi
    current = keepEngine ? 'engineering' : current === 'map' && profile().map ? 'map' : 'overview'
    engineering.reset()
    armed = false
    offline.reset()
    mapSrc = ''
    atlas.reset()
    resetView()
    panel.close()
    $('#fleetPanel').close()
    mapView()
    update()
    if (keepEngine) queueMicrotask(() => engineering.show(current))
    offline.restore()
    if (data.cloud) refreshMap()
    else lanUI.localMap()
    toast(
      result.saveFailed
        ? tr('Подключено. Сохранить вход в Связке ключей не удалось.')
        : automatic
          ? profile().name + tr(' · соединение восстановлено')
          : profile().name + tr(' · подключено'),
    )
  } catch (err) {
    if ($('#fleetPanel').open) $('#fleetMsg').textContent = localizedError(err)
    else if (!automatic) {
      if (accountTab(method)) cancelQR()
      response(err)
      const hint = ease.advice(err, method) || (!accountTab(method) && window.privacyUI?.hint(err))
      if (hint) $('#response').textContent += ' ' + hint
      if (demo && autoEnabled() && fleet.preferred()) retryLater()
    } else if (!String(err).startsWith('Нет сохранённого')) {
      if (!retries) toast(String(err), 5500)
      if (cloudSlot(slot) && !/Нет ответа от (Dreamehome|MOVAhome|Roborock)/.test(String(err))) return
      if (!String(err).includes('Связке ключей') && !String(err).includes('вручную')) retryLater()
    }
  } finally {
    pausePanel(false)
    update()
    if (automatic) fleet.scan()
  }
}
$('#local').onsubmit = (e) => {
  e.preventDefault()
  if (window.privacyUI?.validate()) pair('local', 0, $('#ip').value, false, lanUI.chosen())
}
$('#recall').onclick = () => pair('saved', 0, '', false, fleet.preferred(false)?.slot)
$('#forget').onclick = async () => {
  try {
    await invoke('forget', { slot: fleet.bots.get(data.unit)?.slot || null })
    engineering.forget()
    window.brain?.clearWear()
    fleet.offline(true)
    $('#forget').hidden = true
    setAuto(false)
    savedLogin = false
    $('#autoLogin').checked = false
    $('#autoLogin').disabled = true
    $('#loginInfo').textContent = tr('Автовход отключён.')
    response(tr('Запись BlankClean удалена из Связки ключей.'))
  } catch (err) {
    response(err)
  }
}
$('#refresh').onclick = async () => {
  await poll(true)
  if (data.cloud) refreshMap(true)
}
$('#disconnect').onclick = () => disconnectRobot()
async function disconnectRobot(closedByPrivacy = false) {
  pausePanel(true)
  try {
    if (!closedByPrivacy) await command('disconnect')
    fleet.offline()
    lanUI.resetRetry()
    setAuto(false)
    savedLogin = false
    clearTimeout(loadTimer)
    version++
    mapBusy = false
    demo = true
    online = true
    armed = false
    selected = []
    some = false
    offline.reset()
    mapSrc = ''
    atlas.reset()
    demoBox = null
    data = initial()
    demoPos = [151, 267]
    stage = angle = 0
    trail = walk
    demoOrder = [10]
    current = 'overview'
    engineering.reset()
    panel.close()
    resetView()
    mapView()
    update()
  } catch (err) {
    response(err)
  } finally {
    pausePanel(false)
  }
}
settings()
mapView()
update()

window.addEventListener('DOMContentLoaded', () => {
  offline.init()
  lanUI.init()
  restore()
})
