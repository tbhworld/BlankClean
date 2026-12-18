'use strict'

const root = ru ? '../' : './'
const project = JSON.parse(one('#project').textContent)
const catalog = JSON.parse(one('#catalog').textContent)
const repository = 'https://github.com/tbhworld/BlankClean'
const stableTag = one('.release').href.split('/').pop()
const format = (value) => value.toLocaleString(t('en-US', 'ru-RU'))
const dateLabel = (iso, time = false) =>
  new Date(iso).toLocaleString(t('en-US', 'ru-RU'), {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    ...(time ? { hour: '2-digit', minute: '2-digit' } : {}),
  })
for (const [id, key] of [
  ['packages', 'downloads'],
  ['stars', 'stars'],
  ['people', 'contributors'],
])
  one('#' + id).textContent = format(project[key])
one('#updated').dateTime = project.updated
one('#updated').textContent = t('Updated ', 'Обновлено ') + dateLabel(project.updated, true)

function node(tag, value = '', className = '') {
  const part = document.createElement(tag)
  part.textContent = value
  if (className) part.className = className
  return part
}
function action(text, fn, className = '') {
  const button = node('button', text, className)
  button.type = 'button'
  button.onclick = fn
  return button
}
function link(text, href) {
  const a = node('a', text + ' ↗', 'inline')
  a.href = href
  return a
}

// Mount the actual release UI on demand. No account bridge or persistent storage.
const playground = one('#playground')
const demoStage = one('#stageDemo')
const zoomDemo = one('#zoomDemo')
let demoFrame
function fitDemo() {
  if (!demoFrame || !playground.open) return
  const w = demoStage.clientWidth,
    h = demoStage.clientHeight
  const zoom = zoomDemo.getAttribute('aria-pressed') === 'true'
  const scale = zoom ? 1 : Math.min(w / 990, h / 660, 1)
  demoFrame.style.width = Math.max(990, Math.floor(w / scale)) + 'px'
  demoFrame.style.height = Math.min(1100, Math.max(660, Math.floor(h / scale))) + 'px'
  demoFrame.style.transform = 'scale(' + scale + ')'
  const rendered = parseInt(demoFrame.style.height) * scale
  demoFrame.style.top = Math.max(0, (h - rendered) / 2) + 'px'
  demoStage.scrollTo(0, 0)
}
new ResizeObserver(fitDemo).observe(demoStage)
zoomDemo.onclick = () => {
  zoomDemo.setAttribute('aria-pressed', zoomDemo.getAttribute('aria-pressed') !== 'true')
  fitDemo()
}
for (const button of all('[data-demo]')) button.onclick = () => openDemo(button)
function openDemo(button, model = '') {
  const view =
    button.dataset.demo === 'selected'
      ? one('[data-screen][aria-pressed=true]').dataset.screen
      : button.dataset.demo
  demoFrame = node('iframe')
  demoFrame.title = one('#demoTitle').textContent
  demoFrame.setAttribute('sandbox', 'allow-scripts')
  demoFrame.referrerPolicy = 'no-referrer'
  demoFrame.src =
    root + 'demo/?lang=' + t('en', 'ru') + '&view=' + view + '&model=' + encodeURIComponent(model)
  zoomDemo.setAttribute('aria-pressed', 'false')
  demoStage.replaceChildren(demoFrame)
  playground.showModal()
  fitDemo()
}
for (const b of all('[data-quick]'))
  b.onclick = () => demoFrame?.contentWindow.postMessage('demo-' + b.dataset.quick, '*')
one('#closeDemo').onclick = () => playground.close()
playground.onclose = () => {
  demoStage.replaceChildren()
  demoFrame = null
}
window.addEventListener('message', (e) => {
  if (demoFrame && e.source === demoFrame.contentWindow && e.data === 'demo-close') playground.close()
})

