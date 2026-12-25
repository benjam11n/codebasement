// Runs the built page script with the real game. Needs web/game.wasm and web/build/, which ./build.sh makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { built, open, code, file, github, sleep } from './fake_browser.ts'

type Page = Awaited<ReturnType<typeof open>>
/** The current menu, from game/probe.blood. */
const MENU = 'blood.app_menu(game)'
const TITLE = 0
const SETTINGS = 3
const PLAN = 6

const check = (name: string, f: () => Promise<void>) =>
  test(name, { skip: !built && 'not built yet: run ./build.sh' }, f)

/** Starts a run and skips the intro story. */
async function startRun(p: Page) {
  await p.run('load(0)')
  await p.press('Enter')
  if (p.run('scene() === STORY')) {
    await p.tick(40)
    await p.press('Enter')
  }
  await p.until('scene() === RUN')
}

/** Picks "give up" in the pause menu. */
async function giveUp(p: Page) {
  if (p.run('scene() === RUN')) await p.press('Escape')
  for (let i = 0; i < 4; i++) await p.press('KeyS')
  await p.press('Enter')
  await p.press('Enter')
}

/** Opens files as if a folder had been dropped on the page. */
const drop = (p: Page, name: string, files: [string, unknown][]) => {
  p.run('globalThis').dropped = files
  return p.run(`openFolder(() => dropped, '${name}')`)
}

check('starts on the title screen with the sample projects', async () => {
  const p = await open()
  assert.equal(p.run(MENU), TITLE)
  assert.deepEqual(p.names(), ['one', 'two'])
  assert.equal(p.location.hash, '')
})

check('a dropped folder loads only its code', async () => {
  const p = await open()
  await drop(p, 'mine', [
    ['src/a.ts', file(code())],
    ['node_modules/x.js', file(code())],
    ['README.md', file('# hello')],
  ])
  await p.until(`${MENU} === ${PLAN}`)
  assert.equal(p.toast(), 'mine: 1 files, ready')
  assert.deepEqual(p.names(), ['one', 'two', 'mine'])
  await drop(p, 'empty', [['README.md', file('# hello')]])
  assert.match(p.toast(), /no code/)
  await drop(p, 'types', [['a.ts', file('export type A = 1\n')]])
  assert.match(p.toast(), /no functions/)
  p.run("openFolder(() => { throw Error('gone') }, 'broken')")
  await p.tick(3)
  assert.match(p.toast(), /could not read/)
})

check('choosing a project loads it in the same frame', async () => {
  const p = await open()
  p.run('handleAsk(1)')
  assert.equal(p.run(MENU), PLAN)
  p.run('handleAsk(1 | 1 << 8)')
  await p.press('Enter')
  await p.tick(10)
  assert.equal(p.run('scene()'), p.run('STORY'))
})

check('only the latest of overlapping loads wins', async () => {
  const p = await open()
  drop(p, 'slow', [['a.ts', file(code(), 80)]])
  drop(p, 'fast', [['a.ts', file(code(), 5)]])
  await sleep(200)
  await p.tick(10)
  assert.deepEqual(p.names(), ['one', 'two', 'fast'])
  // Errors from superseded loads are not shown either.
  const failing = {
    size: 9,
    text: async () => {
      await sleep(80)
      throw Error('gone')
    },
  }
  drop(p, 'failing', [['a.ts', failing]])
  drop(p, 'found', [['a.ts', file(code())]])
  await sleep(200)
  await p.tick(10)
  assert.equal(p.toast(), 'found: 1 files, ready')
})

check('a finished load does not interrupt a run, even in the settings menu', async () => {
  const p = await open()
  await startRun(p)
  drop(p, 'first', [['a.ts', file(code())]])
  await sleep(20)
  drop(p, 'second', [['a.ts', file(code())]])
  await sleep(20)
  await p.press('Escape')
  await p.press('KeyS')
  await p.press('KeyS')
  await p.press('Enter')
  assert.equal(p.run(MENU), SETTINGS)
  assert.equal(p.run('scene()'), p.run('WAITING'))
  await sleep(400)
  await p.tick(5)
  assert.equal(p.run(MENU), SETTINGS)
  assert.match(p.toast(), /second is here/)
  await p.press('Escape')
  await giveUp(p)
  await p.until('PROJECTS.length === 3')
  await sleep(400)
  await p.tick(5)
  assert.deepEqual(p.names(), ['one', 'two', 'second'])
})

