// @vitest-environment jsdom
/**
 * The real view model over a headless Mol* plugin, through the events that
 * replace a structure's node, its plugin or its file under it.
 */
import { createServer } from 'node:http'

import TimeTraveller from '@jbrowse/core/util/TimeTraveller'
import { types } from '@jbrowse/mobx-state-tree'
import { StateTransforms } from 'molstar/lib/mol-plugin-state/transforms'
import { StateSelection } from 'molstar/lib/mol-state'
import { afterEach, expect, test, vi } from 'vitest'

import { caOnlyMmcif } from '../test_data/molstarStructure'
import loadMolstar from './loadMolstar'
import stateModelFactory from './model'

import type { ProteinStructureSpec } from './proteinViewSpec'
import type * as JBrowseCoreUtil from '@jbrowse/core/util'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

vi.mock('@jbrowse/core/util', async importActual => {
  const actual = await importActual<typeof JBrowseCoreUtil>()
  const { localRpcManager } = await import('../test_data/localRpcManager')
  const rpcManager = localRpcManager()
  return {
    ...actual,
    getSession: () => ({
      rpcManager,
      hovered: undefined,
      views: [],
      highlights: [],
      highlightsVisible: true,
      assemblyManager: { get: () => undefined },
      getTrackById: () => undefined,
    }),
  }
})

const Session = types.model({ views: types.array(stateModelFactory()) })
const Root = types.model({
  session: Session,
  history: types.optional(TimeTraveller, { targetPath: '../session' }),
})

const TRANSCRIPT = 'MKAAYLSMFGKEDHKPFGDDEVELFRAVPG'
const THREE_LETTER: Record<string, string> = {
  A: 'ALA',
  D: 'ASP',
  E: 'GLU',
  F: 'PHE',
  G: 'GLY',
  H: 'HIS',
  K: 'LYS',
  L: 'LEU',
  M: 'MET',
  P: 'PRO',
  R: 'ARG',
  S: 'SER',
  V: 'VAL',
  Y: 'TYR',
}
const HELIX = caOnlyMmcif([
  {
    asym: 'A',
    entity: '1',
    residues: Array.from(TRANSCRIPT, aa => THREE_LETTER[aa]!),
  },
])

const cleanups: (() => void)[] = []
afterEach(() => {
  for (const cleanup of cleanups.splice(0)) {
    cleanup()
  }
})

function openView(structures: ProteinStructureSpec[]) {
  const root = Root.create({
    session: { views: [{ type: 'ProteinView', structures }] },
  })
  const view = root.session.views[0]!
  return { root, view }
}

async function newPlugin() {
  const { PluginContext, DefaultPluginSpec, registerColorThemes } =
    await loadMolstar()
  const plugin = new PluginContext(DefaultPluginSpec())
  await plugin.init()
  registerColorThemes(plugin)
  cleanups.push(() => {
    plugin.dispose()
  })
  return plugin
}

