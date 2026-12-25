// The built game, called the way the page calls it. Needs web/game.wasm, which ./build.sh makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { built, code } from './fake_browser.ts'

const PW = 480, PH = 270, UP = 32, LEFT = 1, FIRE = 8, ENTER = 1024, bytes = (s: string | Uint8Array) => typeof s === 'string' ? new TextEncoder().encode(s) : s
const load = () => new WebAssembly.Module(readFileSync(new URL('game.wasm', import.meta.url)))
let wasm: WebAssembly.Module | undefined
const check = (name: string, f: () => void) => test(name, { skip: !built && 'not built yet: run ./build.sh' }, f)

/** A game with a picture to draw into. */
function start(seed = 1n) {
  const b = new WebAssembly.Instance(wasm ??= load(), {}).exports as unknown as Game & Probe
  b.__wasm_call_ctors?.()
  const room = (n: number) => Number(b.blood_alloc(n || 1, 16)) >>> 0, picture = room(PW * PH * 4), game = b.app_open(PW, PH, seed)
  const lend = <T>(parts: Uint8Array[], f: (...at: number[]) => T) => {
    const at = parts.map(p => { const a = room(p.length); new Uint8Array(b.memory.buffer, a, p.length).set(p); return a })
    const out = f(...parts.flatMap((p, i) => [at[i], p.length]))
    parts.forEach((p, i) => b.blood_free(at[i], p.length || 1))
    return out
  }
  return {
    b, game,
    load: (data: string | Uint8Array, name = 'it') => lend([bytes(data), bytes(name)], (a, n, c, m) => b.app_load(game, a, n, c, m)),
    restore: (s: string | Uint8Array) => lend([bytes(s)], (a, n) => b.app_restore(game, a, n)),
    save() { const n = b.app_save(game, 0, 0), at = room(n); b.app_save(game, at, n); const s = Buffer.from(new Uint8Array(b.memory.buffer, at, n)).toString(); b.blood_free(at, n || 1); return s },
    frame: (keys = 0, dt = 1 / 60, x = 720, y = 405) => b.app_frame(game, dt, keys, x, y, picture, PW * PH),
    colours: () => new Set(new Uint32Array(b.memory.buffer, picture, PW * PH)).size,
    seen: () => new Uint8Array(b.memory.buffer, picture, PW * PH * 4).slice(),
    samples(n: number, f: (at: number, n: number) => void) { const at = room(n * 4); new Float32Array(b.memory.buffer, at, n).fill(0); f(at, n); const out = new Float32Array(b.memory.buffer, at, n).slice(); b.blood_free(at, n * 4); return out },
  }
}
const files = (all: Record<string, string>) => Object.entries(all).map(([path, s]) => `\x01${path}\n${s}`).join('')
/** Loads and plays a little of whatever it is. */
function play(data: string | Uint8Array, name?: string) {
  const g = start(), floors = g.load(data, name)
  for (let i = 0; i < 40; i++) g.frame(i % 3 ? 0 : ENTER)
  g.b.app_watch(g.game, 1n, 0, 1, 1)
  for (let i = 0; i < 240; i++) g.frame(i % 2 ? FIRE | UP : LEFT)
  return { g, floors }
}
/** The highest value, the loudness, and whether all of it is a number. */
function listen(x: Float32Array) { let top = 0, sum = 0; for (const v of x) { top = Math.max(top, Math.abs(v)); sum += v * v } return { top, loud: Math.sqrt(sum / x.length), fine: x.every(Number.isFinite) } }

check('nothing that somebody could open stops it', () => {
  const odd: Record<string, string | Uint8Array> & { nothing: string } = {
    nothing: '', 'no path': 'function a() {}', 'only a path': '\x01a.ts', 'empty file': files({ 'a.ts': '' }),
    'not text': Uint8Array.from({ length: 40000 }, (_, i) => i * 7919 >> 3), 'half a letter': Uint8Array.of(1, 97, 46, 116, 115, 10, 0xe2, 0x82, 10, 0xf0),
    'one long line': files({ 'a.js': 'function a(){' + 'if(x){y()}'.repeat(40000) + '}' }),
    'deep': files({ 'a.js': 'function a() {' + '{'.repeat(60000) }), 'closed too often': files({ 'a.js': code() + '}'.repeat(5000) + code(5) }),
    'no end': files({ 'a.js': 'function a() { return "' + 'x'.repeat(5000), 'b.js': 'function b() { /* ' + code() }),
    windows: files({ 'a.ts': code().replaceAll('\n', '\r\n') }), 'everywhere': files({ 'größe/日本語.ts': 'export function größe(ä) {\n  // 你好 👾\n  return "👾".repeat(ä)\n}\n' }),
    'long names': files({ ['a'.repeat(3000) + '.ts']: `function ${'b'.repeat(5000)}(a) {\n  return a\n}\n` }),
    'many files': files(Object.fromEntries(Array.from({ length: 1500 }, (_, i) => [`d${i % 90}/f${i}.ts`, `import { g${i + 1} } from '../d${(i + 1) % 90}/f${i + 1}'\nexport function g${i}() {\n  return g${i + 1}()\n}\n`]))),
    'the same twice': files({ 'a.ts': code() }) + files({ 'a.ts': code() }),
  }
  for (const [name, data] of Object.entries(odd)) try { play(data, name) } catch (e) { throw Error(name, { cause: e }) }
  assert.equal(play(odd.nothing).floors, 0)
  assert.ok(play(odd['many files']).floors > 0)
  play(files({ 'a.ts': code() }), '')
  play(files({ 'a.ts': code() }), '👾'.repeat(400))
})

