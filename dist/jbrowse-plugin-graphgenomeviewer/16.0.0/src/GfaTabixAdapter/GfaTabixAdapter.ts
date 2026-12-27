import {
  GfaTabixFile,
  parseGraphHeader,
  parseGraphRow,
  parseSegmentRow,
  segmentSamples,
} from '@gmod/gfa-tabix'
import {
  BaseFeatureDataAdapter,
  cachedSetup,
  isFeatureAdapter,
} from '@jbrowse/core/data_adapters/BaseAdapter'
import { SimpleFeature, updateStatus } from '@jbrowse/core/util'
import { openLocation } from '@jbrowse/core/util/io'
import { ObservableCreate } from '@jbrowse/core/util/rxjs'

import { openGaf } from '../gaf/openGaf.ts'
import { locationIsSet } from '../locationName.ts'
import {
  PanSNRefNames,
  openTabixSlot,
  openWalkReader,
  tabixRefNames,
} from '../panSNTabix.ts'
import { bedRepeatSource } from '../repeatNames/bedSource.ts'
import { sourceRepeatNames } from '../repeatNames/sourceNames.ts'
import { getLines } from '../tabixRange.ts'
import { WalkIndex } from './walkReader.ts'

import type { SubgraphAdapterOptions, SubgraphTier } from '../GetSubgraph.ts'
import type { GafReads } from '../gaf/gafFile.ts'
import type {
  CarrierStretch,
  RepeatNameSource,
} from '../repeatNames/sourceNames.ts'
import type { GfaTabixAdapterConfig } from './configSchema.ts'
import type { WalkCut } from './walkCut.ts'
import type { EventsLevel, RgfaSegment } from '@gmod/gfa-tabix'
import type { TabixIndexedFile } from '@gmod/tabix'
import type { BaseOptions } from '@jbrowse/core/data_adapters/BaseAdapter'
import type { Feature } from '@jbrowse/core/util'
import type { FileLocation, Region } from '@jbrowse/core/util/types'

// gfa-to-tabix's format 1 pair, or format 2's one file
type GraphIndex = (
  | { segments: TabixIndexedFile; links: TabixIndexedFile }
  | { graph: TabixIndexedFile }
) & {
  walks?: WalkIndex
  refNames: PanSNRefNames
}

export default class GfaTabixAdapter extends BaseFeatureDataAdapter<GfaTabixAdapterConfig> {
  public static capabilities = ['getFeatures', 'getRefNames']

  private readonly fine = this.openIndex([])
  private coarse: GraphIndex | undefined
  // where "Repeat names" reads its names: each haplotype's RepeatMasker
  // BED the assemblyRepeatsLocation map names, through JBrowse's own
  // BedTabixAdapter; none names no haplotype
  protected repeatNameSource: RepeatNameSource | undefined =
    this.assemblyRepeatsSource()
  // reads aligned to the graph, opened on the first ask for them, so a bad
  // reads location fails the reads and not the cut
  private gaf = cachedSetup({
    label: 'Opening reads',
    setup: async () =>
      openGaf(
        this,
        this.getConf('readsLocation'),
        this.getConf(['readsIndex', 'location']),
      ),
  })

  private assemblyRepeatsSource() {
    const location: FileLocation = this.getConf('assemblyRepeatsLocation')
    return locationIsSet(location)
      ? bedRepeatSource(
          () => openLocation(location, this.pluginManager).readFile('utf8'),
          async ({ repeats, index }) => {
            const sub = await this.getSubAdapter?.({
              type: 'BedTabixAdapter',
              bedGzLocation: { uri: repeats, locationType: 'UriLocation' },
              index: {
                location: { uri: index, locationType: 'UriLocation' },
                indexType: 'CSI',
              },
            })
            return sub && isFeatureAdapter(sub.dataAdapter)
              ? sub.dataAdapter
              : undefined
          },
        )
      : undefined
  }

