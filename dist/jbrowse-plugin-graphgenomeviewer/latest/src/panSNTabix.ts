import {
  MovedCopiesFile,
  WalkFile,
  refNameLookup,
  resolveRefName,
} from '@gmod/gfa-tabix'
import { TabixIndexedFile } from '@gmod/tabix'
import {
  panSNContig,
  panSNMatchesPrefix,
  resolvePanSNPrefix,
} from '@jbrowse/bandage-core/pansn'
import { cachedSetup } from '@jbrowse/core/data_adapters/BaseAdapter'
import { openLocation, openTabixIndexFilehandle } from '@jbrowse/core/util/io'

import { locationIsSet, renamed } from './locationName.ts'
import { bytesForRegions } from './tabixRange.ts'

import type PluginManager from '@jbrowse/core/PluginManager'
import type {
  BaseFeatureDataAdapter,
  BaseOptions,
} from '@jbrowse/core/data_adapters/BaseAdapter'
import type { FileLocation, Region } from '@jbrowse/core/util/types'

// What a tabix-indexed graph track answers about its own reference names, for
// the adapters that read one: `GfaTabixAdapter` over segments and links or a
// walk file, `GfaWalksSyntenyAdapter` over a walk file, and
// `MinigraphBubbleAdapter` over bubbles. @gmod/gfa-tabix builds the name
// lookup.
//
// A class rather than a base class, for the reason ComparativeAdapterBase.ts
// records: a base generic over the config cannot prove a slot name to
// `getConf`, so the adapter
// keeps the two lines that read its own slots and hands over the file. Reading
// `assemblyNameToPanSN` IS hoistable, because every schema here declares it and
// `resolvePanSNPrefix` is already generic over the base adapter type.

// One indexed file from the pair of slots that names it: the data location, and
// an index slot holding its own `location` and `indexType`. Paths, so the pair
// can sit in a sub-schema.
export function openTabixSlot(
  adapter: BaseFeatureDataAdapter,
  location: string[],
  index: string[],
) {
  const pm = adapter.pluginManager
  /* eslint-disable @typescript-eslint/no-unsafe-argument -- a slot named by a runtime path reads as any */
  return new TabixIndexedFile({
    filehandle: openLocation(adapter.getConf(location), pm),
    ...openTabixIndexFilehandle(
      adapter.getConf([...index, 'location']),
      adapter.getConf([...index, 'indexType']),
      pm,
    ),
  })
  /* eslint-enable @typescript-eslint/no-unsafe-argument */
}

// A data file and its directory, unset where the slot is
export interface WalkFileSlots {
  data: FileLocation
  index: FileLocation | undefined
}

const setOrUndefined = (loc: FileLocation) =>
  locationIsSet(loc) ? loc : undefined

/**
 * The walk file the `walksLocation` slot names, read with its directory from
 * `walksIndex`, or from `<walksLocation>.idx` beside it where that slot is
 * unset. `events` are the slots of the events file beside it, which only
 * GfaTabixAdapter's schema declares; none is read where they are unset.
 */
export function openWalkReader(
  adapter: {
    pluginManager?: PluginManager
    getConf(slot: 'walksLocation' | 'walksIndex'): FileLocation
  },
  events?: { data: FileLocation; index: FileLocation },
) {
  const data = events && setOrUndefined(events.data)
  return openWalkFile(
    adapter.getConf('walksLocation'),
    setOrUndefined(adapter.getConf('walksIndex')),
    adapter.pluginManager,
    data && { data, index: setOrUndefined(events.index) },
  )
}

/**
 * The list of moved copies that the `movedCopiesLocation` slot names, made for
 * `walks`; undefined where the slot is unset
 */
export function openMovedCopies(
  adapter: BaseFeatureDataAdapter,
  walks: WalkFile,
) {
  const location = adapter.getConf('movedCopiesLocation') as FileLocation
  return locationIsSet(location)
    ? new MovedCopiesFile({
        file: openLocation(location, adapter.pluginManager),
        walks,
      })
    : undefined
}

// A walk file, with its directory at `index` or at `<data>.idx` beside it,
// and the events file beside it where `events` names one, with its
// directory at `<events>.idx` where it names none
export function openWalkFile(
  data: FileLocation,
  index: FileLocation | undefined,
  pluginManager?: PluginManager,
  events?: WalkFileSlots,
) {
  const open = (file: WalkFileSlots) => ({
    data: openLocation(file.data, pluginManager),
    index: openLocation(
      file.index ?? renamed(file.data, name => `${name}.idx`),
      pluginManager,
    ),
  })
  const walks = open({ data, index })
  const walkFile = {
    walksFilehandle: walks.data,
    idxFilehandle: walks.index,
  }
  if (!events) {
    return new WalkFile(walkFile)
  }
  const opened = open(events)
  return new WalkFile({
    ...walkFile,
    eventsFilehandle: opened.data,
    eventsIdxFilehandle: opened.index,
  })
}

/**
 * What `PanSNRefNames` reads of an indexed file: the sequences it files rows
 * under, and the compressed bytes a read of some regions fetches, for the
 * display's byte gate
 */
export interface RefNameSource {
  names(opts?: BaseOptions): Promise<string[]>
  bytes(
    regions: { refName: string; start: number; end: number }[],
    opts: BaseOptions,
  ): Promise<number>
}

export function tabixRefNames(file: TabixIndexedFile): RefNameSource {
  return {
    names: opts => file.getReferenceSequenceNames(opts),
    bytes: (regions, opts) => bytesForRegions(file, regions, opts),
  }
}

