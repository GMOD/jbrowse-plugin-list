import { panSNHaplotypeOrSample, walksKept } from '@gmod/gfa-tabix'
import {
  assemblyByPanSNPrefix,
  panSNContig,
  panSNMatchesPrefix,
  panSNSample,
  resolvePanSNPrefix,
} from '@jbrowse/bandage-core/pansn'
import { updateStatus } from '@jbrowse/core/util'
import { ObservableCreate } from '@jbrowse/core/util/rxjs'
import { getSamplesTsvSources } from '@jbrowse/core/util/samplesTsv'

import { WalkIndex } from '../GfaTabixAdapter/walkReader.ts'
import { lengthOnlyNotes } from '../hollowWalks.ts'
import { isRecord } from '../isRecord.ts'
import { locationIsSet } from '../locationName.ts'
import { PanSNRefNames, openWalkReader } from '../panSNTabix.ts'
import { ComparativeAdapterBase } from '../synteny/ComparativeAdapterBase.ts'
import SyntenyFeature from '../synteny/SyntenyFeature.ts'
import {
  laneNamer,
  lanePairsStatus,
  requestedPairs,
} from '../synteny/lanePairs.ts'
import { laneZoomNotice } from '../synteny/laneZoomNotice.ts'
import { sheetColorOf } from '../synteny/sheetColors.ts'
import { laneRecords } from './placementRecords.ts'
import {
  anchorAligner,
  arrayFeature,
  cached,
  chainFeature,
  departureFeature,
  departureSpans,
  lanePairReading,
  stepsInWindow,
  withoutRibbonFeature,
} from './walkLanes.ts'

import type { SubgraphAdapterOptions } from '../GetSubgraph.ts'
import type { LaneFeatureOptions, LanePair } from '../synteny/lanePairs.ts'
import type { GfaWalksSyntenyAdapterConfig } from './configSchema.ts'
import type { WalkFragment, WalkNode } from '@gmod/gfa-tabix'
import type { BaseOptions } from '@jbrowse/core/data_adapters/BaseAdapter'
import type { Feature } from '@jbrowse/core/util'
import type { Region } from '@jbrowse/core/util/types'

// The lane a walk belongs to, as the walk file's header lists it: `grape` for
// the path `grape#chr1`, which has no haplotype field
const haplotypeOf = ({ name }: { name: string }) => panSNHaplotypeOrSample(name)

// A record of a lane, or of a pair of lanes, where a haplotype was read as
// length only says so, and states no identity: part of the sequence it would
// be measured over was never read
function describedBy(
  feature: SyntenyFeature,
  notes: Map<string, string>,
  lanes = [mateAssemblyOf(feature)],
) {
  const said = [...new Set(lanes)].flatMap(lane => notes.get(lane) ?? [])
  const { identity, numMatches, blockLen, ...record } = feature.toJSON()
  return said.length === 0
    ? feature
    : new SyntenyFeature({ ...record, description: said.join('; ') })
}

function mateAssemblyOf(feature: Feature) {
  const mate: unknown = feature.get('mate')
  return isRecord(mate) && typeof mate.assemblyName === 'string'
    ? mate.assemblyName
    : ''
}

type HeaderOptions = BaseOptions & { readsLanesAgainstAnchor?: true }

interface LaneReading {
  nodes: Map<number, WalkNode>
  fragments: WalkFragment[]
  refName: string
  region: Region
  rank: (walk: { name: string }) => number
  laneOf: (walk: { name: string }) => string
  walking: Set<string>
  statesRead: boolean
}

function alignedLanes({
  nodes,
  fragments,
  refName,
  region,
  rank,
  laneOf,
}: LaneReading) {
  const align = anchorAligner(nodes)
  const references = fragments.filter(f => f.name === refName)
  return fragments
    .filter(fragment => fragment.name !== refName && rank(fragment) >= 0)
    .map(query => ({
      rank: rank(query),
      features: references.flatMap(reference =>
        align(query, reference).map(chain =>
          chainFeature({
            chain,
            target: reference,
            query,
            assemblyName: region.assemblyName,
            refName: region.refName,
            mateAssemblyName: laneOf(query),
          }),
        ),
      ),
    }))
}

