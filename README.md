# CODEBASEMENT

Your code, but it fights back. A small roguelike that is made out of a project: about seven minutes from the top to the bottom.

`./build.sh` makes `codebasement.html`. Open it: it is one file and works offline.

## What comes from the code

| In the game | In the code |
| --- | --- |
| A floor | A folder. If there are too few folders, a layer of files: what everything rests on, what those files use, where it starts |
| A room | A file. A long file has several rooms |
| A door | One file uses the other. Stand next to it and it says which function goes through. A few doors are only there so that you can get around; the map (TAB) shows real ones in pink |
| A monster | A function. How it is written decides what it does |
| How much it takes | How many lines it has |
| The boss | The longest function on the floor. The longest one of the project waits at the bottom |
| The room with the crown | The file with the worst functions |
| What is written on the wall | The name of the file |
| What is whispered when you come in | A comment of that file, if it has one that sounds odd when you are alone |
| What lies on the floor | What the project is about: drawings, pipes or paper |
| The hidden room | A file that nothing uses |
| Red barrels | `TODO`, `any`, `null`, `throw` and the like |
| Packages | What the project really imports |

New in every run: which functions of a file you meet, and what you find.

| Monster | Because | What it does |
| --- | --- | --- |
| Grunt | short and plain | runs at you |
| Brancher | two or more ifs | bursts, one shot for every branch |
| Looper | a loop | rolls and bounces, then gets dizzy |
| Promise | async, await | gone, and back somewhere else |
| Catcher | try | a shield: get behind it |
| Recursor | calls itself | falls apart into smaller copies |
| Dead code | nothing uses it | walks through walls |
| Listener | handles events: `onClick`, `addEventListener` | comes closer while you look away. A desk between you counts as looking away |
| Overloader | three or more parameters | takes aim, then fires fast |
| Monolith | sixty lines or more | charges: let it hit a wall |
| Logger | prints | leaves a trail of ink that hurts |
| Timer | `setTimeout`, `sleep`, `debounce` | counts down, then blows up, and takes the others with it |
| Thrower | `throw`, `raise`, `panic` | throws things over the desks |
| Builder | `new`, `createThing` | keeps making small ones |
| Nested | four levels of indentation or more | another one inside, twice |
| Switcher | `switch`, `match` | trades places with you, unless you dash |
| Helper | mentioned eight times or more | heals the others |
| Copycat | the same shape as another function | mirrors your steps, and shoots when you do |
| Getter | `getThing`, `findThing`, `readThing` | pulls you in |
| Regex | a regular expression | spins and spits symbols |

A function that could be several of these becomes the one that the project has least of. So most projects have nearly all of them, and the same function is always the same monster.

The code is read with simple rules, not with a compiler, so now and then it is wrong about who uses what.

The list of monsters (How to play, then Monsters) shows only the outline of those you have not met yet, and what in the code makes one.

## Packages

There are 40, and each does one thing. Which ones you can find depends on what the project imports: `roughjs` makes your shots wiggle, `eslint` finishes off what is nearly dead, `webpack` makes shots grow. What a project doesn't import is filled up with things that every project has, such as scope creep, a CI bot or a Friday deploy. The 12 commands, from `git stash` to `kill -9`, are for sale in the shop.

## Keys

| | Keyboard and mouse | Controller |
| --- | --- | --- |
| Run | W A S D | left stick |
| Shoot | mouse, or the arrow keys | right stick |
| Dash: nothing can touch you | space, or the right button | A, LB or LT |
| Your command | E | X or RB |
| Map | TAB | Y |
| Pause | Esc | Start |
| Sound on or off | M | |
| Copy the picture | C | |

What you read on the screen changes with what you play with. If your computer is set to show less motion, the screen does not shake until you turn that on in the settings. Leaving the window pauses the game.

## Your own projects

On the start screen:

- **Open a folder**, or drop one anywhere. It is read in your browser and goes nowhere.
- **GitHub link**: paste the link of any public project, or just paste it on the start screen. The link of a folder works too: `https://github.com/pmndrs/zustand/tree/main/src`. GitHub answers 60 such questions an hour from one address, and the game takes the 260 most promising files. A branch with a `/` in its name does not work.
- **Examples** has the projects that come with the game.

Once a GitHub project is open, the address of the page says so. If the page is on the web, that address can be sent to somebody: `codebasement.html#owner/name`.

As a page to give away (it contains the source code):

```sh
./codebasement mine.html ~/code/my-app ~/code/other="Another one"="what it is, in a few words"
```

These are then the examples of that page. If a project has a license file, that goes into the page too.

## Building

Needs [Blood](https://github.com/anomalyco/blood) 0.0.19 and wasm-ld (`brew install lld`). On Linux also Clang 19 or later (`apt install clang-19 lld-19`, and `BLOOD_CC=clang-19`): Blood says 16, but that is not enough for WebAssembly.

```sh
./build.sh           # codebasement.html and the command above
./check.sh           # everything that has to be true before a change goes out: about a minute, needs node
./check.sh browsers  # also plays the page in Chrome, Firefox and Safari's engine
```

GitHub runs `./check.sh browsers` for every change (`.github/workflows/check.yml`).

What keeps mistakes out, besides the tests:

- What the page and the game both have to know (keys, sounds, requests, which files are code) is compared by `web/border.test.mjs`. A change on one side only does not pass.
- `load()` in `web/page.js` never waits, so nothing can happen in the middle of it. Whatever has to wait does so before.
- Only `settle()` turns the sound on or off.
- A run starts from `Run.blank` and without a `Tally`. What is in there can't be left over from the last run; new things about a run belong there.
- Whatever comes from outside, such as a save, a project or an address, may be broken. It is made sound where it comes in, and there is a test that breaks it.


- `game/` is the whole game: rules, pictures, sounds, music, menus. All of it is Blood, compiled to WebAssembly. There are no picture or sound files.
- `web/` hands in keys, time and files, and puts the picture on the screen and the sound on the speakers: `index.html` is the page, `page.js` what it does, `projects.js` what it knows about links and files. `fake_browser.mjs` is just enough of a browser for the tests.
- `game/web.blood` is all that the page can call. `game/probe.blood` is for tools that play the game without a page.
- `pack/` puts the game, the page and the examples into one file.
- `samples/` has the projects that come with it: parts of [Excalidraw](https://github.com/excalidraw/excalidraw) (MIT, © 2020 Excalidraw) and bpip (MIT, © 2026 TryAlan AI). The third one is this game.

## License

[MIT](LICENSE). The projects in `samples/` keep their own licenses, which are next to them and also in the page.
