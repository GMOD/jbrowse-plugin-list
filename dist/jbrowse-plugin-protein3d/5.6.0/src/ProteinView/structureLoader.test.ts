import { types } from '@jbrowse/mobx-state-tree'
import { autorun } from 'mobx'
import { getAlphaFoldStructureUrl } from 'p2s_mapper'
import { beforeEach, expect, test, vi } from 'vitest'

import { loadStructureData } from './loadStructureData'
import { removeMolstarStructure } from './removeStructure'
import { makeStructureLoader } from './structureLoader'

import type { StructureData } from './loadStructureData'
import type {
  AlphaFoldModelFetcher,
  StructureLoaderHost,
} from './structureLoader'
import type { Instance } from '@jbrowse/mobx-state-tree'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { AlphaFoldModel, Entity } from 'p2s_mapper'

const entity = (seq: string): Entity => ({
  entityId: '1',
  seq,
  seqIds: Array.from(seq, (_, i) => i + 1),
  chains: ['A'],
})
// stand-in for a molstar Structure — the loader only passes the handle through
const molstarStructure = (id: string) => ({ id }) as unknown as Structure
// a load builds at least one structure, or it throws
const LOADED = { molstarStructures: [molstarStructure('loaded')] }

vi.mock('./loadStructureData', () => ({ loadStructureData: vi.fn() }))
const mockLoad = vi.mocked(loadStructureData)

vi.mock('./removeStructure', () => ({
  removeMolstarStructure: vi.fn(() => Promise.resolve()),
}))
const mockRemove = vi.mocked(removeMolstarStructure)

// Minimal stand-ins matching only the surface makeStructureLoader touches, so
// the test exercises the loader's guard logic without molstar/structureModel.
const TestStructure = types
  .model('TestStructure', {
    url: types.maybe(types.string),
    data: types.maybe(types.string),
    uniprotId: types.maybe(types.string),
    alphaFoldComplexId: types.maybe(types.string),
    userProvidedTranscriptSequence: types.optional(types.string, ''),
    assembly: types.maybe(types.string),
  })
  .volatile(() => ({
    loadedAssembly: undefined as string | undefined,
    entities: undefined as Entity[] | undefined,
    molstarStructures: new Array<Structure>(),

    error: undefined as unknown,
    loadAttempt: 0,
    resolvedUrl: undefined as string | undefined,
  }))
  .actions(self => ({
    setUrl(url: string) {
      self.url = url
      self.resolvedUrl = undefined
    },
    setResolvedUrl(url: string | undefined) {
      self.resolvedUrl = url
    },
    retryLoad() {
      self.loadAttempt += 1
    },
    setError(e: unknown) {
      self.error = e
    },
    setLoadError(e: unknown) {
      self.error = e
    },
    setStructureData(d: StructureData) {
      self.entities = d.entities
      self.molstarStructures = d.molstarStructures ?? []
      self.loadedAssembly = d.assembly
    },
    setAssembly(assembly: string) {
      self.assembly = assembly
    },
    clearMolstarStructures() {
      self.molstarStructures = []
    },
  }))

  .views(self => ({
    get loadedToMolstar() {
      return self.molstarStructures.length > 0
    },
    get molstarStructure() {
      return self.molstarStructures[0]
    },
  }))

const TestHost = types
  .model('TestHost', { structures: types.array(TestStructure) })
  .volatile(() => ({
    molstarPluginContext: undefined as object | undefined,
    notices: new Array<unknown>(),
  }))
  .actions(self => ({
    setPlugin(p: object | undefined) {
      self.molstarPluginContext = p
    },
    addNotice(notice: unknown) {
      self.notices = [...self.notices, notice]
    },
    /** as an undo does, which removes nothing by hand */
    replaceStructures() {
      self.structures.replace([TestStructure.create({ url: 'a.cif' })])
    },
    removeFirstStructure() {
      self.structures.remove(self.structures[0]!)
    },
  }))

type TestHostInstance = Instance<typeof TestHost>

// One cast, at the seam where the stand-in stands in for the real host
const asLoaderHost = (host: TestHostInstance) =>
  host as unknown as StructureLoaderHost

function setup(plugin: object, count = 1) {
  const host = TestHost.create({
    structures: Array.from({ length: count }, () => ({})),
  })
  host.setPlugin(plugin)
  const load = makeStructureLoader(asLoaderHost(host))
  return { host, load, structure: host.structures[0]! }
}

