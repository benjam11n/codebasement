// The browser side of the game: input, the canvas, audio, and reading projects from a folder or GitHub.
// The game itself is in game/ (Blood). Folders are read in the browser and never uploaded.
// pack/ inlines projects.ts, this file, the game and the example projects into index.html.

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

// Input
// -----

/** Inputs held down, and inputs pressed since the last frame, so that a click shorter than a frame still counts. */
let held = 0
let pressed = 0
let mx = W / 2
let my = H / 2
let usingGamepad = false
let aim = [1, 0]

function trackPointer(e: MouseEvent) {
  const box = view.getBoundingClientRect()
  mx = ((e.clientX - box.left) / box.width) * W
  my = ((e.clientY - box.top) / box.height) * H
  usingGamepad = false
}
addEventListener('pointermove', trackPointer)
view.addEventListener('pointerdown', e => {
  trackPointer(e)
  const input = e.button ? DASH : FIRE
  held |= input
  pressed |= input
  startSound()
  view.focus()
})
addEventListener('pointerup', e => {
  held &= ~(e.button ? DASH : FIRE)
})
addEventListener('contextmenu', e => e.preventDefault())

const isTyping = () => dialog.open
addEventListener('keydown', e => {
  if (isTyping() || e.ctrlKey || e.metaKey || e.altKey) return
  startSound()
  if (e.code === 'KeyM' && !e.repeat) {
    mute(!muted)
    return
  }
  if (e.code === 'KeyC' && !e.repeat) {
    copyScreenshot()
    return
  }
  const input = KEYS[e.code]
  if (!input) return
  e.preventDefault()
  usingGamepad = false
  if (!e.repeat) pressed |= input
  held |= input
})
addEventListener('keyup', e => {
  held &= ~(KEYS[e.code] ?? 0)
})
addEventListener('blur', () => {
  held = 0
  pauseRun()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseRun()
  updateSound()
})

/** Pauses a run when the player leaves the window. */
function pauseRun() {
  if (scene() === RUN) pressed |= BACK
}

function rumble(strength: number, ms: number) {
  if (!usingGamepad || game === null || !blood.app_setting(game, 2)) return
  for (const pad of navigator.getGamepads?.() ?? [])
    pad?.vibrationActuator
      ?.playEffect?.('dual-rumble', {
        duration: ms,
        strongMagnitude: strength,
        weakMagnitude: Math.min(strength * 1.4, 1),
      })
      .catch(() => {})
}

