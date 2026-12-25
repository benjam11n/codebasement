// The browser's half: keys, mouse, controller, clock and files in, picture and sound out. The game
// itself is in game/ (Blood). A folder you open is read here, in this page, and goes nowhere else.
// pack/ puts projects.ts, this file, the game and its examples into index.html.
interface Project {
  name: string
  note?: string
  /** Gzip in base64 until boot() has unpacked it. */
  data: string | Uint8Array<ArrayBuffer>
  /** Where it is from, if you opened it yourself. */
  from?: string
  /** Where on GitHub it is. */
  at?: Place
}
// index.html has these two, filled in by pack/.
declare const WASM: string
declare const PROJECTS: Project[]

// These are the numbers of game/input.blood and game/app.blood. web/border.test.ts sees to it that they stay the same.
const LEFT = 1, RIGHT = 2, DASH = 4, FIRE = 8, UP = 32, DOWN = 64, USE = 128, MAP = 256, BACK = 512, ENTER = 1024
const SHOOT_UP = 2048, SHOOT_DOWN = 4096, SHOOT_LEFT = 8192, SHOOT_RIGHT = 16384, STICK = 32768
const SHOOT = 1, HIT = 2, POP = 4, HURT = 8, COIN = 64, PICK = 128, HEAL = 256, BREAK = 512, TINK = 1024, BLAST = 2048, SLAM = 4096
const SPIT = 16384, WARP = 32768, LOST = 131072, WON = 262144, MOVE = 1048576, PRESS = 2097152, DENY = 8388608, LASER = 33554432, LAND = 67108864
const BATTLE = 134217728, BOSSES = 268435456, FAINT = 536870912
const ASK_LOAD = 1, ASK_FOLDER = 2, ASK_GITHUB = 3, ASK_SAVE = 4, ASK_FULL = 5
// Until here.
const KEYS: Record<string, number> = { KeyA: LEFT, KeyD: RIGHT, KeyW: UP, KeyS: DOWN, Space: DASH, ShiftLeft: DASH, ShiftRight: DASH, KeyE: USE, KeyQ: USE, Tab: MAP, Escape: BACK, KeyP: BACK, Enter: ENTER, ArrowUp: SHOOT_UP, ArrowDown: SHOOT_DOWN, ArrowLeft: SHOOT_LEFT, ArrowRight: SHOOT_RIGHT }
// What is going on in the game, as `app_scene` says it.
const STORY = 1, RUN = 2, OVER = 3, WAITING = 4
// The world is W by H, its picture PW by PH.
const W = 1440, H = 810, PW = 480, PH = 270, SOUNDS = 30, HEART = 27, DRIP = 28, AIR = 29, RATE = 32000
const el = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const view = el<HTMLCanvasElement>('view'), dialog = el<HTMLDialogElement>('github'), link = el<HTMLInputElement>('repo'), folder = el<HTMLInputElement>('folder')
const ink = view.getContext('2d', { alpha: false })!
const raw = document.createElement('canvas'); raw.width = PW; raw.height = PH
const rawInk = raw.getContext('2d', { alpha: false })!
const store = { get(k: string) { try { return localStorage.getItem('codebasement.' + k) } catch { return null } }, set(k: string, v: string) { try { localStorage.setItem('codebasement.' + k, v) } catch {} } }

/** What the game is doing. While it starts it does nothing. */
const scene = () => game === null ? 0 : blood.app_scene(game)
const pause = (ms: number) => new Promise(done => setTimeout(done, ms))

// Picture
// -------

/** Whole pixels first, then a smooth step to the size of the window: sharp at any size. */
function fit() {
  const k = Math.min(innerWidth / PW, innerHeight / PH), whole = Math.min(Math.max(Math.ceil(k * devicePixelRatio - .01), 1), 12)
  view.width = PW * whole; view.height = PH * whole
  view.style.width = PW * k + 'px'; view.style.height = PH * k + 'px'
  ink.imageSmoothingEnabled = false
}
addEventListener('resize', fit); fit()

let toasts: ReturnType<typeof setTimeout> | undefined
function toast(text: string, long = 2600) { el('toast').textContent = text; el('toast').classList.add('on'); clearTimeout(toasts); toasts = setTimeout(() => el('toast').classList.remove('on'), long) }