function setupAlphaFold(
  snapshot: { uniprotId?: string; url?: string; transcript?: string },
  fetchModels: AlphaFoldModelFetcher,
) {
  const host = TestHost.create({
    structures: [
      {
        uniprotId: snapshot.uniprotId,
        url: snapshot.url,
        userProvidedTranscriptSequence: snapshot.transcript ?? '',
      },
    ],
  })
  host.setPlugin({})
  return {
    load: makeStructureLoader(asLoaderHost(host), fetchModels),
    structure: host.structures[0]!,
  }
}

// A Mol* stand-in that records what a load's clean-up removed from it
const alphaFoldModel = (accession: string, sequence: string) => ({
  accession,
  url: `https://alphafold.ebi.ac.uk/files/AF-${accession}-F1-model_v6.cif`,
  sequence,
})

const tick = () => new Promise<void>(resolve => setTimeout(resolve, 0))

beforeEach(() => {
  mockLoad.mockReset()
})

test('loads a pending structure and marks it loaded', async () => {
  mockLoad.mockResolvedValue({ ...LOADED, entities: [entity('ABC')] })
  const { load, structure } = setup({})
  load()
  expect(mockLoad).toHaveBeenCalledTimes(1)
  await tick()
  expect(structure.loadedToMolstar).toBe(true)
  expect(structure.entities).toEqual([entity('ABC')])
})

test('does not start a second load while one is in flight', () => {
  mockLoad.mockReturnValue(new Promise(() => {}))
  const { load } = setup({})
  load()
  load()
  expect(mockLoad).toHaveBeenCalledTimes(1)
})

test('discards a stale-plugin result and reloads into the current plugin', async () => {
  const pluginA = { id: 'A' }
  const pluginB = { id: 'B' }
  let resolveFirst: (v: { entities?: Entity[] }) => void = () => {}
  mockLoad
    .mockImplementationOnce(() => new Promise(res => (resolveFirst = res)))
    .mockResolvedValueOnce({ ...LOADED, entities: [entity('B')] })

  const { host, load, structure } = setup(pluginA)
  load() // starts loading into pluginA
  host.setPlugin(pluginB) // plugin swapped while loading
  resolveFirst({ ...LOADED, entities: [entity('A')] }) // pluginA result arrives, now stale
  await tick()

  expect(structure.entities).toEqual([entity('B')])
  expect(structure.loadedToMolstar).toBe(true)
  expect(mockLoad).toHaveBeenCalledTimes(2)
})

test('a plugin swapped in mid-load loads at once, without waiting on the old load', async () => {
  const pluginA = { id: 'A' }
  const pluginB = { id: 'B' }
  let resolveFirst: (v: StructureData) => void = () => {}
  mockLoad
    .mockImplementationOnce(() => new Promise(res => (resolveFirst = res)))
    .mockResolvedValueOnce({ ...LOADED, entities: [entity('B')] })

  const { host, load, structure } = setup(pluginA)
  load()
  host.setPlugin(pluginB)
  load()
  await tick()

  expect(mockLoad).toHaveBeenCalledTimes(2)
  expect(mockLoad.mock.calls[1]![0].plugin).toBe(pluginB)
  expect(structure.entities).toEqual([entity('B')])
  expect(structure.loadedToMolstar).toBe(true)

  resolveFirst({ ...LOADED, entities: [entity('A')] })
  await tick()
  expect(structure.entities).toEqual([entity('B')])
  expect(mockLoad).toHaveBeenCalledTimes(2)
})

test('an old load landing while the new one is in flight starts no third', async () => {
  const pluginA = { id: 'A' }
  const pluginB = { id: 'B' }
  let resolveFirst: (v: StructureData) => void = () => {}
  let resolveSecond: (v: StructureData) => void = () => {}
  mockLoad
    .mockImplementationOnce(() => new Promise(res => (resolveFirst = res)))
    .mockImplementationOnce(() => new Promise(res => (resolveSecond = res)))

  const { host, load, structure } = setup(pluginA)
  load()
  host.setPlugin(pluginB)
  load()
  resolveFirst({ ...LOADED, entities: [entity('A')] })
  await tick()
  expect(mockLoad).toHaveBeenCalledTimes(2)
  load()
  expect(mockLoad).toHaveBeenCalledTimes(2)

  resolveSecond({ ...LOADED, entities: [entity('B')] })
  await tick()
  expect(structure.entities).toEqual([entity('B')])
})