/** The inputs held on any standard gamepad. The right stick aims. */
function readGamepads() {
  let input = 0
  for (const pad of navigator.getGamepads?.() ?? []) {
    if (!pad?.connected || pad.mapping !== 'standard') continue
    const button = (i: number) => pad.buttons[i]?.pressed
    const [x, y, u, v] = pad.axes
    if (x < -0.35 || button(14)) input |= LEFT
    if (x > 0.35 || button(15)) input |= RIGHT
    if (y < -0.35 || button(12)) input |= UP
    if (y > 0.35 || button(13)) input |= DOWN
    const tilt = Math.hypot(u, v)
    if (tilt > 0.4) {
      aim = [u / tilt, v / tilt]
      input |= FIRE
    }
    if (button(7)) input |= FIRE
    if (button(0) || button(4) || button(6)) input |= DASH
    if (button(2) || button(5)) input |= USE
    if (button(3) || button(8)) input |= MAP
    if (button(9) || (button(1) && scene() !== RUN)) input |= BACK
  }
  if (input) {
    usingGamepad = true
    startSound()
  }
  return usingGamepad ? input | STICK : 0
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

// Audio
// -----

let audio: AudioContext | null = null
let master: GainNode
let music: GainNode
let effects: GainNode
/** Muffles the music while the game is paused or the player is nearly dead. */
let muffle: BiquadFilterNode
let muted = storage.get('muted') === '1'

const VOLUME: Record<number, number> = {
  [SHOOT]: 0.5,
  [HIT]: 0.7,
  [COIN]: 0.8,
  [SPIT]: 0.55,
  [LASER]: 0.6,
  [MOVE]: 0.7,
}
/** Sounds that always play at their own pitch. */
const FIXED_PITCH = PICK | HEAL | LOST | WON | MOVE | PRESS | DENY
/** Sounds that are panned to where they happened. */
const PANNED = HIT | POP | BREAK | TINK | BLAST | SPIT | WARP | LAND

/** Creates the audio graph on the first input, since browsers only allow sound after one. */
function startSound() {
  if (!audio && blood && !muted) {
    const a = (audio = new AudioContext())
    master = a.createGain()
    music = a.createGain()
    effects = a.createGain()
    muffle = a.createBiquadFilter()
    muffle.type = 'lowpass'
    muffle.frequency.value = 16000
    const compressor = a.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.ratio.value = 5
    compressor.release.value = 0.18
    music.connect(muffle).connect(master)
    effects.connect(master)
    master.connect(compressor).connect(a.destination)

    // One reverb for everything. The game writes its impulse response at SAMPLE_RATE, so it is resampled here.
    const reverb = a.createConvolver()
    Promise.all([0, 1].map(side => requestAudio({ what: 'reverb', side }))).then(channels => {
      const step = SAMPLE_RATE / a.sampleRate
      const buffer = a.createBuffer(2, Math.floor(channels[0].length / step), a.sampleRate)
      channels.forEach((from, side) => {
        const to = buffer.getChannelData(side)
        for (let i = 0; i < to.length; i++) {
          const x = i * step
          const at = Math.floor(x)
          to[i] = from[at] + (x - at) * ((from[at + 1] ?? 0) - from[at])
        }
      })
      reverb.buffer = buffer
    })
    const effectsSend = a.createGain()
    const musicSend = a.createGain()
    effectsSend.gain.value = 0.16
    musicSend.gain.value = 0.22
    effects.connect(effectsSend).connect(reverb)
    muffle.connect(musicSend).connect(reverb)
    reverb.connect(master)
  }
  updateSound()
}

/** The only place that turns sound on or off. It is on unless the player muted it or the page is hidden. */
function updateSound() {
  if (!audio) return
  const on = !muted && !document.hidden
  if (on && audio.state === 'suspended') audio.resume()
  if (!on && audio.state === 'running') audio.suspend()
  const t = audio.currentTime
  if (game !== null) {
    music.gain.setTargetAtTime((blood.app_setting(game, 0) / 10) ** 1.6 * 1.1, t, 0.05)
    effects.gain.setTargetAtTime((blood.app_setting(game, 1) / 10) ** 1.6 * 1.2, t, 0.05)
  }
  master.gain.setTargetAtTime(muted ? 0 : 1, t, 0.03)
}

function mute(on: boolean) {
  muted = on
  storage.set('muted', on ? '1' : '0')
  toast(on ? 'sound off (M)' : 'sound on (M)', 1200)
  if (!on) startSound()
  updateSound()
}

/** Audio the game can write: a sound, one channel of the reverb, or one layer of a song. */
type AudioJob =
  | { what: 'sound'; i: number }
  | { what: 'reverb'; side: number }
  | { what: 'song'; song: number; layer: number }

// Audio is written by a second instance of the game in a worker, so that drawing never waits for it.
// renderAudio is also copied into that worker as source text, so it may only use its arguments.
function renderAudio(b: Game, job: AudioJob): Float32Array<ArrayBuffer> {
  const render = (n: number, f: (at: number, n: number) => void) => {
    const at = Number(b.blood_alloc(n * 4, 16)) >>> 0
    new Float32Array(b.memory.buffer, at, n).fill(0)
    f(at, n)
    const samples = new Float32Array(b.memory.buffer, at, n).slice()
    b.blood_free(at, n * 4)
    return samples
  }
  if (job.what === 'sound') return render(b.app_sound(job.i, 0, 0), (at, n) => b.app_sound(job.i, at, n))
  if (job.what === 'reverb') return render(b.app_reverb(job.side, 0, 0), (at, n) => b.app_reverb(job.side, at, n))
  return render(b.app_song_length(job.song), (at, n) => {
    for (let bar = 0; bar < 16; bar++) b.app_music(job.song, job.layer, bar, at, n)
  })
}

/** renderAudio on the main thread, for browsers without workers. Returns a second of silence if it fails. */
function renderHere(job: AudioJob) {
  try {
    return renderAudio(blood, job)
  } catch (error) {
    console.error(error)
    return new Float32Array(SAMPLE_RATE)
  }
}

let worker: Worker | null = null
let lastJob = 0
const pending = new Map<number, { job: AudioJob; done: (samples: Float32Array<ArrayBuffer>) => void }>()

function startWorker() {
  const fallBack = () => {
    worker = null
    for (const p of pending.values()) p.done(renderHere(p.job))
    pending.clear()
  }
  try {
    const source = `${renderAudio}
      let ready
      onmessage = async ({ data: job }) => {
        try {
          if (job.module) {
            ready = WebAssembly.instantiate(job.module, {}).then(i => { i.exports.__wasm_call_ctors?.(); return i.exports })
            await ready
            return
          }
          const samples = renderAudio(await ready, job)
          postMessage({ id: job.id, samples }, [samples.buffer])
        } catch {
          postMessage({ failed: true })
        }
      }`
    worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
    worker.onmessage = ({ data }) => {
      if (data.failed) {
        fallBack()
        return
      }
      pending.get(data.id)?.done(data.samples)
      pending.delete(data.id)
    }
    worker.onerror = fallBack
    worker.postMessage({ module: wasmModule })
  } catch {
    worker = null
  }
}

const requestAudio = (job: AudioJob) =>
  new Promise<Float32Array<ArrayBuffer>>(done => {
    if (!worker) {
      setTimeout(() => done(renderHere(job)))
      return
    }
    const id = ++lastJob
    pending.set(id, { job, done })
    worker.postMessage({ ...job, id })
  })

/** Samples of each sound until it is first played, then its AudioBuffer. */
const soundData: (Float32Array<ArrayBuffer> | null)[] = []
const soundBuffers: AudioBuffer[] = []

/** The AudioBuffer of a sound, or undefined if it has not been written yet. */
function soundBuffer(i: number) {
  if (!soundBuffers[i] && soundData[i]) {
    soundBuffers[i] = audio!.createBuffer(1, soundData[i]!.length, SAMPLE_RATE)
    soundBuffers[i].copyToChannel(soundData[i]!, 0)
    soundData[i] = null
  }
  return soundBuffers[i]
}

/** Each song is one buffer per layer. Songs 1 to 3 have a fight layer and a boss layer on top of the base. */
const songs: AudioBuffer[][] = []
let playing: { song: number; gain: GainNode; sources: AudioBufferSourceNode[]; layers: AudioParam[] } | null = null

function loadSong(song: number) {
  if (songs[song]) return
  const layers: AudioBuffer[] = (songs[song] = [])
  // Only the menu song, the one playing and the one being loaded are kept.
  songs.forEach((loaded, i) => {
    if (loaded && i !== song && i !== playing?.song && i !== 0) delete songs[i]
  })
  const jobs = Array.from({ length: song ? 3 : 1 }, (_, layer) => requestAudio({ what: 'song', song, layer }))
  Promise.all(jobs).then(all => {
    for (const samples of all) {
      const buffer = audio!.createBuffer(1, samples.length, SAMPLE_RATE)
      buffer.copyToChannel(samples, 0)
      layers.push(buffer)
    }
  })
}

function updateMusic(cues: number) {
  const song = cues >>> 30
  const t = audio!.currentTime
  loadSong(song)
  if (playing?.song !== song && songs[song].length === (song ? 3 : 1)) {
    if (playing) {
      const old = playing
      old.gain.gain.setTargetAtTime(0, t, 0.35)
      setTimeout(() => old.sources.forEach(source => source.stop()), 2500)
    }
    const gain = audio!.createGain()
    gain.gain.value = 0
    gain.gain.setTargetAtTime(1, t + 0.05, 0.4)
    gain.connect(music)
    const layers: AudioParam[] = []
    const sources = songs[song].map((buffer, i) => {
      const source = audio!.createBufferSource()
      const layer = audio!.createGain()
      source.buffer = buffer
      source.loop = true
      layer.gain.value = i ? 0 : 1
      source.connect(layer).connect(gain)
      source.start(t + 0.05)
      layers.push(layer.gain)
      return source
    })
    playing = { song, gain, sources, layers }
  }
  if (!playing) return
  const fight = cues & BATTLE ? 1 : 0
  const boss = cues & BOSSES ? 1 : 0
  playing.layers[1]?.setTargetAtTime(fight, t, fight ? 0.08 : 0.9)
  playing.layers[2]?.setTargetAtTime(boss, t, boss ? 0.1 : 0.7)
  muffle.frequency.setTargetAtTime(scene() === WAITING ? 420 : cues & FAINT ? 900 : 16000, t, 0.15)
}

/** Background sound: air that loops, a drip now and then, and a heartbeat on the last heart. */
let air: GainNode | null = null
let nextDrip = 0
let nextBeat = 0

function updateAmbience(cues: number, now: number) {
  const t = audio!.currentTime
  const inRun = scene() === RUN
  const fight = cues & BATTLE
  if (!air && soundBuffer(AIR)) {
    air = audio!.createGain()
    air.gain.value = 0
    const source = audio!.createBufferSource()
    source.buffer = soundBuffers[AIR]
    source.loop = true
    source.connect(air).connect(effects)
    source.start()
  }
  air?.gain.setTargetAtTime(fight ? 0.07 : inRun ? 0.32 : 0.2, t, 0.8)
  if (now > nextDrip) {
    if (nextDrip && !fight) play(DRIP, 0.8 + Math.random() * 0.6, 0.16 + Math.random() * 0.2, Math.random() * 1.6 - 0.8)
    nextDrip = now + 2500 + Math.random() * 8000
  }
  if (cues & FAINT && inRun && now > nextBeat) {
    play(HEART, 1, 0.9, 0)
    nextBeat = now + 920
  }
}

function play(i: number, rate: number, volume: number, pan: number) {
  const buffer = soundBuffer(i)
  if (!buffer) return
  const source = audio!.createBufferSource()
  const gain = audio!.createGain()
  const panner = audio!.createStereoPanner()
  source.buffer = buffer
  source.playbackRate.value = rate
  gain.gain.value = volume
  panner.pan.value = pan
  source.connect(gain).connect(panner).connect(effects)
  source.start()
}

const lastPlayed: number[] = []
let coinStreak = 0

/** Plays the sounds a frame asked for, and updates the music and background sound. */
function playCues(cues: number, now: number) {
  if (audio?.state !== 'running' || game === null) return
  updateMusic(cues)
  updateAmbience(cues, now)
  const pan = Math.max(-1, Math.min(1, (blood.app_cue(game, 0) - W / 2) / (W / 2))) * 0.6
  for (let i = 0; i < HEART; i++) {
    const cue = 1 << i
    const since = now - (lastPlayed[i] ?? -1e9)
    if (!(cues & cue) || since < 55) continue
    lastPlayed[i] = now
    // Coins picked up in quick succession go up a scale.
    if (cue === COIN) coinStreak = since < 450 ? Math.min(coinStreak + 1, 7) : 0
    // Pitch varies a little. Kills are pitched by the size of the monster, hits by how hurt it is.
    const pitch = cue === POP ? blood.app_cue(game, 1) / 100 : cue === HIT ? blood.app_cue(game, 2) / 100 : 1
    let rate = (0.95 + Math.random() * 0.1) * pitch
    if (cue & FIXED_PITCH) rate = 1
    if (cue === COIN) rate = 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][coinStreak] / 12)
    play(i, rate, VOLUME[cue] ?? 1, cue & PANNED ? pan : 0)
  }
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