const services = {
  qr: 'Xiaomi Home',
  dreame: 'Dreamehome',
  roborock: 'Roborock',
  mova: 'MOVAhome',
  trouver: 'TROUVER',
  ecovacs: 'ECOVACS HOME',
  eufy: 'Eufy Clean',
  tuya: 'Smart Life / Tuya',
  local: t('IP and token', 'IP и токен'),
}
const manual = {
  qr: [
    t(
      'Open Connect → Xiaomi Home. Choose the region where your robot is registered.',
      'Откройте «Подключение → Xiaomi Home». Выберите регион, в котором зарегистрирован робот.',
    ),
    t(
      'Get a QR code. Scan it in Xiaomi Home on your phone and approve the sign-in.',
      'Получите QR-код. Отсканируйте его в Xiaomi Home на телефоне и подтвердите вход.',
    ),
    t(
      'Select your robot. For supported models, choose Auto, Wi-Fi or Cloud in Connection → Control.',
      'Выберите робота. Для совместимых моделей в разделе «Подключение → Управление» доступны «Авто», Wi-Fi и «Облако».',
    ),
    t(
      'Check the region and refresh the QR code. The robot must have an available miIO token. Local network only blocks cloud access.',
      'Проверьте регион и обновите QR-код. Для отображения робота нужен доступный токен miIO. Режим «Только локальная сеть» блокирует облако.',
    ),
  ],
  local: [
    t(
      'Connect the computer and vacuum to the same home network.',
      'Подключите компьютер и пылесос к одной домашней сети.',
    ),
    t(
      'Open Connect. Select a nearby robot or choose IP and token to enter its local address.',
      'Откройте «Подключение». Выберите найденного робота или нажмите «IP и токен» и укажите локальный адрес.',
    ),
    t(
      'Enter the robot’s own 32-digit hexadecimal miIO token. Choose Test and connect.',
      'Введите токен miIO своего робота из 32 шестнадцатеричных символов. Нажмите «Проверить и подключить».',
    ),
    t(
      'Check the current IP and guest-network isolation. The token can change after pairing again. If you have no token, try Xiaomi Home QR sign-in.',
      'Сверьте IP в роутере и проверьте изоляцию гостевой сети. После повторной привязки токен может измениться. Если токена нет, попробуйте вход по QR через Xiaomi Home.',
    ),
  ],
  roborock: [
    t(
      'Confirm the vacuum is listed in the Roborock mobile app.',
      'Проверьте, что робот виден в мобильном приложении Roborock.',
    ),
    t(
      'Select Roborock in BlankClean and request an email code. Enter the latest code in the app.',
      'Выберите Roborock в BlankClean и запросите код на почту. Введите последний код в приложении.',
    ),
    t(
      'Choose the robot and compare the battery level with the phone. Maps require V1.',
      'Выберите пылесос и сверьте заряд с телефоном. Для карт нужен протокол V1.',
    ),
    t(
      'If paired through Xiaomi Home, try that service. B01 support is limited to selected Q7 and Q10 models. Check the email address and spam folder if the code is missing.',
      'При привязке через Xiaomi Home выберите этот сервис. Для B01 доступны отдельные варианты Q7 и Q10. Если нет кода, сверьте адрес и проверьте спам.',
    ),
  ],
  ecovacs: [
    t(
      'Open Connect → ECOVACS HOME. Select the country used to register the account.',
      'Откройте «Подключение → ECOVACS HOME». Выберите страну регистрации аккаунта.',
    ),
    t(
      'Sign in with email and password. Enter the email code if requested.',
      'Введите почту и пароль. Если появится запрос, введите код из письма.',
    ),
    t(
      'Select a supported DEEBOT and check the reported status.',
      'Выберите совместимый DEEBOT и сверьте его состояние с телефоном.',
    ),
    t(
      'Check the registration country and email code. This adapter works with compatible MQTT vacuums. XMPP models, lawn mowers and maps are unsupported.',
      'Проверьте страну и код из письма. Поддерживаются совместимые пылесосы с MQTT. Модели XMPP, газонокосилки и карты недоступны.',
    ),
  ],
  eufy: [
    t(
      'Make sure your robot appears in Eufy Clean on your phone.',
      'Проверьте, что пылесос отображается в Eufy Clean на телефоне.',
    ),
    t(
      'Open Connect → Eufy Clean and sign in with your email and password.',
      'Откройте «Подключение → Eufy Clean» и войдите по почте и паролю.',
    ),
    t(
      'Select the vacuum and check which commands it offers.',
      'Выберите пылесос и проверьте список доступных команд.',
    ),
    t(
      'The adapter requires MQTT protocol 152/153. Older Tuya-only models and maps are unsupported.',
      'Для этого подключения нужен MQTT с протоколом 152/153. Модели только с Tuya и карты недоступны.',
    ),
  ],
  tuya: [
    t(
      'In Smart Life or Tuya Smart open Me → Settings → Account and Security. Find your user code.',
      'В Smart Life или Tuya Smart откройте «Профиль → Настройки → Аккаунт и безопасность». Найдите код пользователя.',
    ),
    t(
      'Choose Smart Life / Tuya in BlankClean. Enter the code and scan the QR with the mobile app.',
      'В BlankClean выберите Smart Life / Tuya. Введите код и отсканируйте QR-код через мобильное приложение.',
    ),
    t(
      'Review the grant before accepting. It may show Home Assistant and cover the entire home. Then select your robot.',
      'До подтверждения проверьте разрешения. Запрос может быть от имени Home Assistant и распространяться на весь дом. Затем выберите робота.',
    ),
    t(
      'Check the code and use the same mobile account. Only supported vacuum devices appear. Commands vary by device. Maps are unavailable.',
      'Сверьте код и аккаунт на телефоне. Отображаются только совместимые пылесосы. Набор команд зависит от модели. Карты недоступны.',
    ),
  ],
}
for (const key of ['dreame', 'mova', 'trouver'])
  manual[key] = [
    t('Check that your vacuum is paired in ', 'Проверьте, что пылесос привязан в приложении ') +
      services[key] +
      '.',
    t(
      'Select the same service and account region in BlankClean. Sign in with your account.',
      'В BlankClean выберите этот же сервис и регион аккаунта. Войдите в свою учётную запись.',
    ),
    t(
      'Choose your vacuum. Leave saving enabled to reconnect automatically. Enable maps if supported.',
      'Выберите робота. Для автовхода оставьте сохранение включённым. Разрешите загрузку карты, если она доступна.',
    ),
    t(
      'Check your region and model ID. If the map is marked “View only”, you can clean the whole home. Room selection requires a compatible model and a saved floor with rooms.',
      'Проверьте регион и код модели. С пометкой «Только просмотр» можно запустить уборку всей квартиры. Для выбора комнат нужны совместимая модель и сохранённый план с разметкой.',
    ),
  ]
