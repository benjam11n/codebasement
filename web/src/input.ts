// Keyboard, mouse and gamepad input.

const KEYS: Record<string, number> = {
  KeyA: LEFT,
  KeyD: RIGHT,
  KeyW: UP,
  KeyS: DOWN,
  Space: DASH,
  ShiftLeft: DASH,
  ShiftRight: DASH,
  KeyE: USE,
  KeyQ: USE,
  Tab: MAP,
  Escape: BACK,
  KeyP: BACK,
  Enter: ENTER,
  ArrowUp: SHOOT_UP,
  ArrowDown: SHOOT_DOWN,
  ArrowLeft: SHOOT_LEFT,
  ArrowRight: SHOOT_RIGHT,
}

/** Inputs held down, and inputs pressed since the last frame, so that a click shorter than a frame still counts. */
let held = 0
let pressed = 0
let mx = W / 2
let my = H / 2
let usingGamepad = false
let aim = [1, 0]

function trackPointer(e: MouseEvent) {
  const box = view.getBoundingClientRect()
  mx = ((e.clientX - box.left) / box.width) * W
  my = ((e.clientY - box.top) / box.height) * H
  usingGamepad = false
}
addEventListener('pointermove', trackPointer)
view.addEventListener('pointerdown', e => {
  trackPointer(e)
  const input = e.button ? DASH : FIRE
  held |= input
  pressed |= input
  startSound()
  view.focus()
})
addEventListener('pointerup', e => {
  held &= ~(e.button ? DASH : FIRE)
})
addEventListener('contextmenu', e => e.preventDefault())

const isTyping = () => dialog.open
addEventListener('keydown', e => {
  if (isTyping() || e.ctrlKey || e.metaKey || e.altKey) return
  startSound()
  if (e.code === 'KeyM' && !e.repeat) {
    mute(!muted)
    return
  }
  if (e.code === 'KeyC' && !e.repeat) {
    copyScreenshot()
    return
  }
  const input = KEYS[e.code]
  if (!input) return
  e.preventDefault()
  usingGamepad = false
  if (!e.repeat) pressed |= input
  held |= input
})
addEventListener('keyup', e => {
  held &= ~(KEYS[e.code] ?? 0)
})
addEventListener('blur', () => {
  held = 0
  pauseRun()
})
document.addEventListener('visibilitychange', () => {
  if (document.hidden) pauseRun()
  updateSound()
})

/** Pauses a run when the player leaves the window. */
function pauseRun() {
  if (scene() === RUN) pressed |= BACK
}

function rumble(strength: number, ms: number) {
  if (!usingGamepad || game === null || !blood.app_setting(game, 2)) return
  for (const pad of navigator.getGamepads?.() ?? [])
    pad?.vibrationActuator
      ?.playEffect?.('dual-rumble', {
        duration: ms,
        strongMagnitude: strength,
        weakMagnitude: Math.min(strength * 1.4, 1),
      })
      .catch(() => {})
}

/** The inputs held on any standard gamepad. The right stick aims. */
function readGamepads() {
  let input = 0
  for (const pad of navigator.getGamepads?.() ?? []) {
    if (!pad?.connected || pad.mapping !== 'standard') continue
    const button = (i: number) => pad.buttons[i]?.pressed
    const [x, y, u, v] = pad.axes
    if (x < -0.35 || button(14)) input |= LEFT
    if (x > 0.35 || button(15)) input |= RIGHT
    if (y < -0.35 || button(12)) input |= UP
    if (y > 0.35 || button(13)) input |= DOWN
    const tilt = Math.hypot(u, v)
    if (tilt > 0.4) {
      aim = [u / tilt, v / tilt]
      input |= FIRE
    }
    if (button(7)) input |= FIRE
    if (button(0) || button(4) || button(6)) input |= DASH
    if (button(2) || button(5)) input |= USE
    if (button(3) || button(8)) input |= MAP
    if (button(9) || (button(1) && scene() !== RUN)) input |= BACK
  }
  if (input) {
    usingGamepad = true
    startSound()
  }
  return usingGamepad ? input | STICK : 0
}
