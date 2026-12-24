import { gfaTables } from '@jbrowse/bandage-core/gfa/gfaTables'
import PluginManager from '@jbrowse/core/PluginManager'
import {
  ConfigurationReference,
  ConfigurationSchema,
  readConfObject,
} from '@jbrowse/core/configuration'
import AdapterType from '@jbrowse/core/pluggableElementTypes/AdapterType'
import DisplayType from '@jbrowse/core/pluggableElementTypes/DisplayType'
import TrackType from '@jbrowse/core/pluggableElementTypes/TrackType'
import ViewType from '@jbrowse/core/pluggableElementTypes/ViewType'
import {
  BaseDisplay,
  createBaseTrackConfig,
  createBaseTrackModel,
} from '@jbrowse/core/pluggableElementTypes/models'
import { LAUNCH_LABEL } from '@jbrowse/core/ui'
import SimpleFeature from '@jbrowse/core/util/simpleFeature'
import { featureEncodingConfigSchema } from '@jbrowse/display-kit/featureEncodingConfigSchema'
import { fieldPredicateList } from '@jbrowse/display-kit/fieldPredicateConfigSchema'
import { types } from '@jbrowse/mobx-state-tree'
import { linearGenomeViewStateModelFactory } from '@jbrowse/plugin-linear-genome-view'
import { fireEvent, screen } from '@testing-library/react'
import { vi } from 'vitest'

import GbzBaseSyntenyAdapterF from '../GbzBaseSyntenyAdapter/index'
import GfaTabixAdapterF from '../GfaTabixAdapter/index'
import { hostWindow } from '../GraphGenomeView/host'
import GraphTrackF from '../GraphTrack/index'
import LinearGraphDisplayF from './index'

import type { SubgraphRegion, SubgraphTier } from '../GetSubgraph'
import type { LinearGraphDisplayModel } from './model'
import type { EngineRequest } from '@jbrowse/bandage-core/pipeline'
import type { Renderer } from '@jbrowse/bandage-core/renderer/types'
import type { MenuItem } from '@jbrowse/core/ui'
import type { FieldPredicate } from '@jbrowse/core/util/fieldPredicate'
import type { Instance } from '@jbrowse/mobx-state-tree'

export const REF = 'chr1'

export const ASM = 'hg38'

export const CONTIG = 10_000_000

export const WIDTH_PX = 1000

export const COARSE_ABOVE_BP_PER_PX = 1000

export const COARSE_TIER: Record<string, unknown> = {
  uri: 'graph.tier10000',
  aboveBpPerPx: COARSE_ABOVE_BP_PER_PX,
}

// the linear view's coarse blocks settle behind a debounce
export const SETTLE_MS = 700

// where loopInside hangs its loop, the middle of the windows tests open on
export const LOOP_BP = 1_030_000

// A backbone of `step`-long segments with a small allele bubble on every
// second one; past 1.5 Mb the fine tier's bubbles run eight ranks deep, so a
// re-cut there has more rows than one before it. `paths` walks the reference
// and one haplotype through every bubble, for the tube map; 'unfoldable' has
// the reference step its first node again, which graph-fold refuses, so the
// graph is drawn whole at any zoom; 'twins' adds HG2 on HG1's walk, so a fold
// makes the two one thread; 'repathable' is 'unfoldable' with no rGFA tags,
// so its walks place it and a picked reference re-anchors it.
export type Paths = boolean | 'unfoldable' | 'twins' | 'repathable'

export const NO_PATHS: Paths = false

export const NO_HOVER: unknown = undefined

// The reference's walk over a region, two nodes of it, as a walk file's cut
// with no other walk read
function referenceAlone({ start, end }: SubgraphRegion) {
  const half = Math.floor((end - start) / 2)
  return [
    'H\tVN:Z:1.0',
    `S\ta\t*\tLN:i:${half}\tSN:Z:${REF}\tSO:i:${start}\tSR:i:0`,
    `S\tb\t*\tLN:i:${end - start - half}\tSN:Z:${REF}\tSO:i:${start + half}\tSR:i:0`,
    'L\ta\t+\tb\t+\t0M',
    `W\t${ASM}\t0\t${REF}\t${start}\t${end}\t>a>b`,
  ].join('\n')
}

// alleles with a link-less end on the coarse tier, cut whole or hopped
type CoarseTips = false | 'whole' | 'hopped'