/** Something went wrong that we can put into words. */
class Sorry extends Error {}
function oops(e: unknown, otherwise: string) { console.error(e); toast(e instanceof Sorry ? e.message : otherwise, 6000) }

// Keys, mouse, controller
// -----------------------

let keys = 0, taps = 0, mx = W / 2, my = H / 2, pad = false, aim = [1, 0]
function point(e: MouseEvent) { const b = view.getBoundingClientRect(); mx = (e.clientX - b.left) / b.width * W; my = (e.clientY - b.top) / b.height * H; pad = false }
addEventListener('pointermove', point)
view.addEventListener('pointerdown', e => { point(e); if (e.button) { taps |= DASH; keys |= DASH } else { keys |= FIRE; taps |= FIRE } wake(); view.focus() })
addEventListener('pointerup', e => { keys &= ~(e.button ? DASH : FIRE) })
addEventListener('contextmenu', e => e.preventDefault())
const typing = () => dialog.open
addEventListener('keydown', e => {
  if (typing() || e.ctrlKey || e.metaKey || e.altKey) return
  wake()
  if (e.code === 'KeyM' && !e.repeat) { mute(!muted); return }
  if (e.code === 'KeyC' && !e.repeat) { copy(); return }
  const k = KEYS[e.code]
  if (!k) return
  e.preventDefault(); pad = false
  if (!e.repeat) taps |= k
  keys |= k
})
addEventListener('keyup', e => { keys &= ~(KEYS[e.code] ?? 0) })
addEventListener('blur', () => { keys = 0; rest() })
document.addEventListener('visibilitychange', () => { if (document.hidden) rest(); settle() })
/** Somebody who looks away should not die for it. */
function rest() { if (scene() === RUN) taps |= BACK }

/** Lets the controller tremble. */
function tremble(strong: number, long: number) {
  if (!pad || game === null || !blood.app_loud(game, 2)) return
  for (const p of navigator.getGamepads?.() ?? []) p?.vibrationActuator?.playEffect?.('dual-rumble', { duration: long, strongMagnitude: strong, weakMagnitude: Math.min(strong * 1.4, 1) }).catch(() => {})
}

function controller() {
  let held = 0
  for (const p of navigator.getGamepads?.() ?? []) {
    if (!p?.connected || p.mapping !== 'standard') continue
    const b = (i: number) => p.buttons[i]?.pressed, [x, y, u, v] = p.axes
    if (x < -.35 || b(14)) held |= LEFT; if (x > .35 || b(15)) held |= RIGHT
    if (y < -.35 || b(12)) held |= UP; if (y > .35 || b(13)) held |= DOWN
    const far = Math.hypot(u, v)
    if (far > .4) { aim = [u / far, v / far]; held |= FIRE }
    if (b(7)) held |= FIRE
    if (b(0) || b(4) || b(6)) held |= DASH
    if (b(2) || b(5)) held |= USE
    if (b(3) || b(8)) held |= MAP
    if (b(9) || (b(1) && scene() !== RUN)) held |= BACK
  }
  if (held) { pad = true; wake() }
  return pad ? held | STICK : 0
}

// The game
// --------

