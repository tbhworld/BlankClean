// Some L10s units also have a local Xiaomi profile. Preserve existing
// device keys and give only those overlaps a separate cloud entry.
const dreameIds = new Map()
const homeModels = { ...dreameModels, ...movaModels, ...trouverModels }
const isHomeCloud = (kind) => ['dreamehome', 'movahome', 'trouver'].includes(kind)
const rawModel = (id) => id.replace('.cloud.', '.vacuum.')
for (const [raw, { name, layout, detergent, drive, mapFormat, moisture }] of Object.entries(homeModels)) {
  const kind = trouverModels[raw] ? 'trouver' : movaModels[raw] ? 'movahome' : 'dreamehome'
  const id = Object.hasOwn(models, raw) ? raw.replace('.vacuum.', '.cloud.') : raw
  dreameIds.set(raw, id)
  const basic = layout === 'basic'
  const packed = ['l10', 'l10s'].includes(layout)
  const d9 = ['d9', 'd9plain'].includes(layout)
  const fine = layout === 'gen5' || (basic && !!moisture)
  const water = d9 ? [4, 5] : packed ? [4, 23] : moisture === 'onboard' ? [4, 105] : [28, 1]
  models[id] = {
    name,
    kind,
    actions: {
      start: [2, 1],
      pause: [2, 2],
      resume: [2, 1],
      stop: [4, 2],
      home: [3, 1],
      ...(!basic ? { rooms: [4, 1] } : {}),
      ...(!basic && !packed ? { zone: [4, 1] } : {}),
      ...(!basic && drive ? { drive: [4, 15], exit: [4, 15] } : {}),
      ...(basic || d9
        ? {}
        : {
            dust: [15, 1],
            wash: [4, 4],
            dry: [4, 4],
            stopDry: [4, 4],
            pauseWash: [4, 4],
            resumeWash: [4, 4],
          }),
    },
    read: {
      status: [2, 1],
      battery: [3, 1],
      area: [4, 3],
      time: [4, 2],
      faults: [2, 2],
      ...(basic || d9 ? {} : { mode: [4, 23] }),
      fan: [4, 4],
      volume: [7, 1],
      childLock: [4, 27],
      ...(fine ? { wetness: water } : {}),
      ...(!basic || fine ? { water } : {}),
      brush: [9, 2],
      brushHours: [9, 1],
      side: [10, 2],
      sideHours: [10, 1],
      filter: [11, 1],
      filterHours: [11, 2],
      ...(basic || d9
        ? {}
        : {
            mop: [18, 1],
            mopHours: [18, 2],
            ...(layout === 'l10' || detergent === false
              ? {}
              : { detergent: [20, 1], detergentHours: [20, 2] }),
            dock: [4, 25],
            dustState: [15, 5],
          }),
    },
    writes: {
      ...(basic || d9 ? {} : { mode: packed ? [1, 2, 3] : [1, 2, 3, 4] }),
      fan: [1, 2, 3, 4],
      volume: [0, 100],
      childLock: [0, 1],
      ...(!basic || fine ? { water: [1, 2, 3] } : {}),
      ...(fine ? { wetness: Array.from({ length: 32 }, (_, i) => i + 1) } : {}),
    },
    map: basic && !mapFormat ? null : kind,
    mapViewOnly: basic && !!mapFormat,
  }
}
const partnerNames = { ecovacs: 'ECOVACS HOME', eufy: 'Eufy Clean', tuya: 'Smart Life / Tuya' }
const isPartner = (kind) => Object.hasOwn(partnerNames, kind)
const isAccount = (kind) => isHomeCloud(kind) || kind === 'roborock' || isPartner(kind)
const accountTab = (name) => isAccount(name) || name === 'mova' || name === 'dreame'
const homeProvider = (name) => (name === 'trouver' ? name : name + 'home')
const vendorName = (kind) =>
  isPartner(kind)
    ? partnerNames[kind]
    : kind === 'trouver'
      ? 'TROUVER'
      : kind === 'roborock'
        ? 'Roborock'
        : kind === 'movahome'
          ? 'MOVAhome'
          : 'Dreamehome'