check('GitHub repos and folders load and update the address', async () => {
  const fetch = github({
    'ann/lib': { 'src/a.ts': code(), 'src/[id]/b.ts': code(6), 'test/a.test.ts': code() },
    'bob/lib': { 'a.ts': code(9) },
  })
  const p = await open({ fetch })
  p.run("openRepo('https://github.com/ann/lib')")
  await p.until("location.hash === '#ann/lib'")
  assert.equal(p.run(MENU), PLAN)
  p.run("openRepo('https://github.com/ann/lib/tree/main/src/%5Bid%5D')")
  await p.until("location.hash !== '#ann/lib'")
  assert.equal(p.location.hash, '#ann/lib/tree/main/src/%5Bid%5D')
  assert.equal(p.toast(), 'lib: 1 files, ready')
  // Paths are relative to the chosen folder.
  assert.ok(p.run('new TextDecoder().decode(PROJECTS[2].data)').startsWith('\x01b.ts\n'))
  // A second repo with the same name is labelled with its owner.
  p.run("openRepo('bob/lib')")
  await p.until("location.hash === '#bob/lib'")
  assert.deepEqual(p.names(), ['one', 'two', 'lib', 'bob/lib'])
  // Choosing a sample project clears the address.
  p.run('handleAsk(1 | 1 << 8)')
  await p.tick(3)
  await sleep(20)
  assert.equal(p.location.hash, '')
  // Opening the page with the address loads that folder.
  const q = await open({ fetch, hash: '#ann/lib/tree/main/src/%5Bid%5D' })
  await q.until(`${MENU} === ${PLAN}`)
  assert.equal(q.names()[2], 'lib')
})

check('GitHub errors are shown', async () => {
  const cases: [ReturnType<typeof github> | undefined, RegExp][] = [
    [github({}), /no public project/],
    [github({ 'a/b': 403 }), /too many questions/],
    [github({ 'a/b': 500 }), /did not answer/],
    [undefined, /online/],
    [github({ 'a/b': { 'README.md': 'x' } }), /no code/],
  ]
  for (const [fetch, message] of cases) {
    const p = await open({ fetch })
    p.run("openRepo('a/b')")
    await sleep(10)
    assert.match(p.toast(), message)
    assert.equal(p.run(MENU), TITLE)
    assert.equal(p.location.hash, '')
  }
  const p = await open()
  p.run("openRepo('nonsense')")
  assert.match(p.toast(), /should look like/)
  assert.equal((await open({ hash: '#%E0%A4%A' })).run(MENU), TITLE)
})

check('the GitHub dialog ignores game keys and Escape cancels it', async () => {
  const p = await open({ fetch: github({ 'a/b': { 'a.ts': code() } }) })
  const dialog = p.el('github')
  p.run('handleAsk(3)')
  p.el('repo').value = 'a/b'
  assert.ok(dialog.open)
  await p.press('KeyM')
  assert.equal(p.run('muted'), false)
  dialog.close('go')
  await p.until("location.hash === '#a/b'")
  p.location.hash = ''
  p.run('handleAsk(3)')
  // Escape closes the dialog without setting a return value.
  dialog.open = false
  dialog.fire('close')
  await sleep(150)
  await p.tick(3)
  assert.equal(p.location.hash, '')
  assert.equal(p.run(MENU), PLAN)
})

check('mute survives tab switches, clicks and reloads', async () => {
  const p = await open()
  await p.press('KeyS')
  const [audio] = p.audioContexts
  const switchTabs = async () => {
    p.document.hidden = true
    p.document.fire('visibilitychange')
    await p.tick(2)
    assert.equal(audio.state, 'suspended')
    p.document.hidden = false
    p.document.fire('visibilitychange')
    await p.tick(2)
  }
  await switchTabs()
  assert.equal(audio.state, 'running')
  await p.press('KeyM')
  await switchTabs()
  await p.press('KeyS')
  p.el('view').fire('pointerdown', { button: 0, clientX: 5, clientY: 5 })
  assert.equal(audio.state, 'suspended')
  assert.equal(p.run('master.gain.value'), 0)
  const q = await open({ storage: p.storage })
  await q.press('KeyS')
  assert.equal(q.audioContexts.length, 0)
  await q.press('KeyM')
  assert.equal(q.audioContexts[0].state, 'running')
})

check('losing focus pauses the run', async () => {
  const p = await open()
  await startRun(p)
  p.window.fire('blur')
  await p.tick(3)
  assert.equal(p.run('scene()'), p.run('WAITING'))
})

