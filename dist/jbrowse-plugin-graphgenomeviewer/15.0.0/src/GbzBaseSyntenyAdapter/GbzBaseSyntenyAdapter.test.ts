import fs from 'fs'
import os from 'os'
import path from 'path'

import { Subgraph } from '@gmod/gbz-base'
import {
  NoReferenceSampleError,
  cutWindowGFA,
  cutWindowTables,
  referencePathQuery,
  resolveReferenceSample,
} from '@jbrowse/bandage-core/gbzWindow'
import { gfaTables } from '@jbrowse/bandage-core/gfa/gfaTables'
import { graphTablesGFA } from '@jbrowse/bandage-core/gfa/graphTables'
import { walkRowsOf } from '@jbrowse/bandage-core/layout/walkRowRuns'
import { walkRows } from '@jbrowse/bandage-core/layout/walkRows'
import { loadGraph } from '@jbrowse/bandage-core/pipeline'
import { numericCigarToString } from '@jbrowse/cigar-utils'
import PluginManager from '@jbrowse/core/PluginManager'
import { readConfObject } from '@jbrowse/core/configuration'
import { firstValueFrom } from 'rxjs'
import { toArray } from 'rxjs/operators'

import { laneAssemblyName } from '../synteny/lanePairs.ts'
import Adapter, {
  NoHaplotypeIndexError,
  PairTargetError,
  widestWalkGap,
} from './GbzBaseSyntenyAdapter.ts'
import configSchema from './configSchema.ts'
import GbzBaseSyntenyAdapterF from './index.ts'

import type { WalkCut } from '../GfaTabixAdapter/walkCut.ts'
import type { GBZBase } from '@gmod/gbz-base'
import type { GraphTables } from '@jbrowse/bandage-core/gfa/graphTables'
import type { SyntenyMate } from '@jbrowse/synteny-core'

// micb-kir3dl1.gbz.db is gbwt-rs's 46-sample HPRC slice (MICB on chr6, KIR3DL1
// on chr19), built by upstream gbz-base; its GRCh38 chr6 fragment starts at
// 31498140. The sampled companion has no anchor rows, the other one does.
const loc = () => ({
  localPath: require.resolve('./test_data/micb-kir3dl1.gbz.db'),
  locationType: 'LocalPathLocation' as const,
})

const sampledCompanion = () => ({
  localPath:
    require.resolve('./test_data/micb-kir3dl1.sampled.haplotype-index.db'),
  locationType: 'LocalPathLocation' as const,
})

function makeAdapter(conf: Record<string, unknown> = {}) {
  return new Adapter(
    configSchema.create({
      gbzDbLocation: loc(),
      haplotypeIndexLocation: sampledCompanion(),
      assemblyNames: ['hg38'],
      assemblyNameToPanSN: { hg38: 'GRCh38#0' },
      context: 0,
      ...conf,
    }),
  )
}

const feats = (
  adapter: Adapter,
  region: Record<string, unknown>,
  opts: Record<string, unknown> = {},
) =>
  firstValueFrom(
    adapter.getFeatures(region as never, opts as never).pipe(toArray()),
  )

const clipped = (adapter: Adapter, region: Record<string, unknown>) =>
  firstValueFrom(
    adapter
      .getFeaturesInMultipleRegions([region] as never, {
        clipToRegion: true,
      })
      .pipe(toArray()),
  )

const mateOf = (f: { get: (k: string) => unknown }) =>
  f.get('mate') as SyntenyMate
const cigarOf = (f: { get: (k: string) => unknown }) => f.get('CIGAR') as string

const window = {
  refName: 'chr6',
  start: 31500000,
  end: 31501000,
  assemblyName: 'hg38',
}

