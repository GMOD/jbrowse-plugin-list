import { SimpleFeature } from '@jbrowse/core/util'
import { afterEach, expect, test, vi } from 'vitest'

import { getConditionalProteinLaunches } from '../utils/launchViewUtils'
import { launchProteinAnnotationView } from './launchProteinAnnotationView'
import { proteinTrackConfs } from './proteinTrackSetup'

import type { LaunchingGenomeView } from '../utils/genomeView'
import type { AbstractSessionModel } from '@jbrowse/core/util'

afterEach(() => {
  vi.unstubAllGlobals()
})

const feature = new SimpleFeature({
  uniqueId: 'gene',
  refName: 'chr17',
  start: 0,
  end: 10,
})

const GFF = [
  '##gff-version 3',
  'P04637\tUniProtKB\tChain\t1\t393\t.\t.\t.\tID=PRO_0000185703',
  'P04637\tUniProtKB\tDNA binding\t102\t292\t.\t.\t.\t',
  '',
].join('\n')

function stubGff() {
  const fetched = vi.fn(async () => new Response(GFF))
  vi.stubGlobal('fetch', fetched)
  return fetched
}

interface StubView {
  id: string
  events: string[]
  launchTrack: (
    trackId: string,
    options: { inlineConf: Record<string, unknown> },
  ) => Promise<unknown>
  navToLocString: (loc: string, assemblyName: string) => Promise<void>
}

function stubSession(
  launchTrack: (trackId: string) => Promise<unknown> = async () => ({}),
) {
  const assemblies = new Set<string>()
  const views: StubView[] = []
  const launched: { viewId: string; trackId: string; conf: unknown }[] = []
  return {
    views,
    launched,
    addTemporaryAssembly: vi.fn((conf: Record<string, unknown>) => {
      assemblies.add(String(conf.name))
    }),
    addView: vi.fn(() => {
      const id = `view${views.length + 1}`
      const events: string[] = []
      const view: StubView = {
        id,
        events,
        // the host throws on any other form: the positional
        // (trackId, snapshot, settings, inlineConf) of the 5.0.0 betas included
        launchTrack: async (trackId, ...rest: unknown[]) => {
          const [options] = rest
          if (
            rest.length !== 1 ||
            typeof options !== 'object' ||
            options === null ||
            Object.keys(options).join() !== 'inlineConf'
          ) {
            throw new Error('launchTrack takes (trackId, { inlineConf })')
          }
          const conf = (options as { inlineConf: unknown }).inlineConf
          events.push(trackId)
          launched.push({ viewId: id, trackId, conf })
          return launchTrack(trackId)
        },
        navToLocString: async (loc, assemblyName) => {
          events.push(`nav ${loc} ${assemblyName}`)
        },
      }
      views.push(view)
      return view
    }),
    notifyError: vi.fn(),
    assemblyManager: {
      has: (name: string) => assemblies.has(name),
    },
  }
}

test('a failed UniProt download adds no assembly, track or view', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response('gone', { status: 503 })),
  )
  const s = stubSession()
  await expect(
    launchProteinAnnotationView({ session: s, feature, uniprotId: 'P04637' }),
  ).rejects.toThrow(/503/)
  expect(s.addTemporaryAssembly).not.toHaveBeenCalled()
  expect(s.addView).not.toHaveBeenCalled()
  expect(s.launched).toEqual([])
})

// the session track list rejects a config naming a temporary assembly, and the
// stub has no `addSessionTrackConf` to call
test('every track config goes to the view, under ids the view prefixes', async () => {
  stubGff()
  const s = stubSession()
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
    confidenceUrl: 'https://example.org/confidence.json',
  })
  const confs = proteinTrackConfs({
    uniprotId: 'P04637',
    featureTypes: ['Chain', 'DNA binding'],
    confidenceUrl: 'https://example.org/confidence.json',
    idPrefix: 'view1-P04637',
  })
  expect(confs).toHaveLength(3)
  expect(s.launched).toEqual(
    confs.map(conf => ({ viewId: 'view1', trackId: conf.trackId, conf })),
  )
  expect(s.views[0]?.events.at(-1)).toBe('nav P04637 P04637')
  expect(s.notifyError).not.toHaveBeenCalled()
  expect('addSessionTrackConf' in s).toBe(false)
})