function placedLanes({
  nodes,
  fragments,
  refName,
  region,
  rank,
  laneOf,
  walking,
  statesRead,
}: LaneReading) {
  const readLane = laneRecords(nodes)
  const readOf = ({ hapStart, hapEnd }: WalkFragment) =>
    statesRead ? { readStart: hapStart, readEnd: hapEnd } : undefined
  const lanes = new Map<string, WalkFragment[]>()
  for (const fragment of fragments) {
    const haplotype = haplotypeOf(fragment)
    if (
      fragment.name !== refName &&
      rank(fragment) >= 0 &&
      walking.has(haplotype)
    ) {
      const lane = lanes.get(haplotype)
      if (lane === undefined) {
        lanes.set(haplotype, [fragment])
      } else {
        lane.push(fragment)
      }
    }
  }
  return Array.from(lanes.values(), laneFragments => ({
    rank: rank(laneFragments[0]!),
    features: readLane(laneFragments).flatMap(({ fragment, chains, arrays }) =>
      chains
        .map(chain =>
          chainFeature({
            chain,
            target: { name: refName, hapStart: 0 },
            query: fragment,
            assemblyName: region.assemblyName,
            refName: region.refName,
            mateAssemblyName: laneOf(fragment),
            attributes: readOf(fragment),
          }),
        )
        .concat(
          arrays.map(record =>
            arrayFeature({
              record,
              query: fragment,
              assemblyName: region.assemblyName,
              refName: region.refName,
              targetName: refName,
              mateAssemblyName: laneOf(fragment),
              attributes: readOf(fragment),
            }),
          ),
        ),
    ),
  }))
}

export default class GfaWalksSyntenyAdapter extends ComparativeAdapterBase<GfaWalksSyntenyAdapterConfig> {
  private readonly walks: WalkIndex = new WalkIndex(openWalkReader(this), this)
  private readonly refNames: PanSNRefNames = new PanSNRefNames(
    this.walks.source,
    this,
  )

  private get anchor() {
    const anchor = this.getConf('assemblyNames')[0]
    if (anchor === undefined) {
      throw new Error(
        'GfaWalksSyntenyAdapter needs assemblyNames: its first entry is the assembly the reference sample is loaded as',
      )
    }
    return anchor
  }

  /**
   * The haplotypes the walk file's header names, `sample#haplotype` in byte
   * order, or undefined when it names none
   */
  async getHaplotypeNames(opts: BaseOptions = {}) {
    return this.walks.haplotypeNames(opts)
  }

  /**
   * `lanes` is every haplotype the header names but the anchor's own,
   * declared up front so the display can offer the whole graph's haplotypes
   * before a fetch has placed any of them. A lane's `color`, and the anchor's
   * `anchorColor`, is its haplotype's in `samplesTsvLocation`, where it has one;
   * a sheet that fails to read leaves the lanes uncoloured rather than failing
   * them. `lanesReadAgainstAnchor` is stated only to a display that says it
   * reads it, when the `laneRibbons` slot is `reference`
   */
  async getHeader(opts: HeaderOptions = {}) {
    const { anchor } = this
    const [{ haplotypes }, colorOf, anchorPrefix] = await Promise.all([
      this.walks.reader.getHeader(opts),
      this.sheetColors(opts),
      this.refNames.prefixOf(anchor, opts),
    ])
    const nameOf = laneNamer(assemblyByPanSNPrefix(this), haplotypes)
    const isAnchor = (prefix: string) =>
      prefix === anchorPrefix || panSNSample(prefix) === anchorPrefix
    const anchorColor = colorOf?.(haplotypes.find(isAnchor) ?? anchorPrefix)
    return {
      hasCoarseTier: false,
      anchorAssemblyName: anchor,
      ...(this.readsAgainstReference(opts)
        ? { lanesReadAgainstAnchor: true }
        : {}),
      ...(anchorColor === undefined ? {} : { anchorColor }),
      lanes: haplotypes
        .filter(prefix => !isAnchor(prefix))
        .map(prefix => {
          const color = colorOf?.(prefix)
          return {
            name: nameOf(prefix),
            label: prefix,
            group: panSNSample(prefix),
            ...(color === undefined ? {} : { color }),
          }
        }),
    }
  }

  private async sheetColors(opts: BaseOptions) {
    const location = this.getConf('samplesTsvLocation')
    return locationIsSet(location)
      ? getSamplesTsvSources({
          location,
          names: undefined,
          namesLabel: 'the walk file',
          pluginManager: this.pluginManager,
          opts,
        }).then(
          ({ sources }) => sheetColorOf(sources, assemblyByPanSNPrefix(this)),
          () => undefined,
        )
      : undefined
  }

  // A lane's contigs are named only in its walk rows, so only the anchor's
  // are listed
  async getRefNames(opts: BaseOptions = {}) {
    const { assemblyName } = opts
    return assemblyName === undefined || assemblyName === this.anchor
      ? this.refNames.assemblyRefNames({ ...opts, assemblyName: this.anchor })
      : []
  }