test('the anchor window answers one record per haplotype fragment, PanSN-named and overlapping the window', async () => {
  const fa = await feats(makeAdapter(), window)
  expect(fa.length).toBeGreaterThan(40)
  const lanes = new Set(fa.map(f => mateOf(f).assemblyName))
  expect(lanes.size).toBeGreaterThan(40)
  for (const lane of lanes) {
    expect(lane).toMatch(/^[^#]+#\d+$/)
  }
  for (const f of fa) {
    expect(f.get('assemblyName')).toBe('hg38')
    expect(f.get('refName')).toBe('chr6')
    // a record runs to its node boundaries; the base class clips it to the
    // window when asked
    expect(f.get('start')).toBeLessThan(window.end)
    expect(f.get('end')).toBeGreaterThan(window.start)
    expect(f.get('end')).toBeGreaterThan(f.get('start'))
    expect(f.get('CIGAR')).toMatch(/^(\d+[MID])+$/)
    expect([1, -1]).toContain(f.get('strand'))
    const mate = mateOf(f)
    expect(mate.end).toBeGreaterThan(mate.start)
    expect(mate.refName).not.toBe('')
  }
  expect(fa.some(f => f.get('strand') === -1)).toBe(true)
  expect(fa.some(f => f.get('strand') === 1)).toBe(true)
})

test('a window at fractional bp, as a synteny view asks, reads the whole bp around it', async () => {
  const fa = await feats(makeAdapter(), {
    ...window,
    start: window.start + 0.3,
    end: window.end - 0.3,
  })
  expect(fa).toHaveLength((await feats(makeAdapter(), window)).length)
})

test('the other reference sample is a lane too, at its own prefix', async () => {
  const fa = await feats(makeAdapter(), window)
  expect(fa.some(f => mateOf(f).assemblyName === 'CHM13#0')).toBe(true)
})

test('a listed haplotype assembly labels its lane', async () => {
  const [first] = await feats(makeAdapter(), window)
  const prefix = mateOf(first!).assemblyName
  const fa = await feats(
    makeAdapter({
      assemblyNames: ['hg38', 'hap_a'],
      assemblyNameToPanSN: { hg38: 'GRCh38#0', hap_a: prefix },
    }),
    window,
  )
  expect(fa.some(f => mateOf(f).assemblyName === 'hap_a')).toBe(true)
  expect(fa.some(f => mateOf(f).assemblyName === prefix)).toBe(false)
})

test('a mapped haplotype assembly labels its lane without a second listing', async () => {
  const [first] = await feats(makeAdapter(), window)
  const prefix = mateOf(first!).assemblyName
  const adapter = makeAdapter({
    assemblyNames: ['hg38'],
    assemblyNameToPanSN: { hg38: 'GRCh38#0', hap_a: prefix },
  })
  const fa = await feats(adapter, window)
  expect(fa.some(f => mateOf(f).assemblyName === 'hap_a')).toBe(true)
  const { lanes } = await adapter.getHeader()
  expect(lanes.find(l => l.label === prefix)?.name).toBe('hap_a')
})

test('ids are the same across two fetches of one window', async () => {
  const adapter = makeAdapter()
  const ids = async () => (await feats(adapter, window)).map(f => f.id()).sort()
  const a = await ids()
  expect(new Set(a).size).toBe(a.length)
  expect(await ids()).toEqual(a)
  expect(a[0]).toMatch(/^[^#]+#\d+#chr6@\d+\.\d+$/)
})

test('clipToRegion cuts a record to the window and drops its CIGAR', async () => {
  const fa = await clipped(makeAdapter(), {
    ...window,
    start: 31500200,
    end: 31500400,
  })
  expect(fa.length).toBeGreaterThan(0)
  for (const f of fa) {
    expect(f.get('start')).toBeGreaterThanOrEqual(31500200)
    expect(f.get('end')).toBeLessThanOrEqual(31500400)
    expect(f.get('CIGAR')).toBeUndefined()
    expect(f.id()).toMatch(/:31500200-31500400$/)
  }
})

test('a target assembly keeps only that haplotype', async () => {
  const adapter = makeAdapter()
  const all = await feats(adapter, window)
  const prefix = mateOf(all[0]!).assemblyName
  const one = await feats(adapter, window, { targetAssemblyName: prefix })
  expect(one.length).toBeGreaterThan(0)
  expect(one.every(f => mateOf(f).assemblyName === prefix)).toBe(true)
  expect(one.length).toBe(
    all.filter(f => mateOf(f).assemblyName === prefix).length,
  )
})

// A pairwise synteny view names its one lane as the target. The target was
// applied to what came back, so gbz-base was handed no predicate, walked every
// haplotype in the graph and had all but one thrown away.
test('a target assembly is what gbz-base is asked to walk', async () => {
  const adapter = makeAdapter()
  const all = await feats(adapter, window)
  const target = mateOf(all[0]!).assemblyName
  const other = all
    .map(f => mateOf(f).assemblyName)
    .find(name => name !== target)!
  const { db } = await (
    adapter as unknown as {
      graph: () => Promise<{ db: GBZBase }>
    }
  ).graph()
  const read = vi.spyOn(db, 'getAlignments')

  await feats(adapter, window, { targetAssemblyName: target })
  const { keep } = read.mock.calls.at(-1)![0]
  const named = (lane: string) => {
    const [sample, haplotype] = lane.split('#')
    return { sample: sample!, haplotype: +haplotype!, contig: '', fragment: 0 }
  }
  expect(keep?.(named(target))).toBe(true)
  expect(keep?.(named(other))).toBe(false)
  read.mockRestore()
})

test('a window on a haplotype lane answers nothing, with or without a target', async () => {
  const adapter = makeAdapter()
  const region = { ...window, assemblyName: 'HG00438#1' }
  expect(await feats(adapter, region)).toEqual([])
  expect(
    await feats(adapter, region, { targetAssemblyName: 'HG00621#2' }),
  ).toEqual([])
})

test('a window before the reference fragment is empty rather than an error', async () => {
  expect(
    await feats(makeAdapter(), { ...window, start: 0, end: 1000 }),
  ).toEqual([])
})

test('a window past the fragment end is clamped to it', async () => {
  const fa = await feats(makeAdapter(), {
    ...window,
    start: 31500000,
    end: 40000000,
  })
  expect(fa.length).toBeGreaterThan(0)
})

test('the reference contigs are the anchor refNames; a haplotype prefix lists its own', async () => {
  const adapter = makeAdapter()
  const anchor = await adapter.getRefNames({ assemblyName: 'hg38' })
  expect(anchor).toEqual(expect.arrayContaining(['chr6', 'chr19']))
  expect(anchor).not.toContain('chrM')
  // the haplotypes' contigs are GenBank scaffold names, not chromosomes
  const hap = await adapter.getRefNames({ assemblyName: 'HG00438#1' })
  expect(hap.length).toBeGreaterThan(0)
  expect(hap).not.toContain('chr6')
  expect(await adapter.getRefNames({ assemblyName: 'nobody' })).toEqual([])
})

// the header's lanes are every haplotype but the reference sample's
const laneLabels = async (adapter: Adapter) =>
  (await adapter.getHeader()).lanes.map(lane => lane.label)

test('the reference sample comes from the anchor prefix, the tag, or the slot', async () => {
  expect(await makeAdapter().getHeader()).toMatchObject({
    hasCoarseTier: false,
    anchorAssemblyName: 'hg38',
  })
  expect(await laneLabels(makeAdapter())).toContain('CHM13#0')
  expect(await laneLabels(makeAdapter())).not.toContain('GRCh38#0')
  expect(
    await laneLabels(
      makeAdapter({ assemblyNames: ['GRCh38'], assemblyNameToPanSN: {} }),
    ),
  ).not.toContain('GRCh38#0')
  await expect(
    makeAdapter({
      assemblyNames: ['mm39'],
      assemblyNameToPanSN: {},
    }).getHeader(),
  ).rejects.toThrow(NoReferenceSampleError)
  const chm13 = makeAdapter({
    assemblyNameToPanSN: {},
    referenceSample: 'CHM13',
  })
  expect(await laneLabels(chm13)).toContain('GRCh38#0')
  expect(await laneLabels(chm13)).not.toContain('CHM13#0')
  const fa = await feats(chm13, {
    refName: 'chr6',
    start: 31352000,
    end: 31352500,
    assemblyName: 'hg38',
  })
  expect(fa.length).toBeGreaterThan(0)
  expect(fa.some(f => mateOf(f).assemblyName === 'GRCh38#0')).toBe(true)
})

// One record per haplotype contig through the window, at any context: gbz-base
// joins the pieces of a walk that leaves the window's nodes and comes back.
// HG03516#2 carries this window on two contigs (JAGYYS010000003.1 forward and
// JAGYYS010000196.1 reverse), and those are two walks, so 89 lanes are 90
// records
test('context does not decide the record count: one record per haplotype contig at 0 and at 1000', async () => {
  const walks = (fs: Awaited<ReturnType<typeof feats>>) =>
    new Set(fs.map(f => `${mateOf(f).assemblyName}/${mateOf(f).refName}`))
  const wide = await feats(makeAdapter({ context: 1000 }), window)
  expect(wide.length).toBe(walks(wide).size)
  expect(new Set(wide.map(f => mateOf(f).assemblyName)).size).toBe(
    wide.length - 1,
  )
  const narrow = await feats(makeAdapter(), window)
  expect(narrow.length).toBe(wide.length)
  expect(walks(narrow)).toEqual(walks(wide))
})

test('the header declares every haplotype but the reference as a lane, named the way its features are', async () => {
  const { lanes } = await makeAdapter({
    assemblyNames: ['hg38', 'HG00621.1'],
    assemblyNameToPanSN: { hg38: 'GRCh38#0', 'HG00621.1': 'HG00621#1' },
  }).getHeader()
  expect(lanes.length).toBeGreaterThan(50)
  expect(lanes.some(l => l.group === 'GRCh38')).toBe(false)
  expect(lanes.find(l => l.label === 'CHM13#0')).toEqual({
    name: 'CHM13#0',
    label: 'CHM13#0',
    group: 'CHM13',
  })
  expect(lanes.find(l => l.label === 'HG00621#1')).toEqual({
    name: 'HG00621.1',
    label: 'HG00621#1',
    group: 'HG00621',
  })
  expect(lanes.find(l => l.label === 'HG00621#2')?.name).toBe('HG00621#2')
})

test("an assembly mapped to a diploid's sample names neither of its lanes, and answers a fetch for it by name", async () => {
  const adapter = makeAdapter({
    assemblyNames: ['hg38'],
    assemblyNameToPanSN: { hg38: 'GRCh38#0', hg621: 'HG00621' },
  })
  const { lanes } = await adapter.getHeader()
  expect(lanes.filter(l => l.group === 'HG00621').map(l => l.name)).toEqual([
    'HG00621#1',
    'HG00621#2',
  ])
  const lanesOf = async (haplotypes: string[]) => [
    ...new Set(
      (await feats(adapter, window, { haplotypes })).map(
        f => mateOf(f).assemblyName,
      ),
    ),
  ]
  expect(await lanesOf(['hg621'])).toEqual(['hg621'])
  expect((await lanesOf(['HG00621#1', 'HG00621#2'])).sort()).toEqual([
    'HG00621#1',
    'HG00621#2',
  ])
})

test('the graph lists its haplotypes with their contigs, and a fetch can be narrowed to some of them', async () => {
  const adapter = makeAdapter()
  const haplotypes = await adapter.getHaplotypes()
  expect(haplotypes.length).toBeGreaterThan(50)
  const grch38 = haplotypes.find(h => h.prefix === 'GRCh38#0')
  expect(grch38?.isReference).toBe(true)
  expect(grch38?.contigs).toContain('chr6')
  const hg00621 = haplotypes.filter(h => h.sample === 'HG00621')
  expect(hg00621.map(h => h.haplotype).sort()).toEqual([1, 2])
  const all = await feats(adapter, window)
  const some = await feats(adapter, window, {
    haplotypes: ['HG00621', 'HG00438#1'],
  })
  const lanes = new Set(some.map(f => mateOf(f).assemblyName))
  expect(some.length).toBeGreaterThan(0)
  expect(some.length).toBeLessThan(all.length)
  expect(
    [...lanes].every(l => l.startsWith('HG00621#') || l === 'HG00438#1'),
  ).toBe(true)
  const mapped = makeAdapter({
    assemblyNames: ['hg38', 'HG00621.1'],
    assemblyNameToPanSN: { hg38: 'GRCh38#0', 'HG00621.1': 'HG00621#1' },
  })
  const byAssemblyName = await feats(mapped, window, {
    haplotypes: ['HG00621.1'],
  })
  expect(byAssemblyName.length).toBeGreaterThan(0)
  expect(new Set(byAssemblyName.map(f => mateOf(f).assemblyName))).toEqual(
    new Set(['HG00621.1']),
  )
})

test('the node limit fails lanes as a zoom-in notice naming how far to zoom, and a graph cut naming a span that fits', async () => {
  const adapter = makeAdapter({ nodeLimit: 2 })
  const lanes: unknown = await feats(adapter, window).catch((e: unknown) => e)
  expect(lanes).toMatchObject({
    name: 'NodeLimitError',
    regionTooLarge: true,
    message: expect.stringMatching(/^Zoom in about [\d.]+× to see lanes$/),
  })
  const graph: unknown = await adapter
    .getSubgraph(window)
    .catch((e: unknown) => e)
  expect(graph).toMatchObject({
    name: 'NodeLimitError',
    regionTooLarge: true,
    message: expect.stringMatching(
      /^Zoom in to about [\d.]+[KM]?bp to see the graph$/,
    ),
  })
})

test('a lane name resolves at haplotype depth before sample depth', () => {
  const name = 'HG002#2'
  expect(laneAssemblyName({}, name)).toBe('HG002#2')
  expect(laneAssemblyName({ HG002: 'hg002' }, name)).toBe('hg002')
  expect(laneAssemblyName({ HG002: 'hg002', 'HG002#2': 'hg002_p' }, name)).toBe(
    'hg002_p',
  )
})

const gfaLines = (gfa: string, kind: string) =>
  gfa.split('\n').filter(line => line.startsWith(`${kind}\t`))

// a cut as the GFA its tables stand for
async function cutGFA(cut: Promise<string | GraphTables>) {
  const tables = await cut
  return typeof tables === 'string' ? tables : graphTablesGFA(tables)
}

test('getSubgraph cuts the window as GFA with the reference walk first and every haplotype PanSN-named', async () => {
  const gfa = await cutGFA(makeAdapter().getSubgraph(window))
  expect(gfaLines(gfa, 'S').length).toBeGreaterThan(30)
  expect(gfaLines(gfa, 'L').length).toBeGreaterThan(30)
  const walks = gfaLines(gfa, 'W').map(line => line.split('\t'))
  expect(walks.length).toBeGreaterThan(40)
  expect(walks[0]!.slice(1, 5)).toEqual(['GRCh38', '0', 'chr6', '31499826'])
  for (const walk of walks) {
    expect(walk[2]).toMatch(/^\d+$/)
    expect(walk[1]).not.toBe('unknown')
    expect(walk[6]).toMatch(/^([<>]\d+)+$/)
  }
})

test('getSubgraph with contained snarls holds more nodes than the reference walk alone', async () => {
  const region = { ...window, start: 31500000, end: 31501000 }
  const withSnarls = await cutGFA(makeAdapter().getSubgraph(region))
  const without = await cutGFA(
    makeAdapter({ subgraphSnarls: 'none' }).getSubgraph(region),
  )
  expect(gfaLines(withSnarls, 'S').length).toBeGreaterThan(
    gfaLines(without, 'S').length,
  )
})

test('a companion haplotype index names the walks the same way', async () => {
  const companion = makeAdapter({
    haplotypeIndexLocation: {
      localPath: require.resolve('./test_data/micb-kir3dl1.haplotype-index.db'),
      locationType: 'LocalPathLocation',
    },
  })
  const [a, b] = await Promise.all([
    cutGFA(makeAdapter().getSubgraph(window as never)),
    cutGFA(companion.getSubgraph(window as never)),
  ])
  expect(b).toBe(a)
  const fa = await feats(companion, window)
  expect(fa.length).toBeGreaterThan(40)
})

// The set reaches gbz-base as its keep predicate, so the cut is the chosen
// walks and the nodes they visit: fewer S lines, not just fewer W lines. Lane
// names resolve through assemblyNameToPanSN the way getFeatures's do.
test('getSubgraph for a haplotype set keeps those walks, the reference, and only their nodes', async () => {
  const adapter = makeAdapter({
    assemblyNames: ['hg38', 'hg01106_p'],
    assemblyNameToPanSN: { hg38: 'GRCh38#0', hg01106_p: 'HG01106#1' },
  })
  const whole = await cutGFA(adapter.getSubgraph(window))
  const kept = await cutGFA(
    adapter.getSubgraph(window, {
      haplotypes: ['hg01106_p', 'HG01106#2'],
    }),
  )
  const samples = (gfa: string) =>
    gfaLines(gfa, 'W').map(line => line.split('\t').slice(1, 3).join('#'))
  expect(samples(kept)[0]).toBe('GRCh38#0')
  expect(samples(kept).slice(1).sort()).toEqual(['HG01106#1', 'HG01106#2'])
  expect(gfaLines(kept, 'S').length).toBeLessThan(gfaLines(whole, 'S').length)
  expect(gfaLines(kept, 'S').length).toBeGreaterThan(0)
  expect(await cutGFA(adapter.getSubgraph(window, { haplotypes: [] }))).toBe(
    whole,
  )
})

test('getFeatures for a haplotype set answers the same records as filtering the whole window', async () => {
  const all = await feats(makeAdapter(), window)
  const some = await feats(makeAdapter(), window, { haplotypes: ['HG01106'] })
  const ids = (fs: { id: () => string }[]) => fs.map(f => f.id()).sort()
  expect(some.length).toBe(2)
  expect(ids(some)).toEqual(
    ids(all.filter(f => mateOf(f).assemblyName.startsWith('HG01106#'))),
  )
})

// A lane's window is in its own contig's coordinates, which the graph is not
// indexed on; the adapter says so rather than answering '' for the view to
// report as "no GFA".
test('getSubgraph for a haplotype set without a haplotype index says so', async () => {
  const bare = path.join(
    fs.mkdtempSync(path.join(os.tmpdir(), 'gbz-')),
    'graph.db',
  )
  fs.symlinkSync(loc().localPath, bare)
  const adapter = makeAdapter({
    gbzDbLocation: { localPath: bare, locationType: 'LocalPathLocation' },
    haplotypeIndexLocation: { uri: '', locationType: 'UriLocation' },
  })
  await expect(
    adapter.getSubgraph(window, { haplotypes: ['HG01106#1'] }),
  ).rejects.toThrow(NoHaplotypeIndexError)
  expect(await cutGFA(adapter.getSubgraph(window))).toContain('W\tunknown\t')
})

test('getSubgraph refuses a window on a haplotype lane with a message naming the anchor', async () => {
  await expect(
    makeAdapter().getSubgraph({ ...window, assemblyName: 'HG01106#1' }),
  ).rejects.toThrow(/cut on its reference, hg38; a window on HG01106#1/)
})

// the bases each side of a record walks, in JBrowse's convention: the feature
// side takes D, the mate side I
function cigarSpans(cigar: string) {
  let feature = 0
  let mate = 0
  for (const [, n = '0', op] of cigar.matchAll(/(\d+)([MIDX=])/g)) {
    feature += op === 'I' ? 0 : +n
    mate += op === 'D' ? 0 : +n
  }
  return { feature, mate }
}

const largestGap = (cigar: string) =>
  [...cigar.matchAll(/(\d+)[ID]/g)].reduce(
    (max, [, n]) => Math.max(max, Number(n)),
    0,
  )

// HG01361#2 and HG02145#2 each carry a ~170 bp insertion against GRCh38 at
// 31,498,602, which a band composed through GRCh38 draws as nothing
const insertionWindow = { ...window, start: 31498400, end: 31498900 }
const pair = {
  queryAssemblyName: 'HG01361#2',
  targetAssemblyName: 'HG02145#2',
}

// the companion carries anchor rows, the one cut that holds a walk whole
const anchoredAdapter = (conf: Record<string, unknown> = {}) =>
  makeAdapter({
    haplotypeIndexLocation: {
      localPath: require.resolve('./test_data/micb-kir3dl1.haplotype-index.db'),
      locationType: 'LocalPathLocation',
    },
    ...conf,
  })

const spanOf = (intervals: { start: number; end: number }[]) => ({
  start: intervals.reduce((min, i) => Math.min(min, i.start), Infinity),
  end: intervals.reduce((max, i) => Math.max(max, i.end), -Infinity),
})

test('the adapter type declares that a window of its anchor answers any lane pair', () => {
  const pluginManager = new PluginManager()
  GbzBaseSyntenyAdapterF(pluginManager)
  pluginManager.createPluggableElements()
  expect(
    pluginManager.getAdapterType('GbzBaseSyntenyAdapter').adapterCapabilities,
  ).toEqual(expect.arrayContaining(['lanePairsOnAnchor', 'lanePairBatches']))
})

// HG00673#1's insertion is 16 bp longer than HG01361#2's, so that pair holds
// an indel, which pins which side of the record its CIGAR walks. HG00438#1 is
// assembled reverse to GRCh38. Each pair covers the stretch of each haplotype
// that its own alignment to GRCh38 does, which pairAlignments never reads
test.each(['HG02145#2', 'HG00673#1', 'HG00438#1'])(
  'a lane pair on an anchor window answers HG01361#2 aligned to %s, on HG01361#2',
  async lower => {
    const adapter = anchoredAdapter()
    const records = await feats(adapter, insertionWindow, {
      queryAssemblyName: 'HG01361#2',
      targetAssemblyName: lower,
    })
    expect(records.length).toBeGreaterThan(0)
    for (const f of records) {
      expect(f.get('assemblyName')).toBe('HG01361#2')
      const mate = mateOf(f)
      expect(mate.assemblyName).toBe(lower)
      expect(f.get('CIGAR')).toMatch(/^(\d+[=ID])+$/)
      expect(cigarSpans(cigarOf(f))).toEqual({
        feature: f.get('end') - f.get('start'),
        mate: mate.end - mate.start,
      })
    }
    const onReference = async (lane: string) =>
      (await feats(adapter, insertionWindow, { targetAssemblyName: lane })).map(
        f => mateOf(f),
      )
    const [upper] = await onReference('HG01361#2')
    const [mate] = await onReference(lower)
    expect(new Set(records.map(f => f.get('refName')))).toEqual(
      new Set([upper!.refName]),
    )
    expect(
      spanOf(records.map(f => ({ start: f.get('start'), end: f.get('end') }))),
    ).toEqual(spanOf([upper!]))
    expect(new Set(records.map(f => mateOf(f).refName))).toEqual(
      new Set([mate!.refName]),
    )
    expect(spanOf(records.map(f => mateOf(f)))).toEqual(spanOf([mate!]))
  },
)

// the same 179 bp allele assembled forward (HG01928#2) and reverse
// (HG00438#1): a `-` record's CIGAR reads along the query lane, as a `+`
// record's does, so the one difference from HG01361#2 sits at the same place
test('a reverse-strand pair writes its CIGAR along the query lane', async () => {
  const adapter = anchoredAdapter()
  const pairWith = async (lower: string) =>
    (
      await feats(adapter, insertionWindow, {
        queryAssemblyName: 'HG01361#2',
        targetAssemblyName: lower,
      })
    )[0]!
  const reverse = await pairWith('HG00438#1')
  const forward = await pairWith('HG01928#2')
  expect(reverse.get('strand')).toBe(-1)
  expect(forward.get('strand')).toBe(1)
  expect(largestGap(cigarOf(forward))).toBeGreaterThan(0)
  expect(reverse.get('CIGAR')).toBe(forward.get('CIGAR'))
})

// HG01361#2 and HG00673#1 differ by one SNP in this window, which the graph
// holds as a bubble: an insertion and a deletion, where comparing the bases
// would write 1X
const snpPair = {
  queryAssemblyName: 'HG01361#2',
  targetAssemblyName: 'HG00673#1',
}

test('a SNP between two lanes is the bubble the graph holds, an insertion and a deletion', async () => {
  const records = await feats(anchoredAdapter(), window, snpPair)
  expect(records.map(f => [f.get('CIGAR'), f.get('numMatches')])).toEqual([
    ['800=1I1D413=', 1213],
  ])
})

test('a lane pair fetched the way MultiWaySyntenyDisplay fetches it hands over those ops', async () => {
  const records = await firstValueFrom(
    anchoredAdapter()
      .getFeaturesInMultipleRegions([window] as never, {
        ...snpPair,
        clipToRegion: true,
        splitAtGapBp: 10_000,
        keepAlignment: true,
      })
      .pipe(toArray()),
  )
  expect(
    records.map(f =>
      numericCigarToString(f.get('alignmentOps') as Uint32Array),
    ),
  ).toEqual(['800=1I1D413='])
})

// HG00673#2 differs from HG01361#2 in a 4 bp bubble whose middle two bases
// agree, which comparing bases would count as matches. Nowhere in the slice
// would it find an inversion inside a gap, so the option alone keeps one out
test('a lane pair asks gbz-base to compare no base, and every match it answers is a shared node', async () => {
  const read = vi.spyOn(Subgraph.prototype, 'pairAlignments')
  await feats(anchoredAdapter(), window, {
    queryAssemblyName: 'HG01361#2',
    targetAssemblyName: 'HG00673#2',
  })
  const answered = read.mock.results.flatMap(result =>
    result.type === 'return' ? result.value : [],
  )
  expect(answered.length).toBeGreaterThan(0)
  for (const [opts] of read.mock.calls) {
    expect(opts.bases).toBe(false)
  }
  for (const pair of answered) {
    expect(pair.matches).toBe(pair.sharedBases)
  }
  read.mockRestore()
})

test('the pair with an indel between its lanes writes it', async () => {
  const records = await feats(anchoredAdapter(), insertionWindow, {
    queryAssemblyName: 'HG01361#2',
    targetAssemblyName: 'HG00673#1',
  })
  expect(records.some(f => largestGap(cigarOf(f)) > 0)).toBe(true)
})

test('sequence both lanes carry and GRCh38 lacks aligns inside the pair record', async () => {
  const adapter = anchoredAdapter()
  const againstReference = await feats(adapter, insertionWindow, {
    targetAssemblyName: 'HG01361#2',
  })
  expect(
    againstReference.reduce(
      (max, f) => Math.max(max, largestGap(cigarOf(f))),
      0,
    ),
  ).toBeGreaterThan(150)
  const records = await feats(adapter, insertionWindow, pair)
  for (const f of records) {
    expect(largestGap(cigarOf(f))).toBeLessThan(50)
  }
  const aligned = records.reduce(
    (sum, f) => sum + f.get('end') - f.get('start'),
    0,
  )
  expect(aligned).toBeGreaterThan(
    insertionWindow.end - insertionWindow.start + 150,
  )
})

test('a lane pair walks only its two lanes', async () => {
  const adapter = anchoredAdapter()
  const { db } = await (
    adapter as unknown as {
      graph: () => Promise<{ db: GBZBase }>
    }
  ).graph()
  const cut = vi.spyOn(db, 'getSubgraphs')
  await feats(adapter, insertionWindow, pair)
  const { keep } = cut.mock.calls.at(-1)![0]
  const named = (sample: string, haplotype: number) => ({
    sample,
    haplotype,
    contig: '',
    fragment: 0,
  })
  expect(keep?.(named('HG01361', 2))).toBe(true)
  expect(keep?.(named('HG02145', 2))).toBe(true)
  expect(keep?.(named('HG01361', 1))).toBe(false)
  expect(keep?.(named('HG00438', 1))).toBe(false)
  cut.mockRestore()
})

test('a batch of lane pairs answers each pair what it answers alone, from one cut', async () => {
  const adapter = anchoredAdapter()
  const pairs = [
    { queryAssemblyName: 'HG01361#2', targetAssemblyName: 'HG02145#2' },
    { queryAssemblyName: 'HG02145#2', targetAssemblyName: 'HG00673#1' },
    { queryAssemblyName: 'HG00673#1', targetAssemblyName: 'HG00438#1' },
  ]
  const alone = await Promise.all(
    pairs.map(async p =>
      (await feats(adapter, insertionWindow, p)).map(f => f.toJSON()),
    ),
  )
  const { db } = await (
    adapter as unknown as {
      graph: () => Promise<{ db: GBZBase }>
    }
  ).graph()
  const cut = vi.spyOn(db, 'getSubgraphs')
  const batch = await feats(adapter, insertionWindow, { lanePairs: pairs })
  expect(cut).toHaveBeenCalledTimes(1)
  cut.mockRestore()
  pairs.forEach((p, i) => {
    expect(alone[i]!.length).toBeGreaterThan(0)
    expect(
      batch
        .filter(
          f =>
            f.get('assemblyName') === p.queryAssemblyName &&
            mateOf(f).assemblyName === p.targetAssemblyName,
        )
        .map(f => f.toJSON()),
    ).toEqual(alone[i])
  })
})

test('a kept walk in two pieces is the gap a pair cut widens its context for', () => {
  const name = (sample: string, haplotype: number, contig = 'c') => ({
    sample,
    haplotype,
    contig,
    fragment: 0,
  })
  const subgraph = (
    spans: { name: ReturnType<typeof name>; start: number; end: number }[],
  ) => ({ walkSpans: () => spans }) as unknown as Subgraph
  const kept = new Set(['A#1', 'B#1'])
  expect(
    widestWalkGap(
      [
        subgraph([
          { name: name('A', 1), start: 0, end: 100 },
          { name: name('A', 1), start: 54_100, end: 60_000 },
          { name: name('B', 1), start: 0, end: 500 },
          { name: name('B', 1), start: 2500, end: 3000 },
          { name: name('C', 1), start: 0, end: 10 },
          { name: name('C', 1), start: 90_000, end: 90_010 },
        ]),
      ],
      kept,
    ),
  ).toBe(54_000)
  expect(
    widestWalkGap(
      [
        subgraph([
          { name: name('A', 1), start: 0, end: 100 },
          { name: name('A', 1), start: 500_000, end: 500_100 },
          { name: name('B', 1, 'c1'), start: 0, end: 100 },
          { name: name('B', 1, 'c2'), start: 5000, end: 5100 },
        ]),
      ],
      kept,
    ),
  ).toBe(0)
})

test('lane pair ids are the same across two fetches of one window', async () => {
  const adapter = anchoredAdapter()
  const ids = async () =>
    (await feats(adapter, insertionWindow, pair)).map(f => f.id()).sort()
  const a = await ids()
  expect(new Set(a).size).toBe(a.length)
  expect(await ids()).toEqual(a)
})

test('a lane pair names its lanes the way the header does, through assemblyNameToPanSN', async () => {
  const adapter = anchoredAdapter({
    assemblyNameToPanSN: {
      hg38: 'GRCh38#0',
      'HG01361.2': 'HG01361#2',
      'HG02145.2': 'HG02145#2',
    },
  })
  const records = await feats(adapter, insertionWindow, {
    queryAssemblyName: 'HG01361.2',
    targetAssemblyName: 'HG02145.2',
  })
  expect(records.length).toBeGreaterThan(0)
  for (const f of records) {
    expect(f.get('assemblyName')).toBe('HG01361.2')
    expect(mateOf(f).assemblyName).toBe('HG02145.2')
  }
})

// the anchor window's numbers are no coordinates on a lane's contig, so a
// clip against them would cut the records to nothing
test('clipToRegion keeps a lane pair whole and drops its CIGAR', async () => {
  const adapter = anchoredAdapter()
  const whole = await feats(adapter, insertionWindow, pair)
  const clippedPairs = await firstValueFrom(
    adapter
      .getFeaturesInMultipleRegions([insertionWindow] as never, {
        ...pair,
        clipToRegion: true,
        splitAtGapBp: 10_000,
      })
      .pipe(toArray()),
  )
  expect(clippedPairs.map(f => [f.get('start'), f.get('end')])).toEqual(
    whole.map(f => [f.get('start'), f.get('end')]),
  )
  for (const f of clippedPairs) {
    expect(f.get('CIGAR')).toBeUndefined()
  }
})

// GRCh38 chr1 in two fragments, [0, 4000) and [6000, 10000), over 1 kb nodes;
// scripts/make_fragmented_gbz.py builds it. CHM13's contigs are several
// fragments each in HPRC v2.1, and gbz-base cuts only the fragment a window
// starts in.
const fragmented = (context: number) =>
  new Adapter(
    configSchema.create({
      gbzDbLocation: {
        localPath: require.resolve('./test_data/fragmented.gbz.db'),
        locationType: 'LocalPathLocation',
      },
      haplotypeIndexLocation: {
        localPath: require.resolve('./test_data/fragmented.haplotype-index.db'),
        locationType: 'LocalPathLocation',
      },
      assemblyNames: ['hg38'],
      assemblyNameToPanSN: { hg38: 'GRCh38#0' },
      context,
    }),
  )
const acrossGap = {
  refName: 'chr1',
  start: 0,
  end: 10000,
  assemblyName: 'hg38',
}
const walksOf = (gfa: string, sample: string) =>
  gfaLines(gfa, 'W')
    .map(line => line.split('\t'))
    .filter(walk => walk[1] === sample)
    .map(walk => `${walk[2]} ${walk[4]}-${walk[5]} ${walk[6]}`)

test('getSubgraph across a reference gap holds both fragments, the reference walks first', async () => {
  const gfa = await cutGFA(fragmented(1000).getSubgraph(acrossGap))
  const walks = gfaLines(gfa, 'W').map(line => line.split('\t')[1])
  expect(walks.slice(0, 2)).toEqual(['GRCh38', 'GRCh38'])
  expect(walksOf(gfa, 'GRCh38')).toEqual([
    '0 0-4000 >1>2>4>5',
    '0 6000-10000 >8>9>11>12',
  ])
  for (const kind of ['H', 'S', 'L']) {
    const lines = gfaLines(gfa, kind)
    expect(new Set(lines).size).toBe(lines.length)
  }
})

test('a haplotype bridging the gap is one walk, and its link across the gap is kept', async () => {
  const gfa = await cutGFA(fragmented(1000).getSubgraph(acrossGap))
  expect(walksOf(gfa, 'HG003')).toEqual(['1 0-10000 >1>2>4>5>6>7>8>9>11>12'])
  expect(walksOf(gfa, 'HG005')).toEqual(['1 0-10000 <12<11<9<8<7<6<5<4<2<1'])
  expect(gfaLines(gfa, 'L')).toContain('L\t6\t+\t7\t+\t0M')
})

// at context 0 each cut holds its own fragment's nodes alone, so HG007's one
// path through 5 -> 8 comes back as two pieces meeting at 4000, and neither
// cut writes the link
test('a walk whose pieces meet between cuts is one walk, with the link between them', async () => {
  const gfa = await cutGFA(fragmented(0).getSubgraph(acrossGap))
  expect(walksOf(gfa, 'HG007')).toEqual(['1 0-8000 >1>2>4>5>8>9>11>12'])
  expect(walksOf(gfa, 'HG008')).toEqual(['1 0-8000 <12<11<9<8<5<4<2<1'])
  expect(gfaLines(gfa, 'L')).toContain('L\t5\t+\t8\t+\t0M')
})

// HG007 and HG008 walk 5 -> 8, so the graph links HG004's two paths
test('two paths of a haplotype that meet stay two walks, though the graph links them', async () => {
  for (const context of [0, 1000, 1500]) {
    const gfa = await cutGFA(fragmented(context).getSubgraph(acrossGap))
    expect(walksOf(gfa, 'HG004')).toEqual([
      '1 0-4000 >1>2>4>5',
      '1 4000-8000 >8>9>11>12',
    ])
  }
})

test('a lane pair across a reference gap is cut once per fragment', async () => {
  const adapter = fragmented(1000)
  const { db } = await (
    adapter as unknown as {
      graph: () => Promise<{ db: GBZBase }>
    }
  ).graph()
  const cut = vi.spyOn(db, 'getSubgraphs')
  const records = await feats(adapter, acrossGap, {
    queryAssemblyName: 'HG003#1',
    targetAssemblyName: 'HG002#1',
  })
  const subgraphs: Subgraph[] = await cut.mock.results.at(-1)!.value
  expect(subgraphs.map(s => s.referenceInterval?.name.fragment)).toEqual([
    0, 6000,
  ])
  expect(records.length).toBeGreaterThan(0)
  cut.mockRestore()
})

test('a lane pair without its target lane is refused', async () => {
  await expect(
    feats(anchoredAdapter(), insertionWindow, {
      queryAssemblyName: 'HG01361#2',
    }),
  ).rejects.toThrow(PairTargetError)
})

// the sampled companion holds no anchor rows, so gbz-base finds the walks by
// its other route
test('a lane pair answers the same records with or without anchor rows', async () => {
  const records = async (adapter: Adapter) =>
    (await feats(adapter, insertionWindow, pair))
      .map(f => `${f.get('start')}-${f.get('end')} ${f.get('CIGAR')}`)
      .sort()
  for (const context of [0, 1000]) {
    const sampled = await records(makeAdapter({ context }))
    expect(sampled.length).toBeGreaterThan(0)
    expect(sampled).toEqual(await records(anchoredAdapter({ context })))
  }
})

test('with no index set, opens the haplotype index beside the database', async () => {
  const found = makeAdapter({
    haplotypeIndexLocation: { uri: '', locationType: 'UriLocation' },
  })
  expect(await feats(found, insertionWindow, pair)).not.toEqual([])
})

test('getSubgraph outside every reference fragment is empty', async () => {
  expect(
    await makeAdapter().getSubgraph({ ...window, start: 100, end: 200 }),
  ).toBe('')
})

test('an anchor assembly named hg38 finds GRCh38 among several reference samples with no PanSN map', async () => {
  const fa = await feats(makeAdapter({ assemblyNameToPanSN: {} }), window)
  expect(fa.length).toBeGreaterThan(40)
})

test.each([
  ['hg38', 'GRCh38'],
  ['hs1', 'CHM13'],
  ['T2T-CHM13', 'CHM13'],
  ['grch38', 'GRCh38'],
])('a %s anchor resolves to the %s reference sample', (anchor, sample) => {
  expect(
    resolveReferenceSample({
      configured: '',
      anchorPrefix: anchor,
      referenceSamples: ['CHM13', 'GRCh38'],
    }),
  ).toBe(sample)
})

test('an anchor no alias matches still names the samples it could have been', () => {
  expect(() =>
    resolveReferenceSample({
      configured: '',
      anchorPrefix: 'mm39',
      referenceSamples: ['CHM13', 'GRCh38'],
    }),
  ).toThrow(NoReferenceSampleError)
})

test('a sample named exactly as the anchor wins over an alias', () => {
  expect(
    resolveReferenceSample({
      configured: '',
      anchorPrefix: 'hg38',
      referenceSamples: ['GRCh38', 'hg38'],
    }),
  ).toBe('hg38')
})

const cactusReads = () => ({
  localPath: require.resolve('../../test_data/cactus/cactus_240_280.gaf'),
  locationType: 'LocalPathLocation' as const,
})

test('reads come from readsLocation, over the segments named', async () => {
  const adapter = makeAdapter({ readsLocation: cactusReads() })
  const { records, total } = await adapter.getReads(['249'])
  expect(total).toBeGreaterThan(0)
  expect(records.every(r => r.path.some(step => step.name === '249'))).toBe(
    true,
  )
})

test('an indexed readsLocation answers the same reads as reading it whole', async () => {
  const gz = require.resolve('../../test_data/cactus/cactus_240_280.gaf.gz')
  const indexed = makeAdapter({
    readsLocation: { localPath: gz, locationType: 'LocalPathLocation' },
    readsIndex: {
      location: { localPath: `${gz}.tbi`, locationType: 'LocalPathLocation' },
    },
  })
  const whole = makeAdapter({ readsLocation: cactusReads() })
  const sorted = async (adapter: Adapter) =>
    (await adapter.getReads(['249'])).records.map(r => JSON.stringify(r)).sort()
  expect(await sorted(indexed)).toEqual(await sorted(whole))
})

test('an adapter without readsLocation answers no reads', async () => {
  expect(await makeAdapter().getReads(['249'])).toEqual({
    records: [],
    total: 0,
  })
})

test('a bgzipped reads shorthand takes the .tbi beside it', () => {
  const config = configSchema.create({
    uri: 'graph.gbz.db',
    reads: 'reads.gaf.gz',
    assemblyNames: ['hg38'],
  })
  expect(readConfObject(config, 'readsLocation')).toMatchObject({
    uri: 'reads.gaf.gz',
  })
  expect(readConfObject(config, ['readsIndex', 'location'])).toMatchObject({
    uri: 'reads.gaf.gz.tbi',
  })
  const signed = configSchema.create({
    reads: 'reads.gaf.gz?sig=abc',
    assemblyNames: [],
  })
  expect(readConfObject(signed, ['readsIndex', 'location'])).toMatchObject({
    uri: 'reads.gaf.gz.tbi?sig=abc',
  })
  const plain = configSchema.create({ reads: 'reads.gaf', assemblyNames: [] })
  expect(readConfObject(plain, ['readsIndex', 'location'])).toMatchObject({
    uri: '',
  })
})

// One cut's typed arrays become the tables with no GFA in between; across a
// reference gap the cuts join as text
test('a cut read as tables is the GFA cut parsed', async () => {
  for (const [adapter, region] of [
    [makeAdapter({ context: 1000 }), window],
    [fragmented(1000), acrossGap],
  ] as const) {
    const { db } = await (
      adapter as unknown as {
        graph: () => Promise<{ db: Parameters<typeof cutWindowGFA>[0] }>
      }
    ).graph()
    const query = await referencePathQuery(db, 'GRCh38', region.refName)
    const opts = { context: 1000, snarls: 'contained', limit: 100_000 } as const
    const { start, end } = region
    // a gbz-base cut states no count of the nodes the reference passes twice
    expect(await cutWindowTables(db, query, start, end, opts)).toEqual({
      ...gfaTables(await cutWindowGFA(db, query, start, end, opts)),
      revisited: Number.NaN,
    })
  }
})

test("a cut's stated context is the bp it keeps, over the adapter's own", async () => {
  const region = { ...window, end: 31520000 }
  const stated = await makeAdapter().getSubgraph(region, { context: 1000 })
  expect(stated).toEqual(
    await makeAdapter({ context: 1000 }).getSubgraph(region),
  )
  expect(stated).not.toEqual(await makeAdapter().getSubgraph(region))
})

test('a cut for walk rows carries the rows a Graph of its walks would make', async () => {
  const region = { ...window, end: 31520000 }
  const cut = (await makeAdapter({ context: 1000 }).getSubgraph(region, {
    walkRows: true,
  })) as WalkCut
  const fromRuns = walkRowsOf(cut.walkRowRuns!)
  expect(fromRuns.rows.length).toBeGreaterThan(20)
  expect(fromRuns).toEqual(
    walkRows(loadGraph(cut, 'cut', { referencePath: 'GRCh38#0#chr6' }), region),
  )
  const plain = await makeAdapter({ context: 1000 }).getSubgraph(region)
  expect(plain).not.toHaveProperty('walkRowRuns')
})
