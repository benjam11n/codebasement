// Projects: which of their files matter, what a GitHub link leads to, and how files are handed to the game.
// Nothing in here touches the page, so that `node --test web/*.test.ts` can try it without one.

// pack/pack.blood has the same rules for projects that are put into the page; web/border.test.ts compares them.
const CODE = ['.blood', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h', '.cc', '.cpp', '.hpp', '.cs', '.rb', '.php', '.vue', '.svelte', '.zig', '.lua', '.dart', '.scala', '.ex']
const SKIP = ['node_modules', 'dist', 'build', 'out', 'vendor', 'target', 'coverage', 'venv', '__pycache__', 'generated', 'Pods']
/** Written by a machine. */
const MADE = ['.min.', '.gen.', '_pb.', '_pb2.']
const LARGEST = 400000, MOST = 8000000, LONG_LINE = 200
/** GitHub is asked for every file on its own, so this many have to do. */
const MOST_FETCHED = 260

/** Whether a folder may have something in it. */
const open_to = (folder: string) => !folder.startsWith('.') && !SKIP.includes(folder)
function wanted(path: string) {
  const folders = path.split('/'), name = folders.pop()!
  return folders.every(open_to) && !name.startsWith('.') && !name.endsWith('.d.ts') && !MADE.some(m => name.includes(m)) && CODE.some(c => name.toLowerCase().endsWith(c))
}
/** Nobody writes lines that are 200 letters long. */
const handmade = (text: string) => text.length / text.split('\n').length <= LONG_LINE

/** Pairs of a path and a text. */
type Files = [string, string][]
/** A project on GitHub, a branch of it, and a folder in there. */
interface Place { owner: string, name: string, branch: string, folder: string }
/** A line of GitHub's list of files. */
interface Entry { type: string, path: string, size: number }

/** Puts `[path, text]` pairs together the way the game reads them: byte 1, the path, a new line, the text. */
function bundle(files: Files) {
  const parts: string[] = []
  let size = 0
  for (const [path, t] of files) {
    const text = t.replace(/[\x00-\x08]/g, '')
    if (!text || !handmade(text) || size > MOST) continue
    size += text.length
    parts.push('\x01' + path + '\n' + text + '\n')
  }
  return { text: parts.join(''), files: parts.length }
}

const plain = (s: string) => { try { return decodeURIComponent(s) } catch { return s } }

/** What a link or `owner/name` leads to, or null: a project, a branch of it, and a folder in there. */
function lead(s: string): Place | null {
  const m = s.trim().replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '').replace(/[?#].*$/, '').match(/^([\w-][\w.-]*)\/([\w.-]+?)(?:\.git)?(?:\/(?:(tree|blob)\/([^/]+)\/?(.*))?.*)?$/)
  if (!m) return null
  const path = plain(m[5] ?? '').replace(/\/+$/, '')
  return { owner: m[1], name: m[2], branch: plain(m[4] ?? 'HEAD'), folder: m[3] === 'blob' ? path.split('/').slice(0, -1).join('/') : path }
}

const encode = (path: string) => path.split('/').map(encodeURIComponent).join('/')

/** The other way round: what to put behind the # of the page's address. */
const trail = (to: Place) => `${to.owner}/${to.name}` + (to.branch !== 'HEAD' || to.folder ? `/tree/${encodeURIComponent(to.branch)}` + (to.folder ? '/' + encode(to.folder) : '') : '')

const ASIDE = [/(^|\/)(tests?|__tests__|spec|examples?|fixtures|docs?|benchmarks?|scripts|demo)\//i, /\.(test|spec|stories)\./]

/** The files of GitHub's list that are worth fetching: the project itself before its tests, what is near the top before what is deep down, and large before small. */
function choose(tree: Entry[], folder: string) {
  const aside = (p: string) => ASIDE.some(r => r.test(p)) ? 1 : 0
  return tree.filter(f => f.type === 'blob' && (!folder || f.path.startsWith(folder + '/')) && wanted(f.path) && f.size < LARGEST)
    .sort((a, b) => aside(a.path) - aside(b.path) || a.path.split('/').length - b.path.split('/').length || b.size - a.size).slice(0, MOST_FETCHED)
}