// Regression: molstarStructure used to be hierarchy.current.structures[myIndex],
// but molstar orders that array by load completion while the index came from the
// model's own array — so with two structures in flight the slower-loading model
// bound to the other one's geometry, and its highlights landed on the wrong
// structure. The handle now comes back from the load that created it.
test('each structure keeps the handle its own load returned, whatever the order', async () => {
  const first = molstarStructure('first')
  const second = molstarStructure('second')
  let resolveFirst: (v: StructureData) => void = () => {}
  mockLoad
    .mockImplementationOnce(() => new Promise(res => (resolveFirst = res)))
    .mockResolvedValueOnce({ molstarStructures: [second] })

  const { host, load } = setup({}, 2)
  load()
  expect(mockLoad).toHaveBeenCalledTimes(2)

  // structures[1] finishes first — the array position no longer matches
  await tick()
  expect(host.structures[1]!.molstarStructures).toEqual([second])
  expect(host.structures[0]!.molstarStructures).toEqual([])

  resolveFirst({ molstarStructures: [first] })
  await tick()
  expect(host.structures[0]!.molstarStructures).toEqual([first])
  expect(host.structures[1]!.molstarStructures).toEqual([second])
})

test('unloading drops the handle so highlights never target a dead plugin', async () => {
  mockLoad.mockResolvedValue({ molstarStructures: [molstarStructure('a')] })
  const { load, structure } = setup({})
  load()
  await tick()
  expect(structure.molstarStructures).toHaveLength(1)

  structure.clearMolstarStructures()
  expect(structure.molstarStructures).toEqual([])
})

test('reports a load error on the structure that failed, not the view', async () => {
  const err = new Error('boom')
  // the handler logs as well as reporting, so expect the log rather than let
  // it print: an unexpected console.error in this suite is worth noticing
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  mockLoad.mockRejectedValue(err)
  const { load, structure } = setup({})
  load()
  await tick()
  expect(structure.error).toBe(err)
  expect(structure.loadedToMolstar).toBe(false)
  expect(logged).toHaveBeenCalledWith(err)
  logged.mockRestore()
})

test('a load that fails because its plugin was swapped away retries into the current one', async () => {
  const pluginA = { id: 'A' }
  const pluginB = { id: 'B' }
  let rejectFirst: (e: unknown) => void = () => {}
  mockLoad
    .mockImplementationOnce(() => new Promise((_, rej) => (rejectFirst = rej)))
    .mockResolvedValueOnce({ ...LOADED, entities: [entity('B')] })

  const { host, load, structure } = setup(pluginA)
  load()
  host.setPlugin(pluginB)
  rejectFirst(new Error('plugin disposed'))
  await tick()

  expect(structure.error).toBeUndefined()
  expect(structure.loadedToMolstar).toBe(true)
  expect(structure.entities).toEqual([entity('B')])
  expect(mockLoad).toHaveBeenCalledTimes(2)
})

// A `{ uniprotId }` structure has no file until AlphaFold DB names one: the
// spelled AF-<acc>-F1-model_v6 404s for anything folded in fragments, and the
// version moves under every config already published.
test('a uniprotId structure opens the model AlphaFold DB names for the accession', async () => {
  mockLoad.mockResolvedValue(LOADED)
  const fetchModels = vi.fn(() =>
    Promise.resolve([
      alphaFoldModel('P04637-2', 'MEEPQ'),
      alphaFoldModel('P04637', 'MEEPQSDP'),
    ]),
  )
  const { load, structure } = setupAlphaFold(
    { uniprotId: 'P04637', transcript: 'MEEPQ*' },
    fetchModels,
  )
  load()
  await tick()
  expect(fetchModels).toHaveBeenCalledWith('P04637')
  expect(structure.url).toBe(alphaFoldModel('P04637', '').url)
  expect(mockLoad).toHaveBeenCalledTimes(1)
})

test('an isoform accession opens its isoform model, not the one its transcript matches', async () => {
  mockLoad.mockResolvedValue(LOADED)
  const { load, structure } = setupAlphaFold(
    { uniprotId: 'P04637-2', transcript: 'MEEPQSDP*' },
    () =>
      Promise.resolve([
        alphaFoldModel('P04637', 'MEEPQSDP'),
        alphaFoldModel('P04637-2', 'MEEPQ'),
      ]),
  )
  load()
  await tick()
  expect(structure.url).toBe(alphaFoldModel('P04637-2', '').url)
})