check('a wasm crash restarts the game and keeps loaded projects', async () => {
  const p = await open()
  await drop(p, 'mine', [['a.ts', file(code())]])
  await p.until(`${MENU} === ${PLAN}`)
  await p.press('KeyA')
  await startRun(p)
  const crash = 'blood = { ...blood, app_frame: () => { throw new WebAssembly.RuntimeError("test") } }'
  p.run(crash)
  await p.tick(1)
  await p.until('game !== null')
  assert.equal(p.run(MENU), TITLE)
  assert.deepEqual(p.names(), ['one', 'two', 'mine'])
  p.run('load(2)')
  await p.until(`${MENU} === ${PLAN}`)
  // A load that finishes during the restart still arrives.
  p.run(crash)
  p.tick(1)
  await drop(p, 'late', [['a.ts', file(code())]])
  await p.until(`${MENU} === ${PLAN}`)
  assert.equal(p.names()[3], 'late')
})

check('a project that crashes the game on load is dropped', async () => {
  const p = await open()
  p.run('blood = { ...blood, app_load: () => { throw new WebAssembly.RuntimeError("test") } }')
  await drop(p, 'huge', [['a.ts', file(code())]])
  assert.match(p.toast(), /too much/)
  assert.deepEqual(p.names(), ['one', 'two'])
  await drop(p, 'fine', [['a.ts', file(code())]])
  assert.equal(p.toast(), 'fine: 1 files, ready')
})

check('a crash while loading from the menu counts once', async () => {
  const p = await open()
  p.run(`{ let asked = false; blood = { ...blood, app_load: () => { throw new WebAssembly.RuntimeError('test') },
    app_ask: g => { if (g === null) throw Error('no game'); if (asked) return 0; asked = true; return ASK_LOAD } } }`)
  await p.tick(3)
  await p.until('game !== null')
  assert.equal(p.run('crashes'), 1)
  assert.match(p.toast(), /too much/)
})

check('switching tabs works while the game restarts', async () => {
  const p = await open()
  await p.press('KeyS')
  p.run('game = null')
  p.document.hidden = true
  p.document.fire('visibilitychange')
  assert.equal(p.audioContexts[0].state, 'suspended')
  p.document.hidden = false
  p.document.fire('visibilitychange')
  assert.equal(p.audioContexts[0].state, 'running')
})

check('settings survive a reload', async () => {
  const p = await open()
  p.run("withBytes([utf8('music 2\\neffects 9\\nshake 0\\n')], (a, n) => blood.app_restore(game, a, n)); save()")
  const q = await open({ storage: p.storage })
  assert.deepEqual(
    [0, 1, 2].map(i => q.run(`blood.app_setting(game, ${i})`)),
    [2, 9, 0],
  )
})

check('sounds are rendered with or without a working worker', async () => {
  const BrokenWorker = class {
    onmessage: (event: unknown) => void = () => {}
    postMessage(m: { id?: number }) {
      if (m.id) setTimeout(() => this.onmessage({ data: { failed: true } }))
    }
  }
  for (const Worker of [undefined, BrokenWorker]) {
    const p = await open({ Worker })
    await p.until('soundData.filter(Boolean).length + soundBuffers.filter(Boolean).length === SOUNDS')
    await p.press('KeyS')
    await p.until('playing !== null')
    assert.equal(p.run('pending.size'), 0)
  }
})

check('menus render at half the frame rate of a run', async () => {
  const p = await open()
  const counter: { frames: number } = p.run('globalThis')
  counter.frames = 0
  p.run(
    '{ const f = blood.app_frame; blood = { ...blood, app_frame: (...a) => { globalThis.frames++; return f(...a) } } }',
  )
  await p.tick(60)
  assert.ok(counter.frames >= 28 && counter.frames <= 32, `${counter.frames}`)
  await startRun(p)
  counter.frames = 0
  await p.tick(60)
  assert.equal(counter.frames, 60)
})

check('repeated runs and loads do not grow memory', async () => {
  const p = await open()
  const rounds = async () => {
    for (let i = 0; i < 12; i++) {
      await p.run(`load(${i % 2})`)
      p.run(`blood.app_autoplay(game, ${i}n, ${i % 4}, 1, 1)`)
      await p.tick(200, 34)
      p.run('save()')
    }
  }
  await rounds()
  const before = p.run('blood.memory.buffer.byteLength')
  await rounds()
  await rounds()
  assert.equal(p.run('blood.memory.buffer.byteLength'), before)
  // Reloading a large project grows memory once, not on every load.
  await p.run('load(0)')
  await drop(p, 'large', [['a.ts', file(code(2000))]])
  const size = p.run('PROJECTS[2].data.length')
  const after = p.run('blood.memory.buffer.byteLength')
  for (let i = 0; i < 200; i++) await p.run('load(2)')
  assert.ok(p.run('blood.memory.buffer.byteLength') - after < size * 40)
})