let blood: Game
let game: bigint | null = null, picture = 0
const text = (s: string) => new TextEncoder().encode(s)
const room = (bytes: number) => Number(blood.blood_alloc(bytes || 1, 16)) >>> 0
/** Calls `f` with the place and length of every one of `parts`. */
function lend<T>(parts: Uint8Array[], f: (...at: number[]) => T) {
  const at = parts.map(p => { const a = room(p.length); new Uint8Array(blood.memory.buffer, a, p.length).set(p); return a })
  const out = f(...parts.flatMap((p, i) => [at[i], p.length]))
  parts.forEach((p, i) => blood.blood_free(at[i], p.length || 1))
  return out
}
async function gunzip(b64: string) {
  const bytes = Uint8Array.from(atob(b64), c => c.charCodeAt(0))
  return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer())
}
let code: WebAssembly.Module | undefined
async function boot() {
  code ??= await WebAssembly.compile(await gunzip(WASM))
  // Unpacked now, so that load() never has to wait: nothing can happen in the middle of it.
  await Promise.all(PROJECTS.map(async p => { if (typeof p.data === 'string') p.data = await gunzip(p.data) }))
  blood = (await WebAssembly.instantiate(code, {})).exports as unknown as Game
  blood.__wasm_call_ctors?.()
  picture = room(PW * PH * 4)
  const mine = game = blood.app_open(PW, PH, BigInt(Date.now()))
  for (const p of PROJECTS) lend([text(p.name), text(p.note ?? '')], (a, n, b, m) => blood.app_offer(mine, a, n, b, m))
  // Whoever asked their computer for less motion gets a game that doesn't shake, until they say so.
  const kept = store.get('save') ?? (matchMedia('(prefers-reduced-motion: reduce)').matches ? 'shake 0\n' : null)
  if (kept) lend([text(kept)], (a, n) => blood.app_restore(mine, a, n))
}
/** Goes to a project, at once. Returns how many floors it has. */
function load(i: number) {
  const p = PROJECTS[i]
  try { return lend([p.data as Uint8Array, text(p.name)], (a, n, b, m) => blood.app_load(game!, a, n, b, m)) } catch (e) {
    if (p.from) PROJECTS.splice(i, 1)
    crash(e)
    throw new Sorry('That project is too much for this game.')
  }
}
function save() {
  const n = blood.app_save(game!, 0, 0), at = room(n)
  blood.app_save(game!, at, n)
  store.set('save', new TextDecoder().decode(new Uint8Array(blood.memory.buffer, at, n)))
  blood.blood_free(at, n || 1)
  settle()
}
function answer(ask: number) {
  if ((ask & 255) === ASK_LOAD) { point_to(PROJECTS[ask >>> 8]); load(ask >>> 8) }
  if (ask === ASK_FOLDER) folder.click()
  if (ask === ASK_GITHUB) { dialog.returnValue = ''; dialog.showModal(); link.value ||= store.get('repo') ?? ''; link.select() }
  if (ask === ASK_SAVE) save()
  if (ask === ASK_FULL) document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.().catch(() => toast('this browser does not do full screen here'))
}

let last = 0, broken = 0, shown: ImageData | null = null
function frame(now: number) {
  requestAnimationFrame(frame)
  if (game === null) return
  // Menus don't need more than thirty pictures a second.
  if (![RUN, STORY].includes(scene()) && now - last < 30) return
  try {
    const held = keys | taps | controller(), flat = held & STICK
    // A click shorter than a frame still counts.
    const cues = blood.app_frame(game, Math.min(Math.max(now - last, 0) / 1000, .034), held, flat ? aim[0] : mx, flat ? aim[1] : my, picture, PW * PH)
    last = now; taps = 0
    if (cues & LOST) tremble(1, 500); else if (cues & HURT) tremble(.8, 220); else if (cues & (BLAST | SLAM)) tremble(.45, 160); else if (cues & POP) tremble(.15, 50)
    // The view stays good until the memory grows.
    if (shown?.data.buffer !== blood.memory.buffer || shown.data.byteOffset !== picture) shown = new ImageData(new Uint8ClampedArray(blood.memory.buffer, picture, PW * PH * 4), PW, PH)
    rawInk.putImageData(shown, 0, 0)
    ink.drawImage(raw, 0, 0, view.width, view.height)
    hear(cues, now)
    for (let a; game !== null && (a = blood.app_ask(game));) try { answer(a) } catch (e) { oops(e, 'That did not work.') }
  } catch (e) { crash(e) }
}
/** If the game itself falls over, start it again with everything it remembers. */
async function crash(e: unknown) {
  console.error(e)
  game = null
  if (++broken > 3) { toast('Something is broken in here. Please reload the page.', 1e6); return }
  toast('That one went too deep. Back to the top.', 5000)
  await boot()
}

// Sound
// -----