export function syntheticGraph(
  tier: SubgraphTier,
  region: SubgraphRegion,
  paths: Paths = false,
  loopAtStart = false,
  loopInside = false,
  coarseTips: CoarseTips = false,
) {
  const step = tier === 'fine' ? 10_000 : 250_000
  const lines = [
    coarseTips === 'whole' && tier === 'coarse'
      ? 'H\tVN:Z:1.0\twb:i:1'
      : 'H\tVN:Z:1.0',
  ]
  const ref: string[] = []
  const alt: string[] = []
  const first = Math.floor(region.start / step)
  const last = Math.ceil(region.end / step)
  for (let k = first; k < last; k++) {
    const id = `${tier[0]}${k}`
    ref.push(`${id}+`)
    alt.push(`${id}+`)
    lines.push(
      `S\t${id}\t*\tLN:i:${step}\tSN:Z:${REF}\tSO:i:${k * step}\tSR:i:0`,
    )
    if (k > first) {
      lines.push(`L\t${tier[0]}${k - 1}\t+\t${id}\t+\t0M`)
    }
    if (k % 2 === 0 && k + 1 < last) {
      const deep = tier === 'fine' && k * step >= 1_500_000 ? 8 : 1
      let from = id
      for (let rank = 1; rank <= deep; rank++) {
        const allele = `${id}r${rank}`
        alt.push(`${allele}+`)
        lines.push(
          `S\t${allele}\t*\tLN:i:100\tSN:Z:HG${rank}#1#${REF}\tSO:i:${k * step}\tSR:i:${rank}`,
          `L\t${from}\t+\t${allele}\t+\t0M`,
        )
        from = allele
      }
      lines.push(`L\t${from}\t+\t${tier[0]}${k + 1}\t+\t0M`)
    }
  }
  // a chain off the reference node the cut's start runs through, so it
  // hangs outside every window the cut holds
  if (loopAtStart && tier === 'fine') {
    const id = `${tier[0]}${first}`
    let from = id
    for (let rank = 1; rank <= 24; rank++) {
      const allele = `${id}l${rank}`
      lines.push(
        `S\t${allele}\t*\tLN:i:${step}\tSN:Z:HG${rank}#1#${REF}\tSO:i:${first * step}\tSR:i:${rank}`,
        `L\t${from}\t+\t${allele}\t+\t0M`,
      )
      from = allele
    }
  }
  // a loop off the reference node at LOOP_BP and back onto the next, which
  // every window over it shows
  const loopAt = Math.floor(LOOP_BP / step)
  if (loopInside && tier === 'fine' && loopAt > first && loopAt < last - 1) {
    const id = `${tier[0]}${loopAt}`
    let from = id
    for (let rank = 1; rank <= 24; rank++) {
      const allele = `${id}l${rank}`
      lines.push(
        `S\t${allele}\t*\tLN:i:${step}\tSN:Z:HG${rank}#1#${REF}\tSO:i:${loopAt * step}\tSR:i:${rank}`,
        `L\t${from}\t+\t${allele}\t+\t0M`,
      )
      from = allele
    }
    lines.push(`L\t${from}\t+\t${tier[0]}${loopAt + 1}\t+\t0M`)
  }
  // two alleles off the coarse tier's middle node with no link back, as a
  // fold tier's dead ends come: a short one under any coarse fold, and one
  // longer than every coarse fold. A `whole` cut says in its header, as an
  // anchored cut does, that it holds its bubbles whole; a `hopped` one, as a
  // contig layout's, does not
  if (coarseTips && tier === 'coarse') {
    const id = `${tier[0]}${Math.floor((first + last) / 2)}`
    for (const [tip, bp] of [
      ['short', 300],
      ['long', 100_000],
    ] as const) {
      lines.push(
        `S\t${id}${tip}\t*\tLN:i:${bp}\tSN:Z:HG1#1#${REF}\tSO:i:0\tSR:i:1`,
        `L\t${id}\t+\t${id}${tip}\t+\t0M`,
      )
    }
  }
  if (paths) {
    const walked =
      paths === 'unfoldable' || paths === 'repathable' ? [...ref, ref[0]!] : ref
    lines.push(
      `P\t${REF}\t${walked.join(',')}\t*`,
      `P\tHG1\t${alt.join(',')}\t*`,
    )
    if (paths === 'twins') {
      lines.push(`P\tHG2\t${alt.join(',')}\t*`)
    }
  }
  return lines
    .map(line =>
      paths === 'repathable' && line.startsWith('S\t')
        ? line.split('\t').slice(0, 4).join('\t')
        : line,
    )
    .join('\n')
}

export interface Cut {
  tier: SubgraphTier
  region: SubgraphRegion
  snarls?: string
  hops?: number
  context?: number
}

// The engine's request laid out where it was seeded: the reference along x
// in bp order and each node off it a lane below, each a line short of the
// next seed, but a chain stacked straight up from the node it hangs off. A
// `zigzag` lays each reference node rising that many units up for each along
// and the next falling as far, which no turn of the drawing lays flat.
export function fakeEngine({ nodes }: EngineRequest['graph'], zigzag = 0) {
  const seeded = new Map(nodes.map(({ id, x = 0 }) => [id, x]))
  return {
    nodePositions: Object.fromEntries(
      nodes.map(({ id, length, x = 0, y = 0 }) => {
        const step = Number(/l(\d+)[+-]?$/.exec(id)?.[1] ?? 0)
        const rise = length * 0.015
        const from = seeded.get(id.replace(/l\d+(?=[+-]?$)/, '')) ?? x
        return [
          id,
          step > 0
            ? [
                { x: from, y: -rise * (step - 1) },
                { x: from, y: -rise * step },
              ]
            : [
                { x, y: y - zigzag * rise * zigLift(id, false) },
                { x: x + rise, y: y - zigzag * rise * zigLift(id, true) },
              ],
        ]
      }),
    ),
  }
}