  /**
   * The graph display's cut of the window, as GfaTabixAdapter cuts a
   * walk-indexed graph: the reference walk first, then the walks `haplotypes`
   * asks for, and the nodes and links they visit
   */
  async getSubgraph(region: Region, opts: SubgraphAdapterOptions = {}) {
    const refName = await this.refNames.resolveForCut(region, {
      signal: opts.signal,
    })
    return this.walks.subgraph(refName, region, opts)
  }

  // The same walks as runs, for a fold to threads, as GfaTabixAdapter reads
  // them
  async getSubgraphRuns(region: Region, opts: SubgraphAdapterOptions = {}) {
    const refName = await this.refNames.resolveForCut(region, {
      signal: opts.signal,
    })
    return this.walks.runs(refName, region, opts)
  }

  /**
   * The lines of the list of moved copies on a region's sequence, as
   * GfaTabixAdapter reads them
   */
  async getMovedCopies(region: Region, opts: BaseOptions = {}) {
    return this.walks.movedCopies(this.refNames, region, opts)
  }

  // The window's walks for the haplotypes named and the reference, with
  // every departure from the reference over it and no link read; a window
  // past a budget fails as a zoom-in notice for lanes. Where the walk file
  // abridged a lane's walk the reader reads it in full if it fits, as a cut
  // for the graph display does by default, and a lane too large for that
  // draws the stretch as sequence of its length the reference lacks, which
  // each of its records says in its description.
  private async laneWalks(
    refName: string,
    region: Region,
    prefixes: string[] | undefined,
    opts: LaneFeatureOptions,
    status: string,
  ) {
    const keep = walksKept(prefixes, refName)
    return updateStatus(status, opts.statusCallback, () =>
      this.walks.reader
        .getCutForRange(refName, region.start, region.end, {
          ...this.walks.cutOptions(),
          signal: opts.signal,
          keep,
          unabridged: 'auto',
          links: 'none',
        })
        .catch((error: unknown) => {
          throw laneZoomNotice(error, region.end - region.start)
        }),
    )
  }

  private readsAgainstReference(opts: { readsLanesAgainstAnchor?: true }) {
    return (
      opts.readsLanesAgainstAnchor === true &&
      this.getConf('laneRibbons') === 'reference'
    )
  }

  /**
   * Each haplotype's records against the reference, on the reference with the
   * haplotype as its mate: read from where the walk file places its steps
   * when the display reads lanes against the reference, and otherwise one
   * record per stretch a haplotype's walk shares with the reference's. A
   * haplotype with no step on the reference inside the window whose departure
   * spans it is one `spansWindow` record of the departure's stretch, its mate
   * the haplotype's own sequence between the departure's ends, a point where
   * it has none. A display that reads lanes against the reference also gets
   * one for each gap in the assembly of a haplotype with steps there, so that
   * it reads no change between the records either side.
   */
  private async anchorFeatures(
    refName: string,
    region: Region,
    opts: LaneFeatureOptions,
  ) {
    const wanted = opts.haplotypes?.length
      ? opts.haplotypes.map(lane => resolvePanSNPrefix(this, lane))
      : undefined
    const target = resolvePanSNPrefix(this, opts.targetAssemblyName)
    const prefixes =
      target === undefined
        ? wanted
        : wanted === undefined ||
            wanted.some(
              prefix =>
                panSNMatchesPrefix(target, prefix) ||
                panSNMatchesPrefix(prefix, target),
            )
          ? [target]
          : []
    if (prefixes?.length === 0) {
      return []
    }
    const { start, end } = region
    const status = `Reading walks ${region.refName}:${start.toLocaleString()}-${end.toLocaleString()}`
    const { graph, fragments, departures, abridged } = await this.laneWalks(
      refName,
      region,
      prefixes,
      opts,
      status,
    )
    // lanes come back in the order the fetch names them, which is the order
    // the display stacks lanes of equal weight in
    const rankOf = cached((name: string) =>
      prefixes === undefined
        ? 0
        : prefixes.findIndex(prefix => panSNMatchesPrefix(name, prefix)),
    )
    const rank = ({ name }: { name: string }) => rankOf(name)
    const { haplotypes } = await this.walks.reader.getHeader(opts)
    const nameOf = laneNamer(
      assemblyByPanSNPrefix(this),
      haplotypes.length > 0 ? haplotypes : fragments.map(haplotypeOf),
      [opts.targetAssemblyName, ...(opts.haplotypes ?? [])],
    )
    const laneOf = (walk: { name: string }) => nameOf(haplotypeOf(walk))
    // NA19036#1 skips the IGL locus on one contig and walks it on another
    const walking = new Set(
      fragments
        .filter(fragment =>
          stepsInWindow(fragment, graph.nodes, refName, region),
        )
        .map(haplotypeOf),
    )
    const reading = {
      nodes: graph.nodes,
      fragments,
      refName,
      region,
      rank,
      laneOf,
      walking,
      statesRead: !this.readsAgainstReference(opts),
    }
    const readsLanes = opts.readsLanesAgainstAnchor === true
    const walked = readsLanes ? placedLanes(reading) : alignedLanes(reading)
    const spanning = departures
      .filter(
        departure =>
          rank(departure) >= 0 &&
          (walking.has(haplotypeOf(departure))
            ? readsLanes && departure.nBp !== undefined
            : departureSpans(departure, region)),
      )
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(departure => ({
        rank: rank(departure),
        features: [
          departureFeature({
            departure,
            refName: region.refName,
            assemblyName: region.assemblyName,
            mateAssemblyName: laneOf(departure),
          }),
        ],
      }))
    const notes = new Map(
      lengthOnlyNotes(abridged).map(({ haplotype, note }) => [
        nameOf(haplotype),
        note,
      ]),
    )
    return [...walked, ...spanning]
      .sort((a, b) => a.rank - b.rank)
      .flatMap(lane => lane.features)
      .map(feature => describedBy(feature, notes))
  }

