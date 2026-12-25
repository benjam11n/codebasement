// The page's script with the real game in it. Needs web/game.wasm, which ./build.sh makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { built, open, code, file, github, sleep } from './fake_browser.ts'

type Page = Awaited<ReturnType<typeof open>>
const PLAN = 6, TITLE = 0, screen = 'blood.app_state(game, 11)'
const check = (name: string, f: () => Promise<void>) => test(name, { skip: !built && 'not built yet: run ./build.sh' }, f)
/** Into a run, past the story. */
async function go_down(p: Page) {
  await p.run('load(0)')
  await p.press('Enter')
  if (p.run('scene() === STORY')) { await p.tick(40); await p.press('Enter') }
  await p.until('scene() === RUN')
}
async function give_up(p: Page) {
  if (p.run('scene() === RUN')) await p.press('Escape')
  for (let i = 0; i < 4; i++) await p.press('KeyS')
  await p.press('Enter'); await p.press('Enter')
}
/** Opens a folder as if somebody had dropped it. */
const drop = (p: Page, name: string, files: [string, unknown][]) => { p.run('globalThis').given = files; return p.run(`local(() => given, '${name}')`) }

check('it opens with nothing but the title', async () => {
  const p = await open()
  assert.equal(p.run(screen), TITLE)
  assert.deepEqual(p.names(), ['one', 'two'])
  assert.equal(p.place.hash, '')
})

check('a folder is read, and what is not code is left out', async () => {
  const p = await open()
  await drop(p, 'mine', [['src/a.ts', file(code())], ['node_modules/x.js', file(code())], ['README.md', file('# hello')]])
  await p.until(`${screen} === ${PLAN}`)
  assert.equal(p.says(), 'mine: 1 files, ready')
  assert.deepEqual(p.names(), ['one', 'two', 'mine'])
  await drop(p, 'empty', [['README.md', file('# hello')]])
  assert.match(p.says(), /no code/)
  await drop(p, 'types', [['a.ts', file('export type A = 1\n')]])
  assert.match(p.says(), /no functions/)
  p.run("local(() => { throw Error('gone') }, 'broken')"); await p.tick(3)
  assert.match(p.says(), /could not read/)
})

check('a project is there as soon as it is chosen, so nothing can get in between', async () => {
  const p = await open()
  p.run('answer(1)')
  assert.equal(p.run(screen), PLAN)
  p.run('answer(1 | 1 << 8)')
  await p.press('Enter'); await p.tick(10)
  assert.equal(p.run('scene()'), p.run('STORY'))
})

check('only the last thing somebody asked for is opened', async () => {
  const p = await open()
  drop(p, 'slow', [['a.ts', file(code(), 80)]]); drop(p, 'fast', [['a.ts', file(code(), 5)]])
  await sleep(200); await p.tick(10)
  assert.deepEqual(p.names(), ['one', 'two', 'fast'])
  // Nor does anybody hear about what went wrong with the others.
  const lost = { size: 9, text: async () => { await sleep(80); throw Error('gone') } }
  drop(p, 'lost', [['a.ts', lost]]); drop(p, 'found', [['a.ts', file(code())]])
  await sleep(200); await p.tick(10)
  assert.equal(p.says(), 'found: 1 files, ready')
})

check('a download never ends a run, not even behind the settings', async () => {
  const p = await open()
  await go_down(p)
  drop(p, 'first', [['a.ts', file(code())]]); await sleep(20)
  drop(p, 'second', [['a.ts', file(code())]]); await sleep(20)
  await p.press('Escape'); await p.press('KeyS'); await p.press('KeyS'); await p.press('Enter')
  assert.equal(p.run(screen), 3)
  assert.equal(p.run('scene()'), p.run('WAITING'))
  await sleep(400); await p.tick(5)
  assert.equal(p.run(screen), 3)
  assert.match(p.says(), /second is here/)
  await p.press('Escape'); await give_up(p)
  await p.until("PROJECTS.length === 3")
  await sleep(400); await p.tick(5)
  assert.deepEqual(p.names(), ['one', 'two', 'second'])
})