// Opening projects
// ----------------

/** Pairs of a path and a file. */
type DroppedFiles = [string, File][]

/** Increases with each project the player asks for. Only the latest request is opened. */
let latest = 0

/** Puts the GitHub repository of a project in the page address, so the page can be shared. */
const showAddress = (p?: Project) =>
  history.replaceState(null, '', p?.repo ? '#' + repoPath(p.repo) : location.pathname + location.search)

/** Whether a new project would interrupt something: the game is starting, or a run is under way. */
const busy = () => game === null || [STORY, RUN, OVER, WAITING].includes(scene())

/** Loads files that were just read. `request` is the value of `latest` when they were asked for. */
async function openFiles(files: Files, request: number, name: string, from: string, repo?: Repo) {
  const all = bundle(files)
  if (!all.files) {
    toast('There is no code in there that I can read.', 5000)
    return
  }
  // A finished download never ends a run: it waits until the run is over.
  if (busy()) toast(`${name} is here. It opens after this run.`, 4000)
  else toast('reading it', 60000)
  // Waits at least once, so the toast is drawn before loading blocks the page.
  do await sleep(30)
  while (busy())
  if (request !== latest) return
  // Nothing below awaits, so nothing can happen in between.
  if (PROJECTS.some(p => p.name === name && p.from !== from)) name = from
  const existing = PROJECTS.findIndex(p => p.name === name)
  const i = existing < 0 ? PROJECTS.length : existing
  PROJECTS[i] = { name, from, repo, data: utf8(all.text) }
  const floors = load(i)
  if (floors) showAddress(PROJECTS[i])
  if (floors) toast(`${name}: ${all.files} files, ready`)
  else toast('I found files, but no functions that could fight back.', 5000)
  view.focus()
}

