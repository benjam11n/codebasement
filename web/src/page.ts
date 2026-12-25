// The browser side of the game; the game itself is in game/ (Blood). pack/ joins projects.ts, page.ts, input.ts,
// audio.ts, loading.ts and main.ts into one script in index.html, in that order. They share one scope: this file
// holds what the others use, the canvas and the game loop.
interface Project {
  name: string
  note?: string
  /** Gzip in base64 until boot() decompresses it. */
  data: string | Uint8Array<ArrayBuffer>
  /** Where the project came from, if the player opened it. */
  from?: string
  /** The GitHub repository it came from. */
  repo?: Repo
}

// index.html defines these, and pack/ fills them in.
declare const WASM: string
declare const PROJECTS: Project[]

// Bit flags shared with game/page/shared_values.blood and game/app.blood.
// web/test/border.test.ts checks that the values match.
// Input:
const LEFT = 1
const RIGHT = 2
const DASH = 4
const FIRE = 8
const UP = 32
const DOWN = 64
const USE = 128
const MAP = 256
const BACK = 512
const ENTER = 1024
const SHOOT_UP = 2048
const SHOOT_DOWN = 4096
const SHOOT_LEFT = 8192
const SHOOT_RIGHT = 16384
const STICK = 32768
// Sounds, as returned by app_frame:
const SHOOT = 1
const HIT = 2
const POP = 4
const HURT = 8
const COIN = 64
const PICK = 128
const HEAL = 256
const BREAK = 512
const TINK = 1024
const BLAST = 2048
const SLAM = 4096
const SPIT = 16384
const WARP = 32768
const LOST = 131072
const WON = 262144
const MOVE = 1048576
const PRESS = 2097152
const DENY = 8388608
const LASER = 33554432
const LAND = 67108864
const BATTLE = 134217728
const BOSSES = 268435456
const FAINT = 536870912
// Requests, as returned by app_ask:
const ASK_LOAD = 1
const ASK_FOLDER = 2
const ASK_GITHUB = 3
const ASK_SAVE = 4
const ASK_FULL = 5
// End of shared values.

// Scenes, as returned by app_scene. 0 is a menu.
const STORY = 1
const RUN = 2
const OVER = 3
const WAITING = 4

/** Size of the world, in the units app_frame uses for the mouse. */
const W = 1440
const H = 810
/** Size of the picture the game draws. */
const PW = 480
const PH = 270

/** Sounds are numbered 0 to SOUNDS - 1. The last three play on their own, not from app_frame. */
const SOUNDS = 30
const HEART = 27
const DRIP = 28
const AIR = 29
const SAMPLE_RATE = 32000

const KEYS: Record<string, number> = {
  KeyA: LEFT,
  KeyD: RIGHT,
  KeyW: UP,
  KeyS: DOWN,
  Space: DASH,
  ShiftLeft: DASH,
  ShiftRight: DASH,
  KeyE: USE,
  KeyQ: USE,
  Tab: MAP,
  Escape: BACK,
  KeyP: BACK,
  Enter: ENTER,
  ArrowUp: SHOOT_UP,
  ArrowDown: SHOOT_DOWN,
  ArrowLeft: SHOOT_LEFT,
  ArrowRight: SHOOT_RIGHT,
}

const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const view = el<HTMLCanvasElement>('view')
const dialog = el<HTMLDialogElement>('github')
const repoInput = el<HTMLInputElement>('repo')
const folderInput = el<HTMLInputElement>('folder')
const ctx = view.getContext('2d', { alpha: false })!
const frameCanvas = document.createElement('canvas')
frameCanvas.width = PW
frameCanvas.height = PH
const frameCtx = frameCanvas.getContext('2d', { alpha: false })!

const storage = {
  get(key: string) {
    try {
      return localStorage.getItem('codebasement.' + key)
    } catch {
      return null
    }
  },
  set(key: string, value: string) {
    try {
      localStorage.setItem('codebasement.' + key, value)
    } catch {}
  },
}

const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))

/** The current scene, or 0 while the game is starting. */
const scene = () => (game === null ? 0 : blood.app_scene(game))

// Canvas
// ------

/** Scales the picture by a whole number of pixels, then lets CSS scale it to the window, so it stays sharp. */
function fitCanvas() {
  const scale = Math.min(innerWidth / PW, innerHeight / PH)
  const whole = Math.min(Math.max(Math.ceil(scale * devicePixelRatio - 0.01), 1), 12)
  view.width = PW * whole
  view.height = PH * whole
  view.style.width = PW * scale + 'px'
  view.style.height = PH * scale + 'px'
  ctx.imageSmoothingEnabled = false
}
addEventListener('resize', fitCanvas)
fitCanvas()

let toastTimer: ReturnType<typeof setTimeout> | undefined
function toast(text: string, ms = 2600) {
  el('toast').textContent = text
  el('toast').classList.add('on')
  clearTimeout(toastTimer)
  toastTimer = setTimeout(() => el('toast').classList.remove('on'), ms)
}

/** An error whose message can be shown to the player. */
class Problem extends Error {}
function report(error: unknown, fallback: string) {
  console.error(error)
  toast(error instanceof Problem ? error.message : fallback, 6000)
}

// Game
// ----

let blood: Game
/** The handle app_open returned, or null while the game is starting. */
let game: bigint | null = null
/** Where in the game's memory the picture is. */
let pixels = 0

