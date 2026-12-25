import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { stripTypeScriptTypes } from 'node:module'

const source = stripTypeScriptTypes(readFileSync(new URL('../src/projects.ts', import.meta.url), 'utf8'))
const { isCode, bundle, parseRepo, repoPath, pickFiles, MAX_FETCHED } = new Function(
  source + '\nreturn { isCode, bundle, parseRepo, repoPath, pickFiles, MAX_FETCHED }',
)()
const paths = (files: { path: string }[]) => files.map(f => f.path)

test('reads source files and skips generated ones', () => {
  // Same cases as pack/pack_tests.blood.
  for (const path of ['a.ts', 'src/x.blood', 'Main.PY', 'outer/a.go']) assert.ok(isCode(path), path)
  const skipped = [
    'a.d.ts',
    'a.min.js',
    'a_pb2.py',
    'node_modules/a.js',
    '.git/a.js',
    'src/.hidden.ts',
    'out/a.js',
    'a.png',
  ]
  for (const path of skipped) assert.ok(!isCode(path), path)
})

test('bundle drops control characters, generated and empty files', () => {
  const files = [
    ['a.ts', 'let a\x01 = 1'],
    ['b.ts', 'x'.repeat(900)],
    ['c.ts', ''],
  ]
  assert.deepEqual(bundle(files), { text: '\x01a.ts\nlet a = 1\n', files: 1 })
})

test('parses GitHub links', () => {
  const repo = (owner: string, name: string, branch = 'HEAD', folder = '') => ({ owner, name, branch, folder })
  assert.deepEqual(parseRepo('owner/name'), repo('owner', 'name'))
  assert.deepEqual(parseRepo(' https://github.com/a/b.git '), repo('a', 'b'))
  assert.deepEqual(parseRepo('github.com/a/b/tree/main/x/y/'), repo('a', 'b', 'main', 'x/y'))
  assert.deepEqual(parseRepo('https://github.com/a/b/blob/main/x/y.ts#L3'), repo('a', 'b', 'main', 'x'))
  assert.deepEqual(parseRepo('https://github.com/a/b/issues/3?x=1'), repo('a', 'b'))
  assert.deepEqual(parseRepo('https://github.com/a/b/tree/main/app/%5Bslug%5D'), repo('a', 'b', 'main', 'app/[slug]'))
  for (const s of ['', 'hello', 'https://example.com/a/b/c', '%E0%A4%A']) assert.equal(parseRepo(s), null)
})

test('repoPath round-trips through parseRepo', () => {
  for (const s of ['a/b', 'a/b/tree/main', 'a/b/tree/v1.0/x/y', 'a/b/tree/main/app/%5Bslug%5D/50%25%20%23'])
    assert.deepEqual(parseRepo(repoPath(parseRepo(s))), parseRepo(s))
  assert.equal(repoPath(parseRepo('https://github.com/a/b')), 'a/b')
})

test('pickFiles puts source before tests and caps the count', () => {
  const blob = (path: string, size = 10) => ({ type: 'blob', path, size })
  const tree = [
    blob('test/a.ts'),
    blob('src/deep/b.ts'),
    blob('src/c.ts'),
    blob('src/d.ts', 99),
    blob('src/huge.ts', 1e6),
    blob('README.md'),
    { type: 'tree', path: 'src' },
  ]
  assert.deepEqual(paths(pickFiles(tree, '')), ['src/d.ts', 'src/c.ts', 'src/deep/b.ts', 'test/a.ts'])
  assert.deepEqual(paths(pickFiles(tree, 'src/deep')), ['src/deep/b.ts'])
  const many = Array.from({ length: 999 }, (_, i) => blob(`s/${i}.ts`))
  assert.equal(pickFiles(many, '').length, MAX_FETCHED)
})
