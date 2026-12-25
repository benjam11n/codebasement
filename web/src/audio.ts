// Sound effects, music and ambience. The game writes the samples; this file plays them.

let audio: AudioContext | null = null
let master: GainNode
let music: GainNode
let effects: GainNode
/** Muffles the music while the game is paused or the player is nearly dead. */
let muffle: BiquadFilterNode
let muted = storage.get('muted') === '1'

const VOLUME: Record<number, number> = {
  [SHOOT]: 0.5,
  [HIT]: 0.7,
  [COIN]: 0.8,
  [SPIT]: 0.55,
  [LASER]: 0.6,
  [MOVE]: 0.7,
}
/** Sounds that always play at their own pitch. */
const FIXED_PITCH = PICK | HEAL | LOST | WON | MOVE | PRESS | DENY
/** Sounds that are panned to where they happened. */
const PANNED = HIT | POP | BREAK | TINK | BLAST | SPIT | WARP | LAND

/** Creates the audio graph on the first input, since browsers only allow sound after one. */
function startSound() {
  if (!audio && blood && !muted) {
    const a = (audio = new AudioContext())
    master = a.createGain()
    music = a.createGain()
    effects = a.createGain()
    muffle = a.createBiquadFilter()
    muffle.type = 'lowpass'
    muffle.frequency.value = 16000
    const compressor = a.createDynamicsCompressor()
    compressor.threshold.value = -14
    compressor.ratio.value = 5
    compressor.release.value = 0.18
    music.connect(muffle).connect(master)
    effects.connect(master)
    master.connect(compressor).connect(a.destination)

    // One reverb for everything. The game writes its impulse response at SAMPLE_RATE, so it is resampled here.
    const reverb = a.createConvolver()
    Promise.all([0, 1].map(side => requestAudio({ what: 'reverb', side }))).then(channels => {
      const step = SAMPLE_RATE / a.sampleRate
      const buffer = a.createBuffer(2, Math.floor(channels[0].length / step), a.sampleRate)
      channels.forEach((from, side) => {
        const to = buffer.getChannelData(side)
        for (let i = 0; i < to.length; i++) {
          const x = i * step
          const at = Math.floor(x)
          to[i] = from[at] + (x - at) * ((from[at + 1] ?? 0) - from[at])
        }
      })
      reverb.buffer = buffer
    })
    const effectsSend = a.createGain()
    const musicSend = a.createGain()
    effectsSend.gain.value = 0.16
    musicSend.gain.value = 0.22
    effects.connect(effectsSend).connect(reverb)
    muffle.connect(musicSend).connect(reverb)
    reverb.connect(master)
  }
  updateSound()
}

/** The only place that turns sound on or off. It is on unless the player muted it or the page is hidden. */
function updateSound() {
  if (!audio) return
  const on = !muted && !document.hidden
  if (on && audio.state === 'suspended') audio.resume()
  if (!on && audio.state === 'running') audio.suspend()
  const t = audio.currentTime
  if (game !== null) {
    music.gain.setTargetAtTime((blood.app_setting(game, 0) / 10) ** 1.6 * 1.1, t, 0.05)
    effects.gain.setTargetAtTime((blood.app_setting(game, 1) / 10) ** 1.6 * 1.2, t, 0.05)
  }
  master.gain.setTargetAtTime(muted ? 0 : 1, t, 0.03)
}

function mute(on: boolean) {
  muted = on
  storage.set('muted', on ? '1' : '0')
  toast(on ? 'sound off (M)' : 'sound on (M)', 1200)
  if (!on) startSound()
  updateSound()
}

/** Audio the game can write: a sound, one channel of the reverb, or one layer of a song. */
type AudioJob =
  | { what: 'sound'; i: number }
  | { what: 'reverb'; side: number }
  | { what: 'song'; song: number; layer: number }

