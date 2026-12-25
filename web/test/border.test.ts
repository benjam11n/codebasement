// Values that the web code and the Blood code each define must match, and the page may only call what the wasm exports.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'
import { built, SCRIPTS } from './fake_browser.ts'

const read = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8')
/** All page scripts, joined the way the packer joins them. */
const page = SCRIPTS.map(name => read('../src/' + name.replace(/\.js$/, '.ts'))).join('\n')
const projects = read('../src/projects.ts')
const pack = read('../../pack/pack.blood')

/** Every match of `pattern` as an object, keyed by the first group with the second group as value. */
const matches = (text: string, pattern: RegExp): Record<string, string> =>
  Object.fromEntries([...text.matchAll(pattern)].map(m => [m[1], m[2]]))

test('key, sound and request flags match the game', () => {
  const game = matches(
    read('../../game/page/shared_values.blood') + read('../../game/app.blood'),
    /^pub const ([A-Z_]+): u32 = (\d+)$/gm,
  )
  const shared = page.slice(page.indexOf('// Bit flags shared with'), page.indexOf('// End of shared values.'))
  const web = matches(shared, /([A-Z_]+) = (\d+)/g)
  assert.ok(Object.keys(web).length > 40)
  for (const [name, value] of Object.entries(web)) assert.equal(value, game[name], name)
  // The page must handle every request and every shot direction. It may ignore some sounds.
  for (const name of Object.keys(game))
    if (/^(ASK|SHOOT)_/.test(name)) assert.ok(name in web, `page.ts is missing ${name}`)
})

test('every top-level name in the page scripts is used', () => {
  // The scripts share one scope, so linters can't see a name used in another file.
  for (const [, name] of page.matchAll(/^(?:async function|function|const|let|class) (\w+)/gm))
    assert.ok(page.match(new RegExp(`\\b${name}\\b`, 'g'))!.length > 1, `${name} is never used`)
})

test('the page and the packer read the same files', () => {
  const lists: Record<string, string[]> = new Function(
    stripTypeScriptTypes(projects) + '\nreturn { CODE_EXTENSIONS, SKIPPED_FOLDERS, GENERATED_MARKERS }',
  )()
  for (const [name, web] of Object.entries(lists)) {
    const [, blood] = pack.match(new RegExp(`^const ${name}: \\[str; \\d+\\] = \\[([^\\]]*)\\]`, 'm'))!
    assert.deepEqual([...blood.matchAll(/"([^"]*)"/g)].map(m => m[1]).sort(), [...web].sort(), name)
  }
  const bloodLimits = matches(pack, /^const ([A-Z_]+): u64 = (\d+)$/gm)
  const webLimits = matches(projects, /([A-Z_]+) = (\d+)/g)
  for (const name of ['MAX_FILE_BYTES', 'MAX_PROJECT_BYTES', 'MAX_AVERAGE_LINE'])
    assert.equal(webLimits[name], bloodLimits[name], name)
})

test('the page only calls functions the wasm exports', { skip: !built && 'not built yet: run ./build.sh' }, () => {
  const exports = new WebAssembly.Instance(
    new WebAssembly.Module(readFileSync(new URL('../build/game.wasm', import.meta.url))),
  ).exports as unknown as Game
  const called = new Set([...page.matchAll(/\bb(?:lood)?\.(app_\w+)/g)].map(m => m[1]))
  for (const name of called) assert.equal(typeof exports[name as keyof Game], 'function', name)
  // Every export in exports.blood is used by the page.
  for (const [, name] of read('../../game/page/exports.blood').matchAll(/@export\("(\w+)"\)/g))
    assert.ok(called.has(name), `nothing calls ${name}`)
  const sounds = Number(page.match(/SOUNDS = (\d+)/)![1])
  assert.ok(exports.app_sound(sounds - 1, 0, 0) > 0)
  assert.equal(exports.app_sound(sounds, 0, 0), 0)
})
