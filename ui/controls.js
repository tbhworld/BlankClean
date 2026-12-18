window.confirmAction = (title, text) =>
  new Promise((resolve) => {
    const d = $('#confirmAction')
    if (d.open) {
      resolve(false)
      return
    }
    $('#confirmName').textContent = title
    $('#confirmBody').textContent = text
    let confirmed = false
    $('#doAction').onclick = () => {
      confirmed = true
      d.close()
    }
    $('#cancelAction').onclick = () => d.close()
    d.onclose = () => resolve(confirmed)
    d.showModal()
  })
;(() => {
  const panel = $('#advancedPanel'),
    msg = (t) => ($('#settingsResult').textContent = t)
  const route = ['route', tr('Маршрут'), [tr('Быстрый'), tr('Обычный'), tr('Тщательный')], 1]
  const specs = [
    route,
    ['avoid', tr('Обход препятствий'), [tr('Меньше касаний'), tr('Больше охват')], 0],
    ['carpet', tr('Ковры'), [tr('Автоматически'), tr('Объехать'), tr('Игнорировать'), tr('Пересечь')], 0],
    ['volume', tr('Громкость')],
    ['wetness', bcLanguage === 'ru' ? 'Влажность салфеток' : 'Mop moisture'],
    ['childLock', bcLanguage === 'ru' ? 'Блокировка кнопок' : 'Child lock'],
    ['lock', tr('Блокировка кнопок')],
    ['gentle', bcLanguage === 'ru' ? 'Бережный объезд препятствий' : 'Collision avoidance'],
    ['led', bcLanguage === 'ru' ? 'Подсветка кнопок' : 'Button lights'],
    ['boost', tr('Усиление на коврах')],
    ['detect', tr('Распознавание ковров')],
    ['showCarpet', tr('Ковры на карте')],
    ['first', tr('Сначала ковры')],
    ['deep', tr('Глубокая чистка ковров')],
    ['padSwing', tr('Выдвигать салфетку')],
    ['brushSwing', tr('Выдвигать боковую щётку')],
  ]
  window.settingTitle = (key, value) => {
    if (key === 'mode') return modes[value - 1]?.[1]
    if (key === 'water' || key === 'fan') return levels[key][value]
    if (key === 'times') return value + '×'
    if (key === 'wetness') return value + ' / 32'
    if (key === 'volume') return value + '%'
    const spec = specs.find(([k]) => k === key)
    if (spec?.[2]) return spec[2][value - spec[3]]
    if (spec || typeof value === 'boolean') return value ? phrase('Вкл.', 'On') : phrase('Выкл.', 'Off')
  }
  const fields = new Map()
  const available = () => online && !authBusy && !busy && !awaiting && !armed && !engineering.reading
  const choices = () => data.rooms || []
  const localKey = () => 'bc4.scenes.' + (demo ? 'demo' : data.unit)
  const getScenes = () => {
    try {
      return JSON.parse(localStorage.getItem(localKey()) || '[]')
    } catch {
      return []
    }
  }
  let settingsOwner
  const tuningKey = () => JSON.stringify([version, modelId(), data.unit, demo])
  function settings() {
    settingsOwner = tuningKey()
    const grid = $('#settingsList')
    grid.replaceChildren()
    fields.clear()
    const p = profile()
    const groups = p.controls?.groups
      ? [[null, [route]], ...p.controls.groups]
      : [
          [
            null,
            specs.filter(([key]) =>
              ['route', 'avoid', 'gentle', 'wetness', 'padSwing', 'brushSwing'].includes(key),
            ),
          ],
          [
            tr('Ковры'),
            specs.filter(([key]) =>
              ['carpet', 'boost', 'detect', 'showCarpet', 'first', 'deep'].includes(key),
            ),
          ],
          [
            bcLanguage === 'ru' ? 'Звук и управление' : 'Sound and controls',
            specs.filter(([key]) => ['volume', 'led', 'childLock', 'lock'].includes(key)),
          ],
        ]
          .filter(([, rows]) => rows.some(([key]) => writable(key)))
          .map(([title, rows], i) => [i ? title : null, rows])
    for (const [title, rows] of groups) {
      if (title && rows.some(([key]) => writable(key))) {
        const heading = document.createElement('h3')
        heading.textContent = title
        grid.append(heading)
      }
      for (const [key, label, options, first, step = 1] of rows) {
        if (!writable(key)) continue
        const row = document.createElement('label')
        const header = document.createElement('span')
        header.textContent = label
        row.append(header)
        let field = document.createElement(options ? 'select' : 'input')
        field.id = 'set-' + key
        if (options) {
          options.forEach((label, i) => {
            const code = first + i * step
            if (writable(key, code)) field.add(new Option(label, code))
          })
          field.value = data[key] ?? ''
        } else if (key === 'volume' || key === 'wetness') {
          field.type = 'range'
          field.min = key === 'volume' ? 0 : 1
          field.max = key === 'volume' ? 100 : 32
          field.value = data[key] ?? 0
          field.oninput = () =>
            (header.textContent = label + ' · ' + field.value + (key === 'volume' ? '%' : ' / 32'))
          field.oninput()
        } else {
          field.type = 'checkbox'
          field.checked = Boolean(data[key])
          row.className = 'switch'
        }
        row.append(field)
        if (data[key] == null || (options && field.value === '')) {
          field.disabled = true
          header.textContent += tr(' · нет данных')
        }
        fields.set(key, { field, initial: Number(data[key]) })
        grid.append(row)
      }
    }
    // Brand presets fill only supported controls. They never submit on selection.
    if (p.kind === 'miot' && !p.controls) {
      const recipes = [
        [phrase('Вдоль стен', 'Edges'), { padSwing: 1, brushSwing: 1 }],
        [phrase('Глубокая чистка', 'Deep carpets'), { carpet: 0, boost: 1, deep: 1, first: 1 }],
        [phrase('Без ковров', 'Avoid carpets'), { carpet: 1, first: 0, deep: 0 }],
      ]
      const buttons = document.createElement('div')
      buttons.className = 'tuneProfiles'
      for (const [label, changes] of recipes) {
        const entries = Object.entries(changes)
        if (!entries.every(([k, v]) => fields.has(k) && !fields.get(k).field.disabled && writable(k, v)))
          continue
        const b = document.createElement('button')
        b.textContent = label
        b.onclick = () => {
          for (const [k, v] of entries) {
            const input = fields.get(k).field
            if (input.type === 'checkbox') input.checked = !!v
            else input.value = v
          }
          msg(phrase('Проверьте настройки и нажмите «Применить».', 'Review your settings and press Apply.'))
        }
        buttons.append(b)
      }
      if (buttons.childElementCount) grid.prepend(buttons)
    }
    const jobs = $('#extraJobs')
    jobs.replaceChildren()
    for (const [key, title] of Object.entries(p.controls?.jobs ?? {})) {
      if (supports(key) === false) continue
      const button = document.createElement('button')
      button.textContent = title
      button.disabled = [1, 2, 9].includes(data.status) === false
      button.onclick = () => job(key, [])
      jobs.append(button)
    }
    $('[data-pane=tune]').hidden = !fields.size
    $('[data-pane=jobs]').hidden = !hasJobs(p)
    $('[data-pane=scenes]').hidden = !['mode', 'water', 'fan', 'times'].some((k) => writable(k))
    $('#pickZone').hidden = $('#pickZone').nextElementSibling.hidden = !supports('zone')
    $('#spot').hidden = $('#spot').nextElementSibling.hidden = !supports('spot')
    $('#skip').hidden = $('#skipRoom').parentElement.hidden = !supports('skip')
    $('#skipRoom').replaceChildren(
      new Option(tr('Выберите комнату'), ''),
      ...choices().map((r) => new Option(r.name, r.id)),
    )
    $('#skip').disabled = !running() || !choices().length
    $('#spot').disabled =
      data.provider === 'eufy' ? data.status !== 1 || !!data.faults?.length : ![1, 2, 9].includes(data.status)
    $('#pickZone').nextElementSibling.textContent = phrase(
      'Выделите прямоугольник на актуальной карте робота.',
      'Draw a rectangle on the current robot map.',
    )
    $('#pickZone').disabled = !demo && (!mapSrc || offline.active)
    $('#sceneRooms').replaceChildren()
    for (const r of choices()) {
      const b = document.createElement('button')
      b.textContent = r.name
      b.dataset.pick = r.id
      b.classList.toggle('chosen', some && selected.includes(r.id))
      b.onclick = () => b.classList.toggle('chosen')
      $('#sceneRooms').append(b)
    }
    $('#recipe').textContent = recipe(data)
    list()
  }
  function recipe(obj) {
    return [
      modes[obj.mode - 1]?.[1],
      levels.fan[obj.fan],
      obj.mode === 1 || obj.water == null ? null : tr('Вода · ') + levels.water[obj.water],
      obj.times == null ? null : obj.times + '×',
    ]
      .filter(Boolean)
      .join(' · ')
  }
  async function apply(entries) {
    if (!available()) return false
    busy = true
    update()
    let done = 0
    panel.querySelectorAll('button,input,select').forEach((n) => {
      if (!n.disabled) {
        n.disabled = true
        n.dataset.locked = '1'
      }
    })
    try {
      const owner = tuningKey()
      commandCycle++
      for (const [key, v] of entries) {
        if (owner !== tuningKey()) return false
        if (!demo) await command(key, v)
        if (owner !== tuningKey()) return false
        if (key === 'water' && writable('wetness')) data.wetness = [0, 5, 16, 27][v]
        if (key === 'wetness') data.water = v < 6 ? 1 : v > 26 ? 3 : 2
        data[key] = typeof data[key] === 'boolean' ? Boolean(v) : v
        done++
      }
      msg(demo ? tr('Демо · применено изменений ') + done : tr('Команд принято · ') + done)
      return true
    } catch (e) {
      msg(tr('Принято ') + done + tr(' из ') + entries.length + '. ' + localizedError(e))
      return false
    } finally {
      for (const n of panel.querySelectorAll('[data-locked]')) {
        n.disabled = false
        delete n.dataset.locked
      }
      busy = false
      update()
      if (!demo) setTimeout(poll, 1200)
    }
  }
  $('#applySettings').onclick = async () => {
    let entries = []
    fields.forEach(({ field, initial }, key) => {
      const v = field.type === 'checkbox' ? Number(field.checked) : +field.value
      if (!field.disabled && v !== initial) entries.push([key, v])
    })
    if (!entries.length) return msg(tr('Нет изменений.'))
    if (entries.some(([key, v]) => ['multiFloor', 'saveMap'].includes(key) && v === 0)) {
      if (
        (await confirmAction(
          phrase('Изменить хранение карт?', 'Change map storage?'),
          phrase(
            'Сохранённые карты и расписания могут стать недоступны.',
            'Saved maps and schedules may become unavailable.',
          ),
        )) === false
      )
        return
    }
    if (
      tuningKey() !== settingsOwner ||
      !entries.every(([k, v]) => writable(k, v) && Number(data[k]) === fields.get(k).initial)
    ) {
      settings()
      return msg(
        phrase(
          'Настройки изменились. Проверьте значения ещё раз.',
          'Settings changed. Review the current values.',
        ),
      )
    }
    if (await apply(entries)) settings()
  }
  function pane(name) {
    if (busy) return
    msg(demo ? tr('Демонстрация · без отправки команд') : '')
    $$('[data-pane]').forEach((b) => {
      b.classList.toggle('selected', b.dataset.pane === name)
      $('#' + b.dataset.pane).hidden = b.dataset.pane !== name
    })
    if (name !== 'robotService') $('#robotService').replaceChildren()
    else if (hasModelService(profile())) profile().controls.service()
    else serviceUI.open()
  }
  for (const b of $$('[data-pane]')) b.onclick = () => pane(b.dataset.pane)
  const quick = $('#quickScenes')
  quick.title = bcLanguage === 'ru' ? 'Быстрые команды · сценарии' : 'Shortcuts · scenes'
  quick.setAttribute('aria-label', quick.title)
  quick.onclick = () => {
    if (!available()) return
    settings()
    panel.showModal()
    pane('scenes')
    $('#scenarios button')?.focus()
  }
  $('#advanced').onclick = () => {
    if (!available()) return
    settings()
    panel.showModal()
    pane($('[data-pane]:not([hidden])')?.dataset.pane || 'scenes')
  }
  panel.addEventListener('close', () => $('#robotService').replaceChildren())
  panel.oncancel = (e) => {
    if (busy) e.preventDefault()
  }
  $$('.dismiss').forEach((b) => (b.onclick = () => !authBusy && b.closest('dialog').close()))
  $('#pickZone').onclick = async () => {
    panel.close()
    await tabTo('map')
    if (!atlas.editing) $('#zone').click()
  }
  async function job(op, ids) {
    if (!available() || (op === 'skip' && (!running() || !ids.length)))
      return msg(tr('Проверьте состояние и выберите комнату.'))
    const epoch = version
    const task = profile().controls?.jobs?.[op]
    if (
      !demo &&
      !(await confirmAction(
        task ? task + '?' : op === 'skip' ? tr('Пропустить комнату?') : tr('Запустить точечную уборку?'),
        task ? (op.endsWith('Map')
          ? phrase('Робот начнёт движение. Текущая карта может измениться.', 'The robot will move and the current map may change.')
          : phrase('Робот начнёт уборку.', 'The robot will start cleaning.')) : op === 'skip'
          ? tr('Выбрано · ') + choices().find((r) => r.id === ids[0])?.name
          : tr('Робот начнёт уборку рядом с собой.'),
      ))
    )
      return
    if (epoch !== version || !available() || (op === 'skip' && !running())) return
    panel.close()
    if (demo) {
      if (op === 'skip') {
        demoOrder = demoOrder.filter((id) => id !== ids[0])
        stage = 0
        if (!demoOrder.length) simulate('home')
      } else {
        simulate('start', 0, [10])
        demoBox = [Math.max(53, demoPos[0] - 36), Math.max(40, demoPos[1] - 36), 72, 72]
      }
      update()
      tabTo('map')
      return
    }
    try {
      busy = true
      update()
      await command(op, 0, ids)
      toast(tr('Команда принята. Проверьте состояние пылесоса.'))
    } catch (e) {
      toast(e)
    } finally {
      busy = false
      update()
      setTimeout(poll, 750)
    }
  }
  $('#spot').onclick = () => job('spot', [])
  $('#skip').onclick = () => job('skip', $('#skipRoom').value ? [+$('#skipRoom').value] : [])
  $('#saveScene').onclick = () => {
    const name = $('#sceneName').value.trim(),
      rooms = $$('#sceneRooms button.chosen').map((n) => +n.dataset.pick)
    if (!name) return msg(tr('Введите название сценария.'))
    const { mode, fan, water, times } = data
    if (![mode, fan, water, times].some(Number.isInteger)) return msg(tr('Дождитесь загрузки всех настроек.'))
    const row = {
      name,
      mode,
      fan,
      water,
      times,
      rooms,
      ...(rooms.length && roomsFromMap(profile()) ? { floor: data.floor } : {}),
      labels: rooms.map((x) => choices().find((r) => r.id === x)?.name),
    }
    const scenes = getScenes()
    if (scenes.length >= 50) return msg(tr('Сохранено 50 сценариев. Удалите ненужные.'))
    scenes.unshift(row)
    localStorage.setItem(localKey(), JSON.stringify(scenes))
    $('#sceneName').value = ''
    msg(tr('Сохранено · ') + (rooms.length ? row.labels.join(', ') : tr('вся квартира')))
    list()
  }
  function list() {
    const scenes = getScenes(),
      target = $('#scenarios')
    target.replaceChildren()
    scenes.forEach((s, i) => {
      const row = document.createElement('div')
      row.className = 'scenario'
      const l = document.createElement('div'),
        strong = document.createElement('strong'),
        info = document.createElement('p')
      strong.textContent = s.name
      info.textContent = (s.rooms.length ? s.labels.join(', ') : tr('Вся квартира')) + ' · ' + recipe(s)
      l.append(strong, info)
      const start = document.createElement('button')
      start.textContent = tr('Выбрать')
      start.onclick = async () => {
        if (s.rooms.length && roomsFromMap(profile()) && s.floor !== data.floor)
          return msg(tr('Комнаты изменились. Сохраните сценарий заново.'))
        if (s.rooms.some((id, i) => !choices().some((r) => r.id === id && r.name === s.labels[i])))
          return msg(tr('Комнаты изменились. Сохраните сценарий заново.'))
        if (
          !demo &&
          !(await confirmAction(
            tr('Применить «') + s.name + '»?',
            tr('Настройки будут отправлены пылесосу. Для запуска уборки нажмите основную кнопку отдельно.'),
          ))
        )
          return
        const entries = ['mode', 'fan', 'water', 'times']
          .filter(
            (k) =>
              writable(k, s[k]) &&
              Number.isInteger(s[k]) &&
              !((s.mode === 1 && k === 'water') || (s.mode === 2 && k === 'fan')) &&
              data[k] !== s[k],
          )
          .map((k) => [k, s[k]])
        if (await apply(entries)) {
          some = s.rooms.length > 0
          selected = [...s.rooms]
          panel.close()
          mapView()
          tabTo('overview')
          toast(tr('Сценарий выбран · ') + s.name)
        }
      }
      const del = document.createElement('button')
      del.innerHTML = icon('x')
      del.title = tr('Удалить сценарий')
      del.onclick = async () => {
        if (!(await confirmAction(tr('Удалить сценарий?'), s.name))) return
        scenes.splice(i, 1)
        localStorage.setItem(localKey(), JSON.stringify(scenes))
        list()
      }
      row.append(l, start, del)
      target.append(row)
    })
  }
})()