// A reference node of even number rises to its end, and one of odd number
// falls from its start; any other node lies flat
export function zigLift(id: string, atEnd: boolean) {
  const k = /^[fc](\d+)[+-]?$/.exec(id)?.[1]
  return k === undefined ? 0 : Number(k) % 2 === (atEnd ? 0 : 1) ? 1 : 0
}

export function fakeRenderer() {
  return {
    resize: () => {},
    uploadGeometry: () => {},
    updateTransform: () => {},
    render: () => {},
    setNodeHighlights: () => {},
    setEdgeHighlight: () => {},
    dispose: () => {},
  } as unknown as Renderer
}

export const wait = (ms: number) =>
  new Promise(resolve => setTimeout(resolve, ms))

// What a gene lane needs for this file: a GFF3 adapter type to name, and a
// display with the `filter` and `encoding` the canvas display reads, on a track type of
// its own so no other track here can be shown with it
export function addGeneLaneTypes(pluginManager: PluginManager) {
  pluginManager.addAdapterType(
    () =>
      new AdapterType({
        name: 'Gff3TabixAdapter',
        configSchema: ConfigurationSchema(
          'Gff3TabixAdapter',
          {},
          { explicitlyTyped: true },
        ),
        getAdapterClass: () => Promise.reject(new Error('read by the RPC')),
      }),
  )
  for (const name of ['GeneLaneDisplay', 'OtherGeneLaneDisplay']) {
    pluginManager.addDisplayType(() => {
      const configSchema = ConfigurationSchema(
        name,
        {
          filter: fieldPredicateList(),
          encoding: featureEncodingConfigSchema,
        },
        { explicitIdentifier: 'displayId', explicitlyTyped: true },
      )
      return new DisplayType({
        name: name,
        configSchema,
        stateModel: types.compose(
          name,
          BaseDisplay,
          types.model({
            type: types.literal(name),
            configuration: ConfigurationReference(configSchema),
          }),
        ),
        trackType: 'GeneLaneTrack',
        viewType: 'LinearGenomeView',
        ReactComponent: () => null,
      })
    })
  }
}

// K12's annotation over the IS1 at 1,978,503, moved into the cut's window:
// the molecule's source record, the element (named here, so only a filter
// keeps it off), and the transposase gene inside it
export const GENE_FEATURES = [
  { type: 'region', name: 'ANONYMOUS', gbkey: 'Src', start: 0, end: CONTIG },
  {
    type: 'mobile_genetic_element',
    name: 'IS1',
    start: 1_010_000,
    end: 1_010_768,
  },
  { type: 'gene', name: 'insB5', start: 1_010_100, end: 1_010_600 },
].map((f, i) => new SimpleFeature({ ...f, uniqueId: `g${i}`, refName: REF }))

// anchored, the layout whose cut margins and genomic x most tests here pin;
// a track naming no layout opens force-directed
const ANCHORED: Record<string, unknown> = { layout: { mode: 'anchored' } }

