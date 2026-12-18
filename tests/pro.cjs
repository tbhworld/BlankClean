const { chromium } = require('playwright'),
  assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    const p = await b.newPage({ locale: 'ru-RU', viewport: { width: 1200, height: 785 } }),
      errors = []
    p.setDefaultTimeout(4800)
    p.on('pageerror', (err) => {
      errors.push(err)
      console.error(err.message)
    })
    p.on('console', (m) => {
      if (m.type() === 'error') console.warn(m.text().slice(0, 200))
    })
    const click = (s) => p.locator(s).first().click()
    const url = pathToFileURL('ui/index.html').href
    await p.goto(url)
    await click('#quickMap')
    await p.locator('#arena canvas').waitFor()
    const az = await p.locator('#sceneLabels button').first().boundingBox()
    await click('#rotate')
    await p.waitForTimeout(170)
    assert.notEqual((await p.locator('#sceneLabels button').first().boundingBox()).x, az.x)
    await click('#center')
    await click('#tilt')
    await click('#angleButton')
    await p.fill('#angleValue', '-235')
    await click('#angleSave')
    assert.match(await p.getAttribute('#plane', 'style'), /rotate\(-235deg\)/)
    async function panView(sel, shift) {
      const area = await p.locator(sel).boundingBox()
      const button = shift ? 'left' : 'middle'
      if (shift) await p.keyboard.down('Shift')
      await p.mouse.move(area.x + area.width * 0.42, area.y + area.height * 0.44)
      await p.mouse.down({ button })
      await p.mouse.move(area.x + area.width * 0.42 + 24, area.y + area.height * 0.44 + 12, { steps: 4 })
      await p.mouse.up({ button })
      if (shift) await p.keyboard.up('Shift')
      await p.waitForTimeout(100)
      assert.equal(await p.textContent('#angleButton'), '-235°')
    }
    for (const shift of [true, false]) {
      const old = await p.evaluate(() => dx)
      await panView('#viewport', shift)
      assert((await p.evaluate(() => dx)) > old)
    }
    await click('[data-zoom=in]')
    await click('#scale')
    assert.deepEqual(await p.evaluate(() => [zoom, dx, dy, flatAngle]), [1, 0, 0, -235])
    await click('#zone')
    await panView('#arena', false)
    assert(await p.isHidden('#zoneConfirm'))
    await click('#zone')
    assert(await p.isVisible('#viewport'))
    await click('#tilt')
    await click('#freeCamera')
    assert(await p.isVisible('#freeCamera.selected'))
    await p.waitForTimeout(200)
    for (const shift of [true, false]) {
      const tag = p.locator('#sceneLabels button').first()
      const old = parseFloat(await tag.evaluate((e) => e.style.left))
      await panView('#arena', shift)
      assert(Math.abs(parseFloat(await tag.evaluate((e) => e.style.left)) - old) > 5)
    }
    await click('#follow')
    assert(await p.isDisabled('#angleButton'))
    await click('[data-zoom=in]')
    await click('#scale')
    assert.deepEqual(await p.evaluate(() => [zoom, flatAngle, worldUI.following]), [1, -235, true])
    await click('#freeCamera')
    assert(await p.isVisible('#freeCamera.selected'))
    await click('#center')
    assert(await p.isVisible('#freeCamera.selected'))
    await click('#angleButton')
    await click('#angleRecall')
    assert.equal(await p.textContent('#angleButton'), '-235°')
    await click('#center')
    await click('#heat')
    assert(await p.locator('#heat.selected').isVisible())
    await click('#replay')
    await p.waitForFunction(() => +document.querySelector('#seek').value > 0)
    await click('#playback')
    await click('#doneReplay')
    await click('#sceneLabels [data-room="11"]')
    assert.match(await p.textContent('#subtitle'), /1/)
    await click('#advanced')
    await p.selectOption('#set-route', '3')
    await click('#set-deep')
    await click('#applySettings')
    await click('[data-pane=scenes]')
    await p.fill('#sceneName', 'Кухня & <тест>')
    await click('#saveScene')
    await click('#scenarios button')
    assert.equal(await p.textContent('#target span'), 'Выбрано комнат · 1')
    await click('[data-page=insights]')
    await click('[data-lens=ledger]')
    await click('#runs button')
    await p.locator('#map.historyView').waitFor()
    await click('#doneReplay')
    await click('[data-page=engineering]')
    await click('#liveButton')
    assert.equal(await p.locator('#charts svg').count(), 6)
    console.log('PASS · scene, rotation, heat, replay, room presets, Pro charts')
    await p.addInitScript(() => {
      let fake = {
        unit: 'simulation',
        status: 9,
        battery: 98,
        area: 0,
        time: 0,
        rooms: [
          { id: 10, name: 'Спальня' },
          { id: 11, name: 'Кухня' },
        ],
        cloud: true,
        fw: 'SIM',
        ip: '192.168.10.1',
        mode: 3,
        times: 1,
        water: 2,
        job: 1,
        route: 2,
        fan: 2,
        brushSwing: true,
        volume: 55,
      }
      window.sim = fake
      window.calls = []
      window.__TAURI__ = {
        event: { listen: async (n, cb) => (window.eventCb = cb) },
        core: {
          invoke: async (op, args = {}) => {
            window.calls.push({ op, args })
            if (op === 'pair' || args.op === 'poll') return structuredClone(fake)
            if (op === 'fetch_map')
              return {
                png: 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVQIW2P4//8/AwAI/AL+KDvpmQAAAABJRU5ErkJggg==',
                scene: {
                  width: 160,
                  height: 120,
                  bounds: [-2000, -1000, 5950, 4950],
                  mm: 50,
                  bot: [50, 55, 0],
                  dock: [10, 20],
                  blocks: [
                    [0, 0, 80, 120, 10],
                    [80, 0, 80, 120, 11],
                    [0, 0, 160, 1, -1],
                    [78, 0, 2, 70, -1],
                  ],
                  path: [
                    [15, 15, 0],
                    [20, 25, 0],
                    [50, 55, 0],
                  ],
                  walls: [],
                  stamp: 177,
                },
              }
          },
        },
      }
    })
    await p.reload()
    await p.locator('#badge.live').waitFor()
    assert(!(await p.evaluate(() => calls.some((c) => c.op === 'device' && c.args.op !== 'poll'))))
    await click('#mac')
    await click('#recordMaps')
    await click('#widget')
    await click('#macPanel .dismiss')
    assert(await p.evaluate(() => calls.some((c) => c.op === 'desktop' && c.args.message.kind === 'widget')))
    await p.evaluate(() => window.eventCb({ payload: 'map' }))
    await p.locator('#arena canvas').waitFor()
    await click('#zone')
    await p.waitForTimeout(220)
    const rect = await p.locator('#arena').boundingBox()
    const pt = (x, y) => [rect.x + x * rect.width, rect.y + y * rect.height]
    await p.mouse.move(...pt(0.3, 0.37))
    await p.mouse.down()
    await p.mouse.move(...pt(0.61, 0.7), { steps: 5 })
    await p.mouse.up()
    assert(await p.locator('#sendZone').isEnabled())
    await click('#sendZone')
    assert(!(await p.evaluate(() => calls.some((c) => c.op === 'clean_zone'))))
    await click('#doAction')
    await p.waitForFunction(() => calls.some((c) => c.op === 'clean_zone'))
    const zone = await p.evaluate(() => calls.find((c) => c.op === 'clean_zone').args)
    assert(
      zone.area[0] >= -2000 &&
        zone.area[1] >= -1000 &&
        zone.area[2] <= 5950 &&
        zone.area[3] <= 4950 &&
        zone.area[2] - zone.area[0] >= 500 &&
        zone.stamp === 177,
    )
    await click('#advanced')
    await click('#set-brushSwing')
    await p.selectOption('#set-route', '1')
    await click('#applySettings')
    assert.deepEqual(
      await p.evaluate(() =>
        calls.filter((c) => c.op === 'device' && c.args.op !== 'poll').map((c) => c.args.op),
      ),
      ['route', 'brushSwing'],
    )
    await click('#advancedPanel .dismiss')
    await p.evaluate(async () => {
      Object.assign(sim, { status: 16, time: 10, area: 15, battery: 96 })
      await poll()
      await refreshMap()
      Object.assign(sim, { status: 16, time: 1210, area: 1200, battery: 84 })
      await poll()
      Object.assign(sim, { status: 6 })
      await poll()
    })
    await click('[data-page=insights]')
    await click('[data-lens=ledger]')
    await p.waitForFunction(() => JSON.parse(localStorage['bc4.runs.unitsimulation']).ledger[0]?.route)
    await p.reload()
    await p.locator('#badge.live').waitFor()
    await click('[data-page=insights]')
    await click('[data-lens=ledger]')
    assert.equal(await p.locator('#runs .runRow').count(), 1)
    assert.match(await p.textContent('#runs'), /12 м²/)
    await click('#runs button')
    await p.locator('#map.historyView').waitFor()
    await click('#doneReplay')
    assert.deepEqual(errors, [])
    console.log(
      'PASS · synthetic physical map, native event, zone projection/confirmation, selective writes, archived route after restart',
    )
  } finally {
    await b.close()
  }
})()