// adding the assembly a second time made the host warn "already exists", and
// another isoform of an entry is the usual reason for a second view
test('a second view of an entry reuses its assembly and opens its own tracks', async () => {
  const fetched = stubGff()
  const s = stubSession()
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
  })
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
  })
  expect(fetched).toHaveBeenCalledTimes(2)
  expect(s.addTemporaryAssembly).toHaveBeenCalledOnce()
  expect(s.addView).toHaveBeenCalledTimes(2)
  const idsOf = (viewId: string) =>
    s.launched.filter(l => l.viewId === viewId).map(l => l.trackId)
  expect(idsOf('view1')).toHaveLength(2)
  expect(idsOf('view2')).toEqual(
    idsOf('view1').map(id => id.replace('view1-', 'view2-')),
  )
  expect(new Set(s.launched.map(l => l.trackId)).size).toBe(4)
})

// a view that lost its confidence track used to hand that gap to every later
// view of the entry, because the first launch's tracks were the only ones
test('a later view gets the confidence track an earlier one had no url for', async () => {
  stubGff()
  const s = stubSession()
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
  })
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
    confidenceUrl: 'https://example.org/confidence.json',
  })
  expect(
    s.launched
      .filter(l => l.trackId.endsWith('-AlphaFold-confidence'))
      .map(l => l.viewId),
  ).toEqual(['view2'])
})

test('a track that fails to open is reported by name and the rest still open', async () => {
  stubGff()
  const s = stubSession(async trackId => {
    if (trackId.endsWith('-UniProt-features')) {
      throw new Error('no such adapter')
    }
    return {}
  })
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
  })
  expect(s.notifyError).toHaveBeenCalledOnce()
  expect(s.notifyError.mock.calls[0]?.[0]).toBe(
    'Could not open the UniProt features track: Error: no such adapter',
  )
  expect(s.views[0]?.events).toEqual([
    'view1-P04637-UniProt-features',
    'view1-P04637-AlphaMissense-scores',
    'nav P04637 P04637',
  ])
})

const linkedArgs = {
  feature,
  selectedTranscript: feature,
  uniprotId: 'P04637',
  connectedViewId: 'genome1',
  connectedAssemblyName: 'hg38',
}

// the ClinVar track waits on an alignment and a range read of the VCF, so
// the tracks that need only the entry do not wait with it
test('the ClinVar track opens last, built for the view the linkage names', async () => {
  stubGff()
  const s = stubSession()
  const clinVar = vi.fn(
    async (linkage: { uniprotId: string }, idPrefix: string) => ({
      type: 'FeatureTrack',
      trackId: `${idPrefix}-ClinVar`,
      name: 'ClinVar',
      assemblyNames: [linkage.uniprotId],
    }),
  )
  await launchProteinAnnotationView({ session: s, ...linkedArgs, clinVar })
  expect(clinVar).toHaveBeenCalledWith(
    expect.objectContaining({
      connectedViewId: 'genome1',
      assemblyName: 'hg38',
      uniprotId: 'P04637',
    }),
    'view1-P04637',
  )
  expect(s.views[0]?.events.slice(-2)).toEqual([
    'nav P04637 P04637',
    'view1-P04637-ClinVar',
  ])
  expect(s.notifyError).not.toHaveBeenCalled()
})

test('no ClinVar track where the source has none, and its failure is its own', async () => {
  stubGff()
  const none = stubSession()
  await launchProteinAnnotationView({
    session: none,
    ...linkedArgs,
    clinVar: async () => undefined,
  })
  expect(none.views[0]?.events.at(-1)).toBe('nav P04637 P04637')
  expect(none.notifyError).not.toHaveBeenCalled()

  const failed = stubSession()
  await launchProteinAnnotationView({
    session: failed,
    ...linkedArgs,
    clinVar: async () => {
      throw new Error('VCF unreachable')
    },
  })
  expect(failed.views[0]?.events.at(-1)).toBe('nav P04637 P04637')
  expect(failed.notifyError.mock.calls[0]?.[0]).toBe(
    'Could not open the ClinVar track: Error: VCF unreachable',
  )
})

test('an unlinked view asks for no ClinVar track', async () => {
  stubGff()
  const s = stubSession()
  const clinVar = vi.fn(async () => undefined)
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
    clinVar,
  })
  expect(clinVar).not.toHaveBeenCalled()
})

// the host snackbars a config it rejects and resolves undefined, so a second
// message from here would say the same thing twice
test('a track the host declines adds no second error', async () => {
  stubGff()
  const s = stubSession(async () => undefined)
  await launchProteinAnnotationView({
    session: s,
    feature,
    uniprotId: 'P04637',
  })
  expect(s.notifyError).not.toHaveBeenCalled()
  expect(s.views[0]?.events.at(-1)).toBe('nav P04637 P04637')
})

