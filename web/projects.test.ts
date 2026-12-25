// node --test web/*.test.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const source = stripTypeScriptTypes(readFileSync(new URL('projects.ts', import.meta.url), 'utf8'))
const { wanted, bundle, lead, trail, choose, MOST_FETCHED } = new Function(source + '\nreturn { wanted, bundle, lead, trail, choose, MOST_FETCHED }')()

test('only code that somebody wrote', () => {
  // The same names as in pack/pack_tests.blood.
  for (const p of ['a.ts', 'src/x.blood', 'Main.PY', 'outer/a.go']) assert.ok(wanted(p), p)
  for (const p of ['a.d.ts', 'a.min.js', 'a_pb2.py', 'node_modules/a.js', '.git/a.js', 'src/.hidden.ts', 'out/a.js', 'a.png']) assert.ok(!wanted(p), p)
  assert.deepEqual(bundle([['a.ts', 'let a\x01 = 1'], ['b.ts', 'x'.repeat(900)], ['c.ts', '']]), { text: '\x01a.ts\nlet a = 1\n', files: 1 })
})

test('links', () => {
  const at = (owner: string, name: string, branch = 'HEAD', folder = '') => ({ owner, name, branch, folder })
  assert.deepEqual(lead('owner/name'), at('owner', 'name'))
  assert.deepEqual(lead(' https://github.com/a/b.git '), at('a', 'b'))
  assert.deepEqual(lead('github.com/a/b/tree/main/x/y/'), at('a', 'b', 'main', 'x/y'))
  assert.deepEqual(lead('https://github.com/a/b/blob/main/x/y.ts#L3'), at('a', 'b', 'main', 'x'))
  assert.deepEqual(lead('https://github.com/a/b/issues/3?x=1'), at('a', 'b'))
  assert.deepEqual(lead('https://github.com/a/b/tree/main/app/%5Bslug%5D'), at('a', 'b', 'main', 'app/[slug]'))
  for (const s of ['', 'hello', 'https://example.com/a/b/c', '%E0%A4%A']) assert.equal(lead(s), null)
})

test('an address leads back to where it came from', () => {
  for (const s of ['a/b', 'a/b/tree/main', 'a/b/tree/v1.0/x/y', 'a/b/tree/main/app/%5Bslug%5D/50%25%20%23']) assert.deepEqual(lead(trail(lead(s))), lead(s))
  assert.equal(trail(lead('https://github.com/a/b')), 'a/b')
})

test('the project itself comes before its tests', () => {
  const blob = (path: string, size = 10) => ({ type: 'blob', path, size })
  const tree = [blob('test/a.ts'), blob('src/deep/b.ts'), blob('src/c.ts'), blob('src/d.ts', 99), blob('src/huge.ts', 1e6), blob('README.md'), { type: 'tree', path: 'src' }]
  assert.deepEqual(choose(tree, '').map((f: { path: string }) => f.path), ['src/d.ts', 'src/c.ts', 'src/deep/b.ts', 'test/a.ts'])
  assert.deepEqual(choose(tree, 'src/deep').map((f: { path: string }) => f.path), ['src/deep/b.ts'])
  assert.equal(choose(Array.from({ length: 999 }, (_, i) => blob(`s/${i}.ts`)), '').length, MOST_FETCHED)
})