// Past the length cap AlphaFold DB folds isoforms alone, dystrophin's fourteen
// and no canonical model
test('an accession with only isoform models opens the one folded from the transcript', async () => {
  mockLoad.mockResolvedValue(LOADED)
  const { load, structure } = setupAlphaFold(
    { uniprotId: 'P11532', transcript: 'MLWWEEV*' },
    () =>
      Promise.resolve([
        alphaFoldModel('P11532-2', 'MLWWEEVEDCY'),
        alphaFoldModel('P11532-5', 'MLWWEEV'),
      ]),
  )
  load()
  await tick()
  expect(structure.url).toBe(alphaFoldModel('P11532-5', '').url)
})

test('with no transcript match the canonical model wins over an isoform', async () => {
  mockLoad.mockResolvedValue(LOADED)
  const { load, structure } = setupAlphaFold({ uniprotId: 'P04637' }, () =>
    Promise.resolve([
      alphaFoldModel('P04637-2', 'MEEPQ'),
      alphaFoldModel('P04637', 'MEEPQSDP'),
    ]),
  )
  load()
  await tick()
  expect(structure.url).toBe(alphaFoldModel('P04637', '').url)
})

// An unreachable API has said nothing about the accession, so the spelled
// filename is still worth trying.
test('a failed prediction API falls back to the canonical filename', async () => {
  mockLoad.mockResolvedValue(LOADED)
  const { load, structure } = setupAlphaFold({ uniprotId: 'P04637' }, () =>
    Promise.reject(new Error('HTTP 503')),
  )
  load()
  await tick()
  expect(structure.url).toBe(getAlphaFoldStructureUrl('P04637'))
  expect(structure.loadedToMolstar).toBe(true)
})

test('a spelled filename that fails is not kept, so the next attempt asks the API again', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  mockLoad.mockRejectedValueOnce(new Error('404')).mockResolvedValue(LOADED)
  const fetchModels = vi
    .fn<AlphaFoldModelFetcher>()
    .mockRejectedValueOnce(new Error('HTTP 503'))
    .mockResolvedValue([alphaFoldModel('P04637', 'MEEP')])
  const host = TestHost.create({ structures: [{ uniprotId: 'P04637' }] })
  host.setPlugin({ id: 'A' })
  const load = makeStructureLoader(asLoaderHost(host), fetchModels)
  const structure = host.structures[0]!
  load()
  await tick()
  expect(mockLoad.mock.calls[0]![0].url).toBe(
    getAlphaFoldStructureUrl('P04637'),
  )
  expect(structure.url).toBeUndefined()
  expect(structure.resolvedUrl).toBe(getAlphaFoldStructureUrl('P04637'))
  expect(structure.error).toEqual(new Error('404'))

  host.setPlugin({ id: 'B' })
  load()
  expect(structure.resolvedUrl).toBeUndefined()
  await tick()
  expect(fetchModels).toHaveBeenCalledTimes(2)
  expect(structure.url).toBe(alphaFoldModel('P04637', '').url)
  expect(structure.resolvedUrl).toBeUndefined()
  expect(structure.loadedToMolstar).toBe(true)
  logged.mockRestore()
})

// An API that answers with no models has: spelling a filename anyway turns
// "AlphaFold has not folded this protein" into a 404 to diagnose.
test('an accession AlphaFold has no model for is reported, not guessed at', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  mockLoad.mockResolvedValue(LOADED)
  const { load, structure } = setupAlphaFold({ uniprotId: 'P99999' }, () =>
    Promise.resolve([]),
  )
  load()
  await tick()
  expect(structure.url).toBeUndefined()
  expect(structure.loadedToMolstar).toBe(false)
  expect(structure.error).toEqual(
    new Error('AlphaFold DB has no model for P99999'),
  )
  expect(mockLoad).not.toHaveBeenCalled()
  logged.mockRestore()
})

test('a complex id opens the file AlphaFold DB names for it, ahead of an accession', async () => {
  mockLoad.mockResolvedValue(LOADED)
  const fetchModels = vi.fn(() => Promise.resolve([]))
  const url =
    'https://alphafold.ebi.ac.uk/files/AF-0000000066211449-model_v1.cif'
  const fetchComplex = vi.fn(() =>
    Promise.resolve({ entity: 'AF-0000000066211449', url, chains: [] }),
  )
  const host = TestHost.create({
    structures: [
      { alphaFoldComplexId: 'AF-0000000066211449', uniprotId: 'P00441' },
    ],
  })
  host.setPlugin({})
  makeStructureLoader(asLoaderHost(host), fetchModels, fetchComplex)()
  await tick()
  expect(fetchComplex).toHaveBeenCalledWith('AF-0000000066211449')
  expect(fetchModels).not.toHaveBeenCalled()
  expect(host.structures[0]!.url).toBe(url)
  expect(host.structures[0]!.loadedToMolstar).toBe(true)
})

