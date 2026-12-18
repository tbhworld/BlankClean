const assert = require('node:assert/strict')
const { pathToFileURL } = require('node:url')
const { chromium } = require('playwright')

;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    for (const locale of ['ru-RU', 'en-US']) {
      const p = await b.newPage({ locale, viewport: { width: 980, height: 680 }, reducedMotion: 'reduce' })
      const errors = []
      p.on('pageerror', (err) => errors.push(err.message))
      p.setDefaultTimeout(5000)
      const click = (selector) => p.locator(selector).first().click()
      const shot = async (n) => {
        if (!process.env.BLANKCLEAN_PREVIEWS) return
        await p.waitForTimeout(300)
        await p.screenshot({ path: process.env.BLANKCLEAN_PREVIEWS + '/' + locale + '-' + n + '.png' })
      }
      await p.goto(pathToFileURL('ui/index.html').href)
      await p.setViewportSize({ width: 935, height: 640 })
      await click('#myBots')
      await click('#catalogTab')
      await p.fill('#modelSearch', 'r5299')
      await click('#tryModel')
      assert.match(await p.innerText('#robotName'), /Dreame S60/)
      assert(
        await p.evaluate(() => {
          const panel = document.querySelector('#overview')
          const title = document.querySelector('#robotName')
          return (
            panel.scrollWidth <= panel.clientWidth &&
            title.scrollHeight <= title.clientHeight + 1 &&
            ['.intro', '.studio', '.shortcuts', '#stats'].every(
              (sel) => panel.querySelector(sel).getBoundingClientRect().right <= panel.getBoundingClientRect().right,
            )
          )
        }),
      )
      await click('#myBots')
      await click('#catalogTab')
      await p.fill('#modelSearch', 'r2253b')
      await click('#tryModel')
      assert.match(await p.innerText('#robotName'), /Dreame L20 Ultra/)
      await click('#advanced')
      assert(await p.isVisible('#set-volume'))
      assert(await p.isVisible('#set-childLock'))
      assert.equal(await p.locator('#set-wetness').count(), 0)
      await click('#set-childLock')
      await click('#applySettings')
      assert.equal(await p.evaluate(() => data.childLock), 1)
      await p.keyboard.press('Escape')
      await click('#quickMap')
      assert.match(await p.innerText('#subtitle'), /Только просмотр|View only/)
      assert(await p.isHidden('#scope'))
      assert(await p.isHidden('#zone'))
      assert(await p.isHidden('#station'))
      assert.deepEqual(
        await p.evaluate(async () => {
          const unit = 'dh0123456789abcdef'
          const requests = []
          window.__TAURI__ = { core: { invoke: async (method, args) => requests.push([method, args.enabled]) } }
          const saved = { unit, model: data.model, provider: 'dreamehome', hasCloud: true }
          for (const pref of [null, 'off', 'on']) {
            if (pref) localStorage.setItem('bc6.map.' + unit, pref)
            await lanUI.restoreMap({ ...saved }, 'saved')
          }
          localStorage.removeItem('bc6.map.' + unit)
          delete window.__TAURI__
          return requests
        }),
        [['map_access', true]],
      )
      await p.evaluate(() => {
        demo = false
        data.reported = ['battery', 'status']
        update()
      })
      assert(await p.isHidden('#fan'))
      await click('#advanced')
      assert.equal(await p.locator('#set-volume, #set-childLock').count(), 0)
      await p.reload()
      await click('#showroom canvas')
      await p.waitForSelector('#partsDialog[open]')
      assert(await p.locator('#hotSelect').evaluate((el) => el.scrollHeight <= el.clientHeight + 1))
      await click('[data-part=side]')
      assert.match(await p.innerText('#explanation'), /74%/)
      await shot('detail')
      await click('#partActions button')
      assert(await p.isVisible('#set-brushSwing'))
      for (const id of ['detect', 'showCarpet', 'lock']) await click('#set-' + id)
      await click('.tuneProfiles button:last-child')
      assert.equal(await p.inputValue('#set-carpet'), '1')
      assert.equal(await p.evaluate(() => data.carpet), 0)
      await click('#applySettings')
      assert.equal(await p.evaluate(() => data.carpet), 1)
      assert.deepEqual(await p.evaluate(() => [data.detect, data.showCarpet, data.lock]), [false, false, true])
      await p.keyboard.press('Escape')
      await click('#featuresBtn')
      assert((await p.locator('.capTags').count()) >= 2)
      assert(
        await p.locator('.capTags span').evaluateAll((nodes) => nodes.every((el) => el.offsetHeight < 40)),
      )
      if (locale === 'en-US') assert.doesNotMatch(await p.innerText('#compat'), /[а-яё]/i)
      assert(await p.isHidden('#capCheck'))
      await click('[data-cap=read]')
      await click('#capScroll')
      assert(await p.locator('#capList').evaluate((el) => el.scrollTop > 0))
      await click('[data-cap=control]')
      assert.equal(await p.locator('#capList').evaluate((el) => el.scrollTop), 0)
      await p.keyboard.press('Escape')
      await p.setViewportSize({ width: 980, height: 680 })
      await click('#quickMap')
      await p.waitForSelector('#arena canvas')
      await p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      const center = async (selector, right = true) => {
        const r = await p.locator(selector).boundingBox()
        await p.mouse.click(r.x + r.width * 0.31, r.y + r.height * 0.42, { button: right ? 'right' : 'left' })
      }
      await center('#arena')
      assert(await p.isHidden('#pointGo'))
      await click('#pointFavorite')
      await p.fill('#pointMenu input', 'Table')
      await click('#pointSave')
      await p.getByRole('button', { name: 'Table', exact: true }).click()
      await click('#pointSpot')
      assert(await p.isVisible('#zoneConfirm'))
      await click('#quitZone')
      await click('#tilt')
      await click('#rotate')
      await p.waitForTimeout(400)
      await click('#mapPoint')
      await center('#viewport', false)
      await click('#pointSpot')
      assert(await p.isVisible('#zoneConfirm'))
      await click('#quitZone')
      assert.equal(await p.getAttribute('#zone', 'aria-pressed'), 'false')
      assert(await p.isVisible('#viewport'))
      await click('#heat')
      await click('#tilt')
      assert.equal(await p.getAttribute('#heat', 'aria-pressed'), 'false')
      assert.equal(await p.locator('#atlasTools .selected').count(), 0)
      await click('[data-page=overview]')
      await p.evaluate(() => {
        window.invocations = []
        const robot = {
          provider: 'roborock',
          model: 'roborock.vacuum.a15',
          unit: 'rr0123456789abcdef',
          product: 'Roborock S7',
          station: ['dust'],
          status: 2,
          floor: 0,
          battery: 78,
          faults: [],
          cloud: true,
          hasCloud: true,
          protocol: 'V1',
          targets: true,
          rooms: [],
          fan: 2,
          water: 1,
          childLock: 0,
          volume: 44,
          writes: { childLock: [0, 1], volume: [0, 100], fan: [1, 2, 3], water: [1, 2, 3] },
        }
        window.__TAURI__ = {
          core: {
            invoke: async (method, args) => {
              invocations.push({ method, ...args })
              if (args?.op === 'refresh' && window.holdRefresh)
                await new Promise((resolve) => (window.finishRefresh = resolve))
              if (['refresh', 'poll', 'pair'].includes(args?.op) || method === 'pair')
                return structuredClone(robot)
              if (args?.op === 'rrFloors') return { floors: [], current: 0 }
            },
          },
        }
        demo = false
        online = true
        version++
        data = registerRobot(structuredClone(robot))
        atlas.reset()
        mapSrc = 'data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs='
        const plan = {
          width: 170,
          height: 125,
          blocks: [[0, 0, 170, 125, 16]],
          mm: 50,
          bounds: [0, 0, 8450, 6200],
          walls: [],
          dry: [],
          restricted: [],
          zones: [],
          bot: [70, 70],
          dock: [10, 10],
          path: [],
          floor: 0,
          stamp: 'abcdef0123456789abcdef01',
        }
        rrPanelUI.map(plan, 0, plan.stamp)
        atlas.load(plan)
        tilted = true
        resetView()
        mapView()
        update()
      })
      await click('#featuresBtn')
      await p.evaluate(() => (window.holdRefresh = true))
      const before = await p.locator('#capList').boundingBox()
      await click('#capCheck')
      await p.waitForFunction(() => window.finishRefresh !== undefined)
      assert(await p.isVisible('#capCheck'))
      assert(await p.isDisabled('#capCheck'))
      assert.deepEqual(await p.locator('#capList').boundingBox(), before)
      await p.evaluate(() => {
        window.holdRefresh = false
        window.finishRefresh()
      })
      await p.waitForSelector('#capCheck:enabled')
      assert.match(await p.innerText('#capList [data-key=volume]'), /44%/)
      await p.keyboard.press('Escape')
      await click('#advanced')
      await click('#set-childLock')
      await click('#applySettings')
      assert(await p.evaluate(() => invocations.some((a) => a.op === 'childLock' && a.value === 1)))
      await p.keyboard.press('Escape')
      await click('#quickMap')
      await p.waitForSelector('#arena canvas')
      await p.evaluate(
        () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))),
      )
      await center('#arena')
      await shot('target')
      await click('#pointGo')
      await click('#cancelAction')
      assert(!(await p.evaluate(() => invocations.some((a) => a.op === 'rrTarget'))))
      await center('#arena')
      await click('#pointGo')
      await click('#doAction')
      await p.waitForFunction(() => invocations.filter((a) => a.op === 'rrTarget').length === 1)
      await center('#arena')
      await click('#pointSpot')
      await click('#sendZone')
      await click('#doAction')
      await p.waitForFunction(() => invocations.filter((a) => a.op === 'rrTarget').length === 2)
      const targets = await p.evaluate(() => invocations.filter((a) => a.op === 'rrTarget'))
      assert.deepEqual(
        targets.map((a) => [a.args.kind, a.args.coords.length, a.args.floor]),
        [
          ['goto', 2, 0],
          ['clean', 4, 0],
        ],
      )
      assert.deepEqual(errors, [])
      await p.close()
    }
    console.log(
      'PASS · RU & EN device inspection, capabilities, 2D and 3D points, favorites, Roborock confirmation',
    )
  } finally {
    await b.close()
  }
})()
