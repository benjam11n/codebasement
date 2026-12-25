// The finished page in the three kinds of browsers there are: Chrome, Firefox and Safari.
//   npx playwright install chromium firefox webkit
//   npm run browsers
// It is not a .test.ts because it needs those. No window opens, and the sound is off.
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import { chromium, firefox, webkit } from 'playwright'

const page_at = new URL('../codebasement.html', import.meta.url).href, PLAN = 6
const only = process.argv.slice(2)
for (const kind of [chromium, firefox, webkit].filter(k => !only.length || only.includes(k.name()))) {
  const name = kind.name()
  const browser = await kind.launch()
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } }), wrong: string[] = []
  page.on('pageerror', e => wrong.push(e.message)); page.on('console', m => { if (m.type() === 'error') wrong.push(m.text()) })
  await page.addInitScript(() => { if (!localStorage.getItem('codebasement.muted')) localStorage.setItem('codebasement.muted', '1') })
  const press = async (key: string) => { await page.keyboard.down(key); await page.waitForTimeout(80); await page.keyboard.up(key); await page.waitForTimeout(80) }
  const until = (what: string) => page.waitForFunction(what, null, { timeout: 15000 })
  const began = performance.now()
  await page.goto(page_at)
  await until('game !== null && last > 0')
  const ready = Math.round(performance.now() - began)

  // Every sound is written, by the second copy of the game.
  await until('band !== null && heard.filter(Boolean).length === SOUNDS')
  // There is a picture, and it is not one colour.
  assert.ok(await page.evaluate<number>('new Set(new Uint32Array(rawInk.getImageData(0, 0, PW, PH).data.buffer)).size') > 40, `${name}: no picture`)

  // Down into an example, past the story, and a few seconds of play.
  await page.evaluate('answer(ASK_LOAD | 1 << 8)')
  assert.equal(await page.evaluate('blood.app_state(game, 11)'), PLAN)
  await press('Enter'); await page.waitForTimeout(500); await press('Enter')
  await until('scene() === RUN')
  await page.evaluate('blood.app_watch(game, 3n, 0, 1, 0)')
  const slow = await page.evaluate(() => new Promise<number>(done => {
    const all: number[] = []; let was = performance.now()
    requestAnimationFrame(function next(now) { all.push(now - was); was = now; all.length < 240 ? requestAnimationFrame(next) : done(all.sort((a, b) => a - b)[120]) })
  }))
  // Somebody looks away.
  await page.evaluate("dispatchEvent(new Event('blur'))")
  await until('scene() === WAITING')

  // A folder of somebody's own, and it is still there what they set after they come back.
  await page.evaluate("under_way() && (blood.app_load(game, 0, 0, 0, 0))")
  await page.locator('#folder').setInputFiles(fileURLToPath(new URL('../game', import.meta.url)))
  await until("el('toast').textContent.startsWith('game: ')")
  await page.evaluate("lend([text('music 2\\n')], (a, n) => blood.app_restore(game, a, n)); save()")
  await page.reload()
  await until('game !== null && last > 0')
  assert.equal(await page.evaluate('blood.app_loud(game, 0)'), 2)
  assert.deepEqual(wrong, [], name)
  console.log(`${name} ${browser.version()}: fine. Ready after ${ready} ms, ${Math.round(1000 / slow)} pictures a second.`)
  await browser.close()
}