check('GitHub: a project, a folder in it, and an address to pass on', async () => {
  const web = github({ 'ann/lib': { 'src/a.ts': code(), 'src/[id]/b.ts': code(6), 'test/a.test.ts': code() }, 'bob/lib': { 'a.ts': code(9) } })
  const p = await open({ web })
  p.run("follow('https://github.com/ann/lib')"); await p.until("location.hash === '#ann/lib'")
  assert.equal(p.run(screen), PLAN)
  p.run("follow('https://github.com/ann/lib/tree/main/src/%5Bid%5D')"); await p.until("location.hash !== '#ann/lib'")
  assert.equal(p.place.hash, '#ann/lib/tree/main/src/%5Bid%5D')
  assert.equal(p.says(), 'lib: 1 files, ready')
  // Files are named from that folder on.
  assert.match(p.run('new TextDecoder().decode(PROJECTS[2].data)'), /^\x01b\.ts\n/)
  // The same name, but somebody else's.
  p.run("follow('bob/lib')"); await p.until("location.hash === '#bob/lib'")
  assert.deepEqual(p.names(), ['one', 'two', 'lib', 'bob/lib'])
  // An example is not that project any more.
  p.run('answer(1 | 1 << 8)'); await p.tick(3); await sleep(20)
  assert.equal(p.place.hash, '')
  // What was passed on leads there.
  const q = await open({ web, hash: '#ann/lib/tree/main/src/%5Bid%5D' })
  await q.until(`${screen} === ${PLAN}`)
  assert.equal(q.names()[2], 'lib')
})

check('GitHub: it says what is wrong', async () => {
  const answers: [ReturnType<typeof github> | undefined, RegExp][] = [
    [github({}), /no public project/], [github({ 'a/b': 403 }), /too many questions/], [github({ 'a/b': 500 }), /did not answer/],
    [undefined, /online/], [github({ 'a/b': { 'README.md': 'x' } }), /no code/],
  ]
  for (const [web, says] of answers) {
    const p = await open({ web })
    p.run("follow('a/b')"); await sleep(10)
    assert.match(p.says(), says)
    assert.equal(p.run(screen), TITLE)
    assert.equal(p.place.hash, '')
  }
  const p = await open()
  p.run("follow('nonsense')")
  assert.match(p.says(), /should look like/)
  assert.equal((await open({ hash: '#%E0%A4%A' })).run(screen), TITLE)
})

check('the dialog: escape means no, and typing is not playing', async () => {
  const p = await open({ web: github({ 'a/b': { 'a.ts': code() } }) }), d = p.el('github')
  p.run('answer(3)'); p.el('repo').value = 'a/b'
  assert.ok(d.open)
  await p.press('KeyM')
  assert.equal(p.run('muted'), false)
  d.close('go'); await p.until("location.hash === '#a/b'")
  p.place.hash = ''
  p.run('answer(3)')
  // Escape closes it without a new answer.
  d.open = false; d.fire('close'); await sleep(150); await p.tick(3)
  assert.equal(p.place.hash, '')
  assert.equal(p.run(screen), PLAN)
})

check('silent stays silent', async () => {
  const p = await open()
  await p.press('KeyS')
  const [sound] = p.sounds
  const away = async () => { p.page.hidden = true; p.page.fire('visibilitychange'); await p.tick(2); assert.equal(sound.state, 'suspended'); p.page.hidden = false; p.page.fire('visibilitychange'); await p.tick(2) }
  await away()
  assert.equal(sound.state, 'running')
  await p.press('KeyM'); await away(); await p.press('KeyS')
  p.el('view').fire('pointerdown', { button: 0, clientX: 5, clientY: 5 })
  assert.equal(sound.state, 'suspended')
  assert.equal(p.run('master.gain.value'), 0)
  // Also the next time.
  const q = await open({ store: p.store })
  await q.press('KeyS')
  assert.equal(q.sounds.length, 0)
  await q.press('KeyM')
  assert.equal(q.sounds[0].state, 'running')
})

check('whoever looks away does not die for it', async () => {
  const p = await open()
  await go_down(p)
  p.world.fire('blur'); await p.tick(3)
  assert.equal(p.run('scene()'), p.run('WAITING'))
})