export function createEnvironment({
  tiered = true,
  coarse = COARSE_TIER,
  paths = NO_PATHS,
  geneLaneFilter = undefined as (string | FieldPredicate)[] | undefined,
  geneLaneColor = undefined as Record<string, unknown> | undefined,
  contig = CONTIG,
  loopAtStart = false,
  loopInside = false,
  zigzag = 0,
  display = ANCHORED,
  coarseTips = undefined as CoarseTips | undefined,
} = {}) {
  console.warn = vi.fn()
  // reduced motion, so a re-cut lands without a morph's frames
  vi.stubGlobal('matchMedia', () => ({ matches: true }))
  const pluginManager = new PluginManager()
  GfaTabixAdapterF(pluginManager)
  GbzBaseSyntenyAdapterF(pluginManager)
  addGeneLaneTypes(pluginManager)
  for (const name of ['GeneLaneTrack']) {
    pluginManager.addTrackType(() => {
      const trackConfigSchema = ConfigurationSchema(
        name,
        {},
        {
          baseConfiguration: createBaseTrackConfig(pluginManager),
          explicitIdentifier: 'trackId',
        },
      )
      return new TrackType({
        name,
        configSchema: trackConfigSchema,
        stateModel: createBaseTrackModel(
          pluginManager,
          name,
          trackConfigSchema,
        ),
      })
    })
  }
  LinearGraphDisplayF(pluginManager)
  GraphTrackF(pluginManager)
  pluginManager.addViewType(
    () =>
      new ViewType({
        name: 'LinearGenomeView',
        stateModel: linearGenomeViewStateModelFactory(pluginManager),
        ReactComponent: () => null,
      }),
  )
  pluginManager.createPluggableElements()
  pluginManager.configure()

  const LinearGenomeModel =
    pluginManager.getViewType('LinearGenomeView').stateModel
  const trackSchema = pluginManager.pluggableConfigSchemaType('track')
  const trackConfig = trackSchema.create(
    {
      type: 'GraphTrack',
      trackId: 'graph',
      name: 'graph',
      assemblyNames: [ASM],
      adapter: {
        type: 'GfaTabixAdapter',
        uri: 'graph',
        ...(tiered ? { coarse } : {}),
      },
      displays: [
        {
          type: 'LinearGraphDisplay',
          displayId: 'graph-LinearGraphDisplay',
          ...display,
        },
      ],
    },
    { pluginManager },
  )
  const gbzTrackConfig = trackSchema.create(
    {
      type: 'GraphTrack',
      trackId: 'walks',
      name: 'walks',
      assemblyNames: [ASM, 'HG1.1', 'HG2.1'],
      adapter: { type: 'GbzBaseSyntenyAdapter', assemblyNames: [ASM] },
      // anchored, whose margined cut is what the refusal tests' dense
      // thresholds are set against
      displays: [
        {
          type: 'LinearGraphDisplay',
          displayId: 'walks-LinearGraphDisplay',
          layout: { mode: 'anchored' },
        },
      ],
    },
    { pluginManager },
  )
  const walkIndexedTrackConfig = trackSchema.create(
    {
      type: 'GraphTrack',
      trackId: 'walk-indexed',
      name: 'walk-indexed',
      assemblyNames: [ASM],
      adapter: {
        type: 'GfaTabixAdapter',
        walksUri: 'chr22',
        defaultHaplotypes: ['HG1', 'HG2#1'],
      },
      displays: [
        {
          type: 'LinearGraphDisplay',
          displayId: 'walk-indexed-LinearGraphDisplay',
        },
      ],
    },
    { pluginManager },
  )
  const bareTrackConfig = trackSchema.create(
    {
      type: 'GraphTrack',
      trackId: 'graph-bare',
      name: 'graph whose display states nothing',
      assemblyNames: [ASM],
      adapter: { type: 'GfaTabixAdapter', uri: 'graph' },
      displays: [
        {
          type: 'LinearGraphDisplay',
          displayId: 'graph-bare-LinearGraphDisplay',
        },
      ],
    },
    { pluginManager },
  )
  const aliasTrackConfig = trackSchema.create(
    {
      type: 'GraphTrack',
      trackId: 'graph-on-alias',
      name: 'graph on an alias of its reference',
      assemblyNames: ['GRCh38'],
      adapter: { type: 'GfaTabixAdapter', uri: 'graph' },
      displays: [
        {
          type: 'LinearGraphDisplay',
          displayId: 'graph-on-alias-LinearGraphDisplay',
        },
      ],
    },
    { pluginManager },
  )
  const trackConfigs = [
    trackConfig,
    gbzTrackConfig,
    walkIndexedTrackConfig,
    bareTrackConfig,
    aliasTrackConfig,
  ]
  if (geneLaneFilter ?? geneLaneColor) {
    trackConfigs.push(
      trackSchema.create(
        {
          type: 'GeneLaneTrack',
          trackId: 'K12_genes',
          name: 'K12 genes',
          assemblyNames: [ASM],
          adapter: { type: 'Gff3TabixAdapter' },
          displays: [
            {
              type: 'GeneLaneDisplay',
              displayId: 'K12_genes-GeneLaneDisplay',
              ...(geneLaneFilter ? { filter: geneLaneFilter } : {}),
              ...(geneLaneColor ? { encoding: { color: geneLaneColor } } : {}),
            },
          ],
        },
        { pluginManager },
      ),
    )
  }

  const assemblyRegions = [
    { refName: REF, start: 0, end: contig, assemblyName: ASM },
  ]
  const assembly = {
    name: ASM,
    aliases: ['GRCh38'],
    initialized: true,
    load: () => Promise.resolve(),
    regions: assemblyRegions,
    getCanonicalRefName: (refName: string) => refName,
    getCanonicalRefName2: (refName: string) => refName,
    getGeneticCodeId: () => undefined,
    getRegionForRefName: (refName: string) =>
      assemblyRegions.find(r => r.refName === refName),
    configuration: { sequence: undefined },
  }

  const cuts: Cut[] = []
  const errors: string[] = []
  const addedViews: [string, unknown][] = []
  // while set, a cut waits for the test to answer it
  let held: ((answer: () => void) => void) | undefined
  const signals: AbortSignal[] = []
  // a GBZ cut of more than this many bp fails over its node limit
  let denseAbove = Infinity
  // a cut of more than this many bp leaves the haplotypes it is asked for by
  // name hollow, as too large to read in full
  let missedAbove = Infinity
  // a GBZ cut under a forced byte budget of fewer bytes than this fails where
  // no zoom fits
  let unzoomableBytes = 0
  // what a walk-indexed graph's header names
  let haplotypeNames: string[] | undefined = ['HG1#1', 'HG1#2', 'HG2#1']
  const rpcCall = vi.fn(
    (
      _sid: unknown,
      method: string,
      args: {
        region: SubgraphRegion
        opts?: {
          tier?: SubgraphTier
          snarls?: string
          hops?: number
          context?: number
          forcedByteBudget?: number
          links?: string
          walkRows?: boolean
          unabridged?: 'auto' | boolean | readonly string[]
        }
        options?: { engine: string }
        graph?: EngineRequest['graph']
        signal?: AbortSignal
        adapterConfig?: { type?: string }
      },
    ): Promise<unknown> => {
      if (
        method === 'GetSubgraph' &&
        args.adapterConfig?.type === 'GbzBaseSyntenyAdapter' &&
        unzoomableBytes > (args.opts?.forcedByteBudget ?? 0)
      ) {
        cuts.push({ tier: 'fine', region: args.region })
        return Promise.reject(
          Object.assign(
            new Error('Too much graph here to fetch, even zoomed in'),
            {
              name: 'NodeLimitError',
              regionTooLarge: true,
              zoomHelps: false,
              bytes: unzoomableBytes,
            },
          ),
        )
      }
      if (
        method === 'GetSubgraph' &&
        args.adapterConfig?.type === 'GbzBaseSyntenyAdapter' &&
        args.region.end - args.region.start > denseAbove
      ) {
        cuts.push({ tier: 'fine', region: args.region })
        const error = Object.assign(
          new Error('Zoom in to about 1Mbp to see the graph'),
          { name: 'NodeLimitError', regionTooLarge: true },
        )
        const hold = held
        return hold
          ? new Promise<string>((_, reject) => {
              hold(() => {
                reject(error)
              })
            })
          : Promise.reject(error)
      }
      if (method === 'GetGraphHaplotypes') {
        return Promise.resolve(haplotypeNames)
      }
      if (method === 'GraphComputeLayout' && args.graph) {
        return Promise.resolve({
          result: fakeEngine(args.graph, zigzag),
          duration: 1,
        })
      }
      if (method === 'CoreGetFeatures') {
        return Promise.resolve(
          args.adapterConfig?.type === 'Gff3TabixAdapter' ? GENE_FEATURES : [],
        )
      }
      if (method !== 'GetSubgraph') {
        return Promise.reject(new Error(`Unexpected RPC: ${method}`))
      }
      const cut = {
        tier: args.opts?.tier ?? 'fine',
        region: args.region,
        snarls: args.opts?.snarls,
        hops: args.opts?.hops,
        context: args.opts?.context,
      }
      cuts.push(cut)
      if (args.signal) {
        signals.push(args.signal)
      }
      const gfa = syntheticGraph(
        cut.tier,
        cut.region,
        paths,
        loopAtStart,
        loopInside,
        coarseTips,
      )
      const stated = args.opts?.unabridged
      const asked =
        typeof stated === 'object' &&
        cut.region.end - cut.region.start > missedAbove
          ? stated
          : undefined
      const tables = asked && gfaTables(referenceAlone(cut.region))
      if (asked && tables) {
        return Promise.resolve({
          ...tables,
          abridged: {
            walks: asked.map(name => ({
              name: `${name}#c`,
              haplotype: name,
              bp: 500,
              fragmentBp: 500,
              status: 'tooLarge',
              requestedAs: name,
            })),
            haplotypes: asked.length,
            requested: asked,
            unmatched: [],
            advice: { fitsBp: missedAbove, zoomHelps: true },
            region: {
              refName: cut.region.refName,
              start: cut.region.start,
              end: cut.region.end,
              context: 0,
              contained: false,
              attachBp: 0,
            },
            replay: { read: [], windowOnly: [] },
          },
        })
      }
      const hold = held
      return hold
        ? new Promise<string>(resolve => {
            hold(() => {
              resolve(gfa)
            })
          })
        : Promise.resolve(gfa)
    },
  )
  const answers: (() => void)[] = []
  function holdCuts() {
    held = answer => answers.push(answer)
    return answers
  }

  const Session = types
    .model({
      name: 'testSession',
      view: types.maybe(LinearGenomeModel),
      other: types.maybe(LinearGenomeModel),
      configuration: types.map(types.frozen()),
    })
    .volatile(() => ({
      rpcManager: { call: rpcCall },
      assemblyManager: {
        assemblyList: [
          { name: ASM, aliases: ['GRCh38'] },
          { name: 'HG1.1', aliases: ['HG1#1'] },
          { name: 'HG2.1', aliases: ['HG2#1'] },
        ],
        get: (name: string) =>
          name === ASM || assembly.aliases.includes(name)
            ? assembly
            : undefined,
        has: (name: string) => name === ASM || assembly.aliases.includes(name),
        getCanonicalAssemblyName: (name: string) =>
          name === ASM || assembly.aliases.includes(name) ? ASM : undefined,
        waitForAssembly: () => Promise.resolve(assembly),
        isValidRefName: (refName: string) =>
          assemblyRegions.some(r => r.refName === refName),
      },
      hovered: NO_HOVER,
    }))
    .views(self => ({
      getTrackById(id: string) {
        return trackConfigs.find(t => readConfObject(t, 'trackId') === id)
      },
      get tracks() {
        return trackConfigs
      },
      get assemblies() {
        return []
      },
      get highlights() {
        return []
      },
      get views() {
        return [self.view, self.other].filter(v => v !== undefined)
      },
      getDisplayTypeDefault(): unknown {
        return undefined
      },
    }))
    .actions(self => ({
      setView(view: Instance<typeof LinearGenomeModel>) {
        self.view = view
        return view
      },
      setOther(view: Instance<typeof LinearGenomeModel>) {
        self.other = view
        return view
      },
      setHovered(hovered: unknown) {
        self.hovered = hovered
      },
      notify() {},
      notifyError(message: string) {
        errors.push(message)
      },
      queueDialog() {},
      addView(type: string, snapshot: unknown) {
        addedViews.push([type, snapshot])
      },
    }))

  const session = Session.create({ configuration: {} }, { pluginManager })
  const view = session.setView(
    LinearGenomeModel.create({ type: 'LinearGenomeView', tracks: [] }),
  )
  view.setWidth(WIDTH_PX)
  view.setDisplayedRegions(assemblyRegions)
  return {
    session,
    view,
    newView: (placed?: { bpPerPx: number; offsetPx: number }) =>
      LinearGenomeModel.create({
        type: 'LinearGenomeView',
        tracks: [],
        ...(placed && { displayedRegions: assemblyRegions, ...placed }),
      }),
    cuts,
    errors,
    addedViews,
    holdCuts,
    signals,
    rpcCall,
    setDenseAbove(bp: number) {
      denseAbove = bp
    },
    setMissedAbove(bp: number) {
      missedAbove = bp
    },
    setUnzoomableBytes(bytes: number) {
      unzoomableBytes = bytes
    },
    setHaplotypeNames(names: string[] | undefined) {
      haplotypeNames = names
    },
  }
}

