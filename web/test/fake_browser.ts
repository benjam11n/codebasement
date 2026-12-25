// A minimal browser for running the built page script and the real wasm in Node, without a window or audio.
import { readFileSync, existsSync } from 'node:fs'
import { gzipSync } from 'node:zlib'

const builtFile = (name: string) => new URL('../build/' + name, import.meta.url)
/** The page scripts, in the order pack/pack.blood joins them. */
export const SCRIPTS = [
  ...readFileSync(new URL('../../pack/pack.blood', import.meta.url), 'utf8')
    .match(/^const SCRIPTS: [^=]+= \[([^\]]*)\]/m)![1]
    .matchAll(/"web\/build\/([^"]+)"/g),
].map(m => m[1])
export const built = ['game.wasm', ...SCRIPTS].every(name => existsSync(builtFile(name)))
const gzipBase64 = (bytes: Uint8Array | string) => gzipSync(bytes).toString('base64')

/** One source file with `n` functions that call each other. */
export const code = (n = 3) =>
  Array.from(
    { length: n },
    (_, i) => `export function thing${i}(a) {\n  if (a) return thing${(i + 1) % n}(a)\n  return a\n}\n`,
  ).join('')
/** A dropped file whose text arrives after `delay` ms. */
export const file = (text: string, delay = 0) => ({
  size: text.length,
  text: async () => {
    if (delay) await sleep(delay)
    return text
  },
})
export const sleep = (ms: number) => new Promise(done => setTimeout(done, ms))

class FakeEventTarget {
  [property: string]: any
  listeners: Record<string, ((e: any) => void)[]> = {}
  addEventListener(type: string, listener: (e: any) => void) {
    ;(this.listeners[type] ??= []).push(listener)
  }
  fire(type: string, fields = {}) {
    const e = { preventDefault() {}, target: this, ...fields }
    for (const listener of this.listeners[type] ?? []) listener(e)
    this['on' + type]?.(e)
  }
}

class FakeElement extends FakeEventTarget {
  style = {}
  value = ''
  textContent = ''
  open = false
  returnValue = ''
  clicks = 0
  classList = { add() {}, remove() {} }
  getContext() {
    // Any method call is a no-op and any property can be set.
    return new Proxy<Record<string | symbol, any>>(
      {},
      { get: (t, k) => t[k] ?? (() => {}), set: (t, k, v) => ((t[k] = v), true) },
    )
  }
  getBoundingClientRect() {
    return { left: 0, top: 0, width: 1440, height: 810 }
  }
  focus() {}
  select() {}
  click() {
    this.clicks++
  }
  showModal() {
    this.open = true
  }
  close(returnValue: string) {
    this.open = false
    this.returnValue = returnValue
    this.fire('close')
  }
}

class FakeAudioContext {
  state = 'running'
  currentTime = 0
  sampleRate = 48000
  destination = {}
  started = 0
  resume() {
    this.state = 'running'
  }
  suspend() {
    this.state = 'suspended'
  }
  createBuffer(_: number, length: number) {
    return { getChannelData: () => new Float32Array(length), copyToChannel() {} }
  }
  #node() {
    const param = () => ({
      value: 0,
      setTargetAtTime(value: number) {
        this.value = value
      },
    })
    return {
      gain: param(),
      pan: param(),
      frequency: param(),
      playbackRate: param(),
      threshold: param(),
      ratio: param(),
      release: param(),
      connect: (to: unknown) => to,
      start: () => this.started++,
      stop() {},
    }
  }
  createGain() {
    return this.#node()
  }
  createBiquadFilter() {
    return this.#node()
  }
  createDynamicsCompressor() {
    return this.#node()
  }
  createConvolver() {
    return this.#node()
  }
  createBufferSource() {
    return this.#node()
  }
  createStereoPanner() {
    return this.#node()
  }
}

interface Options {
  hash?: string
  storage?: Record<string, string>
  fetch?: (url: string) => Promise<unknown>
  Worker?: new () => unknown
}

/**
 * Loads the page with two sample projects and waits for the first frame.
 * `run` evaluates code in the page's scope, `tick` advances animation frames, `until` waits for a condition.
 */