test('a complex AlphaFold DB does not have is reported', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  mockLoad.mockResolvedValue(LOADED)
  const host = TestHost.create({
    structures: [{ alphaFoldComplexId: 'AF-1' }],
  })
  host.setPlugin({})
  makeStructureLoader(
    asLoaderHost(host),
    () => Promise.resolve([]),
    () => Promise.resolve(undefined),
  )()
  await tick()
  expect(host.structures[0]!.error).toEqual(
    new Error('AlphaFold DB has no complex AF-1'),
  )
  expect(mockLoad).not.toHaveBeenCalled()
  logged.mockRestore()
})

test('a structure that already has a url never asks AlphaFold DB', async () => {
  mockLoad.mockResolvedValue(LOADED)
  const fetchModels = vi.fn(() => Promise.resolve([]))
  const { load, structure } = setupAlphaFold(
    { uniprotId: 'P04637', url: 'https://e.com/mine.cif' },
    fetchModels,
  )
  load()
  await tick()
  expect(fetchModels).not.toHaveBeenCalled()
  expect(structure.url).toBe('https://e.com/mine.cif')
})

// The autorun reruns whenever any structure changes, and a retry clears the
// error it is retrying, so a 404 used to flicker back to loading every time a
// sibling landed.
test('a failure in the current plugin is not retried by an unrelated rerun', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const err = new Error('404')
  mockLoad.mockRejectedValueOnce(err).mockResolvedValue(LOADED)
  const { load, structure } = setup({}, 2)
  load()
  await tick()
  expect(structure.error).toBe(err)
  load()
  expect(mockLoad).toHaveBeenCalledTimes(2)
  expect(structure.error).toBe(err)
  logged.mockRestore()
})

test('a failed load loads again when the structure asks to retry', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  mockLoad.mockRejectedValueOnce(new Error('503')).mockResolvedValue(LOADED)
  const { load, structure } = setup({})
  const dispose = autorun(load)
  await tick()
  expect(structure.error).toEqual(new Error('503'))
  structure.retryLoad()
  expect(structure.error).toBeUndefined()
  await tick()
  expect(mockLoad).toHaveBeenCalledTimes(2)
  expect(structure.loadedToMolstar).toBe(true)
  dispose()
  logged.mockRestore()
})

// B landing reran the autorun while A was in flight, and that run, skipping A
// as loading, never read A's attempt, so A's Retry bumped a counter nothing
// observed
test('a retry is heard after another structure landed during the failing load', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  let failFirst: (e: unknown) => void = () => {}
  mockLoad
    .mockImplementationOnce(() => new Promise((_, rej) => (failFirst = rej)))
    .mockResolvedValue(LOADED)
  const { host, load } = setup({}, 2)
  const [a, b] = host.structures
  const dispose = autorun(load)
  await tick()
  expect(b!.loadedToMolstar).toBe(true)
  failFirst(new Error('404'))
  await tick()
  expect(a!.error).toEqual(new Error('404'))
  a!.retryLoad()
  await tick()
  expect(mockLoad).toHaveBeenCalledTimes(3)
  expect(a!.loadedToMolstar).toBe(true)
  dispose()
  logged.mockRestore()
})

test('a structure removed during its AlphaFold lookup is never loaded', async () => {
  let answer: (models: AlphaFoldModel[]) => void = () => {}
  const host = TestHost.create({ structures: [{ uniprotId: 'P04637' }] })
  host.setPlugin({})
  const load = makeStructureLoader(
    asLoaderHost(host),
    () => new Promise(res => (answer = res)),
  )
  load()
  host.removeFirstStructure()
  answer([alphaFoldModel('P04637', 'MEEP')])
  await tick()
  expect(mockLoad).not.toHaveBeenCalled()
})