let audio: AudioContext | null = null, master: GainNode, music: GainNode, effects: GainNode, dull: BiquadFilterNode
let muted = store.get('muted') === '1'
const played: number[] = [], LOUD: Record<number, number> = { [SHOOT]: .5, [HIT]: .7, [COIN]: .8, [SPIT]: .55, [LASER]: .6, [MOVE]: .7 }
// What has a melody is never out of tune, and what happens at the side of the room is heard from there.
const MELODY = PICK | HEAL | LOST | WON | MOVE | PRESS | DENY, ASIDE_YOU = HIT | POP | BREAK | TINK | BLAST | SPIT | WARP | LAND
function wake() {
  if (!audio && blood && !muted) {
    const a = audio = new AudioContext()
    master = audio.createGain(); music = audio.createGain(); effects = audio.createGain(); dull = audio.createBiquadFilter()
    dull.type = 'lowpass'; dull.frequency.value = 16000
    const hold = audio.createDynamicsCompressor(); hold.threshold.value = -14; hold.ratio.value = 5; hold.release.value = .18
    music.connect(dull).connect(master); effects.connect(master); master.connect(hold).connect(audio.destination)
    // Everything is played in the same cellar.
    const echo = audio.createConvolver()
    Promise.all([0, 1].map(side => order({ what: 'echo', side }))).then(ears => {
      const k = RATE / a.sampleRate, walls = a.createBuffer(2, Math.floor(ears[0].length / k), a.sampleRate)
      // An echo has to have the rate of everything else.
      ears.forEach((from, side) => { const to = walls.getChannelData(side); for (let i = 0; i < to.length; i++) { const x = i * k, at = Math.floor(x); to[i] = from[at] + (x - at) * ((from[at + 1] ?? 0) - from[at]) } })
      echo.buffer = walls
    })
    const wet = audio.createGain(), wetter = audio.createGain(); wet.gain.value = .16; wetter.gain.value = .22
    effects.connect(wet).connect(echo); dull.connect(wetter).connect(echo); echo.connect(master)
  }
  settle()
}
/** The only place that turns sound on or off: it is on if nobody turned it off and somebody can see the page. */
function settle() {
  if (!audio) return
  const on = !muted && !document.hidden
  if (on && audio.state === 'suspended') audio.resume()
  if (!on && audio.state === 'running') audio.suspend()
  const t = audio.currentTime
  if (game !== null) { music.gain.setTargetAtTime((blood.app_loud(game, 0) / 10) ** 1.6 * 1.1, t, .05); effects.gain.setTargetAtTime((blood.app_loud(game, 1) / 10) ** 1.6 * 1.2, t, .05) }
  master.gain.setTargetAtTime(muted ? 0 : 1, t, .03)
}
function mute(on: boolean) { muted = on; store.set('muted', on ? '1' : '0'); toast(on ? 'sound off (M)' : 'sound on (M)', 1200); if (!on) wake(); settle() }

/** Something to write: a sound, the echo for one ear, or a layer of a song. */
type Job = { what: 'sound', i: number } | { what: 'echo', side: number } | { what: 'song', song: number, layer: number }

// Sounds and songs are written by a second copy of the game that has nothing else to do, so that the picture never waits for them.
function write(b: Game, j: Job): Float32Array<ArrayBuffer> {
  const make = (n: number, f: (at: number, n: number) => void) => { const at = Number(b.blood_alloc(n * 4, 16)) >>> 0; new Float32Array(b.memory.buffer, at, n).fill(0); f(at, n); const out = new Float32Array(b.memory.buffer, at, n).slice(); b.blood_free(at, n * 4); return out }
  if (j.what === 'sound') return make(b.app_sound(j.i, 0, 0), (at, n) => b.app_sound(j.i, at, n))
  if (j.what === 'echo') return make(b.app_echo(j.side, 0, 0), (at, n) => b.app_echo(j.side, at, n))
  return make(b.app_round(j.song), (at, n) => { for (let bar = 0; bar < 16; bar++) b.app_music(j.song, j.layer, bar, at, n) })
}
/** The same without the second copy, for where that isn't possible. Silence is better than nothing at all. */
function write_here(j: Job) { try { return write(blood, j) } catch (e) { console.error(e); return new Float32Array(RATE) } }
let band: Worker | null = null, orders = 0
const waiting = new Map<number, { j: Job, done: (out: Float32Array<ArrayBuffer>) => void }>()
function hire() {
  const alone = () => { band = null; for (const w of waiting.values()) w.done(write_here(w.j)); waiting.clear() }
  try {
    const job = `${write}
      let ready
      onmessage = async ({ data: j }) => {
        try {
          if (j.code) { ready = WebAssembly.instantiate(j.code, {}).then(i => { i.exports.__wasm_call_ctors?.(); return i.exports }); await ready; return }
          const out = write(await ready, j); postMessage({ id: j.id, out }, [out.buffer])
        } catch { postMessage({ failed: true }) }
      }`
    band = new Worker(URL.createObjectURL(new Blob([job], { type: 'text/javascript' })))
    band.onmessage = ({ data }) => { if (data.failed) { alone(); return } waiting.get(data.id)?.done(data.out); waiting.delete(data.id) }
    band.onerror = alone
    band.postMessage({ code })
  } catch { band = null }
}
const order = (j: Job) => new Promise<Float32Array<ArrayBuffer>>(done => {
  if (!band) { setTimeout(() => done(write_here(j))); return }
  const id = ++orders
  waiting.set(id, { j, done }); band.postMessage({ ...j, id })
})