  // refNames off the SEGMENT index: it is the one that names every stable
  // sequence the graph is anchored to, where the link index only names those a
  // link touches. Format 2's one file names them all. A walk-indexed graph's
  // walk file names the same sequences, and it has no segment file.
  private openIndex(under: string[]): GraphIndex {
    const walksLocation: FileLocation = this.getConf('walksLocation')
    const walks =
      under.length === 0 && locationIsSet(walksLocation)
        ? new WalkIndex(
            openWalkReader(this, {
              data: this.getConf('eventsLocation'),
              index: this.getConf('eventsIndex'),
            }),
            this,
          )
        : undefined
    const graphLocation: FileLocation =
      under.length === 0
        ? this.getConf('graphLocation')
        : this.getConf(['coarse', 'graphLocation'])
    if (locationIsSet(graphLocation)) {
      const graph = openTabixSlot(
        this,
        [...under, 'graphLocation'],
        [...under, 'graphIndex'],
      )
      return {
        graph,
        walks,
        refNames: new PanSNRefNames(
          walks?.source ?? tabixRefNames(graph),
          this,
        ),
      }
    }
    const segments = openTabixSlot(
      this,
      [...under, 'segmentsLocation'],
      [...under, 'segmentsIndex'],
    )
    const links = openTabixSlot(
      this,
      [...under, 'linksLocation'],
      [...under, 'linksIndex'],
    )
    return {
      segments,
      links,
      walks,
      refNames: new PanSNRefNames(
        walks?.source ?? tabixRefNames(segments),
        this,
      ),
    }
  }

  /**
   * The haplotypes a walk-indexed graph's header names, `sample#haplotype`
   * in byte order, or undefined when it names none
   */
  async getHaplotypeNames(opts: BaseOptions = {}) {
    return this.fine.walks?.haplotypeNames(opts)
  }

  /**
   * The reads over a cut's segments, from `readsLocation`, sampled down to
   * what the tube map lays out at interactive speed
   */
  async getReads(
    nodeNames: string[],
    opts: BaseOptions = {},
  ): Promise<GafReads> {
    const gaf = await this.gaf(opts)
    return gaf
      ? gaf.readsOver(new Set(nodeNames), opts)
      : { records: [], total: 0 }
  }

  private index(tier: SubgraphTier = 'fine') {
    if (tier === 'fine') {
      return this.fine
    }
    this.coarse ??= this.openIndex(['coarse'])
    return this.coarse
  }

  /**
   * Which haplotypes have repeat names, and the RepeatMasker family of each
   * carrier stretch asked for, read one at a time
   */
  async getRepeatNames(
    reads: readonly CarrierStretch[],
    opts: BaseOptions = {},
  ) {
    return sourceRepeatNames(this.repeatNameSource, reads, opts)
  }

  async getRefNames(opts: BaseOptions = {}) {
    return this.fine.refNames.assemblyRefNames(opts)
  }

  async getRegionByteSize(regions: Region[], opts: BaseOptions = {}) {
    return this.fine.refNames.regionBytes(regions, opts)
  }

  public async hasDataForRefName() {
    return true
  }

  getFeatures(query: Region, opts: BaseOptions = {}) {
    return ObservableCreate<Feature>(async observer => {
      const tabixRefName = await this.fine.refNames.resolveMapped(query, opts)
      if (tabixRefName !== undefined) {
        const { walks } = this.fine
        const emit = (feature: Feature) => {
          observer.next(feature)
        }
        await (walks
          ? this.walkFeatures(walks, tabixRefName, query, opts, emit)
          : this.segmentFeatures(tabixRefName, query, opts, emit))
      }
      observer.complete()
    }, opts.signal)
  }

  // A walk-indexed graph's reference nodes are its ref rows' steps
  private async walkFeatures(
    walks: WalkIndex,
    tabixRefName: string,
    query: Region,
    opts: BaseOptions,
    emit: (feature: Feature) => void,
  ) {
    const nodes = await updateStatus(
      'Downloading walks',
      opts.statusCallback,
      () => walks.referenceNodes(tabixRefName, query, opts),
    )
    for (const node of nodes) {
      const id = String(node.id)
      emit(
        new SimpleFeature({
          uniqueId: id,
          refName: query.refName,
          start: node.start,
          end: node.end,
          name: id,
          type: 'segment',
          rank: 0,
          stableName: node.refName,
        }),
      )
    }
  }

