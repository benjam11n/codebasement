/** What the game can do: game/web.blood. A `handle` is what app_open gives; an `at` and its `n` are a place in memory and its length. */
interface Game {
  memory: WebAssembly.Memory
  __wasm_call_ctors?(): void
  blood_alloc(bytes: number, align: number): number | bigint
  blood_free(at: number, bytes: number): void
  app_open(w: number, h: number, seed: bigint): bigint
  app_offer(handle: bigint, name: number, n: number, note: number, m: number): void
  app_load(handle: bigint, source: number, n: number, name: number, m: number): number
  app_restore(handle: bigint, at: number, n: number): void
  app_save(handle: bigint, at: number, n: number): number
  app_frame(handle: bigint, dt: number, held: number, mx: number, my: number, at: number, n: number): number
  app_ask(handle: bigint): number
  app_loud(handle: bigint, what: number): number
  app_scene(handle: bigint): number
  app_tone(handle: bigint, what: number): number
  app_sound(which: number, at: number, n: number): number
  app_echo(side: number, at: number, n: number): number
  app_round(song: number): number
  app_music(song: number, layer: number, bar: number, at: number, n: number): void
}

/** What only tools and tests call: game/probe.blood. */
interface Probe {
  app_watch(handle: bigint, seed: bigint, hero: number, level: number, clumsy: number): void
  app_state(handle: bigint, what: number): number
}