async function openFolder(list: () => DroppedFiles | Promise<DroppedFiles>, name: string) {
  const request = ++latest
  toast('reading your code', 60000)
  try {
    const files: Files = []
    for (const [path, file] of await list())
      if (isCode(path) && file.size < MAX_FILE_BYTES) files.push([path, await file.text()])
    await openFiles(files, request, name, `${name} (folder)`)
  } catch (error) {
    if (request === latest) report(error, 'I could not read that folder.')
  }
}

folderInput.onchange = () => {
  const files = [...(folderInput.files ?? [])]
  // webkitRelativePath starts with the name of the folder that was chosen.
  const inFolder = (f: File) => f.webkitRelativePath.split('/').slice(1).join('/')
  if (files.length)
    openFolder(() => files.map((f): [string, File] => [inFolder(f), f]), files[0].webkitRelativePath.split('/')[0])
  folderInput.value = ''
}

let dragDepth = 0
addEventListener('dragenter', e => {
  e.preventDefault()
  dragDepth++
  el('drop').hidden = false
})
addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0
    el('drop').hidden = true
  }
})
addEventListener('dragover', e => e.preventDefault())
addEventListener('drop', e => {
  e.preventDefault()
  dragDepth = 0
  el('drop').hidden = true
  const entries = [...(e.dataTransfer?.items ?? [])].map(item => item.webkitGetAsEntry?.()).filter(entry => !!entry)
  if (entries.length) openFolder(() => listEntries(entries), entries[0].name)
})