// A structure removed while its file was still downloading has no
// molstarStructure for removeStructure to take out, and the load that lands
// afterwards still puts a trajectory in Mol*. Left there it stays on the canvas
// and joins the next superposition as a structure the view does not know about.
test('a structure removed mid-load takes its trajectory out of Mol* when it lands', async () => {
  const structureHandle = molstarStructure('ghost')
  let resolveLoad: (v: StructureData) => void = () => {}
  mockLoad.mockImplementationOnce(() => new Promise(res => (resolveLoad = res)))
  const plugin = {}
  const host = TestHost.create({ structures: [{ url: 'a.cif' }] })
  host.setPlugin(plugin)
  const load = makeStructureLoader(asLoaderHost(host))
  load()

  host.removeFirstStructure()
  resolveLoad({ molstarStructures: [structureHandle] })
  await tick()

  expect(mockRemove).toHaveBeenCalledWith({
    plugin,
    molstarStructure: structureHandle,
  })
})

test.each([
  [
    'removed',
    (host: TestHostInstance) => {
      host.removeFirstStructure()
    },
  ],
  [
    'replaced',
    (host: TestHostInstance) => {
      host.replaceStructures()
    },
  ],
])('a structure %s leaves Mol*, once', async (_how, leave) => {
  mockLoad.mockResolvedValue(LOADED)
  const plugin = {}
  const { host, load, structure } = setup(plugin)
  load()
  await tick()
  const { molstarStructure } = structure
  leave(host)
  load()
  load()
  expect(mockRemove.mock.calls).toEqual([[{ plugin, molstarStructure }]])
})

test("a removal that fails is a notice while its plugin is the view's", async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  const failure = new Error('plugin disposed')
  mockLoad.mockResolvedValue(LOADED)
  mockRemove.mockRejectedValue(failure)
  const { host, load } = setup({}, 2)
  load()
  await tick()
  host.removeFirstStructure()
  load()
  await tick()
  expect(host.notices).toEqual([failure])

  host.removeFirstStructure()
  load()
  host.setPlugin(undefined)
  await tick()
  expect(host.notices).toEqual([failure])
  expect(logged).toHaveBeenCalledTimes(2)
  mockRemove.mockResolvedValue()
  logged.mockRestore()
})

// A remount retries the load from the start, so the last attempt's failure is
// stale — and while it sat there `loading` read the structure as settled, so a
// wait on the view finished in the middle of the retry.
test('a retry clears the failure it is retrying', async () => {
  const logged = vi.spyOn(console, 'error').mockImplementation(() => {})
  let settleSecond: (v: StructureData) => void = () => {}
  mockLoad
    .mockRejectedValueOnce(new Error('boom'))
    .mockImplementationOnce(() => new Promise(res => (settleSecond = res)))

  const { host, load, structure } = setup({ id: 'A' })
  load()
  await tick()
  expect(structure.error).toEqual(new Error('boom'))

  host.setPlugin({ id: 'B' })
  load()
  expect(structure.error).toBeUndefined()

  settleSecond(LOADED)
  await tick()
  expect(structure.loadedToMolstar).toBe(true)
  logged.mockRestore()
})

// A load reports the assembly it built, as loadStructureData does
function loadsAssembly() {
  mockLoad.mockImplementation(({ structure }) => {
    const { assembly } = structure as { assembly?: string }
    return Promise.resolve({
      assembly,
      molstarStructures: [molstarStructure(assembly ?? 'first')],
    })
  })
}

test('a structure switched to another assembly leaves Mol* and loads it', async () => {
  loadsAssembly()
  const plugin = {}
  const { load, structure } = setup(plugin)
  load()
  await tick()
  const first = structure.molstarStructures[0]

  structure.setAssembly('deposited')
  load()
  expect(mockRemove).toHaveBeenCalledWith({ plugin, molstarStructure: first })
  await tick()
  expect(mockLoad).toHaveBeenCalledTimes(2)
  expect(structure.loadedToMolstar).toBe(true)
  expect(structure.molstarStructures).toEqual([molstarStructure('deposited')])

  load()
  expect(mockLoad).toHaveBeenCalledTimes(2)
})

test('an assembly changed mid-load is loaded once the first load lands', async () => {
  loadsAssembly()
  let resolveFirst: (v: StructureData) => void = () => {}
  mockLoad.mockImplementationOnce(
    () => new Promise(res => (resolveFirst = res)),
  )
  const { load, structure } = setup({})
  load()
  structure.setAssembly('2')
  load()
  expect(mockLoad).toHaveBeenCalledTimes(1)

  resolveFirst({ molstarStructures: [molstarStructure('first')] })
  await tick()
  load()
  await tick()
  expect(mockLoad).toHaveBeenCalledTimes(2)
  expect(structure.molstarStructures).toEqual([molstarStructure('2')])
})
