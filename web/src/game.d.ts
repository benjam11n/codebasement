/**
 * The wasm exports in game/page/exports.blood. `handle` is the value app_open returns. Buffers are passed as an
 * address and a length, and functions that fill a buffer return the size they need.
 */
interface Game {
  memory: WebAssembly.Memory
  __wasm_call_ctors?(): void
  blood_alloc(bytes: number, align: number): number | bigint
  blood_free(address: number, bytes: number): void
  app_open(width: number, height: number, seed: bigint): bigint
  app_add_project(handle: bigint, name: number, nameLength: number, note: number, noteLength: number): void
  app_load(handle: bigint, source: number, sourceLength: number, name: number, nameLength: number): number
  app_restore(handle: bigint, text: number, length: number): void
  app_save(handle: bigint, out: number, length: number): number
  app_frame(handle: bigint, dt: number, held: number, x: number, y: number, pixels: number, length: number): number
  app_ask(handle: bigint): number
  app_setting(handle: bigint, which: number): number
  app_scene(handle: bigint): number
  app_cue(handle: bigint, which: number): number
  app_sound(which: number, out: number, length: number): number
  app_reverb(side: number, out: number, length: number): number
  app_song_length(song: number): number
  app_music(song: number, layer: number, bar: number, out: number, length: number): void
}

/** Exports used only by tests: game/page/test_exports.blood. */
interface TestExports {
  app_autoplay(handle: bigint, seed: bigint, hero: number, level: number, novice: number): void
  app_menu(handle: bigint): number
}