export function lgvX(view: { bpPerPx: number; offsetPx: number }, bp: number) {
  return bp / view.bpPerPx - view.offsetPx
}

export function graphX(
  model: { scale: number; translateX: number },
  bp: number,
) {
  return bp * model.scale + model.translateX
}

export async function shownGraph({
  windowStart = 1_000_000,
  windowBp = 60_000,
  tiered = true,
  coarse = COARSE_TIER,
  paths = NO_PATHS,
  geneLaneFilter = undefined as (string | FieldPredicate)[] | undefined,
} = {}) {
  const env = createEnvironment({ tiered, coarse, paths, geneLaneFilter })
  const { view } = env
  view.zoomTo(windowBp / WIDTH_PX)
  view.scrollTo(windowStart / view.bpPerPx)
  view.showTrack('graph')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  return { ...env, display, pane: display }
}

export async function forceGraph({
  windowStart = 1_000_000,
  windowBp = 60_000,
  paths = NO_PATHS,
  contig = CONTIG,
  track = 'graph',
  loopAtStart = false,
  loopInside = false,
  zigzag = 0,
  display = {},
  geneLaneFilter = undefined as (string | FieldPredicate)[] | undefined,
  geneLaneColor = undefined as Record<string, unknown> | undefined,
} = {}) {
  const env = createEnvironment({
    paths,
    contig,
    loopAtStart,
    loopInside,
    zigzag,
    geneLaneFilter,
    geneLaneColor,
  })
  const { view } = env
  view.zoomTo(windowBp / WIDTH_PX)
  view.scrollTo(windowStart / view.bpPerPx)
  view.showTrack(
    track,
    {},
    { type: 'LinearGraphDisplay', layout: { mode: 'force' }, ...display },
  )
  const pane = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  pane.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  const layouts = () =>
    env.rpcCall.mock.calls.filter(
      ([, method]) => method === 'GraphComputeLayout',
    ).length
  const panTo = async (start: number) => {
    view.scrollTo(start / view.bpPerPx)
    await wait(SETTLE_MS)
  }
  return { ...env, pane, layouts, panTo }
}