/** Serves the helix, or what `respond` says for the nth request of a path */
async function serve(
  respond: (path: string, nth: number) => Promise<number> | number,
) {
  const asked = new Map<string, number>()
  const server = createServer((req, res) => {
    const path = req.url ?? ''
    const nth = (asked.get(path) ?? 0) + 1
    asked.set(path, nth)
    void (async () => {
      const status = await respond(path, nth)
      res.writeHead(status, { 'access-control-allow-origin': '*' })
      res.end(status === 200 ? HELIX : '')
    })()
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  cleanups.push(() => {
    server.closeAllConnections()
    server.close()
  })
  const address = server.address()
  return `http://127.0.0.1:${typeof address === 'object' ? address?.port : ''}`
}

function trajectories(plugin: PluginContext) {
  return plugin.state.data.select(
    StateSelection.Generators.ofTransformer(
      StateTransforms.Model.TrajectoryFromMmCif,
    ),
  ).length
}

const soon = { timeout: 15_000 }

test('a view restored during a stalled download does not wait on it', async () => {
  const never = new Promise<number>(() => {})
  const base = await serve((path, nth) =>
    path === '/b.cif' && nth === 1 ? never : 200,
  )
  const mapped = { userProvidedTranscriptSequence: TRANSCRIPT }
  const { view } = openView([
    { url: `${base}/a.cif`, ...mapped },
    { url: `${base}/b.cif`, ...mapped },
  ])
  view.setMolstarPluginContext(await newPlugin())
  await vi.waitFor(() => {
    expect(view.structures[0]?.loadedToMolstar).toBe(true)
  }, soon)
  view.setMolstarPluginContext(undefined)
  view.setMolstarPluginContext(await newPlugin())
  await vi.waitFor(() => {
    expect(view.showLoading).toBe(false)
  }, soon)
  expect(view.superposedCount).toBe(2)
})

// Undo applies a snapshot, which rebuilds the structure nodes of a view it
// changes without any removal of theirs
test('undoing a change to the view leaves one copy of each structure', async () => {
  const { root, view } = openView([{ data: HELIX }])
  const plugin = await newPlugin()
  view.setMolstarPluginContext(plugin)
  await vi.waitFor(() => {
    expect(view.showLoading).toBe(false)
  }, soon)
  root.history.initialize()
  const { height } = view
  view.setHeight(height + 50)
  root.history.undo()
  expect(view.height).toBe(height)
  await vi.waitFor(() => {
    expect(view.structures[0]?.loadedToMolstar).toBe(true)
    expect(trajectories(plugin)).toBe(1)
  }, soon)
})

test('undoing an added structure takes it out of Mol*', async () => {
  const { root, view } = openView([{ data: HELIX }])
  const plugin = await newPlugin()
  view.setMolstarPluginContext(plugin)
  await vi.waitFor(() => {
    expect(view.showLoading).toBe(false)
  }, soon)
  root.history.initialize()
  view.addStructure({ data: HELIX })
  await vi.waitFor(() => {
    expect(trajectories(plugin)).toBe(2)
    expect(view.showLoading).toBe(false)
  }, soon)
  root.history.undo()
  expect(view.structures).toHaveLength(1)
  await vi.waitFor(() => {
    expect(view.structures[0]?.loadedToMolstar).toBe(true)
    expect(trajectories(plugin)).toBe(1)
  }, soon)
})

test('a retried load still lights the residues the spec names', async () => {
  const base = await serve((_path, nth) => (nth === 1 ? 503 : 200))
  const { view } = openView([
    {
      url: `${base}/a.cif`,
      userProvidedTranscriptSequence: TRANSCRIPT,
      initialTranscriptResidues: { start: 3, end: 5 },
    },
  ])
  const failure = vi.spyOn(console, 'error').mockImplementation(() => {})
  view.setMolstarPluginContext(await newPlugin())
  const structure = view.structures[0]!
  await vi.waitFor(() => {
    expect(structure.statusMessage).toContain('503')
  }, soon)
  failure.mockRestore()
  structure.retryLoad()
  await vi.waitFor(() => {
    expect(structure.clickedStructureRanges).toEqual([{ start: 2, end: 5 }])
  }, soon)
  expect(structure.seedLit).toBe(true)
})

test('an assembly picked while the file loads is the one that opens', async () => {
  let release = () => {}
  const held = new Promise<number>(resolve => {
    release = () => {
      resolve(200)
    }
  })
  const base = await serve((_path, nth) => (nth === 1 ? held : 200))
  const { view } = openView([{ url: `${base}/a.cif` }])
  view.setMolstarPluginContext(await newPlugin())
  const structure = view.structures[0]!
  structure.setAssembly('2')
  release()
  await vi.waitFor(() => {
    expect(structure.loadedAssembly).toBe(structure.assembly)
    expect(structure.loadedToMolstar).toBe(true)
  }, soon)
})