const guideNames = { qr: 'xiaomi', dreame: 'dreamehome', mova: 'dreamehome', roborock: 'roborock' }
function showGuide(key) {
  const box = one('#instructions')
  for (const b of all('#services button')) b.setAttribute('aria-pressed', b.dataset.key === key)
  const list = node('ol')
  const rows = manual[key]
  for (const step of rows.slice(0, 3)) list.append(node('li', step))
  const fix = node('details')
  fix.append(
    node('summary', t('Having trouble connecting?', 'Не получается подключиться?')),
    node('p', rows[3]),
  )
  box.replaceChildren(node('h3', services[key]), list, fix)
  const doc = guideNames[key] || 'accounts'
  const path =
    key === 'local'
      ? ru
        ? 'README.ru.md'
        : 'README.md'
      : 'docs/' + doc + '.md' + (ru && doc !== 'accounts' ? '#русский' : '')
  box.append(link(t('Documentation', 'Документация'), repository + '/blob/' + stableTag + '/' + path))
  const picture = one('#guidePicture')
  picture.alt = t('Sign-in screen for ', 'Экран подключения ') + services[key]
  picture.src = root + 'guides/' + t('en', 'ru') + '-' + key + '.png'
  one('#guideZoom').href = picture.src
}
const filter = one('#provider')
for (const [key, label] of Object.entries(services)) {
  const btn = action(label, () => showGuide(key))
  btn.dataset.key = key
  one('#services').append(btn)
  if (key !== 'local') filter.add(new Option(key === 'qr' ? 'Xiaomi Home / miIO' : label, key))
}
showGuide('qr')