  // Each segment row under the window, from the segment file or from format
  // 2's node rows, with whether the index is anchored
  private async segmentRows(
    tabixRefName: string,
    query: Region,
    opts: BaseOptions,
    each: (segment: RgfaSegment, anchored: boolean) => void,
  ) {
    const index = this.fine
    if ('graph' in index) {
      const header = parseGraphHeader(
        await index.graph.getHeaderLines({ signal: opts.signal }),
      )
      return getLines(index.graph, tabixRefName, query.start, query.end, {
        signal: opts.signal,
        lineCallback: line => {
          const row = parseGraphRow(line, header)
          if (row?.kind === 'N') {
            each(row.segment, header.anchored)
          }
        },
      })
    }
    return getLines(index.segments, tabixRefName, query.start, query.end, {
      signal: opts.signal,
      lineCallback: line => {
        const { segment, anchored } = parseSegmentRow(line)
        each(segment, anchored)
      },
    })
  }

  private async segmentFeatures(
    tabixRefName: string,
    query: Region,
    opts: BaseOptions,
    emit: (feature: Feature) => void,
  ) {
    await updateStatus('Downloading segments', opts.statusCallback, () =>
      this.segmentRows(tabixRefName, query, opts, (segment, anchored) => {
        // An anchored index also returns the alleles under the region,
        // which lie on other stable sequences and have no place on this one
        if (anchored && segment.refName !== tabixRefName) {
          return
        }
        // `samples` lists the haplotypes whose paths visit the segment and
        // `sampleCount` counts them. A lane's color reads the count, and
        // a count in jexl would otherwise rely on `.length` resolving
        // through a member access on an array.
        const samples = segmentSamples(segment)
        emit(
          new SimpleFeature({
            uniqueId: segment.id,
            refName: query.refName,
            start: segment.start,
            end: segment.end,
            name: segment.id,
            type: 'segment',
            rank: segment.rank,
            stableName: segment.refName,
            ...(samples && { samples, sampleCount: samples.length }),
          }),
        )
      }),
    )
  }

  // The graph around a region for GraphGenomeView: GFA text (GfaTabixFile), or a
  // walk-indexed graph's tables (WalkIndex.subgraph). `tier: 'coarse'` reads
  // the `coarse` pair instead, the same way.
  async getSubgraph(
    region: Region,
    opts: SubgraphAdapterOptions = {},
  ): Promise<string | WalkCut> {
    const { hops, signal, tier } = opts
    const index = this.index(tier)
    const tabixRefName = await index.refNames.resolveForCut(region, { signal })
    if (index.walks) {
      return index.walks.subgraph(tabixRefName, region, opts)
    }
    return new GfaTabixFile(index).getGraphForRange(
      tabixRefName,
      region.start,
      region.end,
      { hops, signal },
    )
  }

  /**
   * The events file's rows for the sequence a window is on, at `level`, as
   * WalkIndex.eventRows gives them: undefined for a graph with no walk
   * file, or whose adapter names no events file
   */
  async getWalkEvents(
    region: Region,
    opts: { level: EventsLevel; signal?: AbortSignal },
  ) {
    const { walks, refNames } = this.fine
    if (!walks) {
      return undefined
    }
    const { signal } = opts
    const refName = await refNames.resolveForCut(region, { signal })
    return walks.eventRows(refName, opts.level, { signal })
  }

  /**
   * The lines of the list of moved copies on a region's sequence
   * (WalkIndex.movedCopies); undefined for a graph with no walk file, or whose
   * adapter names no list
   */
  async getMovedCopies(region: Region, opts: BaseOptions = {}) {
    const { walks, refNames } = this.fine
    return walks?.movedCopies(refNames, region, opts)
  }

  // A walk-indexed graph's walks over a region as runs, for a fold to
  // threads (WalkIndex.runs); undefined where the region is to be cut
  async getSubgraphRuns(region: Region, opts: SubgraphAdapterOptions = {}) {
    const index = this.index(opts.tier)
    const refName = await index.refNames.resolveForCut(region, {
      signal: opts.signal,
    })
    return index.walks?.runs(refName, region, opts)
  }
}