function prefixAmong(
  names: readonly string[],
  adapter: BaseFeatureDataAdapter,
  assemblyName: string,
): string
function prefixAmong(
  names: readonly string[],
  adapter: BaseFeatureDataAdapter,
  assemblyName: string | undefined,
): string | undefined
function prefixAmong(
  names: readonly string[],
  adapter: BaseFeatureDataAdapter,
  assemblyName: string | undefined,
) {
  const mapped = resolvePanSNPrefix(adapter, assemblyName)
  const has = (prefix: string | undefined) =>
    prefix !== undefined && names.some(name => panSNMatchesPrefix(name, prefix))
  // one mapped to a haplotype of its own sample is no guess: the file lacks
  // that haplotype, and its sample's name would find another
  const ofItsSample =
    mapped !== undefined &&
    assemblyName !== undefined &&
    panSNMatchesPrefix(mapped, assemblyName)
  return !ofItsSample && !has(mapped) && has(assemblyName)
    ? assemblyName
    : mapped
}

function unmappedRegionMessage(region: Region) {
  return `${region.assemblyName} ${region.refName} is not in this graph's index; a graph with PanSN names (GRCh38#0#chr1) needs ${region.assemblyName} mapped to its prefix in assemblyNameToPanSN`
}

/**
 * The reference-name half of a tabix graph track, against one indexed file.
 *
 * Constructed with the file the adapter's own slots opened, so this never reads
 * a slot whose name it cannot prove.
 */
export class PanSNRefNames {
  // Read once and shared by every query, so it takes on no caller's signal: a
  // track fetch the user panned away from once aborted the read a graph cut
  // was waiting on. cachedSetup rejects only the caller that aborts, keeps the
  // read going for the rest, and retries a failed read.
  private lookup = cachedSetup({
    setup: async opts => {
      const names = await this.source.names(opts)
      return { names, lookup: refNameLookup(names) }
    },
  })

  constructor(
    private source: RefNameSource,
    private adapter: BaseFeatureDataAdapter,
  ) {}

  /**
   * The PanSN prefix the file has an assembly's sequences under: the one
   * `assemblyNameToPanSN` maps it to, or its own name where the file has that
   * and nothing under the mapped one. A walk track's map may be a guess from
   * its file name, `final` for `yeast.final.walks.gz`.
   */
  async prefixOf(assemblyName: string, opts?: BaseOptions) {
    const { names } = await this.lookup(opts)
    return prefixAmong(names, this.adapter, assemblyName)
  }

  /**
   * The names the ASSEMBLY uses, not the graph's own.
   *
   * A minigraph graph's stable names are already bare (`chr6`) and pass
   * straight through; a Minigraph-Cactus graph's are PanSN, and returning
   * `GRCh38#0#chr6` here makes JBrowse decide the track has no data for `chr6`
   * and never query it — the graph view still worked, because it resolves per
   * region rather than through this list, which is exactly how the empty tracks
   * were spotted.
   */
  async assemblyRefNames(opts: BaseOptions = {}) {
    const names = await this.source.names(opts)
    const prefix = prefixAmong(names, this.adapter, opts.assemblyName)
    const contigs = names
      .filter(n => panSNMatchesPrefix(n, prefix))
      .map(n => panSNContig(n))
    return contigs.length > 0 ? [...new Set(contigs)] : names
  }

  /**
   * The file's own stable name for a region, or undefined when it holds no
   * sequence answering to it.
   *
   * The graph's stable names may be PanSN (`GRCh38#0#chr1`), in which case the
   * assembly name is not the sample prefix; `assemblyNameToPanSN` maps the two,
   * the same slot and helper the all-vs-all PAF adapters use.
   */
  async resolve(region: Region, opts?: BaseOptions) {
    const { names, lookup } = await this.lookup(opts)
    return resolveRefName(
      lookup,
      prefixAmong(names, this.adapter, region.assemblyName),
      region.refName,
    )
  }

  /**
   * `resolve`, throwing where every name in the file is PanSN and none carries
   * the region's prefix: the assembly is unmapped, which would otherwise read
   * as an empty track. A contig the file simply lacks, such as chrM, still
   * resolves to undefined, as it does in a graph whose reference is bare
   * (`chr1`) beside PanSN haplotypes.
   */
  async resolveMapped(region: Region, opts?: BaseOptions) {
    const refName = await this.resolve(region, opts)
    if (refName === undefined && region.assemblyName) {
      const { names } = await this.lookup(opts)
      const prefix = prefixAmong(names, this.adapter, region.assemblyName)
      if (
        names.length > 0 &&
        names.every(n => n.includes('#')) &&
        !names.some(n => panSNMatchesPrefix(n, prefix))
      ) {
        throw new Error(unmappedRegionMessage(region))
      }
    }
    return refName
  }

  // The name a graph cut reads, failing with what is actually wrong: an
  // unmapped assembly, or a contig such as chrM the graph has nothing on
  async resolveForCut(region: Region, opts?: BaseOptions) {
    const refName = await this.resolveMapped(region, opts)
    if (refName === undefined) {
      throw new Error(
        `This graph has nothing on ${region.assemblyName} ${region.refName}`,
      )
    }
    return refName
  }

  /**
   * The compressed bytes a read of `regions` fetches from the file, for the
   * display's byte gate
   */
  async regionBytes(regions: Region[], opts: BaseOptions = {}) {
    const spans = []
    for (const region of regions) {
      const refName = await this.resolve(region, opts)
      if (refName !== undefined) {
        spans.push({ refName, start: region.start, end: region.end })
      }
    }
    return this.source.bytes(spans, opts)
  }
}
