/** Run against a preview or set SITEURL to the published Pages root. */
const { chromium } = require('playwright')
const assert = require('node:assert/strict')
const base = process.env.SITEURL || 'http://127.0.0.1:8276/'
const routes = [
  ['ru', 390],
  ['en', 1440],
  ['ru', 1280],
  ['en', 375],
]

async function verify(browser, lang, width) {
  const ru = lang === 'ru',
    mobile = width < 600
  const p = await browser.newPage({
    viewport: { width, height: 820 },
    locale: ru ? 'ru-RU' : 'en-US',
    reducedMotion: 'reduce',
    isMobile: mobile,
    hasTouch: mobile,
    userAgent: mobile
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X Mobile) AppleWebKit/605.1.15 Mobile/15E148'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X) AppleWebKit/537.36 Chrome/131.0 Safari/537.36',
  })
  const errors = []
  p.on('pageerror', (err) => errors.push(err.message))
  p.on('requestfailed', (r) => {
    if (!/ABORTED/.test(r.failure().errorText)) errors.push(r.url() + ' ' + r.failure().errorText)
  })
  p.on('response', (r) => {
    if (r.status() >= 400) errors.push(r.url() + ' ' + r.status())
  })
  p.on('request', (req) => {
    if (!req.url().startsWith(base) && !/^(data:|blob:)/.test(req.url())) errors.push(req.url())
  })
  p.setDefaultTimeout(9500)
  await p.goto(base + (ru ? 'ru/' : ''), { waitUntil: 'networkidle', timeout: 33000 })
  assert.equal(await p.getAttribute('html', 'lang'), lang)
  await p.waitForSelector('#profile h3')
  const tag = (await p.getAttribute('.release', 'href')).split('/').pop()
  const stats = await p.locator('#project').evaluate((el) => JSON.parse(el.textContent))
  const count = await p.locator('#catalog').evaluate((el) => JSON.parse(el.textContent).length)
  assert(count >= 1004)
  assert.equal(await p.locator('#results button').count(), count)
  assert.equal(
    stats.downloads,
    stats.releases.reduce((sum, r) => sum + r.downloads, 0),
  )
  assert.equal(Number((await p.innerText('#packages')).replace(/\D/g, '')), stats.downloads)
  const links = await p.locator('#downloads a').evaluateAll((nodes) => nodes.map((el) => el.href))
  assert.equal(links.filter((url) => url.includes('/download/' + tag + '/')).length, 7)
  assert.equal(
    await p.getAttribute('#primary', 'href'),
    mobile ? '#downloads' : await p.getAttribute('#mac .get', 'href'),
  )
  if (mobile) {
    await p.click('#hamburger')
    await p.click('nav a[href="#models"]')
    assert.equal(await p.getAttribute('#hamburger', 'aria-expanded'), 'false')
  }
  for (const w of [320, 375, 430, 657, 768, 801, 850, 939, 941, 980, 1100, 1360, width]) {
    await p.setViewportSize({ width: w, height: 820 })
    const dims = await p.evaluate(() => [
      innerWidth,
      document.body.scrollWidth,
      ...['header', '.tabs', '.actions', '.finder', '.manual'].map((s) => {
        const el = document.querySelector(s)
        return el.scrollWidth - el.clientWidth
      }),
    ])
    assert(dims[0] >= dims[1] && Math.max(...dims.slice(2)) <= 1, lang + ' ' + dims)
  }
  for (const v of ['activity', 'health', 'overview', 'map']) {
    await p.click('[data-screen=' + v + ']')
    await p.locator('#screen').evaluate((img) => img.decode())
  }
  for (const [query, text] of [
    ['S40 Pro', 'xiaomi.vacuum.ov71gl'],
    ['ксяоми s40 pro', 'Xiaomi S40 Pro'],
    ['L50s Pro Ultra', 'Dreamehome'],
    ['D9 Max', 'Dreame'],
    ['roborock q7', 'B01'],
    ['TROUVER E20', 'TROUVER'],
    ['MOVA p50', 'MOVA'],
    ['ECOVACS', 'MQTT'],
    ['Smart Life', 'QR'],
    ['Eufy Clean', 'MQTT'],
    ['doesnotexist', ru ? 'Профиль не найден' : 'No profile found'],
  ]) {
    await p.fill('#search', query)
    const content = await p.innerText('#models')
    assert(content.includes(text), query + ': ' + content.slice(-180))
    if (query === 'S40 Pro')
      assert(
        (await p.locator('.match').allTextContents()).slice(0, 2).some((t) => t.includes('Xiaomi S40 Pro')),
      )
  }
  await p.fill('#search', '')
  if (stats.releases.some((r) => r.tag === 'v1.6.2')) {
    for (const id of ['dreame.vacuum.r2423a', 'mova.vacuum.r2533h', 'trouver.vacuum.r2461r']) {
      await p.fill('#search', id)
      const details = await p.innerText('#profile')
      assert(details.includes(ru ? 'Только просмотр' : 'View only'), id)
      assert(details.includes(ru ? 'Вся квартира' : 'Whole home'), id)
    }
    await p.fill('#search', '')
  }
  for (const key of ['qr', 'roborock', 'dreame', 'trouver', 'eufy', 'tuya', 'mova', 'ecovacs']) {
    await p.selectOption('#provider', key)
    assert(await p.locator('#profile dl').count())
  }
  await p.selectOption('#provider', '')
  await p.fill('#search', 'xiaomi.vacuum.ov71gl')
  assert((await p.innerText('#profile')).includes(ru ? 'Бета' : 'Beta'))
  await p.click('.guideLaunch')
  assert.equal(await p.getAttribute('#services [aria-pressed=true]', 'data-key'), 'qr')
  for (const button of await p.locator('#services button').all()) {
    await button.click()
    assert.equal(await p.locator('#instructions li').count(), 3)
    await p.click('#instructions summary')
    await p.locator('#guidePicture').evaluate((img) => img.decode())
    assert(await p.isVisible('#instructions details p'))
  }
  for (const button of await p.locator('#versions button').all()) {
    await button.click()
    assert(
      (await p.getAttribute('#releaseLink', 'href')).endsWith('/' + (await button.getAttribute('data-tag'))),
    )
    await p.locator('#releaseImage').evaluate((img) => img.decode())
  }
  console.log('PASS', lang, width, 'profiles, statistics, screenshots, nine guides, releases and downloads')
  const frame = p.frameLocator('#stageDemo iframe')
  await p.click('#secondary')
  await frame.locator('#map').waitFor()
  await p.waitForTimeout(300)
  assert.equal(await frame.locator('html').getAttribute('lang'), lang)
  assert.equal(await frame.locator('#connect').isVisible(), false)
  assert.equal(await frame.locator('#modal').evaluate((el) => el.inert), true)
  assert.equal(await p.locator('iframe').getAttribute('sandbox'), 'allow-scripts')
  const prev = await frame.locator('#status').textContent()
  const press = async (key, selector) =>
    mobile ? p.click('[data-quick=' + key + ']') : frame.locator(selector).click()
  await press('go', '#go')
  await p.waitForTimeout(450)
  assert.notEqual(await frame.locator('#status').textContent(), prev)
  await press('go', '#go')
  await press('insights', '[data-page=insights]')
  await frame.locator('[data-lens=health]').click()
  await frame.locator('#healthName').waitFor()
  if (mobile) {
    await p.click('#zoomDemo')
    await p.click('#zoomDemo')
  }
  await p.click('#closeDemo')
  await p.waitForSelector('iframe', { state: 'detached' })
  for (const [q, label] of [
    ['deerma.vacuum.a2505', 'X90 Ultra'],
    ['dreame.vacuum.r2422', 'D9 Max'],
  ]) {
    await p.fill('#search', q)
    await p.click('#profile [data-demo]')
    await frame.locator('#robotName').filter({ hasText: label }).waitFor()
    await p.click('#closeDemo')
    await p.waitForSelector('iframe', { state: 'detached' })
  }
  assert.equal(await p.evaluate(() => Object.keys(localStorage).some((k) => k.startsWith('bc.'))), false)
  await p.click('.lang')
  await p.waitForLoadState('networkidle')
  assert.equal(await p.getAttribute('html', 'lang'), ru ? 'en' : 'ru')
  assert.deepEqual(errors, [])
  console.log('PASS', lang, width, 'isolated demo, start, pause, analytics, model selection, language')
  await p.close()
}
;(async () => {
  const b = await chromium.launch({
    executablePath: process.env.CHROME_BIN,
    args: ['--enable-unsafe-swiftshader'],
  })
  try {
    for (const [lang, width] of routes) await verify(b, lang, width)
  } finally {
    await b.close()
  }
})()