const heard: (Float32Array<ArrayBuffer> | null)[] = [], made: AudioBuffer[] = []
/** A sound, or nothing if it isn't written yet. */
function noise(i: number) {
  if (!made[i] && heard[i]) { made[i] = audio!.createBuffer(1, heard[i]!.length, RATE); made[i].copyToChannel(heard[i], 0); heard[i] = null }
  return made[i]
}

const songs: AudioBuffer[][] = []
let playing: { song: number, all: GainNode, from: AudioBufferSourceNode[], layers: AudioParam[] } | null = null
function want(song: number) {
  if (songs[song]) return
  const s: AudioBuffer[] = songs[song] = []
  // The menus' song, the one that plays and the next one are kept.
  songs.forEach((q, i) => { if (q && i !== song && i !== playing?.song && i !== 0) delete songs[i] })
  Promise.all(Array.from({ length: song ? 3 : 1 }, (_, layer) => order({ what: 'song', song, layer }))).then(all => {
    for (const x of all) { const b = audio!.createBuffer(1, x.length, RATE); b.copyToChannel(x, 0); s.push(b) }
  })
}
function tune(cues: number) {
  const song = cues >>> 30, t = audio!.currentTime
  want(song)
  if (playing?.song !== song && songs[song].length === (song ? 3 : 1)) {
    if (playing) { const p = playing; p.all.gain.setTargetAtTime(0, t, .35); setTimeout(() => p.from.forEach(f => f.stop()), 2500) }
    const all = audio!.createGain(); all.gain.value = 0; all.gain.setTargetAtTime(1, t + .05, .4); all.connect(music)
    const layers: AudioParam[] = [], from = songs[song].map((b, i) => {
      const f = audio!.createBufferSource(), g = audio!.createGain()
      f.buffer = b; f.loop = true; g.gain.value = i ? 0 : 1; f.connect(g).connect(all); f.start(t + .05); layers.push(g.gain)
      return f
    })
    playing = { song, all, from, layers }
  }
  if (!playing) return
  const fight = cues & BATTLE ? 1 : 0, boss = cues & BOSSES ? 1 : 0, faint = cues & FAINT, paused = scene() === WAITING
  playing.layers[1]?.setTargetAtTime(fight, t, fight ? .08 : .9)
  playing.layers[2]?.setTargetAtTime(boss, t, boss ? .1 : .7)
  dull.frequency.setTargetAtTime(paused ? 420 : faint ? 900 : 16000, t, .15)
}
/** The cellar between the notes: air that never quite stands still, a drip somewhere, and your heart when it is the last one. */
let air: GainNode | null = null, drop = 0, beat = 0
function place(cues: number, now: number) {
  const t = audio!.currentTime, playing = scene() === RUN, fight = cues & BATTLE, faint = cues & FAINT
  if (!air && noise(AIR)) {
    air = audio!.createGain(); air.gain.value = 0
    const from = audio!.createBufferSource(); from.buffer = made[AIR]; from.loop = true; from.connect(air).connect(effects); from.start()
  }
  air?.gain.setTargetAtTime(fight ? .07 : playing ? .32 : .2, t, .8)
  if (now > drop) { if (drop && !fight) play(DRIP, .8 + Math.random() * .6, .16 + Math.random() * .2, Math.random() * 1.6 - .8); drop = now + 2500 + Math.random() * 8000 }
  if (faint && playing && now > beat) { play(HEART, 1, .9, 0); beat = now + 920 }
}
function play(i: number, rate: number, loud: number, side: number) {
  if (!noise(i)) return
  const from = audio!.createBufferSource(), g = audio!.createGain(), p = audio!.createStereoPanner()
  from.buffer = noise(i); from.playbackRate.value = rate; g.gain.value = loud; p.pan.value = side
  from.connect(g).connect(p).connect(effects); from.start()
}