test('a view that cannot open tracks fails the launch', async () => {
  stubGff()
  const s = { ...stubSession(), addView: vi.fn(() => ({ id: 'view1' })) }
  await expect(
    launchProteinAnnotationView({ session: s, feature, uniprotId: 'P04637' }),
  ).rejects.toThrow(/cannot open tracks/)
})

// The launch dialog's "Open beside the genome view" box reaches the 1D launch
// through getConditionalProteinLaunches. Callers that pass nothing (the
// extension point) keep the view below, whatever the stored preference, which
// defaults to beside. The Foldseek menu passes the stored preference, read at
// click, as its 3D launch follows it.
function splitSession() {
  const moves: unknown[] = []
  return {
    moves,
    s: {
      ...stubSession(),
      setPendingMove: (move: unknown) => moves.push(move),
      setUseWorkspaces: () => {},
    },
  }
}

const genomeView = {
  id: 'genome',
  assemblyNames: ['hg38'],
} as unknown as LaunchingGenomeView

function dialogLaunch(
  session: ReturnType<typeof splitSession>['s'],
  sideBySide?: boolean | (() => boolean),
) {
  const { launch1D } = getConditionalProteinLaunches({
    session: session as unknown as AbstractSessionModel,
    view: genomeView,
    feature,
    uniprotId: 'P04637',
    sideBySide,
  })
  return launch1D!()
}

test('the dialog 1D launch with the box ticked splits the view off to the right', async () => {
  stubGff()
  const { s, moves } = splitSession()
  await dialogLaunch(s, true)
  expect(moves).toEqual([{ type: 'splitRight', viewId: 'view1' }])
})

test('the dialog 1D launch with the box unticked stacks the view', async () => {
  stubGff()
  const { s, moves } = splitSession()
  await dialogLaunch(s, false)
  expect(s.addView).toHaveBeenCalledTimes(1)
  expect(moves).toEqual([])
})

test('a 1D launch passing no sideBySide stacks the view, preference or not', async () => {
  stubGff()
  vi.stubGlobal('localStorage', {
    getItem: () => 'true',
    setItem: () => {},
  })
  const { s, moves } = splitSession()
  await dialogLaunch(s)
  expect(s.addView).toHaveBeenCalledTimes(1)
  expect(moves).toEqual([])
})

test('a 1D launch passing the stored preference reads it at click', async () => {
  stubGff()
  let stored = false
  const { s, moves } = splitSession()
  const { launch1D } = getConditionalProteinLaunches({
    session: s as unknown as AbstractSessionModel,
    view: genomeView,
    feature,
    uniprotId: 'P04637',
    sideBySide: () => stored,
  })
  // the preference changes after the menu rendered
  stored = true
  await launch1D!()
  expect(moves).toEqual([{ type: 'splitRight', viewId: 'view1' }])
})

// A tiny layout: every view sits in a cell, a new view lands in the genome
// view's cell (the active one, as the dialog opens from its menu), and
// splitting makes a cell of its own.
function cellSession() {
  const cells: Record<string, string> = { genome: 'A' }
  let splits = 0
  const base = stubSession()
  const views: object[] = []
  const addView = vi.fn((type: string, snap: { proteinLinkage?: unknown }) => {
    const v = Object.assign(base.addView.getMockImplementation()!(), {
      proteinLinkage: snap.proteinLinkage,
    })
    cells[v.id] = 'A'
    views.push(v)
    return v
  })
  return {
    cells,
    views,
    s: {
      ...base,
      addView,
      views,
      moveViewToSplit: (id: string) => {
        cells[id] = `split${++splits}`
      },
      moveViewToTab: (id: string, tabId: string) => {
        cells[id] = cells[tabId.slice('tab-'.length)]!
      },
      tabContainingView: (id: string) => ({ tab: { id: `tab-${id}` } }),
      panelContainingView: (id: string) => ({ id: cells[id]! }),
      setPendingMove: () => {},
      setUseWorkspaces: () => {},
    },
  }
}

test('two 1D launches beside the genome view share the one other cell', async () => {
  stubGff()
  const { s, cells } = cellSession()
  const transcript = new SimpleFeature({
    uniqueId: 'tx',
    refName: 'chr17',
    start: 0,
    end: 10,
  })
  for (const uniprotId of ['P04637', 'P04637-2']) {
    const { launch1D } = getConditionalProteinLaunches({
      session: s as unknown as AbstractSessionModel,
      view: genomeView,
      feature,
      selectedTranscript: transcript,
      uniprotId,
      sideBySide: true,
    })
    await launch1D!()
  }
  expect(s.addView).toHaveBeenCalledTimes(2)
  expect(cells.view1).not.toBe(cells.genome)
  expect(cells.view2).toBe(cells.view1)
})