// The remaining four accounts negotiate features once a real device signs in.
const dynamic = [
  [
    'roborock',
    /^(roborock|q7|q10)/,
    t(
      'V1 and selected B01 models (Q7 / Q10). Maps require V1.',
      'V1 и отдельные модели B01 (Q7 / Q10). Для карт нужен V1.',
    ),
  ],
  ['ecovacs', /^(ecovacs|deebot)/, t('Compatible DEEBOT vacuums with MQTT.', 'Совместимые DEEBOT с MQTT.')],
  [
    'eufy',
    /^(eufy|robovac)/,
    t('Eufy Clean vacuums with MQTT 152/153.', 'Пылесосы Eufy Clean с MQTT 152/153.'),
  ],
  [
    'tuya',
    /^(tuya|smartlife)/,
    t(
      'User code and QR sign-in. Commands depend on the selected vacuum.',
      'Вход по коду пользователя и QR-коду. Команды зависят от выбранного робота.',
    ),
  ],
]
const entries = catalog.map(([name, id, provider, basic, xiaomi, features]) => ({
  name,
  id,
  service: provider === 'local' ? 'qr' : provider,
  basic,
  xiaomi,
  features,
  label: normalize(name),
  code: normalize(id),
  maker: normalize(name.split(' ')[0]),
}))
const profile = one('#profile')
const beta = t('Beta', 'Бета')
const features = [
  ['map', t('Live map · 2D and 3D', 'Карта в 2D и 3D')],
  ['rooms', t('Room cleaning', 'Уборка по комнатам')],
  ['zone', t('Zone cleaning', 'Уборка по зонам')],
  ['drive', t('Manual control', 'Ручное управление')],
]
function jumpToGuide(key) {
  showGuide(key)
  location.hash = 'guides'
  one('#guides').scrollIntoView()
  one('#services [aria-pressed=true]').focus({ preventScroll: true })
}
function showProfile(entry, selected) {
  for (const b of results.querySelectorAll('button')) {
    b.setAttribute('aria-pressed', b === selected)
    b.tabIndex = b === selected ? 0 : -1
  }
  profile.replaceChildren()
  if (!entry) {
    profile.append(
      node('h3', t('No profile found', 'Профиль не найден')),
      node(
        'p',
        t(
          'Try a different spelling or the model ID from your mobile app. Some services identify your robot only after sign-in.',
          'Попробуйте код модели из мобильного приложения или другое написание. Некоторые сервисы определяют модель только после входа.',
        ),
      ),
      link(t('Request support', 'Предложить модель'), repository + '/issues/new/choose'),
    )
    return
  }
  const { name, id, service, xiaomi, basic, extra } = entry
  const local = service === 'qr'
  const deerma = id === 'deerma.vacuum.a2505'
  const head = node('div', '', 'profileHead')
  head.append(node('div', local ? 'Xiaomi Home / miIO' : services[service], 'eyebrow'))
  if (!local || deerma) head.append(node('small', beta, 'beta'))
  profile.append(head, node('h3', name), node('p', extra || id, 'identifier'))
  const list = node('dl')
  const yes = t('In profile', 'В профиле'),
    no = t('Unavailable', 'Недоступно')
  const check = t('Check after sign-in', 'После входа')
  function property(label, value, style = '') {
    list.append(node('dt', label), node('dd', value, style))
  }
  if (local) {
    property(t('Local Wi-Fi', 'Локальный Wi-Fi'), t('IP and token', 'IP и токен'), 'supported')
    property(
      t('Xiaomi Home control', 'Управление через облако'),
      xiaomi ? beta : no,
      xiaomi ? 'conditional' : '',
    )
  } else {
    property(t('Cloud control', 'Облачное управление'), extra ? check : beta, 'conditional')
  }
  if (basic) property(t('Cleaning', 'Уборка'), t('Whole home', 'Вся квартира'), 'conditional')
  for (const [k, label] of features) {
    if (extra) {
      const viaAccount = service === 'roborock' && (k === 'map' || k === 'rooms')
      property(label, viaAccount ? t('V1 only', 'Только V1') : no, viaAccount ? 'conditional' : '')
    } else if (basic && k === 'map' && entry.features.includes(k)) {
      property(label, t('View only', 'Только просмотр'), 'conditional')
    } else {
      const provided = entry.features.includes(k)
      const text =
        local && k === 'drive' ? t('Wi-Fi only', 'Только Wi-Fi') : local && k === 'map' ? 'Xiaomi Home' : yes
      property(label, provided ? text : no, provided ? 'supported' : '')
    }
  }
  profile.append(
    list,
    node(
      'p',
      t(
        'Profile information. Availability depends on the region, firmware and account permissions.',
        'Данные профиля. Доступность зависит от региона, прошивки и прав аккаунта.',
      ),
      'fineprint',
    ),
  )
  if (/L50s Pro Ultra/i.test(name))
    profile.append(
      node(
        'p',
        t(
          'For docking use Dreamehome or the robot’s button and supervise the return. An owner reported an unexpected route.',
          'Для возврата на базу используйте Dreamehome или кнопку робота и следите за ним. Владелец сообщил об отклонении от маршрута.',
        ),
        'alertNote',
      ),
    )
  const links = node('div', '', 'profileLinks')
  links.append(
    action(t('How to connect', 'Как подключить') + ' →', () => jumpToGuide(service), 'guideLaunch'),
  )
  if (id) {
    const model =
      !local && entries.some((e) => e.id === id && e.service === 'qr')
        ? id.replace('.vacuum.', '.cloud.')
        : id
    const test = action(t('Try this model', 'Открыть в демо'), () => openDemo(test, model), 'linkDemo')
    test.dataset.demo = 'overview'
    links.append(test)
  }
  if (local)
    links.append(action(t('Use IP and token', 'По IP и токену'), () => jumpToGuide('local'), 'linkDemo'))
  if (deerma) links.append(link(t('X90 guide', 'Про X90'), one('#deerma').href))
  profile.append(links)
}
function renderResults() {
  const q = normalize(input.value)
  const type = filter.value
  const candidates = entries.filter((e) => !type || type === e.service)
  const exact = candidates.filter((e) => e.label === q || e.code === q)
  const found = exact.length
    ? exact
    : candidates.filter(
        (e) => e.label.includes(q) || e.code.includes(q) || normalize(services[e.service]).includes(q),
      )
  // Match a bare product name across brands before suggesting longer variants.
  function score(e) {
    if (!q) return e.id === 'xiaomi.vacuum.ov71gl' ? 0 : 1
    if (e.code === q || e.label === q || e.label.slice(e.maker.length) === q)
      return e.service === 'qr' ? -1 : 0
    return e.label.endsWith(q) ? 1 : 2
  }
  found.sort((a, b) => score(a) - score(b))
  const rows = [...found]
  for (const [service, pattern, extra] of dynamic) {
    if (type ? type === service : q && pattern.test(q))
      rows.unshift({ service, name: services[service], extra })
  }
  results.replaceChildren()
  results.scrollTop = 0
  for (const b of all('.examples button')) b.classList.toggle('active', normalize(b.textContent) === q)
  one('#matches').textContent = t('Profiles · ', 'Профили · ') + format(found.length)
  if (rows.length && !found.length) one('#matches').textContent = t('Account check', 'Проверка при входе')
  let first
  rows.forEach((entry, index) => {
    const b = action(
      '',
      () => {
        showProfile(entry, b)
        if (matchMedia('(max-width: 800px)').matches) {
          profile.focus({ preventScroll: true })
          profile.scrollIntoView({ block: 'start' })
        }
      },
      'match',
    )
    b.append(
      node('strong', entry.name),
      node('span', entry.extra || services[entry.service] + ' · ' + entry.id),
    )
    if (!index) first = b
    results.append(b)
  })
  if (!rows.length)
    results.append(
      node(
        'p',
        t(
          'No results. Try clearing the service filter.',
          'Нет результатов. Попробуйте убрать фильтр по сервису.',
        ),
      ),
    )
  showProfile(rows[0], first)
}
results.addEventListener('keydown', (event) => {
  const b = event.target.closest('button')
  if (!b || !['ArrowUp', 'ArrowDown', 'Home', 'End'].includes(event.key)) return
  const next = {
    ArrowUp: b.previousElementSibling,
    ArrowDown: b.nextElementSibling,
    Home: results.firstElementChild,
    End: results.lastElementChild,
  }[event.key]
  event.preventDefault()
  if (next) next.focus()
})
input.addEventListener('input', renderResults)
input.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') results.querySelector('button')?.click()
})
filter.onchange = () => {
  renderResults()
}
for (const b of all('.examples button'))
  b.onclick = () => {
    filter.value = ''
    input.value = b.classList.contains('active') ? '' : b.textContent
    renderResults()
  }
