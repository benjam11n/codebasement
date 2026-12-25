// Calls the built wasm directly, the way the scripts in web/src do. Needs web/build/game.wasm, which ./build.sh makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { built, code } from './fake_browser.ts'

const WIDTH = 480
const HEIGHT = 270
const PIXELS = WIDTH * HEIGHT
// Input bits from game/page/shared_values.blood.
const LEFT = 1
const FIRE = 8
const UP = 32
const ENTER = 1024

const check = (name: string, f: () => void) => test(name, { skip: !built && 'not built yet: run ./build.sh' }, f)
const bytes = (s: string | Uint8Array) => (typeof s === 'string' ? new TextEncoder().encode(s) : s)
let wasmModule: WebAssembly.Module | undefined

/** A fresh game instance with a frame buffer, plus helpers that copy data in and out of wasm memory. */
function start(seed = 1n) {
  wasmModule ??= new WebAssembly.Module(readFileSync(new URL('../build/game.wasm', import.meta.url)))
  const b = new WebAssembly.Instance(wasmModule, {}).exports as unknown as Game & TestExports
  b.__wasm_call_ctors?.()
  const alloc = (size: number) => Number(b.blood_alloc(size || 1, 16)) >>> 0
  const pixels = alloc(PIXELS * 4)
  const game = b.app_open(WIDTH, HEIGHT, seed)
  /** Copies `parts` into wasm memory and calls `f` with an address and length for each. */
  const withBytes = <T>(parts: Uint8Array[], f: (...args: number[]) => T) => {
    const addresses = parts.map(part => {
      const address = alloc(part.length)
      new Uint8Array(b.memory.buffer, address, part.length).set(part)
      return address
    })
    const result = f(...parts.flatMap((part, i) => [addresses[i], part.length]))
    parts.forEach((part, i) => b.blood_free(addresses[i], part.length || 1))
    return result
  }
  return {
    b,
    game,
    load: (data: string | Uint8Array, name = 'test') =>
      withBytes([bytes(data), bytes(name)], (a, n, c, m) => b.app_load(game, a, n, c, m)),
    restore: (text: string | Uint8Array) => withBytes([bytes(text)], (a, n) => b.app_restore(game, a, n)),
    save() {
      const size = b.app_save(game, 0, 0)
      const address = alloc(size)
      b.app_save(game, address, size)
      const text = Buffer.from(new Uint8Array(b.memory.buffer, address, size)).toString()
      b.blood_free(address, size || 1)
      return text
    },
    frame: (keys = 0, dt = 1 / 60, x = 720, y = 405) => b.app_frame(game, dt, keys, x, y, pixels, PIXELS),
    colourCount: () => new Set(new Uint32Array(b.memory.buffer, pixels, PIXELS)).size,
    image: () => new Uint8Array(b.memory.buffer, pixels, PIXELS * 4).slice(),
    /** Allocates `size` zeroed samples, lets `f` fill them, and returns a copy. */
    samples(size: number, f: (address: number, size: number) => void) {
      const address = alloc(size * 4)
      new Float32Array(b.memory.buffer, address, size).fill(0)
      f(address, size)
      const result = new Float32Array(b.memory.buffer, address, size).slice()
      b.blood_free(address, size * 4)
      return result
    },
  }
}

/** Bundles files the way web/src/projects.ts does. */
const bundle = (files: Record<string, string>) =>
  Object.entries(files)
    .map(([path, text]) => `\x01${path}\n${text}`)
    .join('')

/** Loads a project, clicks through the menus, then lets the bot play for a few seconds. */
function play(data: string | Uint8Array, name?: string) {
  const g = start()
  const floors = g.load(data, name)
  for (let i = 0; i < 40; i++) g.frame(i % 3 ? 0 : ENTER)
  g.b.app_autoplay(g.game, 1n, 0, 1, 1)
  for (let i = 0; i < 240; i++) g.frame(i % 2 ? FIRE | UP : LEFT)
  return { g, floors }
}

/** Peak, RMS and whether every sample is finite. */
function measure(samples: Float32Array) {
  let peak = 0
  let sum = 0
  for (const v of samples) {
    peak = Math.max(peak, Math.abs(v))
    sum += v * v
  }
  return { peak, rms: Math.sqrt(sum / samples.length), finite: samples.every(Number.isFinite) }
}

check('malformed projects load without crashing', () => {
  const projects: Record<string, string | Uint8Array> & { empty: string } = {
    empty: '',
    'no path': 'function a() {}',
    'only a path': '\x01a.ts',
    'empty file': bundle({ 'a.ts': '' }),
    binary: Uint8Array.from({ length: 40000 }, (_, i) => (i * 7919) >> 3),
    'truncated UTF-8': Uint8Array.of(1, 97, 46, 116, 115, 10, 0xe2, 0x82, 10, 0xf0),
    'one long line': bundle({ 'a.js': 'function a(){' + 'if(x){y()}'.repeat(40000) + '}' }),
    'deep nesting': bundle({ 'a.js': 'function a() {' + '{'.repeat(60000) }),
    'extra closing braces': bundle({ 'a.js': code() + '}'.repeat(5000) + code(5) }),
    unterminated: bundle({
      'a.js': 'function a() { return "' + 'x'.repeat(5000),
      'b.js': 'function b() { /* ' + code(),
    }),
    'CRLF line endings': bundle({ 'a.ts': code().replaceAll('\n', '\r\n') }),
    unicode: bundle({ 'größe/日本語.ts': 'export function größe(ä) {\n  // 你好 👾\n  return "👾".repeat(ä)\n}\n' }),
    'long names': bundle({ ['a'.repeat(3000) + '.ts']: `function ${'b'.repeat(5000)}(a) {\n  return a\n}\n` }),
    'many files': bundle(
      Object.fromEntries(
        Array.from({ length: 1500 }, (_, i) => [
          `d${i % 90}/f${i}.ts`,
          `import { g${i + 1} } from '../d${(i + 1) % 90}/f${i + 1}'\nexport function g${i}() {\n  return g${i + 1}()\n}\n`,
        ]),
      ),
    ),
    'duplicate paths': bundle({ 'a.ts': code() }) + bundle({ 'a.ts': code() }),
  }
  for (const [name, data] of Object.entries(projects))
    try {
      play(data, name)
    } catch (e) {
      throw Error(name, { cause: e })
    }
  assert.equal(play(projects.empty).floors, 0)
  assert.ok(play(projects['many files']).floors > 0)
  play(bundle({ 'a.ts': code() }), '')
  play(bundle({ 'a.ts': code() }), '👾'.repeat(400))
})

