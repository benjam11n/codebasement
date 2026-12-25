// Just enough of a browser to run the page's own script with the real game in it, without a window and without a sound.
import { readFileSync, existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const here = (name: string) => new URL(name, import.meta.url)
export const built = existsSync(here('game.wasm')) && existsSync(here('build/page.js'))
const small = (bytes: Uint8Array | string) => gzipSync(bytes).toString('base64')

/** A project with `n` functions in one file. */
export const code = (n = 3) => Array.from({ length: n }, (_, i) => `export function thing${i}(a) {\n  if (a) return thing${(i + 1) % n}(a)\n  return a\n}\n`).join('')
export const file = (text: string, slow = 0) => ({ size: text.length, text: async () => { if (slow) await sleep(slow); return text } })
export const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))

class Events {
  [more: string]: any
  heard: Record<string, ((e: any) => void)[]> = {}
  addEventListener(what: string, f: (e: any) => void) { (this.heard[what] ??= []).push(f) }
  fire(what: string, more = {}) { const e = { preventDefault() {}, target: this, ...more }; for (const f of this.heard[what] ?? []) f(e); this['on' + what]?.(e) }
}
class Element extends Events {
  style = {}; value = ''; textContent = ''; open = false; returnValue = ''; clicks = 0
  classList = { add() {}, remove() {} }
  getContext() { return new Proxy<Record<string | symbol, any>>({}, { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => (t[k] = v, true) }) }
  getBoundingClientRect() { return { left: 0, top: 0, width: 1440, height: 810 } }
  focus() {} select() {} click() { this.clicks++ }
  showModal() { this.open = true }
  close(how: string) { this.open = false; this.returnValue = how; this.fire('close') }
}
class Sound {
  state = 'running'; currentTime = 0; sampleRate = 48000; destination = {}
  started = 0
  resume() { this.state = 'running' } suspend() { this.state = 'suspended' }
  createBuffer(_: number, length: number) { return { getChannelData: () => new Float32Array(length), copyToChannel() {} } }
  #node() {
    const dial = () => ({ value: 0, setTargetAtTime(v: number) { this.value = v } })
    return { gain: dial(), pan: dial(), frequency: dial(), playbackRate: dial(), threshold: dial(), ratio: dial(), release: dial(), connect: (to: unknown) => to, start: () => this.started++, stop() {} }
  }
  createGain() { return this.#node() } createBiquadFilter() { return this.#node() } createDynamicsCompressor() { return this.#node() }
  createConvolver() { return this.#node() } createBufferSource() { return this.#node() } createStereoPanner() { return this.#node() }
}

/** Opens the page. `run` looks into its script, `tick` lets frames go by, `web` answers what it fetches. */
interface Setup {
  hash?: string
  store?: Record<string, string>
  web?: (url: string) => Promise<unknown>
  Worker?: new () => unknown
}
export async function open({ hash = '', store = {}, web = async () => { throw new TypeError('offline') }, Worker }: Setup = {}) {
  const world = new Events(), page = new Events(), elements: Record<string, Element> = {}, frames: ((now: number) => void)[] = []
  const sounds: Sound[] = []
  const place = { hash, pathname: '/codebasement.html', search: '' }
  const pads: unknown[] = []
  const given = {
    document: Object.assign(page, { hidden: false, getElementById: (id: string) => elements[id] ??= new Element(), createElement: () => new Element(), documentElement: new Element() }),
    navigator: { getGamepads: () => pads },
    location: place,
    history: { replaceState: (_: unknown, __: unknown, to: string) => { place.hash = to.includes('#') ? to.slice(to.indexOf('#')) : '' } },
    localStorage: { getItem: (k: string) => store[k] ?? null, setItem: (k: string, v: string) => { store[k] = v } },
    matchMedia: () => ({ matches: false }), innerWidth: 1440, innerHeight: 810, devicePixelRatio: 1,
    addEventListener: world.addEventListener.bind(world), requestAnimationFrame: (f: (now: number) => void) => frames.push(f),
    AudioContext: class extends Sound { constructor() { super(); sounds.push(this) } }, ImageData: class { data: unknown; constructor(data: unknown) { this.data = data } },
    Worker, fetch: web, console: { ...console, error() {} },
  }
  const project = (name: string, note: string, text: string) => `{ name: '${name}', note: '${note}', data: '${small('\x01a.ts\n' + text)}' },`
  const script = `const WASM = '${small(readFileSync(here('game.wasm')))}'\nconst PROJECTS = [${project('one', 'the first', code(4))}${project('two', 'the second', code(5))}]\n`
    + ['projects.js', 'page.js'].map(f => readFileSync(here('build/' + f), 'utf8')).join('')
  const run = new Function(...Object.keys(given), script + '\nreturn what => eval(what)')(...Object.values(given))
  let now = 0
  const tick = async (n = 1, ms = 17) => { for (let i = 0; i < n; i++) { now += ms; for (const f of frames.splice(0)) f(now); await null } await sleep(0) }
  const until = async (what: string) => { for (let i = 0; i < 300; i++) { await tick(2); if (run(what)) return; await sleep(5) } throw Error('never: ' + what + '; it says: ' + elements.toast?.textContent) }
  const press = async (code: string) => { world.fire('keydown', { code }); await tick(3); world.fire('keyup', { code }); await tick(3) }
  await until('game !== null && frame && last > 0')
  await tick(10)
  return { run, tick, until, press, world, page, el: (id: string) => elements[id], sounds, place, store, pads, says: () => elements.toast.textContent, names: () => run('PROJECTS.map(p => p.name)') }
}

/** What GitHub would say, for projects like `{ 'owner/name': { 'src/a.ts': text } }`. */
export const github = (projects: Record<string, Record<string, string> | number>) => async (url: string) => {
  const u = new URL(url), [owner, name, ...rest] = u.pathname.replace('/repos', '').slice(1).split('/')
  const files = projects[owner + '/' + name]
  const answer = (status: number, body?: unknown) => ({ status, ok: status === 200, json: async () => body, text: async () => body })
  if (typeof files === 'number') return answer(files)
  if (!files) return answer(404)
  if (u.host === 'api.github.com') return answer(200, { tree: Object.entries(files).map(([path, t]) => ({ type: 'blob', path, size: t.length })) })
  const text = files[decodeURIComponent(rest.slice(1).join('/'))]
  return text === undefined ? answer(404) : answer(200, text)
}
