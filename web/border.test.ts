// What is written down twice, once for the page and once for the game, has to be the same. So does what the one calls and the other has.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { built } from './fake_browser.ts'

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
const page = read('page.ts'), projects = read('projects.ts'), pack = read('../pack/pack.blood')
/** All that `pattern` finds, as an object: its first group is the name, its second one the value. */
const all = (text: string, pattern: RegExp): Record<string, string> => Object.fromEntries([...text.matchAll(pattern)].map(m => [m[1], m[2]]))

test('keys, sounds and requests have the same numbers', () => {
  const theirs = all(read('../game/input.blood') + read('../game/app.blood'), /^pub const ([A-Z_]+): u32 = (\d+)$/gm)
  const ours = all(page.slice(page.indexOf('// These are the numbers of'), page.indexOf('// Until here.')), /([A-Z_]+) = (\d+)/g)
  assert.ok(Object.keys(ours).length > 40)
  for (const [name, n] of Object.entries(ours)) assert.equal(n, theirs[name], name)
  // The page has to know every key and every request. It may not care about a sound.
  for (const name of Object.keys(theirs)) if (/^(ASK|SHOOT)_/.test(name)) assert.ok(name in ours, `page.ts does not know ${name}`)
})

test('the same files count as code, in the page and in ./codebasement', () => {
  const lists: Record<string, string[]> = new Function(stripTypeScriptTypes(projects) + '\nreturn { CODE, SKIP, MADE }')()
  for (const [name, ours] of Object.entries(lists)) {
    const [, theirs] = pack.match(new RegExp(`^const ${name}: \\[str; \\d+\\] = \\[([^\\]]*)\\]`, 'm'))!
    assert.deepEqual([...theirs.matchAll(/"([^"]*)"/g)].map(m => m[1]).sort(), [...ours].sort(), name)
  }
  const numbers = all(pack, /^const ([A-Z_]+): u64 = (\d+)$/gm), mine = all(projects, /([A-Z_]+) = (\d+)/g)
  for (const name of ['LARGEST', 'MOST', 'LONG_LINE']) assert.equal(mine[name], numbers[name], name)
})

test('the page calls nothing that the game does not have', { skip: !built && 'not built yet: run ./build.sh' }, async () => {
  const game = new WebAssembly.Instance(new WebAssembly.Module(readFileSync(new URL('game.wasm', import.meta.url)))).exports as unknown as Game
  const called = new Set([...page.matchAll(/\bb(?:lood)?\.(app_\w+)/g)].map(m => m[1]))
  for (const f of called) assert.equal(typeof game[f as keyof Game], 'function', f)
  // And what is in web.blood is there for the page.
  for (const [, f] of read('../game/web.blood').matchAll(/@export\("(\w+)"\)/g)) assert.ok(called.has(f), `nothing calls ${f}`)
  const sounds = Number(page.match(/SOUNDS = (\d+)/)![1])
  assert.ok(game.app_sound(sounds - 1, 0, 0) > 0)
  assert.equal(game.app_sound(sounds, 0, 0), 0)
})