check('a project cut off anywhere still loads', () => {
  const dir = new URL('../game/', import.meta.url)
  const all = bytes(files(Object.fromEntries(readdirSync(dir).filter(f => /^(beast|menu|tale)\.blood$/.test(f)).map(f => [f, readFileSync(new URL(f, dir), 'utf8')]))))
  for (let i = 1; i < 60; i++) { const g = start(); g.load(all.slice(0, Math.floor(all.length * i / 60) + i)); g.frame() }
})

check('it draws, and the same keys make the same pictures', () => {
  const [a, b] = [0, 1].map(() => play(files({ 'src/a.ts': code(9), 'src/b.ts': code(6), 'lib/c.ts': code(12) })).g)
  assert.ok(a.colours() > 40)
  assert.deepEqual(a.seen(), b.seen())
})

check('an odd clock or mouse does not hurt', () => {
  const { g } = play(files({ 'a.ts': code(9) }))
  for (const dt of [0, -1, 5, NaN, Infinity]) for (const at of [0, -1e9, 1e30, NaN, -Infinity]) g.frame(FIRE, dt, at, at)
  for (let i = 0; i < 60; i++) g.frame(FIRE)
  assert.ok(g.colours() > 40)
})

check('any save can be opened, and settings come back', () => {
  for (const s of ['', '\n\n', 'music', 'music \n', 'music 99999999999999999999\n', 'music -4\n', 'x'.repeat(1e5), Uint8Array.from({ length: 999 }, (_, i) => 255 - i)]) {
    const g = start(); g.restore(s); g.frame()
    const kept = g.save(), again = start(); again.restore(kept)
    assert.equal(again.save(), kept)
  }
  const g = start(); g.restore('music 3\neffects 0\nshake 0\n')
  assert.deepEqual([0, 1, 2].map(i => g.b.app_loud(g.game, i)), [3, 0, 0])
})

check('a place that is too short gets nothing', () => {
  const g = start(), at = Number(g.b.blood_alloc(64, 16)) >>> 0, there = () => new Uint8Array(g.b.memory.buffer, at, 64)
  there().fill(7)
  assert.ok(g.b.app_save(g.game, at, 3) > 3)
  assert.ok(g.b.app_sound(0, at, 8) > 8)
  assert.ok(g.b.app_echo(0, at, 8) > 8)
  assert.ok(there().every(x => x === 7))
})

check('every sound can be heard, does not clip hard and ends quietly', () => {
  const g = start(), all = new Set()
  for (let i = 0; i < 30; i++) {
    const x = g.samples(g.b.app_sound(i, 0, 0), (at, n) => g.b.app_sound(i, at, n)), { top, loud, fine } = listen(x)
    assert.ok(fine && top <= 1 && loud > .03 && Math.abs(x.at(-1)!) < .01, `sound ${i}: ${top} ${loud} ${x.at(-1)}`)
    assert.ok(x.length < 32000 * 10, `sound ${i} is long`)
    all.add(`${x.length} ${top} ${loud}`)
  }
  assert.equal(all.size, 30)
  const ears = [0, 1].map(side => g.samples(g.b.app_echo(side, 0, 0), (at, n) => g.b.app_echo(side, at, n)))
  for (const x of ears) assert.ok(listen(x).fine && listen(x.slice(-3200)).loud < listen(x.slice(0, 3200)).loud / 10)
  assert.notDeepEqual(ears[0], ears[1])
})

check('songs go round without a click, and all layers together are not too loud', () => {
  const g = start()
  for (let song = 0; song < 4; song++) {
    const n = g.b.app_round(song), sum = new Float32Array(n)
    for (let layer = 0; layer < (song ? 3 : 1); layer++) {
      const x = g.samples(n, (at, n) => { for (let bar = 0; bar < 16; bar++) g.b.app_music(song, layer, bar, at, n) }), { loud, fine } = listen(x)
      assert.ok(fine && loud > .02, `song ${song}, layer ${layer}: ${loud}`)
      let jump = 0
      for (let i = 1; i < n; i++) jump = Math.max(jump, Math.abs(x[i] - x[i - 1]))
      assert.ok(Math.abs(x[0] - x[n - 1]) <= jump, `song ${song}, layer ${layer} clicks`)
      for (let i = 0; i < n; i++) sum[i] += x[i]
    }
    assert.ok(listen(sum).top < 2, `song ${song}: ${listen(sum).top}`)
  }
})
