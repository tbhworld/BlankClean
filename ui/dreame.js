// Only the submitted login travels over the native pipe. Robot choices use array indices.
window.dreameUI = (() => {
  const form = $('#dhForm'),
    picker = $('#dhPicker'),
    password = $('#dhPassword')
  const submit = $('#dhSubmit'),
    account = $('#dhAccount')
  const region = $('#dhRegion')
  const options = [...region.options]
  const intro = $('#dreame .dhIntro p'),
    families = intro.textContent
  const note = $('#dreame .note'),
    original = note.textContent
  const regions = {
    dreame: bcLanguage === 'ru' ? 'ru' : 'eu',
    mova: 'eu',
    trouver: bcLanguage === 'ru' ? 'ru' : 'eu',
  }
  region.onchange = () => {
    regions[tab] = region.value
  }
  function configure(method) {
    const mova = method === 'mova'
    const trouver = method === 'trouver'
    const vendor = vendorName(homeProvider(method))
    $('#dreame h3').firstChild.textContent = vendor + ' '
    intro.textContent = trouver
      ? 'E10 · E20 · E40 Ultra · E50 Ultra · P50 Ultra · Z60 Ultra'
      : mova
        ? 'P10 · P50 · V50 · V70 · Z50 · Z60 · Z70 · MOBIUS 60'
        : families
    note.textContent = trouver
      ? phrase(
          'Используйте почту и пароль приложения TROUVER. Сеанс, карты и команды идут через облако TROUVER. Для автовхода сохраняется токен, пароль не сохраняется.',
          'Use your TROUVER app email and password. Sign-in, maps and controls use the TROUVER cloud. Only the session token is saved for automatic sign-in.',
        )
      : mova
        ? phrase(
            'Используйте аккаунт MOVAhome. Карты, команды и статус передаются через облако MOVA. Для автовхода сохраняется токен сеанса. Пароль не сохраняется.',
            'Use your MOVAhome account. Maps, commands and status use the MOVA cloud. Auto sign-in stores a session token. Your password is never saved.',
          )
        : original
    account.parentNode.firstChild.textContent = trouver
      ? phrase('Почта аккаунта TROUVER', 'TROUVER account email')
      : tr('Логин ' + vendor)
    account.type = trouver ? 'email' : 'text'
    region.replaceChildren(
      ...options.filter((o) =>
        trouver ? ['ru', 'eu', 'sg', 'us'].includes(o.value) : !mova || !['ru', 'by'].includes(o.value),
      ),
    )
    region.value = regions[method]
  }
  function reset() {
    account.value = password.value = ''
    form.hidden = false
    picker.hidden = true
    submit.disabled = false
    $('#dhList').replaceChildren()
  }
  function show(devices) {
    form.hidden = true
    picker.hidden = false
    response(
      devices.length
        ? phrase('Выберите робота, чтобы прочитать его состояние.', 'Select a robot to read its status.')
        : phrase('Роботов нет. Проверьте регион аккаунта.', 'No robots found. Check your account region.'),
    )
    devices.forEach((d, index) => {
      const button = document.createElement('button')
      const title = document.createElement('strong'),
        detail = document.createElement('small')
      const supported =
        d.supported &&
        Object.hasOwn(tab === 'trouver' ? trouverModels : tab === 'mova' ? movaModels : homeModels, d.model)
      title.textContent = d.name || d.model
      detail.textContent =
        (supported
          ? homeModels[d.model].name +
            (homeModels[d.model].mapFormat
              ? phrase(' · Просмотр карты', ' · View-only map')
              : homeModels[d.model].layout === 'basic'
                ? phrase(' · Базовое управление', ' · Basic controls')
                : '')
          : tr('Нет профиля для этой модели')) +
        ' · ' +
        d.model
      button.append(ease.thumb(d.model), title, detail)
      if (!supported) {
        button.disabled = true
        button.dataset.unsupported = '1'
      } else button.onclick = () => pair(tab, index)
      $('#dhList').append(button)
    })
  }
  form.onsubmit = async (e) => {
    e.preventDefault()
    if (privacyUI.blocked || authBusy || submit.disabled || !isHomeCloud(homeProvider(tab))) return
    const epoch = ++authVersion,
      method = tab
    submit.disabled = true
    response(phrase('Получаю список из ', 'Getting devices from ') + vendorName(homeProvider(method)) + '…')
    try {
      const request = invoke(method + '_begin', {
        region: $('#dhRegion').value,
        account: account.value.trim(),
        password: password.value,
      })
      password.value = ''
      await request
      if (epoch === authVersion) readQR(epoch)
    } catch (error) {
      if (epoch === authVersion) {
        cancelQR()
        ease.failure(error, method)
      }
    }
  }
  $('#dhAgain').onclick = () => changeTab(tab)
  return { reset, show, configure }
})()
