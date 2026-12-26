# Codebasement

A roguelike generated from a codebase. Folders become floors, files become rooms, and functions become monsters. Written in [Blood](https://github.com/anomalyco/blood).

Play it at https://codebasement.pages.dev

![A room in the game](media/room.png)

Open a folder or paste a link to a public GitHub repo. Folders are read in your browser and are not uploaded.

To link to a repo, add it to the address: `https://codebasement.pages.dev/#sindresorhus/ky`

## Controls

| Key                 | Action          |
| ------------------- | --------------- |
| WASD                | Move            |
| Mouse or arrow keys | Shoot           |
| Space               | Dash            |
| E                   | Use command     |
| Tab                 | Map             |
| Esc                 | Pause           |
| M                   | Mute            |
| C                   | Copy screenshot |

## Development

You need [Blood](https://github.com/anomalyco/blood) 0.0.23, Node 26, pnpm and `wasm-ld` (`brew install lld`). On Linux you also need Clang 19 or later, with `BLOOD_CC` set to it.

```sh
pnpm -C web install
./build.sh   # builds codebasement.html
./check.sh   # lint, types, tests and build
```

To build a page with your own projects in it:

```sh
./codebasement out.html ~/code/my-app
```

Join folders with `+` to make them one project, for example `app+lib`.

- `codemap/`: reads a codebase: files, functions, what uses what, and code metrics (Blood)
- `game/`: the game (Blood)
- `pack/`: puts everything into one HTML file (Blood)
- `web/`: the game loop, input, audio and file loading in the browser (TypeScript, with its own `package.json`)
- `samples/`: the example projects

## License

[MIT](LICENSE). The projects in `samples/` have their own licenses.
