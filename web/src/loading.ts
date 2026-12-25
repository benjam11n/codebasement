// Opening projects: dropped or picked folders, and GitHub repositories. Folders are read here and never uploaded.

/** Pairs of a path and a file. */
type DroppedFiles = [string, File][]

/** Increases with each project the player asks for. Only the latest request is opened. */
let latest = 0

/** Puts the GitHub repository of a project in the page address, so the page can be shared. */
const showAddress = (p?: Project) =>
  history.replaceState(null, '', p?.repo ? '#' + repoPath(p.repo) : location.pathname + location.search)

/** Whether a new project would interrupt something: the game is starting, or a run is under way. */
const busy = () => game === null || [STORY, RUN, OVER, WAITING].includes(scene())

/** Loads files that were just read. `request` is the value of `latest` when they were asked for. */
async function openFiles(files: Files, request: number, name: string, from: string, repo?: Repo) {
  const all = bundle(files)
  if (!all.files) {
    toast('There is no code in there that I can read.', 5000)
    return
  }
  // A finished download never ends a run: it waits until the run is over.
  if (busy()) toast(`${name} is here. It opens after this run.`, 4000)
  else toast('reading it', 60000)
  // Waits at least once, so the toast is drawn before loading blocks the page.
  do await sleep(30)
  while (busy())
  if (request !== latest) return
  // Nothing below awaits, so nothing can happen in between.
  if (PROJECTS.some(p => p.name === name && p.from !== from)) name = from
  const existing = PROJECTS.findIndex(p => p.name === name)
  const i = existing < 0 ? PROJECTS.length : existing
  PROJECTS[i] = { name, from, repo, data: utf8(all.text) }
  const floors = load(i)
  if (floors) showAddress(PROJECTS[i])
  if (floors) toast(`${name}: ${all.files} files, ready`)
  else toast('I found files, but no functions that could fight back.', 5000)
  view.focus()
}

async function openFolder(list: () => DroppedFiles | Promise<DroppedFiles>, name: string) {
  const request = ++latest
  toast('reading your code', 60000)
  try {
    const files: Files = []
    for (const [path, file] of await list())
      if (isCode(path) && file.size < MAX_FILE_BYTES) files.push([path, await file.text()])
    await openFiles(files, request, name, `${name} (folder)`)
  } catch (error) {
    if (request === latest) report(error, 'I could not read that folder.')
  }
}

folderInput.onchange = () => {
  const files = [...(folderInput.files ?? [])]
  // webkitRelativePath starts with the name of the folder that was chosen.
  const inFolder = (f: File) => f.webkitRelativePath.split('/').slice(1).join('/')
  if (files.length)
    openFolder(() => files.map((f): [string, File] => [inFolder(f), f]), files[0].webkitRelativePath.split('/')[0])
  folderInput.value = ''
}

let dragDepth = 0
addEventListener('dragenter', e => {
  e.preventDefault()
  dragDepth++
  el('drop').hidden = false
})
addEventListener('dragleave', () => {
  if (--dragDepth <= 0) {
    dragDepth = 0
    el('drop').hidden = true
  }
})
addEventListener('dragover', e => e.preventDefault())
addEventListener('drop', e => {
  e.preventDefault()
  dragDepth = 0
  el('drop').hidden = true
  const entries = [...(e.dataTransfer?.items ?? [])].map(item => item.webkitGetAsEntry?.()).filter(entry => !!entry)
  if (entries.length) openFolder(() => listEntries(entries), entries[0].name)
})

/** All files in dropped files and folders, with their paths. */
async function listEntries(entries: FileSystemEntry[]) {
  const found: DroppedFiles = []
  async function visit(entry: FileSystemEntry, path: string) {
    if (entry.isFile) {
      found.push([path, await new Promise<File>((ok, fail) => (entry as FileSystemFileEntry).file(ok, fail))])
      return
    }
    if (path && !isSearchedFolder(entry.name)) return
    const reader = (entry as FileSystemDirectoryEntry).createReader()
    for (;;) {
      const batch = await new Promise<FileSystemEntry[]>((ok, fail) => reader.readEntries(ok, fail))
      if (!batch.length) return
      for (const child of batch) await visit(child, path ? path + '/' + child.name : child.name)
    }
  }
  for (const entry of entries) await visit(entry, entry.isFile ? entry.name : '')
  return found
}

function openRepo(link: string) {
  const repo = parseRepo(link)
  if (!repo) {
    toast('That should look like github.com/owner/name.', 4000)
    return
  }
  storage.set('repo', link.trim())
  const request = ++latest
  fetchRepo(repo, request)
    .then(files => files && openFiles(files, request, repo.name, `${repo.owner}/${repo.name}`, repo))
    .catch(error => {
      if (request === latest) report(error, 'GitHub did not answer.')
    })
}

dialog.addEventListener('close', () => {
  view.focus()
  if (dialog.returnValue === 'go') openRepo(repoInput.value)
})

// A GitHub link pasted outside a run opens that repository.
addEventListener('paste', e => {
  const s = e.clipboardData?.getData('text') ?? ''
  if (!isTyping() && scene() !== RUN && /github\.com\/[^/]+\/[^/]+/i.test(s) && parseRepo(s)) openRepo(s)
})

function followAddress() {
  const s = location.hash.slice(1)
  if (parseRepo(s)) openRepo(s)
}
addEventListener('hashchange', followAddress)

/** The code files of a public repository. Returns undefined if a newer request came in meanwhile. */
async function fetchRepo(repo: Repo, request: number) {
  const { owner, name, branch, folder } = repo
  const ref = encodeURIComponent(branch)
  toast('asking GitHub', 60000)
  const tree = await fetch(`https://api.github.com/repos/${owner}/${name}/git/trees/${ref}?recursive=1`).catch(() => {
    throw new Problem("I can't reach GitHub. Are you online?")
  })
  if (tree.status === 404) throw new Problem('There is no public project there. Is it private, or spelled differently?')
  if (tree.status === 403 || tree.status === 429)
    throw new Problem('GitHub says: too many questions for now. Try again in an hour, or open a folder.')
  if (!tree.ok) throw new Problem('GitHub did not answer.')
  const list = pickFiles((await tree.json()).tree, folder)
  if (!list.length) throw new Problem('There is no code in there that I can read.')

  const files: Files = []
  let next = 0
  let done = 0
  const download = async () => {
    while (next < list.length && request === latest) {
      const { path } = list[next++]
      const file = await fetch(`https://raw.githubusercontent.com/${owner}/${name}/${ref}/${encodePath(path)}`).catch(
        () => null,
      )
      if (file?.ok) files.push([folder ? path.slice(folder.length + 1) : path, await file.text()])
      if (++done % 10 === 0 && request === latest) toast(`${owner}/${name}: ${done} of ${list.length} files`, 60000)
    }
  }
  await Promise.all(Array.from({ length: 12 }, download))
  if (request !== latest) return
  if (!files.length) throw new Problem('GitHub did not hand out the files. Try again in a while.')
  return files.sort((a, b) => (a[0] < b[0] ? -1 : 1))
}