renderResults()

// Dates, links and new releases come from the public GitHub release list.
// Handwritten notes provide bilingual context for past milestones.
const milestones = {
  'v1.6.2': [
    'rooms',
    t('More robot settings and 2D room selection', 'Настройки роботов и выбор комнат в 2D'),
    t(
      'Click rooms on a compatible 2D map. Another 202 profiles can now show a view-only floor plan.',
      'Выбирайте комнаты прямо на совместимой 2D-карте. Ещё для 202 профилей добавили просмотр плана без выбора комнат.',
    ),
  ],
  'v1.6.1': [
    'hardware',
    t('Interactive 3D models and map points', 'Интерактивные 3D-модели и точки на карте'),
    t(
      'Select a robot part to see its settings, refresh readings or save a favorite spot on the map.',
      'Выберите деталь робота на 3D-модели, проверьте показания или сохраните точку на карте в избранное.',
    ),
  ],
  'v1.6.0': [
    'plan',
    t('Cloud control and smart maps', 'Облако и карты'),
    t(
      'Control compatible Xiaomi Home robots away from home, arrange furniture and edit DEERMA room settings.',
      'Управляйте совместимыми Xiaomi через интернет, расставляйте мебель и меняйте настройки комнат DEERMA на карте.',
    ),
  ],
  'v1.5.2': [
    'x90',
    'DEERMA X90 Ultra',
    t(
      'Experimental support for the X90 Ultra, including map editing and dock controls.',
      'Появилась поддержка X90 Ultra с редактированием карты и управлением станцией.',
    ),
  ],
  'v1.5.1': [
    'map',
    t('Zone cleaning and manual control', 'Уборка по зонам и пульт'),
    t(
      'Save your map angle and follow the robot while driving it in remote mode.',
      'Можно сохранить поворот карты и следить за движением робота в режиме пульта.',
    ),
  ],
  'v1.5.0': [
    'accounts',
    t('Eight services', 'Восемь сервисов'),
    t(
      'TROUVER, ECOVACS HOME, Eufy Clean and Smart Life / Tuya joined the list of connection options.',
      'Добавились TROUVER, ECOVACS HOME, Eufy Clean и Smart Life / Tuya. В каталоге стало 1 004 профиля.',
    ),
  ],
  'v1.4.3': [
    'map',
    t('MOVAhome and updates', 'MOVAhome и обновления'),
    t(
      'Connect a MOVA robot, draw a cleaning zone and get signed updates directly in the app.',
      'Подключение MOVA, выбор зоны уборки на карте и подписанные обновления из приложения.',
    ),
  ],
  'v1.3.0': [
    'roborock-zones',
    t('Roborock and new Dreame profiles', 'Roborock и новые Dreame'),
    t(
      'Roborock account support and 29 more Dreamehome profiles.',
      'Появился вход в Roborock и ещё 29 профилей Dreamehome.',
    ),
  ],
  'v1.2.0': [
    'dreame-l50s',
    t('Dreamehome maps', 'Карты Dreamehome'),
    t(
      'Saved sessions, room cleaning and maps for compatible Dreame robots.',
      'Сохранение входа, загрузка карт и уборка по комнатам для совместимых Dreame.',
    ),
  ],
  'v1.1.5': [
    'overview',
    t('Dreamehome beta', 'Бета Dreamehome'),
    t(
      'Sign in to Dreamehome, choose a robot and view its status.',
      'Первый вход в Dreamehome, выбор пылесоса и получение статуса.',
    ),
  ],
  'v1.1.0': [
    'activity',
    t('Cleaning activity', 'Активность уборок'),
    t(
      'Review cleaning history, set weekly goals and track wear.',
      'История уборок, цели на неделю и контроль состояния расходников.',
    ),
  ],
  'v1.0.0': [
    'overview',
    t('First release', 'Первый релиз'),
    t(
      'Desktop controls for compatible Xiaomi vacuums on macOS, Windows and Linux.',
      'Управление совместимыми пылесосами Xiaomi с macOS, Windows и Linux.',
    ),
  ],
}
function showRelease(item) {
  const { tag, date, name, downloads } = item
  const [photo, title, summary] = milestones[tag] || [
    'overview',
    name,
    t('See the full release notes on GitHub.', 'Полное описание версии доступно на GitHub.'),
  ]
  for (const b of all('#versions button')) b.setAttribute('aria-pressed', b.dataset.tag === tag)
  one('#released').dateTime = date
  one('#released').textContent = tag + ' · ' + dateLabel(date)
  one('#releaseTitle').textContent = title
  one('#releaseSummary').textContent = summary + ' ' + t('Downloads · ', 'Загрузок · ') + format(downloads)
  one('#releaseLink').href = repository + '/releases/tag/' + tag
  const custom = ['rooms', 'hardware', 'plan', 'x90', 'accounts'].includes(photo)
  const src = root + (custom ? 'guides/' + t('en', 'ru') + '-' + photo : photo + t('', '-ru')) + '.png'
  const img = one('#releaseImage')
  img.alt = t('Feature preview in the current app · ', 'Пример функции в текущей версии · ') + title
  img.src = src
  one('#releasePreview').href = src
  one('#releasePreview').title = img.alt
}
for (const item of project.releases) {
  const b = action(item.tag, () => showRelease(item))
  b.dataset.tag = item.tag
  if (item.tag === stableTag) b.append(node('small', t('Latest', 'Актуальная')))
  one('#versions').append(b)
}
showRelease(project.releases.find((item) => item.tag === stableTag))
