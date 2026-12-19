import * as THREE from 'three'

/**
 * "Volt", the Ask Illumine mascot, built from primitives so it renders
 * crisply on the dark site at any size and needs no model files.
 *
 * Loaded on demand (see Mascot.tsx), so three.js stays out of the main bundle.
 */

export type Mood = 'idle' | 'wink' | 'star' | 'thinking' | 'happy' | 'sad'

type Eyes = 'round' | 'happy' | 'star' | 'wink' | 'closed' | 'sad'

const ORANGE = 0xe8731a
const BLACK = 0x15161a
const GLOW = '#ffb23f'
const GLOW_SHADOW = '#ff7a00'

export type MascotScene = {
  setMood: (mood: Mood) => void
  /** Advances the animation; `dt` in seconds. */
  render: (dt: number) => void
  resize: (width: number, height: number) => void
  dispose: () => void
}

export function createMascot(canvas: HTMLCanvasElement): MascotScene {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.outputColorSpace = THREE.SRGBColorSpace
  renderer.toneMapping = THREE.ACESFilmicToneMapping

  const scene = new THREE.Scene()
  const camera = new THREE.PerspectiveCamera(28, 1, 0.1, 50)
  camera.position.set(0, 1.35, 6.1)
  camera.lookAt(0, 1.3, 0)

  scene.add(new THREE.HemisphereLight(0xfff1e0, 0x1a1030, 1.6))
  const key = new THREE.DirectionalLight(0xffffff, 2.2)
  key.position.set(2.5, 4, 5)
  scene.add(key)
  const rim = new THREE.DirectionalLight(0x7b61ff, 1.4) // site violet, for the rim
  rim.position.set(-3, 2, -3)
  scene.add(rim)

  const disposables: Array<{ dispose: () => void }> = []
  const track = <T extends { dispose: () => void }>(x: T) => (disposables.push(x), x)

  const orange = track(new THREE.MeshStandardMaterial({ color: ORANGE, roughness: 0.55 }))
  const black = track(new THREE.MeshStandardMaterial({ color: BLACK, roughness: 0.45 }))
  const glossy = track(
    new THREE.MeshStandardMaterial({ color: 0x050507, roughness: 0.18, metalness: 0.2 }),
  )

  const mesh = (geometry: THREE.BufferGeometry, material: THREE.Material) =>
    new THREE.Mesh(track(geometry), material)

  const robot = new THREE.Group()
  scene.add(robot)

  // --- Body: black base, orange torso, lightning bolt ---------------------
  const base = mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0, 0),
        new THREE.Vector2(0.5, 0),
        new THREE.Vector2(0.52, 0.08),
        new THREE.Vector2(0.47, 0.38),
        new THREE.Vector2(0, 0.38),
      ],
      32,
    ),
    black,
  )
  robot.add(base)

  const torso = mesh(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0, 0.36),
        new THREE.Vector2(0.48, 0.36),
        new THREE.Vector2(0.45, 0.6),
        new THREE.Vector2(0.38, 0.88),
        new THREE.Vector2(0.2, 0.98),
        new THREE.Vector2(0, 1.0),
      ],
      32,
    ),
    orange,
  )
  robot.add(torso)

  const boltShape = new THREE.Shape()
  boltShape.moveTo(0.05, 0.5)
  boltShape.lineTo(-0.2, 0.02)
  boltShape.lineTo(-0.02, 0.02)
  boltShape.lineTo(-0.1, -0.5)
  boltShape.lineTo(0.2, 0.06)
  boltShape.lineTo(0.02, 0.06)
  boltShape.lineTo(0.12, 0.5)
  boltShape.closePath()
  const bolt = mesh(
    new THREE.ExtrudeGeometry(boltShape, { depth: 0.04, bevelEnabled: false }),
    black,
  )
  bolt.scale.setScalar(0.6)
  bolt.position.set(0, 0.64, 0.43)
  bolt.rotation.x = -0.18
  robot.add(bolt)

  // --- Arms: orange upper arm, black mitten; pivot at the shoulder -------
  const makeArm = (side: 1 | -1) => {
    const pivot = new THREE.Group()
    pivot.position.set(0.4 * side, 0.82, 0)
    const upper = mesh(new THREE.CapsuleGeometry(0.1, 0.28, 6, 12), orange)
    upper.position.y = -0.2
    const hand = mesh(new THREE.SphereGeometry(0.15, 20, 16), black)
    hand.scale.set(1, 1.1, 0.85)
    hand.position.y = -0.46
    pivot.add(upper, hand)
    robot.add(pivot)
    return pivot
  }
  const leftArm = makeArm(-1)
  const rightArm = makeArm(1)

  // --- Head: orange shell, glossy visor, glowing eyes, headphones --------
  const head = new THREE.Group()
  head.position.y = 1.62
  robot.add(head)

  const shell = mesh(new THREE.SphereGeometry(0.72, 40, 32), orange)
  shell.scale.set(1.1, 0.97, 1)
  head.add(shell)

  const visor = mesh(new THREE.SphereGeometry(1, 40, 32), glossy)
  visor.scale.set(0.64, 0.44, 0.34)
  visor.position.set(0, -0.04, 0.5)
  head.add(visor)

  for (const side of [-1, 1]) {
    const cup = mesh(new THREE.CylinderGeometry(0.24, 0.24, 0.18, 28), black)
    cup.rotation.z = Math.PI / 2
    cup.position.set(0.8 * side, -0.02, 0)
    head.add(cup)
  }

  // Eyes are drawn on a canvas so expressions are cheap to switch.
  const eyeCanvas = document.createElement('canvas')
  eyeCanvas.width = 256
  eyeCanvas.height = 160
  const eyeTexture = track(new THREE.CanvasTexture(eyeCanvas))
  eyeTexture.colorSpace = THREE.SRGBColorSpace
  const eyes = mesh(
    new THREE.PlaneGeometry(0.98, 0.61),
    track(new THREE.MeshBasicMaterial({ map: eyeTexture, transparent: true, toneMapped: false })),
  )
  eyes.position.set(0, -0.04, 0.845)
  head.add(eyes)

  // Antenna: stalk, glowing ball, and the little "idea" rays from the art.
  const stalk = mesh(new THREE.CylinderGeometry(0.035, 0.035, 0.24, 12), orange)
  stalk.position.y = 0.78
  head.add(stalk)
  const ballMaterial = track(
    new THREE.MeshStandardMaterial({
      color: ORANGE,
      roughness: 0.4,
      emissive: 0xff8a00,
      emissiveIntensity: 0.2,
    }),
  )
  const ball = mesh(new THREE.SphereGeometry(0.1, 20, 16), ballMaterial)
  ball.position.y = 0.94
  head.add(ball)

  const rayCanvas = document.createElement('canvas')
  rayCanvas.width = rayCanvas.height = 128
  drawRays(rayCanvas)
  const rayTexture = track(new THREE.CanvasTexture(rayCanvas))
  const rayMaterial = track(
    new THREE.SpriteMaterial({ map: rayTexture, transparent: true, depthWrite: false }),
  )
  const rays = new THREE.Sprite(rayMaterial)
  rays.scale.setScalar(0.62)
  rays.position.y = 1.0
  head.add(rays)

  // --- Animation state ---------------------------------------------------
  let mood: Mood = 'idle'
  let moodTime = 0
  let time = 0
  let currentEyes: Eyes | null = null
  const arm = { left: -0.35, right: 0.35 } // current shoulder angles (z)

  const setEyes = (next: Eyes) => {
    if (next === currentEyes) return
    currentEyes = next
    drawEyes(eyeCanvas, next)
    eyeTexture.needsUpdate = true
  }
  setEyes('round')

  const approach = (from: number, to: number, dt: number, speed = 8) =>
    from + (to - from) * Math.min(1, dt * speed)

  const render = (dt: number) => {
    time += dt
    moodTime += dt

    let bob = Math.sin(time * 2) * 0.035
    let headTilt = 0
    let headNod = 0
    let leftTarget = -0.35 // arms relaxed out at the sides
    let rightTarget = 0.35
    let glow = 0.25
    let rayOpacity = 0.55
    let eyesNow: Eyes = 'round'

    switch (mood) {
      case 'idle': {
        // Blink for ~0.12s every 4s.
        if (time % 4 < 0.12) eyesNow = 'closed'
        break
      }
      case 'wink': {
        eyesNow = 'wink'
        rightTarget = 2.5 + Math.sin(moodTime * 9) * 0.35 // waving
        headTilt = -0.12
        break
      }
      case 'star': {
        eyesNow = 'star'
        leftTarget = -0.9 // hands on hips, like the art
        rightTarget = 0.9
        rayOpacity = 1
        glow = 0.8
        break
      }
      case 'thinking': {
        headTilt = Math.sin(time * 1.6) * 0.14
        headNod = 0.06
        glow = 0.4 + (Math.sin(time * 8) + 1) * 0.6
        rayOpacity = 0.4 + (Math.sin(time * 8) + 1) * 0.3
        rightTarget = 2.2 // hand to chin-ish
        if (time % 3.2 < 0.1) eyesNow = 'closed'
        break
      }
      case 'happy': {
        eyesNow = 'happy'
        leftTarget = -2.5 // both arms up
        rightTarget = 2.5
        if (moodTime < 1.2) bob += Math.abs(Math.sin(moodTime * 7)) * 0.22 // little hops
        rayOpacity = 1
        glow = 0.9
        break
      }
      case 'sad': {
        eyesNow = 'sad'
        headNod = 0.16
        leftTarget = -0.15
        rightTarget = 0.15
        rayOpacity = 0.15
        glow = 0.05
        break
      }
    }

    setEyes(eyesNow)
    arm.left = approach(arm.left, leftTarget, dt)
    arm.right = approach(arm.right, rightTarget, dt)
    leftArm.rotation.z = arm.left
    rightArm.rotation.z = arm.right
    head.rotation.z = approach(head.rotation.z, headTilt, dt, 5)
    head.rotation.x = approach(head.rotation.x, headNod, dt, 5)
    robot.position.y = bob
    robot.rotation.y = Math.sin(time * 0.7) * 0.18 // slow look-around
    ballMaterial.emissiveIntensity = approach(ballMaterial.emissiveIntensity, glow, dt, 6)
    rayMaterial.opacity = approach(rayMaterial.opacity, rayOpacity, dt, 6)

    renderer.render(scene, camera)
  }

  return {
    setMood(next) {
      if (next === mood) return
      mood = next
      moodTime = 0
    },
    render,
    resize(width, height) {
      renderer.setSize(width, height, false)
      camera.aspect = width / height
      camera.updateProjectionMatrix()
    },
    dispose() {
      for (const d of disposables) d.dispose()
      renderer.dispose()
      renderer.forceContextLoss()
    },
  }
}