let coins = 0
function hear(cues: number, now: number) {
  if (audio?.state !== 'running' || game === null) return
  tune(cues); place(cues, now)
  const side = Math.max(-1, Math.min(1, (blood.app_tone(game, 0) - W / 2) / (W / 2))) * .6
  for (let i = 0; i < HEART; i++) {
    const cue = 1 << i, ago = now - (played[i] ?? -1e9)
    if (!(cues & cue) || ago < 55) continue
    played[i] = now
    // Tokens one after the other go up a scale.
    if (cue === COIN) coins = ago < 450 ? Math.min(coins + 1, 7) : 0
    // Never quite the same twice. How big it was and how whole it still is can be heard.
    const pitch = cue === POP ? blood.app_tone(game, 1) / 100 : cue === HIT ? blood.app_tone(game, 2) / 100 : 1
    const rate = cue === COIN ? 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][coins] / 12) : cue & MELODY ? 1 : (.95 + Math.random() * .1) * pitch
    play(i, rate, LOUD[cue] ?? 1, cue & ASIDE_YOU ? side : 0)
  }
}

// A picture to show around
// ------------------------

function copy() {
  view.toBlob(async b => {
    if (!b) return
    try { await navigator.clipboard.write([new ClipboardItem({ 'image/png': b })]); toast('picture copied') }
    catch { const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = 'codebasement.png'; a.click(); toast('picture saved') }
  })
}

// Your own code
// -------------

/** Pairs of a path and a file. */
type Dropped = [string, File][]
/** Counts what somebody asked for. Only the last thing counts. */
let wishes = 0
/** The address of the page says which GitHub project it is, so that it can be sent to somebody: codebasement.html#owner/name */
const point_to = (p?: Project) => history.replaceState(null, '', p?.at ? '#' + trail(p.at) : location.pathname + location.search)
const under_way = () => game === null || [STORY, RUN, OVER, WAITING].includes(scene())

/** Goes down into files that were just read. `mine` is the wish that this was, `from` says where they are from, `at` where on GitHub that is. */
async function explore(files: Files, mine: number, name: string, from: string, at?: Place) {
  const all = bundle(files)
  if (!all.files) { toast('There is no code in there that I can read.', 5000); return }
  // Nobody loses a run because a download is done.
  if (under_way()) toast(`${name} is here. It opens after this run.`, 4000); else toast('reading it', 60000)
  // One moment for the page to say so.
  do await pause(30); while (under_way())
  if (mine !== wishes) return
  // From here on nothing waits, so nothing gets in between.
  // Two projects can have the same name.
  if (PROJECTS.some(p => p.name === name && p.from !== from)) name = from
  const here = PROJECTS.findIndex(p => p.name === name), i = here < 0 ? PROJECTS.length : here
  PROJECTS[i] = { name, from, at, data: text(all.text) }
  const floors = load(i)
  if (floors) point_to(PROJECTS[i])
  toast(floors ? `${name}: ${all.files} files, ready` : 'I found files, but no functions that could fight back.', floors ? 2600 : 5000)
  view.focus()
}
async function local(read: () => Dropped | Promise<Dropped>, name: string) {
  const mine = ++wishes
  toast('reading your code', 60000)
  try {
    const out: Files = []
    for (const [path, file] of await read()) if (wanted(path) && file.size < LARGEST) out.push([path, await file.text()])
    await explore(out, mine, name, `${name} (folder)`)
  } catch (e) { if (mine === wishes) oops(e, 'I could not read that folder.') }
}
folder.onchange = () => {
  const files = [...folder.files ?? []]
  if (files.length) local(() => files.map((f): [string, File] => [f.webkitRelativePath.split('/').slice(1).join('/'), f]), files[0].webkitRelativePath.split('/')[0])
  folder.value = ''
}
let over = 0
addEventListener('dragenter', e => { e.preventDefault(); over++; el('drop').hidden = false })
addEventListener('dragleave', () => { if (--over <= 0) { over = 0; el('drop').hidden = true } })
addEventListener('dragover', e => e.preventDefault())
addEventListener('drop', e => {
  e.preventDefault(); over = 0; el('drop').hidden = true
  const tops = [...e.dataTransfer?.items ?? []].map(i => i.webkitGetAsEntry?.()).filter(t => !!t)
  if (tops.length) local(() => walk(tops), tops[0].name)
})
/** All files in what was dropped, as `[path, file]`. */
async function walk(tops: FileSystemEntry[]) {
  const found: Dropped = []
  async function visit(entry: FileSystemEntry, path: string) {
    if (entry.isFile) { found.push([path, await new Promise<File>((y, n) => (entry as FileSystemFileEntry).file(y, n))]); return }
    if (path && !open_to(entry.name)) return
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const some = await new Promise<FileSystemEntry[]>((y, n) => reader.readEntries(y, n))
      if (!some.length) return
      for (const s of some) await visit(s, path ? path + '/' + s.name : s.name)
    }
  }
  for (const t of tops) await visit(t, t.isFile ? t.name : '')
  return found
}