// where the drawing puts reference bp: on the node holding it, inside the
// window whichever end of the window it is
export function screenXOf(
  pane: LinearGraphDisplayModel,
  bp: number,
  end = false,
) {
  const node = pane.graph?.nodes.find(
    n =>
      n.stable?.rank === 0 &&
      (end
        ? n.stable.start < bp && bp <= n.stable.start + n.length
        : n.stable.start <= bp && bp < n.stable.start + n.length),
  )
  const line = node && pane.nodePositions?.[node.id]
  const a = line?.[0]
  const b = line?.at(-1)
  return node?.stable && a && b
    ? (a.x + ((b.x - a.x) * (bp - node.stable.start)) / node.length) *
        pane.scale +
        pane.translateX
    : undefined
}

export function placement(pane: LinearGraphDisplayModel) {
  return {
    cut: pane.cutRegion,
    layout: pane.layoutResult,
    scale: pane.scale,
    translateX: pane.translateX,
    translateY: pane.translateY,
  }
}

// The window's stretch of the reference and every node off it anchored
// inside the window, in pane px
export function windowInk(pane: LinearGraphDisplayModel) {
  const seen = hostWindow(pane.host!)!
  const points: { x: number; y: number }[] = []
  for (const node of pane.graph!.nodes) {
    const line = pane.nodePositions?.[node.id] ?? []
    const start = node.stable?.start ?? -1
    const a = line[0]
    const b = line.at(-1)
    if (node.stable?.rank === 0 && a && b) {
      const lo = Math.max(seen.start, start)
      const hi = Math.min(seen.end, start + node.length)
      for (const bp of hi > lo ? [lo, hi] : []) {
        const f = (bp - start) / node.length
        points.push(
          pane.toScreen({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f }),
        )
      }
    } else if (start >= seen.start && start < seen.end) {
      for (const p of line) {
        points.push(pane.toScreen(p))
      }
    }
  }
  return {
    x0: points.reduce((m, p) => Math.min(m, p.x), Infinity),
    x1: points.reduce((m, p) => Math.max(m, p.x), -Infinity),
    y0: points.reduce((m, p) => Math.min(m, p.y), Infinity),
    y1: points.reduce((m, p) => Math.max(m, p.y), -Infinity),
  }
}