export async function open({
  hash = '',
  storage = {},
  fetch = async () => {
    throw new TypeError('offline')
  },
  Worker,
}: Options = {}) {
  const window = new FakeEventTarget()
  const document = new FakeEventTarget()
  const elements: Record<string, FakeElement> = {}
  const frames: ((now: number) => void)[] = []
  const audioContexts: FakeAudioContext[] = []
  const location = { hash, pathname: '/codebasement.html', search: '' }
  const gamepads: unknown[] = []
  const globals = {
    document: Object.assign(document, {
      hidden: false,
      getElementById: (id: string) => (elements[id] ??= new FakeElement()),
      createElement: () => new FakeElement(),
      documentElement: new FakeElement(),
    }),
    navigator: { getGamepads: () => gamepads },
    location,
    history: {
      replaceState: (_: unknown, __: unknown, url: string) => {
        location.hash = url.includes('#') ? url.slice(url.indexOf('#')) : ''
      },
    },
    localStorage: {
      getItem: (key: string) => storage[key] ?? null,
      setItem: (key: string, value: string) => {
        storage[key] = value
      },
    },
    matchMedia: () => ({ matches: false }),
    innerWidth: 1440,
    innerHeight: 810,
    devicePixelRatio: 1,
    addEventListener: window.addEventListener.bind(window),
    requestAnimationFrame: (callback: (now: number) => void) => frames.push(callback),
    AudioContext: class extends FakeAudioContext {
      constructor() {
        super()
        audioContexts.push(this)
      }
    },
    ImageData: class {
      data: unknown
      constructor(data: unknown) {
        this.data = data
      }
    },
    Worker,
    fetch,
    console: { ...console, error() {} },
  }
  const project = (name: string, note: string, text: string) =>
    `{ name: '${name}', note: '${note}', data: '${gzipBase64('\x01a.ts\n' + text)}' },`
  const projects = project('one', 'the first', code(4)) + project('two', 'the second', code(5))
  const script =
    `const WASM = '${gzipBase64(readFileSync(builtFile('game.wasm')))}'\nconst PROJECTS = [${projects}]\n` +
    SCRIPTS.map(name => readFileSync(builtFile(name), 'utf8')).join('')
  const run = new Function(...Object.keys(globals), script + '\nreturn code => eval(code)')(...Object.values(globals))
  let now = 0
  const tick = async (frameCount = 1, ms = 17) => {
    for (let i = 0; i < frameCount; i++) {
      now += ms
      for (const callback of frames.splice(0)) callback(now)
      await Promise.resolve()
    }
    await sleep(0)
  }
  const until = async (condition: string) => {
    for (let i = 0; i < 300; i++) {
      await tick(2)
      if (run(condition)) return
      await sleep(5)
    }
    throw Error(`timed out waiting for ${condition}; toast: ${elements.toast?.textContent}`)
  }
  const press = async (code: string) => {
    window.fire('keydown', { code })
    await tick(3)
    window.fire('keyup', { code })
    await tick(3)
  }
  await until('game !== null && frame && lastFrame > 0')
  await tick(10)
  return {
    run,
    tick,
    until,
    press,
    window,
    document,
    el: (id: string) => elements[id],
    audioContexts,
    location,
    storage,
    gamepads,
    toast: () => elements.toast.textContent,
    names: () => run('PROJECTS.map(p => p.name)'),
  }
}

/** A fake `fetch` for GitHub, given projects like `{ 'owner/name': { 'src/a.ts': text } }` or an HTTP status. */
export const github = (projects: Record<string, Record<string, string> | number>) => async (url: string) => {
  const u = new URL(url)
  const [owner, name, ...rest] = u.pathname.replace('/repos', '').slice(1).split('/')
  const files = projects[owner + '/' + name]
  const response = (status: number, body?: unknown) => ({
    status,
    ok: status === 200,
    json: async () => body,
    text: async () => body,
  })
  if (typeof files === 'number') return response(files)
  if (!files) return response(404)
  if (u.host === 'api.github.com')
    return response(200, { tree: Object.entries(files).map(([path, t]) => ({ type: 'blob', path, size: t.length })) })
  const text = files[decodeURIComponent(rest.slice(1).join('/'))]
  return text === undefined ? response(404) : response(200, text)
}
