// Loads the built page in Chromium, Firefox and WebKit, headless and muted.
//   pnpm exec playwright install chromium firefox webkit
//   pnpm browsers [chromium|firefox|webkit ...]
// Not a .test.ts file, because it needs the Playwright browsers.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'

const PAGE_URL = new URL('../../codebasement.html', import.meta.url).href
const PLAN = 6
const chosen = process.argv.slice(2)

for (const type of [chromium, firefox, webkit].filter(t => !chosen.length || chosen.includes(t.name()))) {
  const name = type.name()
  const browser = await type.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('console', m => {
    if (m.type() === 'error') errors.push(m.text())
  })
  await page.addInitScript(() => {
    if (!localStorage.getItem('codebasement.muted')) localStorage.setItem('codebasement.muted', '1')
  })
  const press = async (key: string) => {
    await page.keyboard.down(key)
    await page.waitForTimeout(80)
    await page.keyboard.up(key)
    await page.waitForTimeout(80)
  }
  const until = (condition: string) => page.waitForFunction(condition, null, { timeout: 15000 })
  const started = performance.now()
  await page.goto(PAGE_URL)
  await until('game !== null && lastFrame > 0')
  const readyMs = Math.round(performance.now() - started)

  // The worker renders every sound.
  await until('worker !== null && soundData.filter(Boolean).length === SOUNDS')
  // A slow machine may not have drawn the first picture yet.
  await until('new Set(new Uint32Array(frameCtx.getImageData(0, 0, PW, PH).data.buffer)).size > 40').catch(() => {
    assert.fail(`${name}: blank canvas`)
  })

  // Open a sample project, skip the story, and let the bot play.
  await page.evaluate('handleAsk(ASK_LOAD | 1 << 8)')
  assert.equal(await page.evaluate('blood.app_menu(game)'), PLAN)
  await press('Enter')
  await page.waitForTimeout(500)
  await press('Enter')
  await until('scene() === RUN')
  await page.evaluate('blood.app_autoplay(game, 3n, 0, 1, 0)')
  const medianFrameMs = await page.evaluate(
    () =>
      new Promise<number>(done => {
        const times: number[] = []
        let previous = performance.now()
        requestAnimationFrame(function next(now) {
          times.push(now - previous)
          previous = now
          if (times.length < 240) requestAnimationFrame(next)
          else done(times.sort((a, b) => a - b)[120])
        })
      }),
  )
  await page.evaluate("dispatchEvent(new Event('blur'))")
  await until('scene() === WAITING')

  // End the paused run by loading an empty project, so the folder opens right away.
  await page.evaluate('busy() && blood.app_load(game, 0, 0, 0, 0)')
  // Open a local folder, then check that settings survive a reload.
  await page.locator('#folder').setInputFiles(fileURLToPath(new URL('../../game', import.meta.url)))
  await until("el('toast').textContent.startsWith('game: ')")
  await page.evaluate("withBytes([utf8('music 2\\n')], (a, n) => blood.app_restore(game, a, n)); save()")
  await page.reload()
  await until('game !== null && lastFrame > 0')
  assert.equal(await page.evaluate('blood.app_setting(game, 0)'), 2)
  assert.deepEqual(errors, [], name)
  const fps = Math.round(1000 / medianFrameMs)
  console.log(`${name} ${browser.version()}: ok. Ready in ${readyMs} ms, ${fps} frames per second.`)
  await browser.close()
}
