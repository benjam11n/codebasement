// Which files of a project are read, how GitHub links are parsed, and how files are passed to the game.
// Nothing here touches the page, so the tests can load this file on its own.

// pack/pack.blood applies the same rules to the bundled examples. web/test/border.test.ts checks that they match.
// prettier-ignore
const CODE_EXTENSIONS = [
  '.blood', '.ts', '.tsx', '.js', '.jsx', '.mjs', '.cjs', '.py', '.go', '.rs', '.java', '.kt', '.swift', '.c', '.h',
  '.cc', '.cpp', '.hpp', '.cs', '.rb', '.php', '.vue', '.svelte', '.zig', '.lua', '.dart', '.scala', '.ex',
]
// prettier-ignore
const SKIPPED_FOLDERS = [
  'node_modules', 'dist', 'build', 'out', 'vendor', 'target', 'coverage', 'venv', '__pycache__', 'generated', 'Pods',
]
/** Parts of file names that mark generated code. */
const GENERATED_MARKERS = ['.min.', '.gen.', '_pb.', '_pb2.']
const MAX_FILE_BYTES = 400000
const MAX_PROJECT_BYTES = 8000000
/** Files with a longer average line are treated as generated. */
const MAX_AVERAGE_LINE = 200
/** GitHub is asked for each file separately, so the number of files is capped. */
const MAX_FETCHED = 260

/** Pairs of a path and the file's text. */
type Files = [string, string][]

/** A GitHub repository, a branch and a folder in it. */
interface Repo {
  owner: string
  name: string
  branch: string
  folder: string
}

/** An entry of GitHub's tree API. */
interface TreeEntry {
  type: string
  path: string
  size: number
}

const isSearchedFolder = (folder: string) => !folder.startsWith('.') && !SKIPPED_FOLDERS.includes(folder)

function isCode(path: string) {
  const folders = path.split('/')
  const name = folders.pop()!
  return (
    folders.every(isSearchedFolder) &&
    !name.startsWith('.') &&
    !name.endsWith('.d.ts') &&
    !GENERATED_MARKERS.some(marker => name.includes(marker)) &&
    CODE_EXTENSIONS.some(extension => name.toLowerCase().endsWith(extension))
  )
}

const isHandwritten = (text: string) => text.length / text.split('\n').length <= MAX_AVERAGE_LINE

/** Joins files into the format `app_load` reads: for each file, byte 1, its path, a newline and its text. */
function bundle(files: Files) {
  const parts: string[] = []
  let size = 0
  for (const [path, raw] of files) {
    // Bytes 0 to 8 are removed, because byte 1 separates files in the bundle.
    // oxlint-disable-next-line no-control-regex
    const text = raw.replace(/[\x00-\x08]/g, '')
    if (!text || !isHandwritten(text) || size > MAX_PROJECT_BYTES) continue
    size += text.length
    parts.push('\x01' + path + '\n' + text + '\n')
  }
  return { text: parts.join(''), files: parts.length }
}

function decode(s: string) {
  try {
    return decodeURIComponent(s)
  } catch {
    return s
  }
}

/** Parses a GitHub link, or `owner/name`. Returns null if it is neither. */
function parseRepo(s: string): Repo | null {
  const m = s
    .trim()
    .replace(/^(https?:\/\/)?(www\.)?github\.com\//i, '')
    .replace(/[?#].*$/, '')
    .match(/^([\w-][\w.-]*)\/([\w.-]+?)(?:\.git)?(?:\/(?:(tree|blob)\/([^/]+)\/?(.*))?.*)?$/)
  if (!m) return null
  const path = decode(m[5] ?? '').replace(/\/+$/, '')
  return {
    owner: m[1],
    name: m[2],
    branch: decode(m[4] ?? 'HEAD'),
    folder: m[3] === 'blob' ? path.split('/').slice(0, -1).join('/') : path,
  }
}

const encodePath = (path: string) => path.split('/').map(encodeURIComponent).join('/')

/** The reverse of `parseRepo`: the part of the page address after `#`. */
function repoPath(repo: Repo) {
  const base = `${repo.owner}/${repo.name}`
  if (repo.branch === 'HEAD' && !repo.folder) return base
  return `${base}/tree/${encodeURIComponent(repo.branch)}` + (repo.folder ? '/' + encodePath(repo.folder) : '')
}

/** Paths that are usually tests, examples or docs rather than the project itself. */
const SECONDARY = [
  /(^|\/)(tests?|__tests__|spec|examples?|fixtures|docs?|benchmarks?|scripts|demo)\//i,
  /\.(test|spec|stories)\./,
]

/** The files worth fetching from a GitHub tree: source before tests, shallow before deep, large before small. */
function pickFiles(tree: TreeEntry[], folder: string) {
  const secondary = (path: string) => (SECONDARY.some(pattern => pattern.test(path)) ? 1 : 0)
  const depth = (path: string) => path.split('/').length
  return tree
    .filter(
      f =>
        f.type === 'blob' && (!folder || f.path.startsWith(folder + '/')) && isCode(f.path) && f.size < MAX_FILE_BYTES,
    )
    .sort((a, b) => secondary(a.path) - secondary(b.path) || depth(a.path) - depth(b.path) || b.size - a.size)
    .slice(0, MAX_FETCHED)
}