/** All files in dropped files and folders, with their paths. */
async function listEntries(entries: FileSystemEntry[]) {
  const found: DroppedFiles = []
  async function visit(entry: FileSystemEntry, path: string) {
    if (entry.isFile) {
      found.push([path, await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail))])
      return
    }
    if (path && !isSearchedFolder(entry.name)) return
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail))
      if (!batch.length) return
      for (const child of batch) await visit(child, path ? path + '/' + child.name : child.name)
    }
  }
  for (const entry of entries) await visit(entry, entry.isFile ? entry.name : '')
  return found
}

function openRepo(link: string) {
  const repo = parseRepo(link)
  if (!repo) {
    toast('That should look like github.com/owner/name.', 4000)
    return
  }
  storage.set('repo', link.trim())
  const request = ++latest
  fetchRepo(repo, request)
    .then(files => files && openFiles(files, request, repo.name, `${repo.owner}/${repo.name}`, repo))
    .catch(error => {
      if (request === latest) report(error, 'GitHub did not answer.')
    })
}

dialog.addEventListener('close', () => {
  view.focus()
  if (dialog.returnValue === 'go') openRepo(repoInput.value)
})

// A GitHub link pasted outside a run opens that repository.
addEventListener('paste', e => {
  const s = e.clipboardData?.getData('text') ?? ''
  if (!isTyping() && scene() !== RUN && /github\.com\/[^/]+\/[^/]+/i.test(s) && parseRepo(s)) openRepo(s)
})