check('if the game falls over it starts again and remembers', async () => {
  const p = await open()
  await drop(p, 'mine', [['a.ts', file(code())]]); await p.until(`${screen} === ${PLAN}`)
  await p.press('KeyA'); await go_down(p)
  const trip = 'blood = { ...blood, app_frame: () => { throw new WebAssembly.RuntimeError("test") } }'
  p.run(trip); await p.tick(1); await p.until('game !== null')
  assert.equal(p.run(screen), TITLE)
  assert.deepEqual(p.names(), ['one', 'two', 'mine'])
  p.run('load(2)'); await p.until(`${screen} === ${PLAN}`)
  // Something that arrives while it is starting again still gets there.
  p.run(trip); p.tick(1); await drop(p, 'late', [['a.ts', file(code())]])
  await p.until(`${screen} === ${PLAN}`)
  assert.equal(p.names()[3], 'late')
})

check('a project that is too much for it is not kept', async () => {
  const p = await open()
  p.run('blood = { ...blood, app_load: () => { throw new WebAssembly.RuntimeError("test") } }')
  await drop(p, 'monster', [['a.ts', file(code())]])
  assert.match(p.says(), /too much/)
  assert.deepEqual(p.names(), ['one', 'two'])
  await drop(p, 'fine', [['a.ts', file(code())]])
  assert.equal(p.says(), 'fine: 1 files, ready')
})

check('a project that breaks it on the way from the menu is one crash, not two', async () => {
  const p = await open()
  p.run(`{ let asked = false; blood = { ...blood, app_load: () => { throw new WebAssembly.RuntimeError('test') },
    app_ask: g => { if (g === null) throw Error('nobody is there'); if (asked) return 0; asked = true; return ASK_LOAD } } }`)
  await p.tick(3); await p.until('game !== null')
  assert.equal(p.run('broken'), 1)
  assert.match(p.says(), /too much/)
})

check('somebody can switch tabs while it starts again', async () => {
  const p = await open()
  await p.press('KeyS')
  p.run('game = null')
  p.page.hidden = true; p.page.fire('visibilitychange')
  assert.equal(p.sounds[0].state, 'suspended')
  p.page.hidden = false; p.page.fire('visibilitychange')
  assert.equal(p.sounds[0].state, 'running')
})

check('settings are still there after a reload', async () => {
  const p = await open()
  p.run("lend([text('music 2\\neffects 9\\nshake 0\\n')], (a, n) => blood.app_restore(game, a, n)); save()")
  const q = await open({ store: p.store })
  assert.deepEqual([0, 1, 2].map(i => q.run(`blood.app_loud(game, ${i})`)), [2, 9, 0])
})

check('sounds are written, with a second copy of the game or without one', async () => {
  const broken = class { onmessage(_: unknown) {} postMessage(m: { id?: number }) { if (m.id) setTimeout(() => this.onmessage({ data: { failed: true } })) } }
  for (const Worker of [undefined, broken]) {
    const p = await open({ Worker })
    await p.until('heard.filter(Boolean).length + made.filter(Boolean).length === SOUNDS')
    await p.press('KeyS'); await p.until('playing !== null')
    assert.equal(p.run('waiting.size'), 0)
  }
})

check('menus are drawn half as often as a run', async () => {
  const p = await open(), count: { drawn: number } = p.run('globalThis')
  count.drawn = 0
  p.run('{ const f = blood.app_frame; blood = { ...blood, app_frame: (...a) => { globalThis.drawn++; return f(...a) } } }')
  await p.tick(60)
  assert.ok(count.drawn >= 28 && count.drawn <= 32, `${count.drawn}`)
  await go_down(p); count.drawn = 0; await p.tick(60)
  assert.equal(count.drawn, 60)
})

check('nothing is left behind, however often somebody plays and loads', async () => {
  const p = await open()
  const round = async () => { for (let i = 0; i < 12; i++) { await p.run(`load(${i % 2})`); p.run(`blood.app_watch(game, ${i}n, ${i % 4}, 1, 1)`); await p.tick(200, 34); p.run('save()') } }
  await round()
  const before = p.run('blood.memory.buffer.byteLength')
  await round(); await round()
  assert.equal(p.run('blood.memory.buffer.byteLength'), before)
  // A large one, again and again: it takes some room, but not every time.
  await p.run('load(0)'); await drop(p, 'large', [['a.ts', file(code(2000))]])
  const size = p.run('PROJECTS[2].data.length'), then = p.run('blood.memory.buffer.byteLength')
  for (let i = 0; i < 200; i++) await p.run('load(2)')
  assert.ok(p.run('blood.memory.buffer.byteLength') - then < size * 40)
})
