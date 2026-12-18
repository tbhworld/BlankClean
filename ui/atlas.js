// Device geometry uses the same top-down frame as the flat map. X goes right, Z goes down.
const atlas = (() => {
  const T = THREE,
    el = (s) => document.getElementById(s),
    stageEl = el('arena'),
    labels = el('sceneLabels'),
    flatRooms = document.createElement('div'),
    pins = document.createElement('div'),
    obstacleList = el('obstacleList'),
    obstacleDialog = el('obstacleDialog'),
    obstacleRows = el('obstacleRows')
  pins.id = 'obstaclePins'
  flatRooms.id = 'flatRooms'
  let real,
    archive,
    renderer,
    scene,
    cam,
    frame,
    bot,
    layer,
    zoneMesh,
    previousZones = [],
    mode = 'live',
    dragState,
    playing = false,
    tick = 0,
    pos = 1,
    start,
    box,
    az = 0,
    beforeZone,
    free = false,
    remoteTrack = true,
    remoteView = false,
    camera,
    alt = 0.89,
    pan = [0, 0],
    dirty = true,
    broken = false,
    stamp = 0,
    loadedAt = 0,
    paintId
  const layers = () => demo || archive || real?.offline ? null : profile()?.controls?.layers
  const home = () => {
    az = (flatAngle * Math.PI) / 180
    free = false
    alt = 0.89
    pan = [0, 0]
  }
  const night = () => window.worldUI?.dark() ?? document.documentElement.dataset.scheme === 'night'
  let perspective,
    heading = 0,
    speed = 1,
    beam,
    sweep,
    motion,
    lastPose,
    wallDrag,
    sampleWall
  const following = () => (remoteView ? remoteTrack : !!window.worldUI?.following)
  const freeOrbit = () => (remoteView ? !remoteTrack : free && mode !== 'zone' && !following())
  const followReset = () => {
    window.worldUI?.stopFollow()
    wallDrag = null
  }
  const angleDelta = (v) => Math.atan2(Math.sin(v), Math.cos(v))
  function animate(now) {
    if (!bot) return
    if (motion) {
      const p = Math.min(1, Math.max(0, (now - motion.time) / motion.duration))
      bot.position.lerpVectors(motion.from, motion.to, p)
      bot.rotation.y = motion.angle + motion.turn * p
      if (p < 1) paint()
      else motion = null
    }
    const active = !!(
      bot.visible &&
      window.worldUI?.laser &&
      (mode === 'replay' ? playing : running() && !frame.offline && !archive)
    )
    beam.visible = sweep.visible = active
    if (active) {
      sweep.rotation.z = -now / 750
      beam.scale.setScalar(1 + ((now % 2400) / 2400) * 0.7)
      beam.material.opacity = 0.55 * (1 - (now % 2400) / 2400)
      if (!document.hidden && !matchMedia('(prefers-reduced-motion: reduce)').matches) paint()
    }
    if (following()) {
      const delta = angleDelta(bot.rotation.y - heading)
      heading += delta * 0.16
      if (Math.abs(delta) > 0.001) paint()
    } else heading = bot.rotation.y
  }
  function locate(end) {
    if (!end) {
      lastPose = motion = null
      return
    }
    const target = new T.Vector3(end[0], 0, end[1])
    const yaw = (-(end[2] || 0) * Math.PI) / 180
    const unit = demo ? 'demo' : data.unit
    const key = [unit, data.floor, frame.width, frame.height, frame.mm, frame.bounds].join('/')
    const dist = lastPose?.point.distanceTo(target) ?? Infinity
    if (
      lastPose?.key === key &&
      dist > 0 &&
      dist * frame.mm < 2200 &&
      mode === 'live' &&
      !archive &&
      !frame.offline &&
      !matchMedia('(prefers-reduced-motion: reduce)').matches
    ) {
      motion = {
        from: lastPose.point,
        to: target,
        angle: lastPose.yaw,
        turn: angleDelta(yaw - lastPose.yaw),
        time: performance.now(),
        duration: remoteView ? 180 : demo ? 750 : isHomeCloud(data.provider) ? 2100 : 1100,
      }
    } else motion = null
    bot.position.copy(motion?.from || target)
    bot.rotation.y = motion?.angle ?? yaw
    lastPose = mode === 'live' && !archive && !frame.offline ? { key, point: target, yaw } : null
  }

  const colors = ['#c5d6e5', '#d6d2c9', '#c9dad2', '#d1d6df', '#c4d2e3']
  const darkColors = ['#3c5066', '#505360', '#395958', '#424b5e', '#35506a']
  const rect = (x, y, w, h, id) => [x, y, w, h, id]
  function sample() {
    let pts = [],
      p = document.createElementNS('http://www.w3.org/2000/svg', 'path')
    p.setAttribute('d', trail || 'M0 0')
    let length = p.getTotalLength()
    for (let n = 0; n < length; n += 5) {
      const pt = p.getPointAtLength(n)
      pts.push([pt.x, pt.y, 0])
    }
    pts.push([...demoPos, 0])
    return {
      width: 760,
      height: 530,
      mm: 16,
      bounds: [0, 0, 12144, 8464],
      sample: true,
      bot: [...demoPos, angle],
      dock: profile()?.illustration ? [74, 257, -90] : [65, 257],
      path: pts,
      walls: [
        [
          [539, 372],
          [598, 372],
        ],
      ],
      restricted: [
        [
          [651, 286],
          [690, 286],
          [690, 352],
          [651, 352],
        ],
      ],
      dry: [],
      zones: [],
      blocks: [
        rect(53, 40, 358, 287, 10),
        rect(411, 40, 296, 217, 11),
        rect(53, 327, 265, 165, 12),
        rect(318, 327, 189, 165, 13),
        rect(411, 257, 96, 70, 13),
        rect(507, 257, 200, 184, 14),
        ...[
          [48, 35, 664, 10],
          [48, 40, 10, 452],
          [702, 40, 10, 401],
          [48, 487, 464, 10],
          [502, 436, 210, 10],
          [502, 441, 10, 51],
          [406, 40, 10, 234],
          [406, 315, 10, 17],
          [285, 322, 126, 10],
          [53, 322, 179, 10],
          [313, 327, 10, 21],
          [313, 394, 10, 98],
          [411, 252, 23, 10],
          [484, 252, 223, 10],
          [502, 257, 10, 51],
          [502, 358, 10, 83],
        ].map((a) => [...a, -1]),
      ],
    }
  }
  function dispose(group) {
    if (!group) return
    group.traverse((o) => {
      o.shadow?.dispose()
      o.geometry?.dispose()
      o.material?.map?.dispose()
      o.material?.dispose()
      if (o.isInstancedMesh) o.dispose()
    })
    group.removeFromParent()
  }
  function material(color) {
    return new T.MeshStandardMaterial({ color, roughness: 0.7, metalness: 0.06 })
  }
  function mesh(g, col, x, y, z, parent = scene) {
    const o = new T.Mesh(g, material(col))
    o.position.set(x, y, z)
    o.castShadow = o.receiveShadow = true
    parent.add(o)
    return o
  }
  function cub(x, z, w, d, h, c, y = 0, r = 0, parent) {
    return mesh(
      r ? new T.RoundedBoxGeometry(w, h, d, 2, r) : new T.BoxGeometry(w, h, d),
      c,
      x,
      y + h / 2,
      z,
      parent,
    )
  }
  function cylinder(x, z, r, h, c, y = 0, parent) {
    return mesh(new T.CylinderGeometry(r, r * 1.02, h, 48), c, x, y + h / 2, z, parent)
  }
  function furniture() {
    const ivory = '#e9e9eb',
      linen = '#acbace',
      slate = '#4d5e75',
      wood = '#b59577'
    cub(214, 157, 184, 129, 1, '#93a9bf', 0, 0.6)
    cub(220, 82, 192, 62, 20, linen, 1, 6)
    cub(220, 59, 192, 13, 39, ivory, 0, 5)
    for (const x of [161, 220, 279]) cub(x, 88, 56, 47, 10, ivory, 20, 5)
    for (const x of [131, 309]) cub(x, 85, 12, 59, 31, ivory, 0, 4)
    cub(156, 132, 62, 46, 26, ivory, 0, 5)
    cylinder(234, 185, 29, 13, wood)
    cylinder(234, 185, 30, 4, '#fbede3', 13)
    cub(383, 184, 26, 125, 17, wood, 0, 3)
    cub(387, 184, 6, 104, 50, '#273445', 17, 2)
    cub(558, 126, 134, 157, 17, wood, 0, 5)
    cub(558, 127, 129, 150, 17, ivory, 17, 7)
    cub(558, 166, 130, 82, 11, '#8294ad', 31, 5)
    cub(558, 127, 129, 16, 6, linen, 41, 3)
    for (const x of [528, 588]) cub(x, 80, 54, 30, 12, '#fcf9f8', 32, 6)
    for (const x of [457, 658]) {
      cub(x, 73, 36, 38, 21, wood, 0, 3)
      cylinder(x, 73, 10, 14, ivory, 22)
    }
    cub(81, 409, 34, 143, 41, ivory, 0, 3)
    cub(175, 464, 175, 34, 41, ivory, 0, 2)
    cub(81, 386, 27, 48, 1, slate, 41)
    cylinder(204, 389, 34, 26, wood)
    cylinder(204, 389, 36, 4, ivory, 26)
    for (const x of [149, 258]) cub(x, 391, 29, 36, 19, slate, 0, 5)
    cub(645, 229, 97, 26, 31, wood, 0, 3)
    cub(561, 285, 70, 32, 31, ivory, 0, 4)
    cylinder(561, 285, 12, 4, linen, 31)
    cub(466, 462, 64, 28, 35, wood, 0, 1.5)
    for (let [x, z] of [
      [85, 73],
      [378, 293],
      [356, 456],
      [672, 185],
      [278, 464],
    ]) {
      const y = z === 464 ? 41 : 0
      cylinder(x, z, 11, 20, ivory, y)
      for (let i = 0; i < 7; i++) {
        let a = i * 2.39
        let leaf = mesh(
          new T.SphereGeometry(10, 10, 7),
          i % 2 ? '#519678' : '#31765e',
          x + Math.cos(a) * 9,
          y + 29 + (i % 3) * 3,
          z + Math.sin(a) * 9,
        )
        leaf.scale.set(0.7, 1.55, 0.65)
        leaf.rotation.z = -Math.cos(a) * 0.75
        leaf.rotation.x = Math.sin(a) * 0.75
      }
    }
  }
  function floor() {
    const u = Math.max(frame.width, frame.height) / 740,
      walls = frame.blocks.filter((b) => b[4] < 0),
      floors = frame.blocks.filter((b) => b[4] >= 0)
    const task = mode === 'live' && !archive && !frame.offline && !some && running()
      ? profile()?.controls?.targets?.(frame) : null
    const centers = new Map(),
      pal = night() ? darkColors : colors
    for (const [blocks, isWall] of [
      [floors, false],
      [walls, true],
    ]) {
      if (!blocks.length) continue
      const inst = new T.InstancedMesh(new T.BoxGeometry(), material(0xffffff), blocks.length)
      blocks.forEach(([x, z, w, d, k], i) => {
        const h =
            (isWall
              ? Math.max(0.35, ((frame.sample ? 40 : 28) * (window.worldUI?.height ?? 100)) / 100)
              : 10) * u,
          midX = x + w / 2,
          midZ = z + d / 2
        const base = k ? pal[Math.abs(k) % 5] : pal[0]
        const tx = new T.Matrix4().makeScale(w + 0.04, h, d + 0.04)
        tx.setPosition(midX, isWall ? h / 2 : -h / 2, midZ)
        inst.setMatrixAt(i, tx)
        inst.setColorAt(
          i,
          new T.Color(
            isWall
              ? night()
                ? '#9caec6'
                : '#f9fcff'
              : (!archive && some && selected.includes(k)) || task?.rooms?.includes(k)
                ? '#439dfd'
                : base,
          ),
        )
        if (k > 0) {
          const old = centers.get(k)
          if (!old || w * d > old[2]) centers.set(k, [midX, midZ, w * d])
        }
      })
      inst.castShadow = isWall
      inst.receiveShadow = true
      scene.add(inst)
    }
    for (const zone of task?.zones || []) polygon(zone, '#067afa')
    window.worldUI?.surface(frame, scene, u)
    labels.replaceChildren()
    if (frame.stopPoints)
      for (const [x, z] of frame.stopPoints) {
        cylinder(x, z, 9 * u, 4 * u, '#fb593b', 4 * u)
        cylinder(x, z, 3 * u, 6 * u, '#ffffff', 5 * u)
      }
    const options = layers()
    if (!archive && !frame.offline)
      for (const room of data.rooms || []) {
        const { id, name, category } = room
        const anchor = frame.sample ? rooms.find((a) => a[0] === id)?.slice(3, 5) : centers.get(id)
        if (!anchor) continue
        const b = options?.roomTag(room) ?? document.createElement('button')
        if (options == null) b.textContent = profile()?.controls?.roomLabel?.(name, category) ?? name
        b.dataset.room = id
        b.classList.add('mapTag')
        b.classList.toggle('chosen', some && selected.includes(id))
        b.anchor = new T.Vector3(anchor[0], 26 * u, anchor[1])
        labels.append(b)
      }
    if (frame.sample) furniture()
    if (!archive) window.coverageUI?.decorate(frame, { cub, cylinder, u })
    const illustration = frame.mm > 0 ? profile()?.illustration : null
    const modelScale = illustration && (frame.sample ? (34 * u * 1.18) / illustration.diameter : 1 / frame.mm)
    const metric = !frame.sample && !frame.offline && isHomeCloud(data.provider) && frame.mm > 0
    const l50 = metric && profile()?.name.startsWith('Dreame L50s Pro Ultra')
    if (frame.dock) {
      const [x, z, angle] = frame.dock
      if (illustration) {
        const dock = illustration.station(false)
        dock.scale.setScalar(modelScale)
        dock.rotation.y = -((angle || 0) * Math.PI) / 180
        dock.position.set(x, 0, z)
        scene.add(dock)
      } else if (metric) {
        // Millimetres in the robot's map frame, independent of home size or zoom.
        const dock = new T.Group()
        scene.add(dock)
        dock.scale.setScalar(1 / frame.mm)
        dock.position.set(x, 0, z)
        // L50s Pro Ultra display correction: align the model's +Z front with +X at 0°.
        // Adjust only the rendered dock, never the map or command coordinates.
        dock.rotation.y = ((l50 ? 90 : 0) - (angle || 0)) * Math.PI / 180
        const trim = l50 ? '#beab8c' : '#9dabb3'
        cub(0, 0, 457, 340, 14, '#d3d9dd', 0, 6, dock)
        cub(0, 0, 398, 335, 3, '#666e77', 14, 1, dock)
        for (const side of [-1, 1]) cub(side * 211, -40, 35, 245, 163, '#e1e4e6', 13, 9, dock)
        cub(0, -156, 407, 26, 142, '#262a30', 17, 8, dock)
        cub(0, -3, 457, 334, 428, '#f4f4f1', 162, 30, dock)
        cub(0, 155, 448, 28, 153, trim, 182, 12, dock)
        cub(0, 164, 60, 9, 5, '#a7eaff', 357, 2, dock)
        cub(0, -3, 451, 331, 4, '#a5a9ac', 565, 2, dock)
        cub(0, -3, 449, 329, 20, '#e7eaec', 569, 8, dock)
      } else {
        cub(x, z, 14 * u, 48 * u, 25 * u, '#263543', 0, 3 * u)
        cub(x, z, 4 * u, 27 * u, 2 * u, '#65f6ca', 25 * u)
      }
    }
    for (const [group, color] of [
      [frame.restricted, '#ef4644'],
      [frame.dry, '#ec921f'],
      [frame.zones, '#167ffd'],
    ])
      for (const pts of group || []) polygon(pts, color)
    if (options?.visible.ground !== false) {
      for (const carpet of frame.carpets || []) polygon(carpet.points, markings.colors.carpets)
      for (const points of frame.thresholds || []) {
        const [[x, z], [a, b]] = points
        if (markings.isLine(points)) {
          const sill = cub((x + a) / 2, (z + b) / 2, Math.hypot(a - x, b - z), 1.6, 2 * u, markings.colors.thresholds)
          sill.rotation.y = -Math.atan2(b - z, a - x)
        } else polygon(points, markings.colors.thresholds)
      }
    }
    sampleWall = null
    for (const [[x, z], [a, b]] of window.worldUI?.walls(frame) || frame.walls || []) {
      const wall = cub((x + a) / 2, (z + b) / 2, Math.hypot(a - x, b - z), 3 * u, 17 * u, '#fd4c4a')
      if (frame.sample) sampleWall = wall
      wall.rotation.y = -Math.atan2(b - z, a - x)
    }
    bot = new T.Group()
    scene.add(bot)
    const lidar = new T.Vector3(0, 12.5, -6)
    if (illustration) {
      const model = illustration.robot(false)
      // Камера и эффекты карты используют диаметр 34 и направление вперёд по −Z.
      model.scale.setScalar(34 / illustration.diameter)
      model.rotation.y = Math.PI
      bot.add(model)
      bot.scale.setScalar(modelScale / model.scale.x)
      model.updateMatrix()
      lidar.fromArray(illustration.lidar).applyMatrix4(model.matrix)
    } else standardRobot(metric, l50, u)
    beam = new T.Mesh(
      new T.RingGeometry(26, 27.5, 80),
      new T.MeshBasicMaterial({
        color: '#3baaff',
        transparent: true,
        opacity: 0.35,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    )
    beam.rotation.x = -Math.PI / 2
    beam.position.y = 1.3
    bot.add(beam)
    sweep = new T.Mesh(
      new T.RingGeometry(3, 44, 40, 1, 0, Math.PI * 0.32),
      new T.MeshBasicMaterial({
        color: '#71eeff',
        transparent: true,
        opacity: 0.29,
        depthWrite: false,
        side: T.DoubleSide,
      }),
    )
    sweep.rotation.x = -Math.PI / 2
    sweep.position.copy(lidar)
    bot.add(sweep)
    if (metric) return
    const ring = mesh(new T.RingGeometry(21, 23, 64), '#087fff', 0, 1.2, 0, bot)
    ring.rotation.x = -Math.PI / 2
    const halo = mesh(new T.RingGeometry(17, 34, 64), '#298cff', 0, 0.9, 0, bot)
    halo.rotation.x = -Math.PI / 2
    halo.material.transparent = true
    halo.material.opacity = 0.27
  }
  function standardRobot(metric, l50, u) {
    if (metric) {
      const scale = 350 / (34 * 1.02 * frame.mm)
      bot.scale.set(scale, 103.8 / (16 * frame.mm), scale)
    } else bot.scale.setScalar(Math.max(175 / frame.mm / 17, u * (frame.sample ? 1.18 : 0.82)))
    cylinder(0, 0, 16.7, 5, '#dbe6f5', 1, bot)
    cylinder(0, 0, 17, 2.5, '#253041', 4.5, bot)
    cub(0, -16, 11, 2, 3, '#151927', 4, 0.6, bot)
    cub(0, 5, 7, 3, 0.6, '#a2bacf', 11, 0.24, bot)
    cylinder(0, 5, 0.85, 0.3, '#38aeff', 11.6, bot)
    if (l50) {
      cub(0, -16.6, 12, 1.8, 4.7, '#20232b', 4.2, 0.7, bot)
      for (const x of [-3.6, 0, 3.6]) {
        const eye = cylinder(x, -17.5, 0.95, 0.18, '#57728c', 6.5, bot)
        eye.rotation.x = Math.PI / 2
      }
      for (const x of [-6.6, 6.6]) cylinder(x, 8, 6.3, 1.1, '#858b91', 0, bot)
    }
    for (const dir of metric ? [1] : [-1, 1]) {
      const arm = cub(dir * 15, -8, 12, 1.3, 1, '#253041', 0, 0.4, bot)
      arm.rotation.y = dir * 0.7
    }
    cylinder(0, 0, 17, 4, '#ffffff', 7, bot)
    const lidarZ = metric ? 4.5 : -6
    cylinder(0, lidarZ, 5, 3, metric ? '#272a31' : '#ff4328', 11, bot)
    if (metric) {
      cylinder(0, 0, 16.8, 0.3, l50 ? '#b9a17c' : '#a9b5c5', 9.9, bot)
      cylinder(0, lidarZ, 5.2, 0.55, l50 ? '#b9a17c' : '#a9b5c5', 13.6, bot)
      cub(0, -10, 6.5, 2.4, 0.4, l50 ? '#cdb693' : '#adbccc', 11.1, 0.2, bot)
      for (const x of [-1.4, 1.4]) cylinder(x, -10, 0.65, 0.3, '#f3f6fa', 11.5, bot)
    }
    cylinder(0, lidarZ, 5, 2, '#f3f5ff', 14, bot)
  }
  function polygon(pts, color) {
    const sh = new T.Shape()
    pts.forEach(([x, z], i) => (i ? sh.lineTo(x, -z) : sh.moveTo(x, -z)))
    sh.closePath()
    const obj = new T.Mesh(
      new T.ShapeGeometry(sh),
      new T.MeshBasicMaterial({ color, transparent: true, opacity: 0.46 }),
    )
    obj.rotation.x = -Math.PI / 2
    obj.position.y = (2 * frame.width) / 740
    scene.add(obj)
    obj.add(
      new T.Line(
        new T.BufferGeometry().setFromPoints([...pts, pts[0]].map(([x, z]) => new T.Vector3(x, -z, 0.05))),
        new T.LineBasicMaterial({ color }),
      ),
    )
    return obj
  }
  function plot() {
    if (!frame || !scene) return
    const pts = frame.path || [],
      n = mode === 'replay' ? Math.max(1, Math.round(pts.length * pos)) : pts.length
    let end = frame.bot
    if (mode === 'replay') {
      const at = Math.max(0, pts.length - 1) * pos
      const cur = pts[Math.floor(at)],
        next = pts[Math.ceil(at)] || cur
      end = cur
      if (cur && next) {
        const dx = next[0] - cur[0],
          dy = next[1] - cur[1]
        const t = cur[2] || next[2] || Math.hypot(dx, dy) * frame.mm > 2200 ? 0 : at % 1
        end = [
          cur[0] + dx * t,
          cur[1] + dy * t,
          dx || dy ? (Math.atan2(dx, -dy) * 180) / Math.PI : (-bot.rotation.y * 180) / Math.PI,
        ]
      }
    }
    bot.visible = !!end
    locate(end)
    if (!layer) {
      const canv = document.createElement('canvas'),
        s = Math.min(4, 2048 / Math.max(frame.width, frame.height))
      canv.width = Math.ceil(frame.width * s)
      canv.height = Math.ceil(frame.height * s)
      const tex = new T.CanvasTexture(canv)
      tex.colorSpace = T.SRGBColorSpace
      layer = new T.Mesh(
        new T.PlaneGeometry(frame.width, frame.height),
        new T.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false }),
      )
      layer.rotation.x = -Math.PI / 2
      layer.position.set(frame.width / 2, (0.45 * frame.width) / 740, frame.height / 2)
      scene.add(layer)
    }
    const tex = layer.material.map,
      c = tex.image.getContext('2d'),
      w = tex.image.width,
      h = tex.image.height
    c.clearRect(0, 0, w, h)
    c.lineJoin = c.lineCap = 'round'
    const dot = (p) => [(p[0] * w) / frame.width, (p[1] * h) / frame.height]
    function path() {
      c.beginPath()
      for (let i = 0; i < n; i++)
        if (i === 0 || pts[i][2] || pts[i - 1][2]) c.moveTo(...dot(pts[i]))
        else c.lineTo(...dot(pts[i]))
      c.stroke()
    }
    if (window.worldUI?.area && mode !== 'heat' && frame.mm > 0) {
      const covered = window.coverageUI?.covered(frame, pts, n)
      if (covered) {
        const { grid, cells } = covered,
          dx = (grid.cell * w) / frame.width,
          dy = (grid.cell * h) / frame.height
        c.fillStyle = night() ? '#31e3bd66' : '#17b9a355'
        for (const cell of cells)
          c.fillRect((cell % grid.w) * dx, Math.floor(cell / grid.w) * dy, dx + 0.5, dy + 0.5)
      }
    }
    if (mode === 'heat') {
      const cell = Math.max(2, Math.round(w * 0.022)),
        hits = new Map()
      for (let i = 1; i < n; i++) {
        if (pts[i][2] || pts[i - 1][2]) continue
        const [a, b] = dot(pts[i - 1]),
          [x, y] = dot(pts[i]),
          dist = Math.hypot(x - a, y - b),
          k = Math.min(300, Math.ceil((dist / cell) * 2))
        for (let j = 0; j < k; j++) {
          const h =
            Math.floor((a + ((x - a) * j) / k) / cell) + Math.floor((b + ((y - b) * j) / k) / cell) * 1024
          hits.set(h, (hits.get(h) || 0) + dist / k)
        }
      }
      for (const [h, val] of hits) {
        c.fillStyle = val > cell * 1.65 ? '#ef5422df' : val > cell * 0.94 ? '#f6b223e0' : '#12c2debe'
        c.fillRect((h % 1024) * cell, Math.floor(h / 1024) * cell, cell, cell)
      }
    }
    c.lineWidth = w * 0.007
    c.strokeStyle = '#ffffff86'
    path()
    c.lineWidth = w * 0.0036
    c.strokeStyle = night() ? '#59baff' : '#007bfa'
    path()
    tex.needsUpdate = true
    el('scrubPct').textContent = Math.round(pos * 100) + '%'
    el('seek').value = Math.round(pos * 1000)
  }
  function flatScale(w, h) {
    const margins = 2 * (real.pngPadding ?? 0)
    return Math.min(w / (real.width + margins), h / (real.height + margins))
  }
  let flatKey = ''
  function syncFlatRooms(show, options) {
    if (show || !options || !real || mode !== 'live' || !data.rooms?.length) {
      flatRooms.remove()
      if (flatKey) flatRooms.replaceChildren()
      flatKey = ''
      return
    }
    const key = JSON.stringify([real.stamp, data.rooms, options.visible, some, selected])
    if (key !== flatKey) {
      flatKey = key
      flatRooms.replaceChildren()
      const centers = new Map()
      for (const [x, y, w, h, id] of real.blocks) {
        if (id > 0 && w * h > (centers.get(id)?.area ?? 0))
          centers.set(id, { x: x + w / 2, y: y + h / 2, area: w * h })
      }
      for (const room of data.rooms) {
        if (!centers.has(room.id)) continue
        const tag = options.roomTag(room)
        if (!tag.childElementCount) continue
        tag.dataset.room = room.id
        tag.classList.toggle('chosen', some && selected.includes(room.id))
        tag.anchor = centers.get(room.id)
        flatRooms.append(tag)
      }
    }
    if (!flatRooms.isConnected) el('plane').append(flatRooms)
    return positionFlatRooms()
  }
  function positionFlatRooms() {
    const shown = []
    if (!flatRooms.isConnected || !real) return shown
    const w = flatRooms.clientWidth, h = flatRooms.clientHeight
    const { rad, fit } = flatProjection(w, h)
    const scale = flatScale(w, h)
    flatRooms.style.setProperty('--room-angle', -flatAngle + 'deg')
    flatRooms.style.setProperty('--room-scale', 1 / (zoom * fit))
    const project = (x, y) => [
      w / 2 + dx + zoom * fit * (x * Math.cos(rad) - y * Math.sin(rad)),
      h / 2 + dy + zoom * fit * (x * Math.sin(rad) + y * Math.cos(rad)),
    ]
    const obstacles = roomObstacles((x, y) => project((x - real.width / 2) * scale, (y - real.height / 2) * scale))
    for (const tag of flatRooms.children) {
      const x = (tag.anchor.x - real.width / 2) * scale, y = (tag.anchor.y - real.height / 2) * scale
      tag.style.left = w / 2 + x + 'px'
      tag.style.top = h / 2 + y + 'px'
      const [px, py] = project(x, y)
      tag.hidden = px < 0 || px > w || py < 0 || py > h || placeTag(tag, px, py, shown, obstacles, w, h) === false
    }
    return shown
  }
  const compactTags = matchMedia('(max-width: 360px)')
  function roomObstacles(project) {
    const visible = layers()?.visible
    if (visible?.settings !== true || visible.obstacles === false) return []
    return (real?.obstacles ?? []).map(item => project(item.x, item.y))
  }
  function placeTag(tag, x, y, shown, obstacles, w, h) {
    if (tag.lastElementChild?.classList.contains('roomQuick') !== true) {
      if (shown.some(([px, py]) => Math.abs(px - x) < 88 && Math.abs(py - y) < 29)) return false
      shown.push([x, y])
      return true
    }
    // Метки препятствий остаются в координатах карты. Сдвигаем только подписи комнат в экранных пикселях.
    const width = compactTags.matches ? 112 : 132
    const height = tag.childElementCount > 1 ? 56 : 30
    const half = width / 2
    const maxShift = 44
    const center = Math.max(half, Math.min(w - half, x))
    const offsets = [0, -12, 12, -24, 24, -34, 34, -maxShift, maxShift]
    for (const dy of offsets) {
      const top = y + dy
      if (top < height / 2 || top > h - height / 2) continue
      for (const dx of [0, -12, 12, -24, 24]) {
        const left = center + dx
        if (left < half || left > w - half || Math.abs(left - x) > maxShift) continue
        if (obstacles.some(([px, py]) => Math.abs(px - left) < half + 12 && Math.abs(py - top) < height / 2 + 13)) continue
        if (shown.some(([px, py]) => Math.abs(px - left) < width && Math.abs(py - top) < height)) continue
        tag.style.setProperty('--shift-x', (left - x) + 'px')
        tag.style.setProperty('--shift-y', dy + 'px')
        shown.push([left, top])
        return true
      }
    }
    return false
  }
  function centerObstacle(item, pin) {
    obstacleDialog.close()
    if (tilted) followReset()
    zoom = Math.max(2, zoom)
    const x = item.x - real.width / 2,
      y = item.y - real.height / 2
    if (tilted) pan = [x, y]
    else {
      const w = pins.clientWidth, h = pins.clientHeight
      const { rad, fit } = flatProjection(w, h)
      const scale = flatScale(w, h) * zoom * fit
      dx = (y * Math.sin(rad) - x * Math.cos(rad)) * scale
      dy = -(y * Math.cos(rad) + x * Math.sin(rad)) * scale
    }
    transform()
    pin.focus({ preventScroll: true })
  }
  let obstacleKey = ''
  function syncObstacles(show, shown) {
    const items = real?.obstacles
    const options = layers()
    obstacleList.hidden = demo || !!archive || mode !== 'live' || Array.isArray(items) === false ||
      options?.visible.obstacles === false
    if (obstacleList.hidden) {
      if (obstacleDialog.open) obstacleDialog.close()
      pins.remove()
      pins.replaceChildren()
      obstacleRows.replaceChildren()
      obstacleKey = ''
      return
    }
    const parent = show ? stageEl : el('plane')
    if (pins.parentElement !== parent) parent.append(pins)
    const key = JSON.stringify(items)
    if (key !== obstacleKey) {
      obstacleKey = key
      pins.replaceChildren()
      obstacleRows.replaceChildren()
      const title = phrase('Препятствия', 'Obstacles') + ' · ' + items.length
      obstacleList.title = el('obstacleTitle').textContent = title
      obstacleList.setAttribute('aria-label', title)
      obstacleList.querySelector('span').textContent = items.length
      el('obstacleNote').textContent = items.length
        ? phrase(
            'Процент показывает уверенность распознавания. Выберите объект, чтобы приблизить его на карте.',
            'The percentage shows recognition confidence. Select an object to zoom in.',
          )
        : phrase('На этой карте робот не отметил препятствий.', 'The robot marked no obstacles on this map.')
      items.forEach((item, index) => {
        const pin = document.createElement('button'),
          caption = document.createElement('span'),
          row = document.createElement('button'),
          name = profile().controls?.obstacleName?.(item.label) ?? phrase('Объект №', 'Object #') + item.label,
          score = item.score == null ? '—' : item.score + '%'
        pin.textContent = index + 1
        caption.textContent = name + ' · ' + score
        pin.title = caption.textContent
        pin.append(caption)
        pin.setAttribute('aria-label', index + 1 + '. ' + caption.textContent)
        pin.setAttribute('aria-haspopup', 'dialog')
        row.innerHTML = '<b></b><span></span><strong></strong>' + icon('chevron-right')
        row.querySelector('b').textContent = index + 1
        row.querySelector('span').textContent = name
        row.querySelector('strong').textContent = score
        options?.obstacleDetails(row, item)
        pin.onclick = () => {
          obstacleDialog.showModal()
          row.focus()
          row.scrollIntoView({ block: 'nearest' })
        }
        row.onclick = () => centerObstacle(item, pin)
        pins.append(pin)
        obstacleRows.append(row)
      })
    }
    if (show === false) {
      pins.hidden = false
      positionObstacles(false, shown)
    }
  }
  function positionObstacles(show, shown = []) {
    if (current !== 'map' || pins.childElementCount === 0 || pins.isConnected === false) return
    const w = pins.clientWidth, h = pins.clientHeight,
      scale = show ? 1 : flatScale(w, h)
    pins.style.setProperty('--pin-scale', show ? 1 : 1 / zoom)
    const rotation = show === false && flatAngle ? new DOMMatrix(getComputedStyle(el('plane')).transform) : null
    const positions = real.obstacles.map((item, index) => {
      const pin = pins.children[index]
      let x, y
      if (show) {
        const point = new T.Vector3(item.x, 0, item.y).project(camera)
        x = w * (1 + point.x) / 2
        y = h * (1 - point.y) / 2
      } else {
        x = w / 2 + (item.x - real.width / 2) * scale
        y = h / 2 + (item.y - real.height / 2) * scale
      }
      pin.style.left = x + 'px'
      pin.style.top = y + 'px'
      if (rotation) {
        const point = rotation.transformPoint({ x: x - w / 2, y: y - h / 2 })
        return [w / 2 + point.x, h / 2 + point.y]
      }
      return show ? [x, y] : [w / 2 + (x - w / 2) * zoom + dx, h / 2 + (y - h / 2) * zoom + dy]
    })
    const labelClearance = layers()?.visible.settings ? 43 : 28
    positions.forEach(([x, y], index) => {
      const pin = pins.children[index]
      pin.hidden = x < 0 || x > w || y < 0 || y > h
      const left = x > w / 2,
        center = x + (left ? -1 : 1) * 92
      pin.classList.toggle('left', left)
      pin.firstElementChild.hidden = center < 78 || center > w - 78 ||
        positions.some(([px, py], i) => i !== index && Math.abs(px - center) < 90 && Math.abs(py - y) < 28) ||
        shown.some(([px, py]) => Math.abs(px - center) < 156 && Math.abs(py - y) < labelClearance)
      if (pin.hidden === false && pin.firstElementChild.hidden === false) shown.push([center, y])
    })
  }
  obstacleList.onclick = () => obstacleDialog.showModal()
  new ResizeObserver(() => {
    const shown = positionFlatRooms()
    if (pins.parentElement === el('plane')) positionObstacles(false, shown)
  }).observe(el('viewport'))
  function draw() {
    paintId = 0
    if (!scene || stageEl.hidden || (current !== 'map' && !remoteView)) return
    const w = stageEl.clientWidth,
      h = stageEl.clientHeight
    if (!w || !h) return
    if (
      renderer.domElement.clientWidth !== w ||
      renderer.domElement.clientHeight !== h ||
      renderer.domElement.width !== Math.floor(w * renderer.getPixelRatio())
    )
      renderer.setSize(w, h)
    const fw = frame.width,
      fh = frame.height,
      s = Math.abs(Math.sin(az)),
      c = Math.abs(Math.cos(az))
    const ratio =
      (Math.max((fw * c + fh * s) / w, ((fh * c + fw * s) * Math.sin(alt) + fw * 0.07) / h) *
        (frame.sample ? 0.95 : 1.04)) /
      zoom
    const cx = fw / 2 + pan[0],
      cz = fh / 2 + pan[1],
      r = Math.max(fw, fh) * 3
    Object.assign(cam, {
      left: (-w * ratio) / 2,
      right: (w * ratio) / 2,
      top: (h * ratio) / 2,
      bottom: (-h * ratio) / 2,
      near: 0.01,
      far: r * 4,
    })
    cam.position.set(
      cx + r * Math.sin(az) * Math.cos(alt),
      r * Math.sin(alt),
      cz + r * Math.cos(az) * Math.cos(alt),
    )
    cam.lookAt(cx, 0, cz)
    cam.updateProjectionMatrix()
    animate(performance.now())
    camera = cam
    if ((following() && bot.visible) || freeOrbit()) {
      if (!perspective) perspective = new T.PerspectiveCamera(54, 1, 0.1, r * 2)
      camera = perspective
      perspective.aspect = w / h
      perspective.far = r * 4
    }
    if (following() && bot.visible) {
      const u = bot.scale.x / Math.min(1.6, Math.max(0.65, zoom))
      perspective.near = Math.max(0.02, u * 0.45)
      perspective.position.set(
        bot.position.x + Math.sin(heading) * 105 * u,
        126 * u,
        bot.position.z + Math.cos(heading) * 105 * u,
      )
      perspective.lookAt(
        bot.position.x - Math.sin(heading) * 29 * u,
        3 * u,
        bot.position.z - Math.cos(heading) * 29 * u,
      )
    } else if (freeOrbit()) {
      // Match the apparent scale at the orbit centre when switching projections.
      const distance = (1.22 * h * ratio) / (2 * Math.tan((perspective.fov * Math.PI) / 360))
      perspective.near = Math.max(0.01, distance / 1000)
      perspective.position.set(
        cx + distance * Math.sin(az) * Math.cos(alt),
        distance * Math.sin(alt),
        cz + distance * Math.cos(az) * Math.cos(alt),
      )
      perspective.lookAt(cx, 0, cz)
    }
    if (camera === perspective) camera.updateProjectionMatrix()
    renderer.render(scene, camera)
    const shown = []
    const obstacles = roomObstacles((x, y) => {
      const point = new T.Vector3(x, 0, y).project(camera)
      return [w * (1 + point.x) / 2, h * (1 - point.y) / 2]
    })
    for (const tag of labels.children) {
      const v = tag.anchor.clone().project(camera),
        x = (w * (1 + v.x)) / 2,
        y = (h * (1 - v.y)) / 2
      tag.style.left = x + 'px'
      tag.style.top = y + 'px'
      tag.hidden =
        following() ||
        window.worldUI?.moving ||
        mode === 'zone' ||
        mode === 'replay' ||
        !tag.hasChildNodes() || placeTag(tag, x, y, shown, obstacles, w, h) === false
    }
    if (pins.isConnected) {
      pins.hidden = following() || window.worldUI?.moving === true
      if (pins.hidden === false) positionObstacles(true, shown)
    }
  }
  function paint() {
    if (!paintId) paintId = requestAnimationFrame(draw)
  }
  function build() {
    if (!renderer) {
      renderer = new T.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true })
      renderer.setPixelRatio(Math.min(2, window.devicePixelRatio || 1))
      renderer.shadowMap.enabled = true
      renderer.shadowMap.type = T.PCFSoftShadowMap
      stageEl.prepend(renderer.domElement)
      new ResizeObserver(paint).observe(stageEl)
    }
    dispose(scene)
    layer = zoneMesh = null
    camera = null // Wait for draw() to project the new frame before accepting a point.
    frame = archive || (demo ? sample() : real)
    window.worldUI?.setup(frame, !!archive)
    const r = Math.max(frame.width, frame.height)
    scene = new T.Scene()
    cam = new T.OrthographicCamera()
    const key = new T.DirectionalLight(night() ? '#d3e4ff' : '#fff8ef', night() ? 1.57 : 2)
    key.position.set(-r * 0.15, r, r * 0.18)
    key.target.position.set(frame.width / 2, 0, frame.height / 2)
    key.castShadow = true
    key.shadow.mapSize.set(1536, 1536)
    Object.assign(key.shadow.camera, {
      left: -r * 0.83,
      right: r * 0.83,
      bottom: -r * 0.8,
      top: r * 0.8,
      near: 0.1,
      far: r * 4,
    })
    key.shadow.camera.updateProjectionMatrix()
    key.shadow.bias = -0.0003
    key.shadow.normalBias = r * 0.0006
    scene.add(key, key.target, new T.HemisphereLight('#f0f7ff', '#b6c8e5', 1.72))
    floor()
    plot()
    if (mode === 'zone' && box && stamp === frame.stamp) drawBox(...box)
    dirty = false
    paint()
  }
  let last = ''
  function sync() {
    const has = Boolean(archive || demo || real)
    az = (flatAngle * Math.PI) / 180
    el('angleButton').textContent = Math.round(flatAngle) + '°'
    remoteView =
      current === 'remote' &&
      !broken &&
      !archive &&
      !!(demo || (isHomeCloud(data.provider) && data.cloud && real?.bot && !real.offline))
    const preview = el('pilotView')
    if (remoteView && stageEl.parentNode !== preview) preview.prepend(stageEl)
    else if (!remoteView && stageEl.parentNode === preview) el('viewport').before(stageEl)
    preview.hidden = !remoteView
    el('remote').classList.toggle('hasView', remoteView)
    const show = has && (tilted || remoteView) && !broken && markings.active === false
    el('freeCamera').hidden = !show || mode === 'zone'
    for (const [id, active] of [
      ['pilotTrack', remoteTrack],
      ['pilotFree', !remoteTrack],
      ['freeCamera', free && !following()],
    ]) {
      el(id).classList.toggle('selected', active)
      el(id).setAttribute('aria-pressed', String(active))
    }
    if (broken) tilted = false
    el('atlasTools').hidden = !has
    el('labButton').hidden = !!archive || mode === 'zone' || mode === 'replay' || (!has && !offline.active)
    const zoneBlocked = broken || !has || !!archive || !!real?.offline || !supports('zone') ||
      (data.provider === 'roborock' && !real?.stamp)
    // Exiting a map tool can restore 2D and skip the 3D rendering pass.
    const path = archive ? archive.path?.length : demo || real?.path?.length
    for (const k of ['heat', 'zone', 'replay']) {
      const active = k === mode
      el(k).disabled = k === 'zone' ? zoneBlocked : broken || !path || (!!archive && k !== 'replay')
      el(k).classList.toggle('selected', active)
      el(k).setAttribute('aria-pressed', String(active))
    }
    window.pointUI?.sync()
    el('viewport').hidden = show
    stageEl.hidden = !show
    el('tilt').classList.toggle('selected', show)
    el('tilt').disabled = broken || mode === 'replay' || mode === 'zone'
    el('angleButton').disabled = el('rotate').disabled = !has || following()
    el('rotate').title = show
      ? tr('Поворот на 30°. Тяните для вращения, Shift + перетаскивание для сдвига')
      : phrase('Повернуть 2D-карту на 30°', 'Rotate the 2D map by 30°')
    el('map').classList.toggle('historyView', !!archive)
    if (current !== 'map' || (!show && !layers())) window.worldUI?.close()
    if (current !== 'map' && !remoteView) {
      pause()
      return
    }
    window.worldUI?.sync(show, mode, !!archive)
    const options = layers()
    markings.sync(real, show, mode === 'live' && !archive && !demo, options?.visible.ground)
    const shown = syncFlatRooms(show, options)
    syncObstacles(show, shown)
    if (!show) return
    const targets = running() && data.cleanTargets ? [data.job, ...data.cleanTargets].join(',') : ''
    const key = [night(), some, selected.join(','), JSON.stringify(data.rooms), targets].join('/')
    if (last !== key) {
      dirty = true
      last = key
    }
    try {
      if (dirty) build()
      window.worldUI?.sync(show, mode, !!archive, frame)
      paint()
    } catch (e) {
      console.error(e)
      broken = true
      setMode('live')
      sync()
      toast(tr('3D недоступно. Включён вид сверху.'))
      return
    }
  }
  function pause() {
    playing = false
    cancelAnimationFrame(tick)
    el('playback').innerHTML = icon('play')
  }
  function hint(text) {
    el('mapHint').textContent = text
    el('mapHint').hidden = !text
  }
  function setMode(next) {
    window.worldUI?.close()
    followReset()
    pause()
    dispose(zoneMesh)
    zoneMesh = null
    previousZones = []
    box = null
    start = null
    dragState = null
    if (mode === 'zone' && beforeZone) {
      ;({ tilted, alt, pan, zoom } = beforeZone)
      beforeZone = null
    }
    if (next === 'zone') beforeZone = { tilted, alt, pan, zoom }
    if (archive && next !== 'replay') {
      archive = null
      dirty = true
      mapView()
    }
    mode = next
    pos = mode === 'replay' ? 0 : 1
    el('map').classList.toggle('drawing', mode === 'zone')
    document.querySelector('aside').inert = !!archive
    el('zoneConfirm').hidden = true
    el('scrub').hidden = mode !== 'replay'
    if (mode !== 'live') tilted = true
    if (mode === 'zone') {
      alt = 1.569
      pan = [0, 0]
      zoom = 1
    }
    hint(
      mode === 'zone'
        ? zoneHint()
        : mode === 'heat'
          ? tr('Плотность проходов  ·  голубой → жёлтый → красный')
          : mode === 'replay'
            ? archive
              ? tr('Архив  ·  только просмотр')
              : tr('Повтор  ·  только просмотр')
            : '',
    )
    update()
    if (!broken) {
      transform()
      plot()
      paint()
    }
  }
  el('rate').onclick = () => {
    speed = speed === 1 ? 2 : speed === 2 ? 4 : 1
    el('rate').textContent = speed + '×'
  }
  function playback() {
    if (playing) return pause()
    if (pos >= 1) pos = 0
    playing = true
    el('playback').innerHTML = icon('pause')
    let prev = performance.now()
    function go(now) {
      if (!playing) return
      pos = Math.min(1, pos + ((now - prev) * speed) / 14500)
      prev = now
      plot()
      paint()
      if (pos >= 1) pause()
      else tick = requestAnimationFrame(go)
    }
    tick = requestAnimationFrame(go)
  }
  function floorPoint(e, strict = false) {
    const r = stageEl.getBoundingClientRect(),
      ray = new T.Raycaster()
    ray.setFromCamera(
      { x: (2 * (e.clientX - r.left)) / r.width - 1, y: 1 - (2 * (e.clientY - r.top)) / r.height },
      camera || cam,
    )
    const p = ray.ray.intersectPlane(new T.Plane(new T.Vector3(0, 1, 0), 0), new T.Vector3())
    if (!p) return [-1, -1]
    if (strict) return [p.x,p.z]
    return [Math.max(0, Math.min(frame.width - 1, p.x)), Math.max(0, Math.min(frame.height - 1, p.z))]
  }
  function drawBox(...active) {
    dispose(zoneMesh)
    zoneMesh = new T.Group()
    scene.add(zoneMesh)
    for (const [x, y, w, h] of [...previousZones, active]) {
      const corners = [[x, y], [x, y + h], [x + w, y + h], [x + w, y]]
      zoneMesh.add(polygon(corners, '#067afa'))
    }
    paint()
  }
  function zoneHint() {
    return profile()?.controls?.zoneLimit > 1
      ? phrase('Нарисуйте до пяти зон по очереди', 'Draw up to five zones one at a time')
      : tr('Потяните мышью по полу, чтобы выделить зону')
  }
  function zoneSummary() {
    const count = previousZones.length + 1
    const multiple = profile()?.controls?.zoneLimit > 1
    el('undoZone').hidden = multiple === false
    el('undoZone').title = phrase('Убрать последнюю зону', 'Remove last zone')
    el('sendZone').textContent = count > 1 ? phrase('Убрать зоны', 'Clean zones') : tr('Убрать зону')
    el('zoneConfirm').hidden = false
    el('zoneConfirm').querySelector('span').textContent = box
      ? (multiple ? count + '/' + profile().controls.zoneLimit + ' · ' : '') +
        areaText(box[2] * box[3] * frame.mm ** 2 / 1e6)
      : tr('Выберите пол от 50 × 50 см')
    zoneState()
  }
  function undoZone() {
    box = previousZones.pop() || null
    if (box) {
      drawBox(...box)
      zoneSummary()
    } else {
      dispose(zoneMesh)
      zoneMesh = null
      el('zoneConfirm').hidden = true
      hint(zoneHint())
      paint()
    }
  }
  el('undoZone').onclick = undoZone
  function highlight(e) {
    const [x, y] = start,
      [a, b] = floorPoint(e)
    drawBox(x, y, a - x, b - y)
    const w = Math.abs(x - a),
      h = Math.abs(y - b)
    const left = Math.min(x, a),
      top = Math.min(y, b)
    const valid =
      w * frame.mm >= 500 &&
      h * frame.mm >= 500 &&
      frame.blocks.some(
        ([i, j, k, l, v]) => v >= 0 && i < left + w && i + k > left && j < top + h && j + l > top,
      )
    box = valid ? [left, top, w, h] : null
    zoneSummary()
  }
  function zoneReady() {
    return (
      demo ||
      ([1, 2, 9].includes(data.status) && !data.faults?.length &&
        !data.dockTask && !data.pausedJob && !(isHomeCloud(data.provider) && data.dock))
    )
  }
  function canSendZone() {
    return (
      current === 'map' &&
      mode === 'zone' &&
      !!box &&
      !frame?.offline &&
      stamp === frame?.stamp && supports('zone') &&
      (data.provider !== 'roborock' || (frame === real && !!stamp && data.floor === frame.floor && data.cloud)) &&
      online &&
      !busy &&
      !awaiting &&
      !authBusy &&
      !armed &&
      !mapBusy &&
      zoneReady()
    )
  }
  function zoneState() {
    if (mode !== 'zone') return
    for (const id of ['go', 'home', 'locate', 'station', 'advanced']) el(id).disabled = true
    el('sendZone').disabled = !canSendZone()
    if (!el('zoneConfirm').hidden) hint(!zoneReady() ? tr('Нужен режим ожидания или зарядки') : '')
  }
  stageEl.onpointerdown = (e) => {
    if (![0, 1].includes(e.button) || following() || (mode === 'zone' && e.isPrimary === false)) return
    const sliding = e.button === 1 || e.shiftKey
    if (!sliding && e.target.closest('button')) return
    if (sliding) e.preventDefault()
    window.worldUI?.closeCard()
    if (window.worldUI?.moving && !sliding) {
      wallDrag = window.worldUI.startWall(floorPoint(e))
      if (wallDrag) stageEl.setPointerCapture(e.pointerId)
      return
    }
    stageEl.setPointerCapture(e.pointerId)
    if (mode === 'zone' && !sliding) {
      if (!camera) return
      if (start) return
      const limit = profile()?.controls?.zoneLimit || 1
      if (limit > 1 && box) {
        if (previousZones.length + 1 >= limit) {
          stageEl.releasePointerCapture(e.pointerId)
          return toast(phrase('До пяти зон. Уберите последнюю, чтобы изменить выбор.', 'Up to five zones. Undo the last zone to change the selection.'))
        }
        previousZones.push(box)
      }
      start = floorPoint(e)
      stamp = frame.stamp
    } else dragState = [e.clientX, e.clientY, az, alt, ...pan, sliding]
  }
  stageEl.onpointermove = (e) => {
    if (mode === 'zone' && e.isPrimary === false) return
    if (wallDrag) return window.worldUI.dragWall(wallDrag, floorPoint(e))
    if (start) return highlight(e)
    if (!dragState) return
    const [x, y, a, b, px, py, shift] = dragState
    if (shift) {
      let u = (cam.right - cam.left) / stageEl.clientWidth,
        v = (x - e.clientX) * u,
        w = ((y - e.clientY) * u) / Math.sin(alt)
      pan = [px + v * Math.cos(az) + w * Math.sin(az), py - v * Math.sin(az) + w * Math.cos(az)]
    } else {
      az = (a - (e.clientX - x) * 0.008) % (2 * Math.PI)
      flatAngle = (az * 180) / Math.PI
      el('angleButton').textContent = Math.round(flatAngle) + '°'
      alt = Math.max(0.31, Math.min(1.565, b + (e.clientY - y) * 0.007))
    }
    paint()
  }
  stageEl.onpointerup = (e) => {
    if (mode === 'zone' && e.isPrimary === false) return
    if (wallDrag) {
      window.worldUI.endWall()
      wallDrag = null
      return
    }
    if (start) {
      highlight(e)
      if (box == null && previousZones.length) undoZone()
    } else if (
      dragState &&
      !dragState[6] &&
      !remoteView &&
      mode === 'live' &&
      !archive &&
      !frame.offline &&
      Math.hypot(e.clientX - dragState[0], e.clientY - dragState[1]) < 4
    ) {
      const [x, y] = floorPoint(e)
      const room = frame.blocks.find(
        ([a, b, w, d, id]) => id > 0 && x >= a && x < a + w && y >= b && y < b + d,
      )?.[4]
      if (room)
        el('sceneLabels')
          .querySelector('[data-room="' + room + '"]')
          ?.click()
    }
    dragState = start = null
  }
  stageEl.onpointercancel = (e) => {
    if (mode === 'zone' && e?.isPrimary === false) return
    if (mode === 'zone' && start) undoZone()
    if (wallDrag) window.worldUI.dragWall(wallDrag, wallDrag.start)
    wallDrag = null
    dragState = start = null
  }
  stageEl.onwheel = (e) => {
    e.preventDefault()
    if (mode !== 'zone') setZoom(zoom * Math.exp(-e.deltaY * 0.003))
  }
  el('sendZone').onclick = async () => {
    if (!canSendZone()) return
    const chosen = box,
      robot = data.unit,
      epoch = version,
      ticket = stamp
    const boxes = [...previousZones, box]
    const [l, , , u] = frame.bounds, unit = frame.mm
    const [area, ...additional] = boxes.map(([x, y, w, h]) =>
      [l + x * unit, u - (y + h) * unit, l + (x + w) * unit, u - y * unit].map(Math.round),
    )
    if (
      !demo &&
      !(await window.confirmAction(
        additional.length
          ? phrase('Запустить уборку всех зон?', 'Clean all selected zones?') + ' · ' + boxes.length
          : tr('Запустить уборку зоны?'),
        tr('Робот начнёт движение в выделенной области. Проверьте карту и освободите пол.'),
      ))
    )
      return
    if (epoch !== version || robot !== data.unit || ticket !== stamp || chosen !== box || !canSendZone())
      return
    commandCycle++
    busy = true
    update()
    let accepted = false
    try {
      if (demo) {
        simulate('start', 0, boxes)
        demoBox = boxes[0]
      } else if (data.provider === 'roborock') {
        const [x,y,w,h]=chosen
        await invoke('roborock_tool', { op:'rrTarget', unit:robot, args:{
          revision:ticket, floor:frame.floor, kind:'clean', coords:[x,y,x+w,y+h].map(Math.round)
        }})
        accepted = true
      } else {
        await engineering.request('zone', 'clean_zone', { stamp, area, unit: data.unit, ...(additional.length ? { additional } : {}) })
        accepted = true
      }
      setMode('live')
      some = false
      selected = []
      mapView()
      toast(demo ? tr('Демо · Уборка зоны') : tr('Команда принята. Проверьте движение робота.'))
    } catch (err) {
      toast(err)
    } finally {
      busy = false
      if (accepted && isHomeCloud(data.provider)) {
        awaiting = true
        update()
        await settleAction('start')
        awaiting = false
      } else if (!demo) poll()
      update()
    }
  }
  for (const id of ['replay', 'heat', 'zone'])
    el(id).onclick = () => {
      if (id === 'zone' && real?.offline) return
      if (id === 'zone' && profile()?.mapIntervalMs && mapBusy) return toast(tr('Карта обновляется.'))
      setMode(mode === id ? 'live' : id)
      if (mode === 'replay') playback()
    }
  el('playback').onclick = playback
  el('seek').oninput = (e) => {
    pause()
    pos = +e.target.value / 1000
    plot()
    paint()
  }
  el('quitZone').onclick = el('doneReplay').onclick = () => setMode('live')
  el('rotate').onclick = () => rotateFlat()
  el('freeCamera').onclick = () => {
    window.worldUI?.close()
    window.worldUI?.stopFollow()
    free = !free
    sync()
  }
  el('follow').addEventListener('click', () => {
    free = false
  })
  el('pilotTrack').onclick = el('pilotFree').onclick = (e) => {
    remoteTrack = e.currentTarget.id === 'pilotTrack'
    sync()
  }
  new MutationObserver(() => {
    dirty = true
    sync()
  }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-scheme'] })
  return {
    sync,
    zoneState,
    invalidate() {
      dirty = true
      sync()
    },
    paint,
    shiftWall(x, z) {
      if (sampleWall) {
        sampleWall.position.x = x
        sampleWall.position.z = z
        paint()
      }
    },
    leave() {
      followReset()
      window.worldUI?.close()
      if (mode !== 'live' || archive) setMode('live')
    },
    resetPan() {
      pan = [0, 0]
    },
    center() {
      followReset()
      if (mode === 'zone') setMode('live')
      home()
      paint()
    },
    toggle() {
      tilted = !tilted
      if (!tilted) setMode('live')
      transform()
    },
    get deferZoneRefresh() {
      // Zone commands require a map no older than 150 s. Renew while
      // waiting for station service, never in the middle of a drag or confirmation.
      return (
        mode === 'zone' &&
        (performance.now() - loadedAt < 105000 || !!start || !!document.querySelector('dialog[open]'))
      )
    },
    load(g) {
      if (real && (real.stamp !== g?.stamp || real.floor !== g?.floor)) window.worldUI?.closeCard()
      const samePlan =
        mode === 'zone' &&
        real &&
        g &&
        !g.offline &&
        (isHomeCloud(data.provider) || roomsFromMap(profile())) &&
        Number.isInteger(g.stamp) &&
        Number.isInteger(g.floor) &&
        g.floor === data.floor &&
        ['floor', 'mm', 'width', 'height', 'bounds', 'blocks', 'walls', 'restricted', 'dry', 'carpets', 'thresholds'].every(
          (key) => JSON.stringify(g[key]) === JSON.stringify(real[key]),
        )
      loadedAt = performance.now()
      real = g
      window.pilot?.received()
      if (!archive) {
        dirty = true
        if (mode === 'zone') {
          if (samePlan && !start) stamp = g.stamp
          else {
            setMode('live')
            toast(tr('Карта обновлена. Выделите зону снова.'))
          }
        }
      }
    },
    get acceptsPose() {
      return !!(
        real &&
        !real.offline &&
        !archive &&
        frame === real &&
        bot &&
        mode === 'live' &&
        Number.isInteger(real.stamp)
      )
    },
    moveLive(point) {
      if (
        !this.acceptsPose ||
        point?.stamp !== frame.stamp ||
        !Array.isArray(point.bot) ||
        point.bot.length !== 3 ||
        !point.bot.every(Number.isFinite)
      )
        return
      const [x, y] = point.bot
      if (x < 0 || y < 0 || x >= frame.width || y >= frame.height) return
      frame.bot = point.bot
      window.pilot?.received()
      bot.visible = true
      locate(point.bot)
      paint()
    },
    moved() {
      if (!frame || !demo || archive || mode === 'replay' || !scene) return
      if (!frame.sample) return
      const sampleData = sample()
      frame.path = sampleData.path
      frame.bot = sampleData.bot
      plot()
      paint()
    },
    reset() {
      window.pointUI?.close()
      window.worldUI?.reset()
      followReset()
      flatAngle = 0
      remoteTrack = true
      beforeZone = null
      motion = lastPose = null
      pause()
      markings.reset()
      archive = real = frame = null
      syncFlatRooms(false, null)
      syncObstacles(false)
      dispose(scene)
      scene = layer = zoneMesh = null
      previousZones = []
      start = box = null
      mode = 'live'
      dirty = true
      labels.replaceChildren()
      el('scrub').hidden = el('zoneConfirm').hidden = true
      el('map').classList.remove('drawing')
      document.querySelector('aside').inert = false
      hint('')
      home()
    },
    history(g) {
      if (broken) return toast(tr('Для повтора требуется поддержка 3D.'))
      archive = g
      dirty = true
      tilted = true
      home()
      zoom = 1
      tabTo('map')
      setMode('replay')
      playback()
    },
    get pointReady() {
      return current==='map' && mode==='live' && !broken && !archive && !markings.active &&
        !remoteView && !following() && !window.worldUI?.moving && (demo || (!!real && !real.offline && !!mapSrc &&
          (data.provider !== 'roborock' || (!!real.stamp && data.floor===real.floor))))
    },
    pointAt(e) {
      if(!this.pointReady) return
      if(tilted) return camera && (demo || real===frame) ? floorPoint(e,true) : null
      const g = this.floorPlan, plane=el('plane'), r=plane.getBoundingClientRect()
      const w=plane.clientWidth,h=plane.clientHeight
      // Invert the actual CSS matrix (also works during a rotation transition).
      const local = new DOMPoint(e.clientX-r.left-r.width/2,e.clientY-r.top-r.height/2,0,0)
        .matrixTransform(new DOMMatrix(getComputedStyle(plane).transform).inverse())
      const scale=demo?Math.min(w/g.width,h/g.height):flatScale(w,h)
      return [g.width/2+local.x/scale,g.height/2+local.y/scale]
    },
    projectPoint([x,y]) {
      if(!this.pointReady) return null
      const g=this.floorPlan
      const r=el(tilted?'arena':'plane').getBoundingClientRect()
      if(tilted){
        if(!camera || (!demo && frame!==g)) return null
        const p = new T.Vector3(x,0,y).project(camera)
        if(Math.max(Math.abs(p.x),Math.abs(p.y),Math.abs(p.z))>1) return null
        return {clientX:r.left+(p.x+1)*r.width/2,clientY:r.top+(1-p.y)*r.height/2}
      }
      const plane=el('plane'),w=plane.clientWidth,h=plane.clientHeight
      const scale=demo?Math.min(w/g.width,h/g.height):flatScale(w,h)
      const delta=new DOMPoint((x-g.width/2)*scale,(y-g.height/2)*scale,0,0)
        .matrixTransform(new DOMMatrix(getComputedStyle(plane).transform))
      return {clientX:r.left+r.width/2+delta.x,clientY:r.top+r.height/2+delta.y}
    },
    previewPointZone([x,y]) {
      if(!this.pointReady || !supports('zone') || el('zone').disabled) return
      const g=this.floorPlan
      const size=Math.min(Math.round(1500/g.mm),g.width-1,g.height-1)
      if(size*g.mm<500) return toast(tr('Выберите пол от 50 × 50 см'))
      const left = Math.max(0,Math.min(g.width-1-size,Math.round(x-size/2)))
      const top = Math.max(0,Math.min(g.height-1-size,Math.round(y-size/2)))
      setMode('zone')
      if (!scene || !frame || mode!=='zone' || (!demo && frame!==g)) return
      stamp=frame.stamp
      box=[left,top,size,size]
      drawBox(...box)
      zoneSummary()
    },
    get floorPlan() {
      return demo ? sample() : real
    },
    get sample() {
      return sample()
    },
    get showingHistory() {
      return !!archive
    },
    get editing() {
      return mode === 'zone'
    },
  }
})()