check('a project truncated at any point still loads', () => {
  const dir = new URL('../../game/', import.meta.url)
  const files = ['monsters/monsters.blood', 'draw/menus.blood', 'draw/story.blood']
  const data = bytes(bundle(Object.fromEntries(files.map(name => [name, readFileSync(new URL(name, dir), 'utf8')]))))
  for (let i = 1; i < 60; i++) {
    const g = start()
    g.load(data.slice(0, Math.floor((data.length * i) / 60) + i))
    g.frame()
  }
})

check('draws a picture, and the same input draws the same picture', () => {
  const project = bundle({ 'src/a.ts': code(9), 'src/b.ts': code(6), 'lib/c.ts': code(12) })
  const [a, b] = [0, 1].map(() => play(project).g)
  assert.ok(a.colourCount() > 40)
  assert.deepEqual(a.image(), b.image())
})

check('bad frame times and pointer positions are handled', () => {
  const { g } = play(bundle({ 'a.ts': code(9) }))
  for (const dt of [0, -1, 5, NaN, Infinity])
    for (const position of [0, -1e9, 1e30, NaN, -Infinity]) g.frame(FIRE, dt, position, position)
  for (let i = 0; i < 60; i++) g.frame(FIRE)
  assert.ok(g.colourCount() > 40)
})

check('any saved text restores, and settings round-trip', () => {
  const saves = [
    '',
    '\n\n',
    'music',
    'music \n',
    'music 99999999999999999999\n',
    'music -4\n',
    'x'.repeat(1e5),
    Uint8Array.from({ length: 999 }, (_, i) => 255 - i),
  ]
  for (const text of saves) {
    const g = start()
    g.restore(text)
    g.frame()
    const saved = g.save()
    const other = start()
    other.restore(saved)
    assert.equal(other.save(), saved)
  }
  const g = start()
  g.restore('music 3\neffects 0\nshake 0\n')
  assert.deepEqual(
    [0, 1, 2].map(i => g.b.app_setting(g.game, i)),
    [3, 0, 0],
  )
})

check('exports write nothing into a buffer that is too small', () => {
  const g = start()
  const address = Number(g.b.blood_alloc(64, 16)) >>> 0
  const buffer = () => new Uint8Array(g.b.memory.buffer, address, 64)
  buffer().fill(7)
  assert.ok(g.b.app_save(g.game, address, 3) > 3)
  assert.ok(g.b.app_sound(0, address, 8) > 8)
  assert.ok(g.b.app_reverb(0, address, 8) > 8)
  assert.ok(buffer().every(x => x === 7))
})

check('every sound effect is audible, distinct, does not clip and fades out', () => {
  const g = start()
  const distinct = new Set()
  for (let i = 0; i < 30; i++) {
    const samples = g.samples(g.b.app_sound(i, 0, 0), (at, n) => g.b.app_sound(i, at, n))
    const { peak, rms, finite } = measure(samples)
    const last = samples.at(-1)!
    assert.ok(finite && peak <= 1 && rms > 0.03 && Math.abs(last) < 0.01, `sound ${i}: ${peak} ${rms} ${last}`)
    assert.ok(samples.length < 32000 * 10, `sound ${i} is longer than 10 seconds`)
    distinct.add(`${samples.length} ${peak} ${rms}`)
  }
  assert.equal(distinct.size, 30)
  const channels = [0, 1].map(side => g.samples(g.b.app_reverb(side, 0, 0), (at, n) => g.b.app_reverb(side, at, n)))
  for (const x of channels)
    assert.ok(measure(x).finite && measure(x.slice(-3200)).rms < measure(x.slice(0, 3200)).rms / 10)
  assert.notDeepEqual(channels[0], channels[1])
})

check('songs loop without a click, and all layers together stay in range', () => {
  const g = start()
  for (let song = 0; song < 4; song++) {
    const length = g.b.app_song_length(song)
    const mix = new Float32Array(length)
    for (let layer = 0; layer < (song ? 3 : 1); layer++) {
      const samples = g.samples(length, (at, n) => {
        for (let bar = 0; bar < 16; bar++) g.b.app_music(song, layer, bar, at, n)
      })
      const { rms, finite } = measure(samples)
      assert.ok(finite && rms > 0.02, `song ${song}, layer ${layer}: ${rms}`)
      let biggestStep = 0
      for (let i = 1; i < length; i++) biggestStep = Math.max(biggestStep, Math.abs(samples[i] - samples[i - 1]))
      assert.ok(Math.abs(samples[0] - samples[length - 1]) <= biggestStep, `song ${song}, layer ${layer} clicks`)
      for (let i = 0; i < length; i++) mix[i] += samples[i]
    }
    assert.ok(measure(mix).peak < 2, `song ${song}: ${measure(mix).peak}`)
  }
})