const cloudSlot = (slot) => /^(dh|mv|rr|ec|eu|ty|tr)[0-9a-f]{16}$/.test(slot)
// Keep cloud capabilities separate from the local miIO profile with the same model id.
function registerRobot(d) {
  if (isPartner(d.provider)) {
    if (!/^[a-zA-Z0-9_-]{1,48}$/.test(d.model)) throw tr('Нет профиля для этой модели')
    const name = vendorName(d.provider)
    const raw = d.model
    d.model = d.provider + '.cloud.' + raw
    const commands = ['start', 'pause', 'stop', 'home', 'resume', ...(d.provider === 'eufy' ? ['spot'] : [])].filter((k) => d.commands?.includes(k))
    const writes = Object.fromEntries(Object.entries(d.writes || {}).filter(([k, values]) =>
      ['fan', 'water', 'childLock', 'volume', 'boost'].includes(k) && Array.isArray(values) && d.reported?.includes(k)))
    const reported = ['status', 'battery', 'time', 'area', 'faults', ...Object.keys(writes)].filter((k) => d.reported?.includes(k))
    models[d.model] = {
      name: d.provider === 'ecovacs' ? 'ECOVACS DEEBOT' : d.provider === 'eufy' ? 'Eufy ' + raw : name,
      kind: d.provider,
      map: null,
      writes,
      actions: Object.fromEntries(commands.map((k) => [k, [k]])),
      read: Object.fromEntries(reported.map((k) => [k, [k]])),
    }
    return d
  }
  if (isHomeCloud(d.provider)) {
    const id = dreameIds.get(d.model)
    if (
      !id ||
      !!trouverModels[d.model] !== (d.provider === 'trouver') ||
      (d.provider === 'movahome' && !movaModels[d.model])
    )
      throw tr('Нет профиля для этой модели')
    d.model = id
    return d
  }
  if (d.provider !== 'roborock') return d
  const raw = d.model
  if (!/^roborock\.vacuum\.[a-zA-Z0-9_-]{1,48}$/.test(raw)) throw tr('Сеанс подключения завершён.')
  d.model = raw.replace('.vacuum.', '.cloud.')
  const basic = ['start', 'pause', 'resume', 'home', 'stop', 'locate', 'rooms']
  const enabled = d.protocol === 'B01' ? basic.filter((k) => d.commands?.includes(k)) : basic
  const actions = [...enabled, ...(d.protocol === 'V1' && d.targets ? ['goto', 'zone'] : []), ...(d.station || []).filter((key) => Object.hasOwn(dockNames, key))]
  const fields = [
    'status',
    'battery',
    'time',
    'area',
    'faults',
    'fan',
    'water',
    'brush',
    'side',
    'filter',
    'brushHours',
    'sideHours',
    'filterHours',
    ...Object.keys(d.writes || {}),
  ]
  const name = d.product || models[raw]?.name || raw.split('.').pop().toUpperCase()
  models[d.model] = {
    name: /^roborock /i.test(name) ? name : 'Roborock ' + name,
    kind: 'roborock',
    map: d.protocol === 'B01' ? null : 'roborock',
    actions: Object.fromEntries(actions.map((k) => [k, [k]])),
    read: Object.fromEntries(fields.map((k) => [k, [k]])),
    writes: d.writes || {},
  }
  return d
}
const protocolName = (p) =>
  isAccount(p.kind) ? vendorName(p.kind) + ' · Beta' : p.kind === 'miot' ? 'MIoT' : 'miIO'
const baseModel = 'xiaomi.vacuum.ov71gl'
const modelId = () => data.model || baseModel
const profile = () => {
  const entry = models[modelId()]
  return entry?.kind === 'movahome' && data.provider === 'dreamehome'
    ? { ...entry, kind: data.provider, map: entry.map ? data.provider : null }
    : entry
}
const supports = (key) => !(data.viaXiaomi && ['enter', 'drive', 'exit'].includes(key)) && !!profile()?.actions[key]
const roomsFromMap = (p) => p?.layout === 'deerma' && !!p.actions.rooms
const wasRead = (key) => (Array.isArray(data.reported) ? data.reported.includes(key) : data[key] != null)
const writable = (key, v) =>
  wasRead(key) &&
  data[key] != null &&
  !!profile()?.writes[key] &&
  (v === undefined || key === 'volume' || profile().writes[key].includes(v))