function followAddress() {
  const s = location.hash.slice(1)
  if (parseRepo(s)) openRepo(s)
}
addEventListener('hashchange', followAddress)

/** The code files of a public repository. Returns undefined if a newer request came in meanwhile. */
async function fetchRepo(repo: Repo, request: number) {
  const { owner, name, branch, folder } = repo
  const ref = encodeURIComponent(branch)
  toast('asking GitHub', 60000)
  const tree = await fetch(`https://api.github.com/repos/${owner}/${name}/git/trees/${ref}?recursive=1`).catch(() => {
    throw new Problem("I can't reach GitHub. Are you online?")
  })
  if (tree.status === 404) throw new Problem('There is no public project there. Is it private, or spelled differently?')
  if (tree.status === 403 || tree.status === 429)
    throw new Problem('GitHub says: too many questions for now. Try again in an hour, or open a folder.')
  if (!tree.ok) throw new Problem('GitHub did not answer.')
  const list = pickFiles((await tree.json()).tree, folder)
  if (!list.length) throw new Problem('There is no code in there that I can read.')

  const files: Files = []
  let next = 0
  let done = 0
  const download = async () => {
    while (next < list.length && request === latest) {
      const { path } = list[next++]
      const file = await fetch(`https://raw.githubusercontent.com/${owner}/${name}/${ref}/${encodePath(path)}`).catch(
        () => null,
      )
      if (file?.ok) files.push([folder ? path.slice(folder.length + 1) : path, await file.text()])
      if (++done % 10 === 0 && request === latest) toast(`${owner}/${name}: ${done} of ${list.length} files`, 60000)
    }
  }
  await Promise.all(Array.from({ length: 12 }, download))
  if (request !== latest) return
  if (!files.length) throw new Problem('GitHub did not hand out the files. Try again in a while.')
  return files.sort((a, b) => (a[0] < b[0] ? -1 : 1))
}

// Start
// -----

;(async () => {
  try {
    await boot()
    startWorker()
    for (let i = 0; i < SOUNDS; i++) requestAudio({ what: 'sound', i }).then(samples => (soundData[i] = samples))
  } catch (error) {
    console.error(error)
    toast('This browser is too old for this game. Any current one will do.', 1e6)
    return
  }
  requestAnimationFrame(now => {
    lastFrame = now
    frame(now)
  })
  if (matchMedia('(hover: none) and (pointer: coarse)').matches)
    toast('This one needs a keyboard or a controller.', 6000)
  view.focus()
  followAddress()
})()