// a track as short as it goes leaves the cut's height, rather than its
// width, to set the scale
export async function heldSteps(height: number | undefined) {
  const windowBp = 60_000
  const { view, pane, layouts } = await forceGraph({
    paths: 'unfoldable',
    display: { heightMode: 'fixed' },
  })
  if (height) {
    pane.setHeight(height)
  }
  const { top, bottom } = pane.fitPads
  const heightScale = (pane.canvasHeight - top - bottom) / pane.layoutBounds!.h
  const binds = pane.scale < heightScale - 1e-9 ? 'width' : 'height'
  const steps: { scale: number; translateY: number; same: boolean }[] = []
  let layout = pane.layoutResult
  for (let i = 1; i <= 20; i++) {
    view.scrollTo((1_000_000 + i * 0.05 * windowBp) / view.bpPerPx)
    await wait(SETTLE_MS)
    steps.push({
      scale: pane.scale,
      translateY: pane.translateY,
      same: pane.layoutResult === layout,
    })
    layout = pane.layoutResult
  }
  return { binds, steps, layouts: layouts() }
}

export function haplotypesMenu(display: LinearGraphDisplayModel) {
  return (
    display
      .trackMenuItems()
      .find(item => 'label' in item && item.label === 'Haplotypes') as {
      subMenu: { label: string; checked?: boolean; onClick: () => void }[]
    }
  ).subMenu
}