// Audio is written by a second instance of the game in a worker, so that drawing never waits for it.
// renderAudio is also copied into that worker as source text, so it may only use its arguments.
function renderAudio(b: Game, job: AudioJob): Float32Array<ArrayBuffer> {
  const render = (n: number, f: (at: number, n: number) => void) => {
    const at = Number(b.blood_alloc(n * 4, 16)) >>> 0
    new Float32Array(b.memory.buffer, at, n).fill(0)
    f(at, n)
    const samples = new Float32Array(b.memory.buffer, at, n).slice()
    b.blood_free(at, n * 4)
    return samples
  }
  if (job.what === 'sound') return render(b.app_sound(job.i, 0, 0), (at, n) => b.app_sound(job.i, at, n))
  if (job.what === 'reverb') return render(b.app_reverb(job.side, 0, 0), (at, n) => b.app_reverb(job.side, at, n))
  return render(b.app_song_length(job.song), (at, n) => {
    for (let bar = 0; bar < 16; bar++) b.app_music(job.song, job.layer, bar, at, n)
  })
}

/** renderAudio on the main thread, for browsers without workers. Returns a second of silence if it fails. */
function renderHere(job: AudioJob) {
  try {
    return renderAudio(blood, job)
  } catch (error) {
    console.error(error)
    return new Float32Array(SAMPLE_RATE)
  }
}

let worker: Worker | null = null
let lastJob = 0
const pending = new Map<number, { job: AudioJob; done: (samples: Float32Array<ArrayBuffer>) => void }>()

function startWorker() {
  const fallBack = () => {
    worker = null
    for (const p of pending.values()) p.done(renderHere(p.job))
    pending.clear()
  }
  try {
    const source = `${renderAudio}
      let ready
      onmessage = async ({ data: job }) => {
        try {
          if (job.module) {
            ready = WebAssembly.instantiate(job.module, {}).then(i => { i.exports.__wasm_call_ctors?.(); return i.exports })
            await ready
            return
          }
          const samples = renderAudio(await ready, job)
          postMessage({ id: job.id, samples }, [samples.buffer])
        } catch {
          postMessage({ failed: true })
        }
      }`
    worker = new Worker(URL.createObjectURL(new Blob([source], { type: 'text/javascript' })))
    worker.onmessage = ({ data }) => {
      if (data.failed) {
        fallBack()
        return
      }
      pending.get(data.id)?.done(data.samples)
      pending.delete(data.id)
    }
    worker.onerror = fallBack
    worker.postMessage({ module: wasmModule })
  } catch {
    worker = null
  }
}

const requestAudio = (job: AudioJob) =>
  new Promise<Float32Array<ArrayBuffer>>(done => {
    if (!worker) {
      setTimeout(() => done(renderHere(job)))
      return
    }
    const id = ++lastJob
    pending.set(id, { job, done })
    worker.postMessage({ ...job, id })
  })

/** Samples of each sound until it is first played, then its AudioBuffer. */
const soundData: (Float32Array<ArrayBuffer> | null)[] = []
const soundBuffers: AudioBuffer[] = []

/** The AudioBuffer of a sound, or undefined if it has not been written yet. */
function soundBuffer(i: number) {
  if (!soundBuffers[i] && soundData[i]) {
    soundBuffers[i] = audio!.createBuffer(1, soundData[i]!.length, SAMPLE_RATE)
    soundBuffers[i].copyToChannel(soundData[i]!, 0)
    soundData[i] = null
  }
  return soundBuffers[i]
}

/** Each song is one buffer per layer. Songs 1 to 3 have a fight layer and a boss layer on top of the base. */
const songs: AudioBuffer[][] = []
let playing: { song: number; gain: GainNode; sources: AudioBufferSourceNode[]; layers: AudioParam[] } | null = null

function loadSong(song: number) {
  if (songs[song]) return
  const layers: AudioBuffer[] = (songs[song] = [])
  // Only the menu song, the one playing and the one being loaded are kept.
  songs.forEach((loaded, i) => {
    if (loaded && i !== song && i !== playing?.song && i !== 0) delete songs[i]
  })
  const jobs = Array.from({ length: song ? 3 : 1 }, (_, layer) => requestAudio({ what: 'song', song, layer }))
  Promise.all(jobs).then(all => {
    for (const samples of all) {
      const buffer = audio!.createBuffer(1, samples.length, SAMPLE_RATE)
      buffer.copyToChannel(samples, 0)
      layers.push(buffer)
    }
  })
}