// Somebody else's code
// --------------------

function follow(s: string) {
  const to = lead(s)
  if (!to) { toast('That should look like github.com/owner/name.', 4000); return }
  store.set('repo', s.trim())
  const mine = ++wishes
  fetch_all(to, mine)
    .then(files => { if (files) return explore(files, mine, to.name, `${to.owner}/${to.name}`, to) })
    .catch(e => { if (mine === wishes) oops(e, 'GitHub did not answer.') })
}
dialog.addEventListener('close', () => { view.focus(); if (dialog.returnValue === 'go') follow(link.value) })
// A link that is pasted anywhere outside a run is meant for the game.
addEventListener('paste', e => {
  const s = e.clipboardData?.getData('text') ?? ''
  if (!typing() && scene() !== RUN && /github\.com\/[^/]+\/[^/]+/i.test(s) && lead(s)) follow(s)
})
const read_address = () => { const s = location.hash.slice(1); if (lead(s)) follow(s) }
addEventListener('hashchange', read_address)

/** The code of a public project as `[path, text]`, or nothing if somebody wants something else by now. */
async function fetch_all(to: Place, mine: number) {
  const { owner, name, branch, folder } = to, ref = encodeURIComponent(branch)
  toast('asking GitHub', 60000)
  const r = await fetch(`https://api.github.com/repos/${owner}/${name}/git/trees/${ref}?recursive=1`).catch(() => { throw new Sorry('I can\'t reach GitHub. Are you online?') })
  if (r.status === 404) throw new Sorry('There is no public project there. Is it private, or spelled differently?')
  if (r.status === 403 || r.status === 429) throw new Sorry('GitHub says: too many questions for now. Try again in an hour, or open a folder.')
  if (!r.ok) throw new Sorry('GitHub did not answer.')
  const list = choose((await r.json()).tree, folder)
  if (!list.length) throw new Sorry('There is no code in there that I can read.')
  const out: Files = []
  let next = 0, done = 0
  await Promise.all(Array.from({ length: 12 }, async () => {
    while (next < list.length && mine === wishes) {
      const { path } = list[next++]
      const q = await fetch(`https://raw.githubusercontent.com/${owner}/${name}/${ref}/${encode(path)}`).catch(() => null)
      if (q?.ok) out.push([folder ? path.slice(folder.length + 1) : path, await q.text()])
      if (++done % 10 === 0 && mine === wishes) toast(`${owner}/${name}: ${done} of ${list.length} files`, 60000)
    }
  }))
  if (mine !== wishes) return
  if (!out.length) throw new Sorry('GitHub did not hand out the files. Try again in a while.')
  return out.sort((a, b) => a[0] < b[0] ? -1 : 1)
}

;(async () => {
  try {
    await boot()
    hire()
    for (let i = 0; i < SOUNDS; i++) order({ what: 'sound', i }).then(x => heard[i] = x)
  } catch (e) { console.error(e); toast('This browser is too old for this game. Any current one will do.', 1e6); return }
  requestAnimationFrame(now => { last = now; frame(now) })
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) toast('This one needs a keyboard or a controller.', 6000)
  view.focus()
  read_address()
})()
