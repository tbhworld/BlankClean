const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    for (const [locale, method, d9 = false] of [
      ['ru-RU', 'dreame', true],
      ['ru-RU', 'dreame'],
      ['en-US', 'dreame'],
      ['ru-RU', 'mova'],
      ['en-US', 'mova'],
    ]) {
      const service = method === 'mova' ? 'MOVAhome' : 'Dreamehome'
      const p = await b.newPage({
        locale,
        viewport: locale === 'ru-RU' ? { width: 1200, height: 775 } : { width: 935, height: 640 },
      })
      const errors = []
      p.setDefaultTimeout(4500)
      p.on('pageerror', (e) => {
        errors.push(String(e))
        console.error(e)
      })
      await p.addInitScript(
        ({ method, d9 }) => {
          const mova = method === 'mova',
            provider = method + 'home'
          let local = false
          const model = d9 ? 'dreame.vacuum.p2259' : mova ? 'mova.vacuum.r2475a' : 'dreame.vacuum.r502ka'
          const robot = {
            provider,
            unit: (mova ? 'mv' : 'dh') + '0123456789abcdef',
            model,
            mqtt: true,
            status: 9,
            battery: 93,
            area: 1200,
            time: 1140,
            faults: [],
            rooms: [],
            cloud: false,
            hasCloud: true,
            fan: 2,
            water: 2,
            ...(d9 ? {} : { mode: 3, dock: 0, mop: 43, detergent: 79 }),
            brush: 81,
            brushHours: 220,
            side: 57,
            filter: 36,
          }
          window.activityCalls = []
          window.__TAURI__ = {
            core: {
              invoke: async (op, a = {}) => {
                if (op === 'cloud_privacy') {
                  if (a.blocked != null) local = a.blocked
                  return { blocked: local, login: 0, maps: 0, [method]: 4 }
                }
                if (op === method + '_begin') {
                  if (a.account !== 'user@example.invalid' || a.password !== 'synthetic-pass' || local)
                    throw Error('unexpected login')
                  if (mova && a.region !== 'eu') throw Error('wrong region')
                  if (window.failLogin)
                    throw mova
                      ? 'Проверьте аккаунт и регион MOVAhome.'
                      : 'Проверьте аккаунт и регион Dreamehome.'
                  return
                }
                if (op === 'qr_read')
                  return {
                    provider,
                    devices: [
                      { name: 'Robot', model, supported: true },
                      { name: '<img src=x>', model: 'dreame.vacuum.r5039x', supported: false },
                    ],
                  }
                if (op === 'pair') {
                  if (a.method === 'saved') {
                    if (a.slot !== robot.unit || local) throw 'Нет сохранённого подключения.'
                    window.restored = true
                    return { ...robot, slot: robot.unit }
                  }
                  if (a.method !== method || a.index !== 0 || !a.save || a.token || a.ip)
                    throw 'Incorrect provider'
                  return { ...robot, slot: robot.unit }
                }
                if (op === 'map_access') {
                  robot.cloud = a.enabled
                  if (!a.enabled) robot.rooms = []
                  return
                }
                if (op === 'fetch_map') {
                  if (local || a.unit !== robot.unit || !robot.cloud) throw Error('map not permitted')
                  robot.rooms = [
                    { id: 2, name: 'Studio' },
                    { id: 7, name: '' },
                  ]
                  robot.floor = 12
                  window.mapTicket = (window.mapTicket || 400) + 1
                  const scene = {
                    stamp: window.mapTicket,
                    floor: 12,
                    width: 170,
                    height: 125,
                    pngPadding: 4,
                    bounds: [0, 0, 8500, 6250],
                    mm: 50,
                    blocks: [
                      [5, 5, 160, 2, -1],
                      [5, 7, 2, 111, -1],
                      [163, 7, 2, 111, -1],
                      [5, 118, 160, 2, -1],
                      [99, 7, 2, 53, -1],
                      [99, 80, 2, 38, -1],
                      [7, 7, 92, 111, 2],
                      [101, 7, 62, 111, 7],
                      [99, 60, 2, 20, 2],
                    ],
                    bot: [25, 60, 0],
                    dock: [10, 60, 0],
                    walls: [],
                    path: [
                      [10, 60, 0],
                      [25, 60, 0],
                    ],
                    zones: [],
                    restricted: [],
                    dry: [],
                  }
                  const c = document.createElement('canvas')
                  c.width = (scene.width + 2 * scene.pngPadding) * 4
                  c.height = (scene.height + 2 * scene.pngPadding) * 4
                  const ctx = c.getContext('2d')
                  ctx.translate(scene.pngPadding * 4, scene.pngPadding * 4)
                  for (const [x, y, w, h, r] of scene.blocks) {
                    ctx.fillStyle = r === 2 ? '#385d72' : r === 7 ? '#596787' : '#bcc6ce'
                    ctx.fillRect(x * 4, y * 4, w * 4, h * 4)
                  }
                  return { rooms: robot.rooms, floor: robot.floor, scene, png: c.toDataURL().split(',')[1] }
                }
                if (op === 'clean_zone') {
                  if (!robot.cloud || local || a.stamp !== window.mapTicket || a.unit !== robot.unit)
                    throw Error('wrong map')
                  window.zoneArea = a.area
                  robot.status = 4
                  return
                }
                if (op === 'forget') {
                  window.forgot = a.slot
                  return
                }
                if (op === 'device') {
                  if (a.unit !== robot.unit || local) throw Error('wrong unit')
                  if (a.op === 'pose') {
                    window.poseCount = (window.poseCount || 0) + 1
                    return { stamp: window.mapTicket, bot: [32, 60, 45] }
                  }
                  if (a.rooms?.length && a.op !== 'start') throw 'unexpected rooms'
                  window.activityCalls.push(a.op)
                  if (a.op === 'refresh' && window.stale) {
                    window.stale = false
                    return { ...robot, status: 4 }
                  }
                  if (['left', 'right', 'forward'].includes(a.op)) {
                    if (window.stepping) throw Error('concurrent motion')
                    window.stepping = true
                    if (window.delayAck) await new Promise((resolve) => { window.completeStep = resolve })
                    else await new Promise((resolve) => setTimeout(resolve, 170))
                    window.stepping = false
                    if (window.failStep) throw 'lost acknowledgement'
                    return
                  }
                  if (['enter', 'exit'].includes(a.op)) return
                  if (a.op === 'poll' || a.op === 'refresh')
                    return window.stationBusy ? { ...robot, status: 12, dock: 1 } : { ...robot }
                  if (a.op === 'start') window.targetRooms = a.rooms
                  if (['mode', 'fan', 'water'].includes(a.op)) {
                    robot[a.op] = a.value
                    return
                  }
                  if (a.op === 'dry') {
                    robot.dock = 2
                    return
                  }
                  if (a.op === 'stopDry') {
                    robot.dock = 0
                    return
                  }
                  robot.status = { start: 4, pause: 5, resume: 4, stop: 1, home: 6 }[a.op]
                }
              },
            },
          }
        },
        { method, d9 },
      )
      const shot = async (label) => {
        if (process.env.DH_SHOTS) {
          await p.waitForTimeout(340)
          await p.screenshot({
            path: process.env.DH_SHOTS + '/' + (d9 ? 'd9' : method) + '-' + locale + '-' + label + '.png',
          })
        }
      }
      const click = (sel) => p.click(sel)
      const enter = async () => {
        await p.fill('#dhAccount', 'user@example.invalid')
        await p.fill('#dhPassword', 'synthetic-pass')
        await click('#dhSubmit')
        assert.equal(await p.inputValue('#dhPassword'), '')
      }
      await p.goto(pathToFileURL('ui/index.html').href)
      if (locale === 'ru-RU') await click('#theme')
      await click('#myBots')
      await click('#catalogTab')
      await p.fill('#modelSearch', 'L10 Ultra')
      assert.equal(await p.locator('#modelList button').count(), 1)
      assert.match(await p.textContent('#modelId'), /dreame.vacuum.r2257o · Dreamehome/)
      await p.fill('#modelSearch', 'dreame.vacuum.r2228o')
      assert.equal(await p.locator('#modelList button').count(), 2)
      const profiles = await p.evaluate(() => {
        const raw = 'dreame.vacuum.r2228o'
        const local = registerRobot({ model: raw })
        const cloud = registerRobot({ model: raw, provider: 'dreamehome' })
        const ultra = models['dreame.vacuum.r2257o']
        return [
          models[local.model].kind,
          models[cloud.model].kind,
          ultra.writes.mode,
          ultra.read.water,
          'detergent' in ultra.read,
          models['dreame.vacuum.r2469a'].read.water,
        ]
      })
      assert.deepEqual(profiles, ['miot', 'dreamehome', [1, 2, 3], [4, 23], false, [28, 1]])
      await p.fill('#modelSearch', 'L50s')
      assert.equal(await p.locator('#modelList button').count(), 13)
      assert.match(await p.textContent('#modelList'), /L50s Pro Nano/)
      await p.fill('#modelSearch', 'L50s Pro Ultra')
      assert.equal(await p.locator('#modelList button').count(), 8)
      assert.match(await p.textContent('#modelId'), /Dreamehome/)
      await click('#fleetPanel .dismiss')
      await click('#connect')
      await click('[data-tab=dreame]')
      if (method === 'mova') {
        await p.fill('#dhAccount', 'previous@example.invalid')
        await p.fill('#dhPassword', 'other-service')
        await click('[data-tab=nearby]')
        await click('[data-tab=mova]')
        assert.equal(await p.inputValue('#dhAccount'), '')
        assert.equal(await p.inputValue('#dhPassword'), '')
        assert.equal(await p.locator('#dhRegion option[value=ru]').count(), 0)
        assert(!/Dreamehome/i.test(await p.innerText('#modal')))
      }
      assert(await p.isVisible('#saveline'))
      await shot('form')
      if (locale === 'en-US') assert(!/[а-яё]/i.test(await p.innerText('#modal')))
      await p.evaluate(() => (window.failLogin = true))
      await enter()
      assert((await p.textContent('#response')).includes(service))
      await p.evaluate(() => (window.failLogin = false))
      await enter()
      await p.waitForSelector('#dhList button')
      assert.equal(await p.locator('#dhList img').count(), 0)
      assert(await p.locator('#dhList button').last().isDisabled())
      await shot('devices')
      await click('#dhList button:first-child')
      await p.waitForFunction(
        (s) => !demo && !$('#modal').open && online && data.provider === s,
        method + 'home',
      )
      assert(
        !(await p.evaluate(
          () =>
            !savedLogin ||
            Object.values(localStorage).some(
              (v) => v.includes('synthetic-pass') || v.includes('user@example'),
            ),
        )),
      )
      // A periodic read can coincide with sign-in. Pairing must never issue a command.
      assert.deepEqual(
        await p.evaluate(() => activityCalls.filter((op) => !['poll', 'refresh'].includes(op))),
        [],
      )
      assert.equal(await p.isVisible('[data-page=remote]'), method === 'dreame' && !d9)
      for (const sel of ['[data-page=engineering]', '#locate']) assert(!(await p.isVisible(sel)), sel)
      assert.equal(await p.textContent('#badge'), service)
      await p.waitForTimeout(300)
      await p.waitForFunction(() => data.rooms.length === 2 && !!mapSrc)
      await shot('overview')
      for (const selector of ['[data-page=map]', '#advanced', '#water', '#fan'])
        assert(await p.isVisible(selector), selector)
      for (const sel of ['#station', '#mode']) assert.equal(await p.isVisible(sel), !d9, sel)
      if (d9) {
        assert.match(await p.textContent('#robotName'), /D9 Max/)
        assert.equal(await p.evaluate(() => profile().kind), 'dreamehome')
      } else {
        await click('#station')
        await shot('station')
        await click('[data-dock=dry]')
        await click('#doAction')
        await p.waitForFunction(() => data.dock === 2)
        await click('#station')
        await click('[data-dock=stopDry]')
        await click('#doAction')
        await p.waitForFunction(() => data.dock === 0)
      }
      for (const [k, v] of [...(d9 ? [] : [['mode', 4]]), ['fan', 3], ['water', 1]]) {
        await click('#' + k + ' button[data-value="' + v + '"]')
        await p.waitForFunction(([k, v]) => data[k] === v, [k, v])
      }
      await click('[data-page=insights]')
      await click('[data-lens=health]')
      await p.waitForFunction(() => $('#items').textContent.includes('81%'))
      await shot('health')
      await click('[data-page=map]')
      await click('#tilt')
      await click('#rotate')
      assert.match(await p.locator('#plane').getAttribute('style'), /rotate\(30deg\)/)
      const onFloor = (x, y) => p.evaluate(([x, y]) => atlas.projectPoint([x, y]), [x, y])
      const pickRoom = async (x, y) => {
        const point = await onFloor(x, y)
        await p.mouse.click(point.clientX, point.clientY)
      }
      await click('[data-zoom=in]')
      await p.waitForTimeout(350)
      assert.equal(await p.getAttribute('.roomHits', 'viewBox'), '-4 -4 178 133')
      await pickRoom(100, 40) // dividing wall
      assert.deepEqual(await p.evaluate(() => selected), [])
      const origin = await onFloor(50, 50)
      await p.mouse.move(origin.clientX, origin.clientY)
      await p.mouse.down()
      await p.mouse.move(origin.clientX + 20, origin.clientY + 10, { steps: 4 })
      await p.mouse.up()
      assert.deepEqual(await p.evaluate(() => [selected, dx]), [[], 20])
      await pickRoom(132, 40)
      assert.deepEqual(await p.evaluate(() => selected), [7])
      assert(await p.isVisible('#roomlist .selected[data-room="7"]'))
      assert(await p.isVisible('.roomHits .chosen[data-room="7"]'))
      await pickRoom(45, 50)
      assert.deepEqual(await p.evaluate(() => selected), [7, 2])
      await pickRoom(45, 50)
      assert.deepEqual(await p.evaluate(() => selected), [7])
      await click('#roomlist [data-room="7"]')
      assert.equal(await p.locator('.roomHits .chosen').count(), 0)
      await pickRoom(132, 40)
      assert.deepEqual(await p.evaluate(() => selected), [7])
      assert.equal(await p.evaluate(() => activityCalls.includes('start')), false)
      await click('#center')
      assert.deepEqual(await p.evaluate(() => [flatAngle, zoom, dx, dy]), [30, 1, 0, 0])
      await click('#tilt')
      assert.equal(await p.locator('.roomHits').count(), 0)
      assert.deepEqual(await p.evaluate(() => selected), [7])
      await p.waitForTimeout(280)
      await shot('rooms')
      await click('#go')
      await p.waitForFunction(() => data.status === 4 && !awaiting)
      assert.deepEqual(await p.evaluate(() => window.targetRooms), [7])
      await p.waitForFunction(() => window.poseCount > 0, undefined, { timeout: 8500 })
      await p.evaluate(() => {
        window.stale = true
      })
      await click('#go')
      await p.waitForFunction(() => data.status === 5 && !awaiting)
      await p.evaluate(() => {
        selected = []
        update()
      })
      assert(!(await p.isDisabled('#go')))
      assert.match(await p.textContent('#go'), /Продолжить|Resume/)
      await click('#go')
      await p.waitForFunction(() => data.status === 4 && !awaiting)
      assert.equal(await p.evaluate(() => activityCalls.filter((op) => op === 'pause').length), 1)
      assert.equal(await p.evaluate(() => activityCalls.filter((op) => op === 'start').length), 1)
      await click('#stop')
      await p.waitForFunction(() => data.status === 1 && !awaiting)
      await click('[data-scope=all]')
      await click('#zone')
      await p.waitForFunction(() => atlas.editing)
      const rect = await p.locator('#arena').boundingBox()
      await p.mouse.move(rect.x + rect.width * 0.36, rect.y + rect.height * 0.35)
      await p.mouse.down()
      await p.mouse.move(rect.x + rect.width * 0.54, rect.y + rect.height * 0.63, { steps: 5 })
      await p.mouse.up()
      await p.evaluate(() => {
        window.stationBusy = true
        return poll()
      })
      await p.waitForFunction(() => data.status === 12)
      assert(await p.isDisabled('#sendZone'))
      const oldTicket = await p.evaluate(() => mapTicket)
      await p.evaluate(() => refreshMap(true))
      assert(await p.evaluate((old) => atlas.editing && mapTicket > old, oldTicket))
      assert(await p.isDisabled('#sendZone'))
      await p.evaluate(() => {
        window.stationBusy = false
        return poll()
      })
      await p.waitForFunction(() => data.status === 1)
      assert(!(await p.isDisabled('#sendZone')))
      assert(await p.isDisabled('#go'))
      await click('#fan button[data-value="2"]')
      await p.waitForFunction(() => data.fan === 2 && !busy && atlas.editing && !$('#sendZone').disabled)
      await shot('zone')
      await click('#sendZone')
      await click('#doAction')
      await p.waitForFunction(() => data.status === 4 && !awaiting)
      assert(await p.evaluate(() => zoneArea[2] - zoneArea[0] >= 500 && zoneArea[3] - zoneArea[1] >= 500))
      await click('#stop')
      await p.waitForFunction(() => data.status === 1 && !awaiting)
      if (method === 'dreame' && !d9) {
        await click('[data-page=remote]')
        await click('#arm')
        await click('#doAction')
        await p.waitForFunction(() => armed)
        await p.locator('#pilotView #arena canvas').waitFor()
        const beforePose = await p.evaluate(() => {
          nextPose = 0
          return poseCount
        })
        await p.waitForFunction((n) => poseCount > n, beforePose)
        await click('#pilotFree')
        await click('#pilotTrack')
        await shot('pilot')
        await click('[data-dir=forward]')
        await p.waitForFunction(() => !busy)
        const count = (dir) => p.evaluate((dir) => activityCalls.filter((op) => op === dir).length, dir)
        assert.equal(await count('forward'), 1)
        await p.keyboard.down('KeyW')
        await p.waitForFunction(() => activityCalls.filter((op) => op === 'forward').length >= 3)
        await p.keyboard.up('KeyW')
        const end = await count('forward')
        await p.waitForTimeout(500)
        assert.equal(await count('forward'), end)
        await p.hover('[data-dir=left]')
        await p.mouse.down()
        await p.waitForFunction(() => activityCalls.filter((op) => op === 'left').length >= 2)
        await p.mouse.move(2, 3)
        await p.mouse.up()
        const turns = await count('left')
        await p.waitForTimeout(480)
        assert.equal(await count('left'), turns)
        // A held new direction takes over only after the previous stop.
        // A tap released during the wait is never replayed.
        await p.evaluate(() => { window.delayAck = true })
        await p.keyboard.down('KeyW')
        await p.waitForFunction(() => !!window.completeStep)
        await p.keyboard.up('KeyW')
        await p.keyboard.press('KeyD')
        await p.keyboard.down('KeyA')
        assert.equal(await count('left'), turns)
        await p.evaluate(() => {
          window.delayAck = false
          window.completeStep()
        })
        await p.waitForFunction((n) => activityCalls.filter((op) => op === 'left').length > n, turns)
        await p.keyboard.up('KeyA')
        await p.waitForFunction(() => !busy && !pilot.holding)
        assert.equal(await count('right'), 0)
        await p.keyboard.down('ArrowRight')
        await p.waitForFunction(() => window.stepping)
        await click('[data-dir=stop]')
        await p.keyboard.up('ArrowRight')
        await p.waitForFunction(() => !armed && !busy)
        assert.equal(await count('right'), 1)
        assert.equal(await count('exit'), 1)
        await click('#arm')
        await click('#doAction')
        await p.waitForFunction(() => armed)
        await p.evaluate(() => (window.failStep = true))
        await p.keyboard.down('KeyD')
        await p.waitForFunction(() => !armed && !busy)
        await p.keyboard.up('KeyD')
        assert.equal(await count('right'), 2)
        assert.equal(await count('exit'), 2)
        assert(!(await p.evaluate(() => pilot.holding)))
        await p.waitForFunction(() => !$('#home').disabled)
        await click('#home')
        await p.keyboard.press('Escape')
        assert.equal(await count('home'), 0)
      }
      await click('[data-page=overview]')
      await p.reload()
      await p.waitForFunction(
        () => window.restored && !demo && online && data.rooms.length === 2 && savedLogin,
      )
      assert(
        !(await p.evaluate(() =>
          Object.values(localStorage).some((v) => v.includes('synthetic-pass') || v.includes('user@example')),
        )),
      )
      await shot('restored')
      await click('#connect')
      assert.match(await p.textContent('#pairedInfo'), /MQTT/)
      assert(await p.isChecked('#autoLogin'))
      assert(await p.isChecked('#mapAccess'))
      assert(!/Xiaomi/.test(await p.innerText('#paired')))
      await shot('paired')
      await click('#mapAccess')
      await p.waitForFunction(() => !data.cloud && !data.rooms.length && !mapSrc)
      await click('#mapAccess')
      await p.waitForFunction(() => data.cloud && data.rooms.length === 2 && !!mapSrc)
      await click('#forget')
      await p.waitForFunction(() => window.forgot === data.unit && !savedLogin)
      assert(!(await p.evaluate(() => localStorage.getItem('bc5.robots').includes(data.unit))))
      await click('#refresh')
      await click('#close')
      for (const [sel, state] of [
        ['#go', 4],
        ['#go', 5],
        ['#go', 4],
        ['#stop', 1],
        ['#home', 6],
      ]) {
        await click(sel)
        if (sel === '#home' && method === 'dreame' && !d9) await click('#doAction')
        await p.waitForFunction((n) => !busy && !awaiting && data.status === n, state)
      }
      assert.deepEqual(
        await p.evaluate(() => activityCalls.filter((op) => !['poll', 'refresh'].includes(op))),
        ['start', 'pause', 'resume', 'stop', 'home'],
      )
      await click('#mac')
      await click('#privacyTab')
      await p.waitForFunction((s) => $('#privacyLink').textContent === s, service)
      assert.equal(await p.textContent('#requestCount'), '4')
      await shot('privacy')
      await click('#localOnly')
      await p.waitForFunction(() => privacyUI.blocked && demo)
      await p.keyboard.press('Escape')
      await click('#connect')
      for (const sel of ['[data-tab=dreame]', '[data-tab=mova]', '[data-tab=qr]'])
        assert(!(await p.isVisible(sel)))
      assert.deepEqual(errors, [])
      await p.close()
      console.log('PASS ·', service, locale, d9 ? 'D9 Max' : '')
    }
  } finally {
    await b.close()
  }
})()