export function walkIndexedDisplay(names?: string[] | null) {
  const env = createEnvironment()
  if (names !== undefined) {
    env.setHaplotypeNames(names ?? undefined)
  }
  const { view } = env
  view.zoomTo(60_000 / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('walk-indexed')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  const menu = () => haplotypesMenu(display)
  return { ...env, display, menu }
}

export const isLinksRow = (
  item: MenuItem,
): item is Extract<MenuItem, { subMenu: unknown }> =>
  'subMenu' in item && item.label === 'Links drawn'

export function linksMenu(display: LinearGraphDisplayModel) {
  const row = display.trackMenuItems().find(isLinksRow)
  const rows = Array.isArray(row?.subMenu) ? row.subMenu : []
  return row
    ? {
        disabled: row.disabled ?? false,
        rows: rows.flatMap(item =>
          'onClick' in item
            ? [
                {
                  label: String(item.label),
                  checked: 'checked' in item && item.checked,
                  pick: () => {
                    item.onClick()
                  },
                },
              ]
            : [],
        ),
      }
    : undefined
}

export function linksAsked(rpcCall: Env['rpcCall']) {
  return rpcCall.mock.calls
    .filter(([, method]) => method === 'GetSubgraph')
    .map(([, , args]) => args.opts?.links)
}

export async function shownWalkIndexed() {
  const env = walkIndexedDisplay()
  env.display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  return env
}

export async function shownWalks(
  windowBp: number,
  setup?: (env: Env) => void,
  options?: Parameters<typeof createEnvironment>[0],
) {
  const env = createEnvironment(options)
  setup?.(env)
  const { view } = env
  view.zoomTo(windowBp / WIDTH_PX)
  view.scrollTo(1_000_000 / view.bpPerPx)
  view.showTrack('walks')
  const display = view.tracks[0]!.displays[0] as LinearGraphDisplayModel
  display.startRenderingBackend(fakeRenderer())
  await wait(SETTLE_MS)
  return { ...env, display }
}

export type Env = ReturnType<typeof createEnvironment>

export function sentPanSN(rpcCall: Env['rpcCall'], method: string) {
  return rpcCall.mock.calls
    .filter(([, m]) => m === method)
    .map(
      ([, , args]) =>
        (args.adapterConfig as Record<string, unknown>).assemblyNameToPanSN,
    )
}

export const isLayoutRow = (
  item: MenuItem,
): item is Extract<MenuItem, { subMenu: unknown }> & { label: string } =>
  'subMenu' in item &&
  typeof item.label === 'string' &&
  item.label.startsWith('Layout: ')

export function menuLayout(pane: LinearGraphDisplayModel) {
  const row = pane.trackMenuItems().find(isLayoutRow)!
  const rows = Array.isArray(row.subMenu) ? row.subMenu : row.subMenu()
  return {
    label: row.label,
    rows: rows.flatMap(item =>
      'onClick' in item
        ? [
            {
              label: String(item.label),
              checked: 'checked' in item && item.checked,
              disabled: item.disabled ?? false,
              why: item.disabled ? item.disabledHelpText : undefined,
              pick: () => {
                item.onClick()
              },
            },
          ]
        : [],
    ),
  }
}

// the switch's list as it is drawn, opened by a click on its last button
export function switchLayout() {
  fireEvent.click(screen.getByTitle('Every layout'))
  return [
    ...screen.getByRole('menu').querySelectorAll('[role^="menuitem"]'),
  ].map(row => {
    const disabled = row.getAttribute('aria-disabled') === 'true'
    return {
      label: row.textContent,
      checked: row.getAttribute('aria-checked') === 'true',
      disabled,
      why: disabled
        ? (row.closest('[aria-label]')?.getAttribute('aria-label') ?? undefined)
        : undefined,
      pick: () => {
        fireEvent.click(row)
      },
    }
  })
}

export const told = ({
  pick: _pick,
  ...row
}: ReturnType<typeof switchLayout>[0]) => row

// the switch's two engine buttons, by the name each shows
export function switchEngines() {
  return screen
    .getAllByRole('button')
    .filter(button => button.hasAttribute('aria-pressed'))
    .map(button => ({
      name: button.textContent,
      drawn: button.getAttribute('aria-pressed') === 'true',
      pick: () => {
        fireEvent.click(button)
      },
    }))
}

export const drawnEngines = () =>
  switchEngines()
    .filter(engine => engine.drawn)
    .map(engine => engine.name)

export function graphViewItem(display: LinearGraphDisplayModel) {
  const launch = display
    .trackMenuItems()
    .find(item => 'label' in item && item.label === LAUNCH_LABEL) as
    | { subMenu: MenuItem[] }
    | undefined
  return launch?.subMenu.find(
    item => 'label' in item && item.label === 'Graph genome view',
  ) as
    | { disabled?: boolean; disabledHelpText?: string; onClick: () => void }
    | undefined
}

export const offReference = (pane: LinearGraphDisplayModel) =>
  pane.graph!.nodes.filter(n => (n.stable?.rank ?? 0) > 0)

export function screenExtent(pane: LinearGraphDisplayModel) {
  const xs = Object.values(pane.nodePositions ?? {}).flatMap(line =>
    line.map(p => p.x * pane.scale + pane.translateX),
  )
  return {
    x0: xs.reduce((m, x) => Math.min(m, x), Infinity),
    x1: xs.reduce((m, x) => Math.max(m, x), -Infinity),
  }
}

// The window's reference as drawn, in screen px
export function windowReferenceInk(pane: LinearGraphDisplayModel) {
  const seen = hostWindow(pane.host!)!
  const ys: number[] = []
  for (const node of pane.graph!.nodes) {
    const line = pane.nodePositions?.[node.id] ?? []
    const a = line[0]
    const b = line.at(-1)
    const start = node.stable?.start ?? -1
    const lo = Math.max(seen.start, start)
    const hi = Math.min(seen.end, start + node.length)
    if (node.stable?.rank === 0 && a && b && hi > lo) {
      for (const bp of [lo, hi]) {
        const f = (bp - start) / node.length
        ys.push(
          pane.toScreen({ x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f })
            .y,
        )
      }
    }
  }
  return {
    y0: ys.reduce((m, y) => Math.min(m, y), Infinity),
    y1: ys.reduce((m, y) => Math.max(m, y), -Infinity),
  }
}

// Whether a node's line crosses the pane's top, under the reference strip, or
// its bottom inside the drawing's width; given `only`, that node's
export function crossesEdge(
  pane: LinearGraphDisplayModel,
  only: (id: string) => boolean = () => true,
) {
  const edges = [pane.referenceStripZonePx, pane.canvasHeight]
  return Object.entries(pane.nodePositions ?? {}).some(
    ([id, points]) =>
      only(id) &&
      points.slice(1).some((point, i) => {
        const a = pane.toScreen(points[i]!)
        const b = pane.toScreen(point)
        return edges.some(y => {
          const x = a.x + ((b.x - a.x) * (y - a.y)) / (b.y - a.y)
          return (a.y - y) * (b.y - y) < 0 && x >= 0 && x <= pane.drawingWidth
        })
      }),
  )
}

// Where a track draws, and whether framing it by the cut instead moves it
export function frameMakesNoDifference(pane: LinearGraphDisplayModel) {
  const asView = placement(pane)
  pane.setFrame('cut')
  const asCut = placement(pane)
  pane.setFrame('view')
  return (
    asView.scale === asCut.scale &&
    asView.translateX === asCut.translateX &&
    asView.translateY === asCut.translateY
  )
}