  /**
   * Each pair's two lanes read out of the anchor window, all pairs in one
   * read, and each walk of a pair's query lane aligned to each walk of its
   * target lane. A pair's records sit on its query lane's contigs, the lane
   * the display draws on top.
   */
  private async pairFeatures(
    refName: string,
    region: Region,
    pairs: LanePair[],
    opts: LaneFeatureOptions,
  ) {
    const sides = pairs.map(pair => ({
      pair,
      featurePrefix: resolvePanSNPrefix(this, pair.queryAssemblyName),
      matePrefix: resolvePanSNPrefix(this, pair.targetAssemblyName),
    }))
    const { graph, fragments, abridged } = await this.laneWalks(
      refName,
      region,
      sides.flatMap(side => [side.featurePrefix, side.matePrefix]),
      opts,
      lanePairsStatus(pairs),
    )
    const walksOf = (prefix: string) =>
      fragments.filter(f => panSNMatchesPrefix(f.name, prefix))
    const notes = new Map(
      lengthOnlyNotes(abridged).map(({ haplotype, note }) => [haplotype, note]),
    )
    return sides.flatMap(({ pair, featurePrefix, matePrefix }) => {
      const queries = walksOf(matePrefix)
      const targets = walksOf(featurePrefix)
      const { records, queryBp, targetBp } = lanePairReading(
        graph.nodes,
        queries,
        targets,
      )
      const [firstTarget] = targets
      const [firstQuery] = queries
      return records
        .map(({ chain, query, target }) =>
          describedBy(
            chainFeature({
              chain,
              target,
              query,
              assemblyName: pair.queryAssemblyName,
              refName: panSNContig(target.name),
              mateAssemblyName: pair.targetAssemblyName,
            }),
            notes,
            [haplotypeOf(target), haplotypeOf(query)],
          ),
        )
        .concat(
          firstTarget && firstQuery && queryBp + targetBp > 0
            ? [
                withoutRibbonFeature({
                  target: firstTarget,
                  query: firstQuery,
                  assemblyName: pair.queryAssemblyName,
                  mateAssemblyName: pair.targetAssemblyName,
                  targetBp,
                  queryBp,
                }),
              ]
            : [],
        )
    })
  }

  // The files are filed under the reference alone, so a window on a
  // haplotype lane has no answer: a lane pair is read inside the anchor's
  getFeatures(region: Region, opts: LaneFeatureOptions = {}) {
    return ObservableCreate<Feature>(async observer => {
      const refName =
        region.assemblyName === this.anchor
          ? await this.refNames.resolveMapped(region, opts)
          : undefined
      if (refName !== undefined) {
        const pairs = requestedPairs(opts)
        const features =
          pairs.length > 0
            ? await this.pairFeatures(refName, region, pairs, opts)
            : await this.anchorFeatures(refName, region, opts)
        for (const feature of features) {
          observer.next(feature)
        }
      }
      observer.complete()
    }, opts.signal)
  }
}