const utf8 = (s: string) => new TextEncoder().encode(s)
const alloc = (bytes: number) => Number(blood.blood_alloc(bytes || 1, 16)) >>> 0

/** Copies `parts` into the game's memory and calls `f` with the address and length of each. */
function withBytes<T>(parts: Uint8Array[], f: (...args: number[]) => T) {
  const addresses = parts.map(part => {
    const at = alloc(part.length)
    new Uint8Array(blood.memory.buffer, at, part.length).set(part)
    return at
  })
  const result = f(...parts.flatMap((part, i) => [addresses[i], part.length]))
  parts.forEach((part, i) => blood.blood_free(addresses[i], part.length || 1))
  return result
}

async function gunzip(base64: string) {
  const bytes = Uint8Array.from(atob(base64), c => c.charCodeAt(0))
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))
  return new Uint8Array(await new Response(stream).arrayBuffer())
}

let wasmModule: WebAssembly.Module | undefined
async function boot() {
  wasmModule ??= await WebAssembly.compile(await gunzip(WASM))
  // Decompressed up front, so that load() never has to wait and nothing can happen halfway through it.
  await Promise.all(
    PROJECTS.map(async p => {
      if (typeof p.data === 'string') p.data = await gunzip(p.data)
    }),
  )
  blood = (await WebAssembly.instantiate(wasmModule, {})).exports as unknown as Game
  blood.__wasm_call_ctors?.()
  pixels = alloc(PW * PH * 4)
  const handle = (game = blood.app_open(PW, PH, BigInt(Date.now())))
  for (const p of PROJECTS)
    withBytes([utf8(p.name), utf8(p.note ?? '')], (a, n, b, m) => blood.app_add_project(handle, a, n, b, m))
  // Players who prefer reduced motion start with screen shake off.
  const saved = storage.get('save') ?? (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'shake 0\n' : null)
  if (saved) withBytes([utf8(saved)], (a, n) => blood.app_restore(handle, a, n))
}

/** Loads a project into the game. Returns the number of floors. */
function load(i: number) {
  const p = PROJECTS[i]
  try {
    return withBytes([p.data as Uint8Array, utf8(p.name)], (a, n, b, m) => blood.app_load(game!, a, n, b, m))
  } catch (error) {
    if (p.from) PROJECTS.splice(i, 1)
    restart(error)
    throw new Problem('That project is too much for this game.')
  }
}

function save() {
  const n = blood.app_save(game!, 0, 0)
  const at = alloc(n)
  blood.app_save(game!, at, n)
  storage.set('save', new TextDecoder().decode(new Uint8Array(blood.memory.buffer, at, n)))
  blood.blood_free(at, n || 1)
  updateSound()
}

function handleAsk(ask: number) {
  if ((ask & 255) === ASK_LOAD) {
    showAddress(PROJECTS[ask >>> 8])
    load(ask >>> 8)
  }
  if (ask === ASK_FOLDER) folderInput.click()
  if (ask === ASK_GITHUB) {
    dialog.returnValue = ''
    dialog.showModal()
    repoInput.value ||= storage.get('repo') ?? ''
    repoInput.select()
  }
  if (ask === ASK_SAVE) save()
  if (ask === ASK_FULL) {
    if (document.fullscreenElement) document.exitFullscreen()
    else document.documentElement.requestFullscreen?.().catch(() => toast('this browser does not do full screen here'))
  }
}

let lastFrame = 0
let crashes = 0
let image: ImageData | null = null
function frame(now: number) {
  requestAnimationFrame(frame)
  if (game === null) return
  // Menus are drawn at 30 frames a second at most.
  if (![RUN, STORY].includes(scene()) && now - lastFrame < 30) return
  try {
    const input = held | pressed | readGamepads()
    const stick = input & STICK
    const dt = Math.min(Math.max(now - lastFrame, 0) / 1000, 0.034)
    const cues = blood.app_frame(game, dt, input, stick ? aim[0] : mx, stick ? aim[1] : my, pixels, PW * PH)
    lastFrame = now
    pressed = 0
    if (cues & LOST) rumble(1, 500)
    else if (cues & HURT) rumble(0.8, 220)
    else if (cues & (BLAST | SLAM)) rumble(0.45, 160)
    else if (cues & POP) rumble(0.15, 50)
    // The ImageData has to be made again when the game's memory grows.
    if (image?.data.buffer !== blood.memory.buffer || image.data.byteOffset !== pixels)
      image = new ImageData(new Uint8ClampedArray(blood.memory.buffer, pixels, PW * PH * 4), PW, PH)
    frameCtx.putImageData(image, 0, 0)
    ctx.drawImage(frameCanvas, 0, 0, view.width, view.height)
    playCues(cues, now)
    for (let ask; game !== null && (ask = blood.app_ask(game));)
      try {
        handleAsk(ask)
      } catch (error) {
        report(error, 'That did not work.')
      }
  } catch (error) {
    restart(error)
  }
}

/** Starts the game again after it traps, keeping the save and the projects. Gives up after three times. */
async function restart(error: unknown) {
  console.error(error)
  game = null
  if (++crashes > 3) {
    toast('Something is broken in here. Please reload the page.', 1e6)
    return
  }
  toast('That one went too deep. Back to the top.', 5000)
  await boot()
}

// Screenshot
// ----------

function copyScreenshot() {
  view.toBlob(async blob => {
    if (!blob) return
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })])
      toast('picture copied')
    } catch {
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = 'codebasement.png'
      a.click()
      toast('picture saved')
    }
  })
}