function updateMusic(cues: number) {
  const song = cues >>> 30
  const t = audio!.currentTime
  loadSong(song)
  if (playing?.song !== song && songs[song].length === (song ? 3 : 1)) {
    if (playing) {
      const old = playing
      old.gain.gain.setTargetAtTime(0, t, 0.35)
      setTimeout(() => old.sources.forEach(source => source.stop()), 2500)
    }
    const gain = audio!.createGain()
    gain.gain.value = 0
    gain.gain.setTargetAtTime(1, t + 0.05, 0.4)
    gain.connect(music)
    const layers: AudioParam[] = []
    const sources = songs[song].map((buffer, i) => {
      const source = audio!.createBufferSource()
      const layer = audio!.createGain()
      source.buffer = buffer
      source.loop = true
      layer.gain.value = i ? 0 : 1
      source.connect(layer).connect(gain)
      source.start(t + 0.05)
      layers.push(layer.gain)
      return source
    })
    playing = { song, gain, sources, layers }
  }
  if (!playing) return
  const fight = cues & BATTLE ? 1 : 0
  const boss = cues & BOSSES ? 1 : 0
  playing.layers[1]?.setTargetAtTime(fight, t, fight ? 0.08 : 0.9)
  playing.layers[2]?.setTargetAtTime(boss, t, boss ? 0.1 : 0.7)
  muffle.frequency.setTargetAtTime(scene() === WAITING ? 420 : cues & FAINT ? 900 : 16000, t, 0.15)
}

/** Background sound: air that loops, a drip now and then, and a heartbeat on the last heart. */
let air: GainNode | null = null
let nextDrip = 0
let nextBeat = 0

function updateAmbience(cues: number, now: number) {
  const t = audio!.currentTime
  const inRun = scene() === RUN
  const fight = cues & BATTLE
  if (!air && soundBuffer(AIR)) {
    air = audio!.createGain()
    air.gain.value = 0
    const source = audio!.createBufferSource()
    source.buffer = soundBuffers[AIR]
    source.loop = true
    source.connect(air).connect(effects)
    source.start()
  }
  air?.gain.setTargetAtTime(fight ? 0.07 : inRun ? 0.32 : 0.2, t, 0.8)
  if (now > nextDrip) {
    if (nextDrip && !fight) play(DRIP, 0.8 + Math.random() * 0.6, 0.16 + Math.random() * 0.2, Math.random() * 1.6 - 0.8)
    nextDrip = now + 2500 + Math.random() * 8000
  }
  if (cues & FAINT && inRun && now > nextBeat) {
    play(HEART, 1, 0.9, 0)
    nextBeat = now + 920
  }
}

function play(i: number, rate: number, volume: number, pan: number) {
  const buffer = soundBuffer(i)
  if (!buffer) return
  const source = audio!.createBufferSource()
  const gain = audio!.createGain()
  const panner = audio!.createStereoPanner()
  source.buffer = buffer
  source.playbackRate.value = rate
  gain.gain.value = volume
  panner.pan.value = pan
  source.connect(gain).connect(panner).connect(effects)
  source.start()
}

const lastPlayed: number[] = []
let coinStreak = 0

/** Plays the sounds a frame asked for, and updates the music and background sound. */
function playCues(cues: number, now: number) {
  if (audio?.state !== 'running' || game === null) return
  updateMusic(cues)
  updateAmbience(cues, now)
  const pan = Math.max(-1, Math.min(1, (blood.app_cue(game, 0) - W / 2) / (W / 2))) * 0.6
  for (let i = 0; i < HEART; i++) {
    const cue = 1 << i
    const since = now - (lastPlayed[i] ?? -1e9)
    if (!(cues & cue) || since < 55) continue
    lastPlayed[i] = now
    // Coins picked up in quick succession go up a scale.
    if (cue === COIN) coinStreak = since < 450 ? Math.min(coinStreak + 1, 7) : 0
    // Pitch varies a little. Kills are pitched by the size of the monster, hits by how hurt it is.
    const pitch = cue === POP ? blood.app_cue(game, 1) / 100 : cue === HIT ? blood.app_cue(game, 2) / 100 : 1
    let rate = (0.95 + Math.random() * 0.1) * pitch
    if (cue & FIXED_PITCH) rate = 1
    if (cue === COIN) rate = 2 ** ([0, 2, 4, 7, 9, 12, 14, 16][coinStreak] / 12)
    play(i, rate, VOLUME[cue] ?? 1, cue & PANNED ? pan : 0)
  }
}
