// Map controls are local preferences. A saved angle never changes robot coordinates.
;(() => {
  const title = (id, label) => {
    const button = $('#' + id)
    button.title = label
    button.setAttribute('aria-label', label)
  }
  title('freeCamera', phrase('Свободная камера', 'Free camera'))
  title('angleButton', phrase('Задать угол карты', 'Set map angle'))
  title('angleClose', tr('Закрыть'))
  $('#angleTitle').textContent = phrase('Угол карты', 'Map rotation')
  $('#angleTip').textContent = phrase(
    'Один угол для 2D, 3D и зон. Введите значение от −360° до 360°. Для сдвига карты тяните её с Shift или средней кнопкой мыши.',
    '2D, 3D and zones share the same angle. Enter −360° to 360°. Pan with Shift + drag or the middle mouse button.',
  )
  const dialog = $('#angleDialog'),
    input = $('#angleValue')
  const key = () => ['bc.angle', demo ? 'demo' : data.unit, data.floor ?? ''].join('.')
  let owner, saved
  $('#angleSave').textContent = phrase('Сохранить', 'Save')
  $('#angleApply').textContent = phrase('Применить', 'Apply')
  $('#angleClose').onclick = () => dialog.close()
  $('#angleButton').onclick = () => {
    owner = key()
    input.value = Math.round(flatAngle)
    saved = null
    try {
      saved = localStorage.getItem(owner)
    } catch {}
    const valid = saved !== null && Number.isInteger(+saved) && Math.abs(+saved) <= 360
    $('#angleRecall').disabled = !valid
    $('#angleRecall').textContent = valid
      ? phrase('Вернуть ', 'Recall ') + saved + '°'
      : phrase('Нет сохранённого угла', 'No saved angle')
    dialog.showModal()
    input.select()
  }
  function apply(save) {
    if (!input.reportValidity() || owner !== key() || current !== 'map') return
    flatAngle = input.valueAsNumber
    if (save) {
      try {
        localStorage.setItem(owner, String(flatAngle))
      } catch {
        toast(phrase('Не удалось сохранить угол', 'Could not save this angle'))
      }
    }
    dialog.close()
    transform()
  }
  $('#angleRecall').onclick = () => {
    input.value = saved
    apply(false)
  }
  $('#angleSave').onclick = () => apply(true)
  dialog.querySelector('form').onsubmit = (e) => {
    e.preventDefault()
    apply(false)
  }

  $('#pilotTrack span').textContent = phrase('За роботом', 'Follow')
  $('#pilotFree span').textContent = phrase('Свободная', 'Free')
})()

// One press owns the controller until release. Never queue another pulse
// behind cloud I/O or replay a pulse after the user releases the control.
window.pilot = (() => {
  let hold = null,
    stepping = false,
    timer,
    lastPosition
  const repeats = () => demo || (isHomeCloud(data.provider) && supports('drive'))
  const buttons = $$('.pad [data-dir]')
  const keys = {
    KeyW: 'forward',
    ArrowUp: 'forward',
    KeyA: 'left',
    ArrowLeft: 'left',
    KeyD: 'right',
    ArrowRight: 'right',
    KeyS: 'stop',
    ArrowDown: 'stop',
    Escape: 'stop',
  }
  function release(id) {
    if (!hold || (id !== undefined && hold.id !== id)) return
    clearTimeout(timer)
    hold.button.classList.remove('held')
    hold = null
  }
  function ready() {
    return (
      armed &&
      current === 'remote' &&
      !document.hidden &&
      !document.querySelector('dialog[open]') &&
      online &&
      !authBusy &&
      !awaiting &&
      !driveStop
    )
  }
  function active(press) {
    if (hold !== press) return false
    if (ready() && press.session === version && press.unit === data.unit && performance.now() < press.until)
      return true
    release()
    return false
  }
  async function pulse(press) {
    if (!active(press)) return
    if (busy) return release()
    if (isHomeCloud(data.provider) && (poseBusy || mapBusy || polling)) {
      // Re-check the physical press after a read. A released click must never start later.
      timer = setTimeout(() => pulse(press), 65)
      return
    }
    // The bridge returns only after neutral is acknowledged. During that
    // round trip track a new physical hold, never a queue of taps.
    stepping = !demo && repeats()
    let ok
    try {
      ok = await run(press.dir)
    } finally {
      stepping = false
    }
    const next = hold
    if (!next || !active(next)) return
    if (!ok || !repeats()) return release()
    if (!demo) await refreshPose()
    // Yield to release/blur events without adding a fixed pause to every cloud step.
    if (active(next)) timer = setTimeout(() => pulse(next), demo ? 225 : 0)
  }
  function down(dir, id) {
    if (dir === 'stop') return stop()
    if (!ready() || hold || (busy && !stepping)) return
    const button = buttons.find((b) => b.dataset.dir === dir)
    if (!button || button.disabled) return
    button.classList.add('held')
    hold = { id, dir, button, session: version, unit: data.unit, until: performance.now() + 15000 }
    if (!stepping) pulse(hold)
  }
  function stop() {
    release()
    if (current === 'remote' && (armed || busy)) run('exit')
  }
  for (const b of buttons) {
    b.onpointerdown = (e) => {
      if (!e.isPrimary || e.button !== 0 || b.disabled) return
      e.preventDefault()
      b.setPointerCapture(e.pointerId)
      down(b.dataset.dir, e.pointerId)
    }
    b.onpointerup = b.onpointercancel = b.onlostpointercapture = (e) => release(e.pointerId)
    b.onpointermove = (e) => {
      if (!(e.buttons & 1)) release(e.pointerId)
    }
    // A keyboard-activated button or assistive technology sends a click without a pointer.
    b.onclick = (e) => {
      if (e.detail !== 0 || e.pointerType) return
      down(b.dataset.dir, 'click')
      release('click')
    }
  }
  document.addEventListener('keydown', (e) => {
    if (e.metaKey || e.ctrlKey || e.altKey || !ready() || !Object.hasOwn(keys, e.code)) return
    e.preventDefault()
    if (!e.repeat) down(keys[e.code], e.code)
  })
  document.addEventListener('keyup', (e) => release(e.code))
  window.addEventListener('blur', stop)
  window.addEventListener('pagehide', stop)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop()
  })
  function stamp() {
    if (current !== 'remote') return
    const age = Math.max(0, Math.floor((performance.now() - lastPosition) / 1000))
    $('#pilotStamp').textContent = demo
      ? phrase('3D · Демо', '3D · Demo')
      : lastPosition == null || !online || age > 30
        ? phrase('3D · Последняя позиция', '3D · Last position')
        : phrase('3D · Данные получены ' + age + ' с назад', '3D · Received ' + age + 's ago')
  }
  setInterval(stamp, 1000)
  function sync() {
    if (hold && !ready()) release()
    if (current !== 'remote') return
    $('#pilotHint').textContent = repeats()
      ? phrase(
          'Удерживайте направление до 15 с. Следите за роботом, возможна задержка.',
          'Hold a direction for up to 15s. Keep the robot in sight. Controls may lag.',
        )
      : tr('Один шаг за нажатие. Держите пылесос в поле зрения.')
    stamp()
  }
  sync()
  return {
    sync,
    release,
    get holding() {
      return !!hold
    },
    get stepping() {
      return stepping
    },
    received() {
      lastPosition = performance.now()
      stamp()
    },
  }
})()