const dockNames = {
  dust: tr('Очистить пылесборник'),
  wash: tr('Промыть салфетки'),
  dry: tr('Начать сушку'),
  stopWash: tr('Остановить промывку'),
  pauseWash: tr('Приостановить промывку'),
  resumeWash: tr('Продолжить промывку'),
  stopDry: tr('Остановить сушку'),
}
const dockCommands = (p) => p.controls?.dock ? { ...dockNames, ...p.controls.dock.commands } : dockNames
const hasModelService = (p) => demo === false && p.controls?.service && Object.keys(p.controls.tools).some(supports)
const hasJobs = (p) => ['zone', 'skip', 'spot', ...Object.keys(p.controls?.jobs ?? {})].some(supports)
const fleet = (() => {
  const byId = (id) => document.getElementById(id)
  const panel = byId('fleetPanel'),
    list = byId('botList'),
    directory = byId('directory')
  const bots = new Map(),
    storage = 'bc5.robots'
  let active = '',
    selectedModel = '',
    lastViewer = '',
    scanning = false
  try {
    const cache = JSON.parse(localStorage.getItem(storage) || '{}')
    active = cache.active
    for (const entry of cache.robots || []) {
      const match = /^(ecovacs|eufy|tuya)\.cloud\.([a-zA-Z0-9_-]{1,48})$/.exec(entry.model)
      if (
        match &&
        cloudSlot(entry.unit) &&
        entry.unit.startsWith({ ecovacs: 'ec', eufy: 'eu', tuya: 'ty' }[match[1]])
      )
        registerRobot({ provider: match[1], model: match[2] })
      if (
        /^roborock\.cloud\.[a-zA-Z0-9_-]{1,48}$/.test(entry.model) &&
        entry.unit?.startsWith('rr') &&
        cloudSlot(entry.unit)
      )
        registerRobot({ provider: 'roborock', model: entry.model.replace('.cloud.', '.vacuum.') })
      if (Object.hasOwn(models, entry.model) && entry.unit) bots.set(entry.unit, entry)
    }
  } catch {}
  function persist() {
    const robots = Array.from(bots.values())
      .filter((b) => b.slot)
      .map(({ unit, slot, model, auto, alias }) => ({ unit, slot, model, auto, alias }))
    try {
      localStorage.setItem(
        storage,
        JSON.stringify({ robots, active: robots.some((r) => r.unit === active) ? active : '' }),
      )
      return true
    } catch {
      return false
    }
  }
  function remember(d, method, saved) {
    if (!d.unit) return
    // Only the active vendor worker stays alive. Retain the saved device references.
    for (const [key, bot] of bots)
      if (isAccount(models[bot.model]?.kind)) {
        if (!bot.slot) bots.delete(key)
        else Object.assign(bot, { live: false, online: false })
      }
    const old = bots.get(d.unit)
    const slot =
      method === 'switch'
        ? old?.slot
        : saved
          ? d.slot || old?.slot || (method === 'saved' ? 'legacy' : d.unit)
          : old?.slot
    bots.set(d.unit, {
      unit: d.unit,
      model: d.model || baseModel,
      alias: old?.alias,
      slot,
      live: true,
      auto: method === 'switch' ? !!old?.auto : saved,
    })
    active = d.unit
    persist()
  }
  function preferred(auto = true) {
    const choices = [...bots.values()].filter((b) => b.slot && (!auto || b.auto))
    return choices.find((b) => b.unit === active) || choices[0]
  }
  function setAuto(enabled) {
    const b = bots.get(data.unit)
    if (b) {
      b.auto = enabled
      persist()
    }
  }
  function offline(forget = false) {
    const b = bots.get(data.unit)
    if (!b) return
    b.auto = false
    if (forget) delete b.slot
    else {
      b.live = false
      b.online = false
      if (!b.slot) bots.delete(data.unit)
    }
    persist()
  }
  async function scan() {
    if (scanning || authBusy || !window.__TAURI__?.core) return
    scanning = true
    try {
      for (const b of Array.from(bots.values())) {
        if (demo && !b.live && b.unit === preferred()?.unit) continue
        if (isAccount(models[b.model]?.kind)) continue
        if (b.unit === data.unit || (!b.live && (!b.auto || !b.slot))) continue
        try {
          const d = await invoke('background', { unit: b.unit, slot: b.live ? null : b.slot })
          if (demo && !b.live && b.unit === preferred()?.unit) continue
          if (isAccount(models[b.model]?.kind)) continue
          if (b.unit === data.unit || d?.unit !== b.unit) continue
          Object.assign(b, { status: d.status, battery: d.battery, online: true, live: true })
        } catch {
          b.online = false
        }
      }
    } finally {
      scanning = false
      if (panel.open && directory.hidden) cards()
    }
  }
  function cards() {
    list.replaceChildren()
    const rows = [...bots.values()]
    if (!rows.length) rows.push({ model: modelId(), sample: true })
    for (const bot of rows) {
      const on = !demo && bot.unit === data.unit,
        p = models[bot.model]
      const b = document.createElement('button')
      b.className = 'bot' + (on ? ' active' : '')
      b.dataset.unit = bot.unit || 'example'
      b.innerHTML = icon('robot-vacuum') + '<strong></strong><small></small><span></span><em></em>'
      b.querySelector('strong').textContent = bot.alias || p.name
      b.querySelector('small').textContent = bot.sample
        ? tr('Пример устройства')
        : (bot.alias ? p.name + ' · ' : '') +
          (bot.slot ? tr('Сохранён') : tr('До закрытия')) +
          ' · ' +
          bot.unit.slice(-4).toUpperCase()
      b.querySelector('span').textContent = bot.sample
        ? tr('Посмотреть все профили')
        : bot.online
          ? (states[bot.status] || tr('Подключён')) + ' · ' + bot.battery + '%'
          : bot.live
            ? tr('Нет связи')
            : tr('Нажмите для подключения')
      b.querySelector('em').textContent = bot.sample
        ? tr('Демо')
        : on
          ? tr('Выбран')
          : bot.online
            ? tr('В сети')
            : ''
      b.onclick = async () => {
        if (authBusy) return
        if (bot.sample) return catalogPage()
        if (on) {
          panel.close()
          return tabTo('overview')
        }
        byId('fleetMsg').textContent = tr('Подключаю ') + p.name + '…'
        await pair(bot.live ? 'switch' : 'saved', 0, '', false, bot.live ? bot.unit : bot.slot)
      }
      if (bot.offerXiaomi && bot.slot && !bot.live && !window.privacyUI?.blocked) {
        const card = document.createElement('div')
        card.className = 'savedXiaomi'
        const connect = document.createElement('button')
        connect.disabled = authBusy
        connect.innerHTML = icon('cloud')
        connect.append(phrase('Войти через Xiaomi Home', 'Connect via Xiaomi Home'))
        connect.onclick = async () => {
          if (authBusy || window.privacyUI?.blocked) return
          connect.disabled = true
          byId('fleetMsg').textContent = tr('Подключаю ') + p.name + '…'
          await pair('saved', 0, '', false, bot.slot, 'cloud')
        }
        card.append(b, connect)
        list.append(card)
      } else list.append(b)
    }
  }
  function owned() {
    directory.hidden = true
    byId('owned').hidden = false
    byId('ownedTab').classList.add('selected')
    byId('catalogTab').classList.remove('selected')
    byId('fleetMsg').textContent = ''
    showroom.clear(byId('preview'))
    cards()
  }
  const highlights = ['ov71gl', 'c102gl', 'b108gl', 'd109gl', 'e101gb', 's5', 'a15', 'v1']
  const order = (id) => {
    const i = highlights.indexOf(id.split('.')[2])
    return i < 0 ? 100 : i
  }
  const keys = Object.keys(models)
    .filter((k) => models[k].kind !== 'roborock' && !isPartner(models[k].kind))
    .sort((a, b) => order(a) - order(b) || models[a].name.localeCompare(models[b].name))
  function describe(p) {
    return [
      isHomeCloud(p.kind) && !p.map && phrase('Базовое управление', 'Basic controls'),
      tr('Уборка'),
      p.actions.pause && tr('Пауза'),
      tr('На базу'),
      p.writes.fan && tr('Мощность'),
      p.writes.water && tr('Подача воды'),
      p.map && (p.mapViewOnly ? phrase('Просмотр карты', 'Map preview') : tr('Карта')),
      p.actions.rooms && tr('Комнаты'),
      p.actions.zone && tr('Зоны'),
      p.actions.drive && tr('Пульт'),
      Object.keys(dockCommands(p)).some((k) => p.actions[k]) && tr('Станция'),
      (p.read.brush || p.actions.resetPart) && tr('Ресурс'),
      p.actions.locate && tr('Поиск'),
    ].filter(Boolean)
  }
  function choose(id) {
    selectedModel = id
    const p = models[id]
    for (const b of byId('modelList').children) b.classList.toggle('selected', b.dataset.model === id)
    byId('modelCard').hidden = !p
    if (!p) return
    byId('modelName').textContent = p.name
    byId('modelId').textContent = rawModel(id) + ' · ' + protocolName(p)
    byId('features').replaceChildren(
      ...describe(p).map((t) => {
        const e = document.createElement('span')
        e.textContent = t
        return e
      }),
    )
    byId('tryModel').hidden = !demo
    showroom.show(byId('preview'), id)
  }
  function filter() {
    const simple = (v) => v.toLowerCase().replace(/[\s_-]+/g, '')
    const search = simple(byId('modelSearch').value)
    const shown = keys.filter((k) =>
      simple(
        rawModel(k) +
          ' ' +
          models[k].name +
          ' ' +
          protocolName(models[k]) +
          (isAccount(models[k].kind) ? '' : ' Xiaomi Home'),
      ).includes(search),
    )
    const target = byId('modelList')
    target.replaceChildren(
      ...shown.map((id) => {
        const b = document.createElement('button')
        b.dataset.model = id
        b.innerHTML = '<strong></strong><small></small>'
        b.firstChild.textContent = models[id].name
        b.lastChild.textContent =
          rawModel(id) + (isAccount(models[id].kind) ? ' · ' + vendorName(models[id].kind) : '')
        b.onclick = () => choose(id)
        return b
      }),
    )
    if (!shown.length) target.textContent = tr('Такого профиля пока нет.')
    choose(shown.includes(selectedModel) ? selectedModel : shown[0])
    target.scrollTop = 0
    target.querySelector('.selected')?.scrollIntoView({ block: 'nearest' })
  }
  function catalogPage() {
    byId('fleetMsg').textContent = ''
    directory.hidden = false
    byId('owned').hidden = true
    byId('ownedTab').classList.remove('selected')
    byId('catalogTab').classList.add('selected')
    byId('modelSearch').value = ''
    selectedModel = modelId()
    filter()
  }
  function open(catalog = false) {
    if (authBusy || busy || armed || awaiting || atlas.editing || engineering.reading)
      return toast(tr('Дождитесь завершения управления.'))
    panel.showModal()
    if (catalog) catalogPage()
    else owned()
  }
  function tryModel() {
    if (!demo || authBusy || !models[selectedModel]) return
    clearTimeout(restoreTimer)
    clearTimeout(demoTimer)
    version++
    selected = []
    some = false
    current = 'overview'
    demoBox = null
    stage = angle = 0
    demoOrder = [10]
    demoPos = [151, 267]
    trail = walk
    data = { ...initial(), model: selectedModel, faults: [], status: selectedModel === baseModel ? 5 : 9 }
    for (const key of Object.keys(data)) {
      if (
        !['faults', 'status', 'battery', 'model', 'rooms'].includes(key) &&
        !(key in profile().read) &&
        !(profile().kind === 'miio' && ['area', 'time'].includes(key))
      )
        delete data[key]
    }
    if (!supports('rooms')) data.rooms = []
    if (profile().writes.wetness) data.wetness = 16
    if (profile().writes.childLock) data.childLock = 0
    if (profile().controls?.demo) {
      for (const [key, options] of Object.entries(profile().writes))
        data[key] ??= profile().bools.includes(key) ? false : options[0]
      Object.assign(data, profile().controls.demo)
    }
    for (const [key, allowed] of Object.entries(profile().writes))
      if (key !== 'volume' && typeof data[key] === 'number' && !allowed.includes(data[key]))
        data[key] = allowed[0]
    atlas.reset()
    engineering.reset()
    resetView()
    mapView()
    panel.close()
    update()
    toast(tr('Демо · команды остаются на Mac'))
  }
  function paint() {
    const p = profile(),
      id = modelId()
    if (!demo && data.unit && bots.has(data.unit))
      Object.assign(bots.get(data.unit), { online, battery: data.battery, status: data.status })
    if (panel.open && directory.hidden) cards()
    const many = !demo && bots.size > 1
    const shortId = data.unit?.slice(-4).toUpperCase()
    byId('brandName').textContent = many
      ? bots.get(data.unit)?.alias || p.name.replace(/^Xiaomi (Robot Vacuum )?/, '') + ' · ' + shortId
      : 'BlankClean'
    byId('fleetBtn').title = many
      ? tr('Выбран ') + p.name + ' · ' + shortId + tr(' — Мои роботы')
      : tr('Мои роботы')
    const heading = byId('robotName')
    const name = (!demo && bots.get(data.unit)?.alias) || p.name
    heading.textContent = heading.title = name
    heading.classList.toggle('longName', name.length > 32)
    $('.model h2').textContent = p.name
    const show = byId('showroom')
    if (id !== lastViewer) {
      lastViewer = id
      show.hidden = false
      showroom.show(show, id)
      byId('partsBtn').innerHTML = icon('scan') + tr('Устройство')
      byId('partsBtn').title = tr('Посмотреть устройство и датчики')
    }
    const hasMap = !!p.map
    for (const el of [byId('quickMap'), $('[data-page=map]'), byId('target')]) el.hidden = !hasMap
    $('[data-page=engineering]').hidden = isAccount(p.kind) || !!data.viaXiaomi
    $('[data-page=remote]').hidden = !supports('drive')
    byId('scope').hidden = !supports('rooms') || (!data.rooms?.length && !some)
    byId('zone').hidden = !supports('zone')
    byId('locate').hidden = !supports('locate')
    byId('station').hidden = !data.dockSettings && !Object.keys(dockCommands(p)).some(supports)
    byId('station').disabled = busy || !online || authBusy || armed || awaiting
    for (const key of ['stop', 'home']) byId(key).disabled ||= !supports(key)
    const action = primaryAction()
    byId('go').disabled ||=
      !supports(action) ||
      (roomsFromMap(p) && action === 'start' && (data.dockTask != null || (some && (mapBusy || data.mapStamp == null || !data.floorSaved)))) ||
      (action === 'start' &&
        some &&
        (!supports('rooms') || !selected.every((id) => data.rooms?.some((r) => r.id === id))))
    if (!supports(action))
      byId('go').textContent =
        action === 'start'
          ? phrase('Запуск недоступен', 'Start unavailable')
          : running()
            ? tr('Пауза недоступна')
            : tr('Продолжение недоступно')
    let visible = 0
    for (const k of ['mode', 'fan', 'water', 'times']) {
      const box = byId(k),
        hide = !writable(k)
      if (!hide) visible++
      if (k === 'times') box.parentElement.hidden = hide
      else {
        box.hidden = hide
        box.previousElementSibling.hidden = hide
      }
      for (const e of box.children) e.hidden = !writable(k, +e.dataset.value)
      if (k === 'fan' || k === 'water')
        box.style.gridTemplateColumns = 'repeat(' + (p.writes[k]?.length || 1) + ',1fr)'
    }
    byId('profileInfo').hidden = visible > 1
    $('#profileInfo p').textContent = describe(p).join(' · ')
    byId('quickScenes').hidden = !p.controls?.quickScenes
    serviceUI.refresh()
    if (byId('stationPanel').open) station()
  }
  function station() {
    const panel = byId('stationPanel')
    if (!panel.open) panel.showModal()
    const dreame = isHomeCloud(profile().kind)
    const dock = profile().controls?.dock
    byId('dockReadings').replaceChildren(...(dock?.readings() ?? []))
    const stateLabel = dock?.tasks[data.dockTask] || dreame &&
      {
        1: phrase('Промывка', 'Washing'),
        2: phrase('Сушка', 'Drying'),
        4: phrase('Промывка приостановлена', 'Washing paused'),
      }[data.dock]
    byId('dockNote').textContent =
      profile().name +
      ' · ' +
      (online ? stateLabel || states[data.status] || tr('Неизвестный режим') : tr('Нет связи')) +
      tr(' · Для запуска робот должен быть на базе.')
    byId('dockControls').replaceChildren(
      ...Object.entries(dockCommands(profile()))
        .filter(
          ([key]) =>
            supports(key) &&
            (dock?.show(key) ?? true) &&
            (!dreame ||
              (key === 'stopDry'
                ? data.dock === 2
                : key === 'pauseWash'
                  ? data.dock === 1
                  : key === 'resumeWash'
                    ? data.dock === 4
                    : true)),
        )
        .map(([key, title]) => {
          const b = document.createElement('button')
          b.textContent = title
          b.dataset.dock = key
          const valid = () =>
            online &&
            !busy &&
            !awaiting &&
            !authBusy &&
            (dock ? dock.can(key) : dreame
              ? ['stopDry', 'pauseWash', 'resumeWash'].includes(key) ||
                (!data.dock && data.dustState !== 1 && [2, 9].includes(data.status))
              : profile().kind === 'roborock'
                ? key === 'stopWash'
                  ? data.status === 7
                  : [2, 9].includes(data.status)
                : (key.startsWith('stop') ? [2, 9, 12, 14, 20] : [2, 9]).includes(data.status))
          b.disabled = !valid()
          b.onclick = async () => {
            const epoch = version
            if (
              !(await confirmAction(
                title + '?',
                profile().name +
                  ' · ' +
                  (demo ? tr('Только демонстрация') : tr('Команда будет отправлена на станцию.')),
              ))
            )
              return
            if (epoch !== version || !valid()) return
            if (demo || dock?.monitor !== key) panel.close()
            if (demo) {
              if (dock) data.dockTask = key.startsWith('stop') ? null : key
              data.status = key.startsWith('stop') ? 9 : 14
              update()
              toast(tr('Демо · ') + title)
              return
            }
            await run(key)
          }
          return b
        }),
    )
  }
  byId('catalogTab').textContent = tr('Профили · ') + keys.length
  byId('fleetBtn').onclick = byId('myBots').onclick = () => open()
  byId('seeProfile').onclick = () => open(true)
  byId('ownedTab').onclick = owned
  byId('catalogTab').onclick = catalogPage
  byId('modelSearch').oninput = filter
  byId('tryModel').onclick = tryModel
  byId('station').onclick = station
  byId('stationPanel').addEventListener('close', () => byId('dockReadings').replaceChildren())
  panel.oncancel = (e) => {
    if (authBusy) e.preventDefault()
  }
  panel.onclose = () => showroom.clear(byId('preview'))
  byId('addBot').onclick = byId('addAnother').onclick = () => {
    if (authBusy) return
    panel.close()
    byId('ip').value = ''
    openPanel(true)
  }
  setInterval(scan, 35000)
  return { open, remember, setAuto, offline, preferred, paint, scan, bots, persist }
})()

function activeFaultCodes() {
  const codes = Array.isArray(data.faults) ? data.faults.filter(n => Number.isInteger(n) && n !== 0) : []
  if (profile()?.controls?.alerts && Number.isInteger(data.stationError) && data.stationError > 0)
    codes.push(data.stationError)
  return [...new Set(codes)]
}

function faultSummary(codes) {
  const alerts = profile()?.controls?.alerts
  return alerts ? codes.map(alerts.fault).join(' · ') : codes.join(', ')
}
