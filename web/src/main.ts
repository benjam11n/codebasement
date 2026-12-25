// Starts the game. Runs last, after every other script has defined its values.

;(async () => {
  try {
    await boot()
    startWorker()
    for (let i = 0; i < SOUNDS; i++) requestAudio({ what: 'sound', i }).then(samples => (soundData[i] = samples))
  } catch (error) {
    console.error(error)
    toast('This browser is too old for this game. Any current one will do.', 1e6)
    return
  }
  requestAnimationFrame(now => {
    lastFrame = now
    frame(now)
  })
  if (matchMedia('(hover: none) and (pointer: coarse)').matches)
    toast('This one needs a keyboard or a controller.', 6000)
  view.focus()
  followAddress()
})()