// --- 2D drawing for the textures ------------------------------------------

function drawEyes(canvas: HTMLCanvasElement, eyes: Eyes) {
  const ctx = canvas.getContext('2d')!
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = ctx.strokeStyle = GLOW
  ctx.shadowColor = GLOW_SHADOW
  ctx.shadowBlur = 18
  ctx.lineWidth = 13
  ctx.lineCap = 'round'

  const left = 84
  const right = 172
  const y = 80

  const oval = (x: number) => {
    ctx.beginPath()
    ctx.ellipse(x, y, 19, 27, 0, 0, Math.PI * 2)
    ctx.fill()
  }
  const arc = (x: number, up: boolean) => {
    ctx.beginPath()
    if (up) ctx.arc(x, y + 14, 24, Math.PI + 0.35, Math.PI * 2 - 0.35)
    else ctx.arc(x, y - 18, 24, 0.45, Math.PI - 0.45)
    ctx.stroke()
  }
  const line = (x: number) => {
    ctx.beginPath()
    ctx.moveTo(x - 20, y)
    ctx.lineTo(x + 20, y)
    ctx.stroke()
  }
  const star = (x: number) => {
    ctx.beginPath()
    for (let i = 0; i < 10; i++) {
      const r = i % 2 === 0 ? 32 : 13
      const a = -Math.PI / 2 + (i * Math.PI) / 5
      ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r)
    }
    ctx.closePath()
    ctx.fill()
  }

  switch (eyes) {
    case 'round':
      oval(left)
      oval(right)
      break
    case 'happy':
      arc(left, true)
      arc(right, true)
      break
    case 'star':
      star(left)
      star(right)
      break
    case 'wink':
      oval(left)
      arc(right, true)
      break
    case 'closed':
      line(left)
      line(right)
      break
    case 'sad':
      arc(left, false)
      arc(right, false)
      break
  }
}

function drawRays(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d')!
  ctx.strokeStyle = '#ffc266'
  ctx.lineWidth = 6
  ctx.lineCap = 'round'
  const cx = 64
  const cy = 72
  for (const deg of [-150, -120, -90, -60, -30]) {
    const a = (deg * Math.PI) / 180
    ctx.beginPath()
    ctx.moveTo(cx + Math.cos(a) * 34, cy + Math.sin(a) * 34)
    ctx.lineTo(cx + Math.cos(a) * 54, cy + Math.sin(a) * 54)
    ctx.stroke()
  }
}
