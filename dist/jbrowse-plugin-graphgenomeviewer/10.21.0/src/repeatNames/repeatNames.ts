import { ATTACH_BP } from '@gmod/gfa-tabix'
import { panSNHaplotype } from '@jbrowse/bandage-core/pansn'
import {
  chipCarrier,
  siteChip,
  siteNameLines,
} from '@jbrowse/bandage-core/siteCarriers'

import type { NamedHaplotype, RepeatNameResult } from './sourceNames'
import type { RepeatName } from '@jbrowse/bandage-core/repeatName'
import type { GraphNode, SiteCarrier } from '@jbrowse/bandage-core/types'

export const REPEAT_NAMES_LABEL = 'Repeat names'

// files that fail one after another before no more are asked this session
export const FAILED_FILES_BEFORE_STOP = 3

export const REPEAT_NAMES_STOPPED =
  'Repeat names stopped for this session: three RepeatMasker files in a row could not be read, so no more sites will be named.'

/**
 * The sites among `nodes` to name, at most `budget` of them: each one's chip
 * carrier, of the haplotypes named, with where that haplotype is named from
 */
export function siteNameCarriers(
  graph: { nodes: readonly Pick<GraphNode, 'id' | 'carriers'>[] },
  nodes: readonly string[],
  haplotypes: Readonly<Record<string, NamedHaplotype>>,
  budget: number,
) {
  const byId = new Map(graph.nodes.map(node => [node.id, node]))
  const namedOf = (path: string) => {
    const haplotype = panSNHaplotype(path)
    return haplotype !== undefined && Object.hasOwn(haplotypes, haplotype)
      ? haplotypes[haplotype]
      : undefined
  }
  return [...new Set(nodes)]
    .flatMap(node => {
      const carrier = chipCarrier(
        byId.get(node)?.carriers ?? [],
        haplotype => Object.hasOwn(haplotypes, haplotype),
        ATTACH_BP,
      )
      const named = carrier && namedOf(carrier.path)
      return carrier && named ? [{ node, carrier, named }] : []
    })
    .slice(0, budget)
}

/** What a site's name is read as: the file and the carrier's stretch */
export const repeatReadKey = (repeats: string, carrier: SiteCarrier) =>
  `${repeats} ${carrier.path}:${carrier.start}-${carrier.start + carrier.bp}`

/** A named site's chip and hover lines */
export const siteNameOf = (
  carrier: SiteCarrier,
  name: RepeatName,
  assembly: string,
) => ({
  chip: siteChip(carrier, name),
  lines: siteNameLines(carrier, name, assembly),
})

export type SiteName = ReturnType<typeof siteNameOf>

/**
 * The named sites of a graph, by node id: each site whose chip carrier's
 * stretch has a name in `names`, read from that haplotype's file, so a name
 * read for a cut that is gone names only a site of the same stretch
 */
export const siteNamesOf = (
  graph: { nodes: readonly Pick<GraphNode, 'id' | 'carriers'>[] },
  haplotypes: Readonly<Record<string, NamedHaplotype>>,
  names: ReadonlyMap<string, RepeatName | null>,
) =>
  new Map(
    siteNameCarriers(
      graph,
      graph.nodes.map(node => node.id),
      haplotypes,
      Infinity,
    ).flatMap(({ node, carrier, named }): [string, SiteName][] => {
      const name = names.get(repeatReadKey(named.repeats, carrier))
      return name ? [[node, siteNameOf(carrier, name, named.assembly)]] : []
    }),
  )

/**
 * What the session has read: each stretch's name, or null where none covers
 * more than half, the files that failed, how many failed one after another,
 * and whether that stopped the reads
 */
export interface RepeatNameLedger {
  names: ReadonlyMap<string, RepeatName | null>
  failedFiles: ReadonlySet<string>
  failedInRow: number
  stopped: boolean
}

export const EMPTY_LEDGER: RepeatNameLedger = {
  names: new Map(),
  failedFiles: new Set(),
  failedInRow: 0,
  stopped: false,
}

export const mayAsk = (ledger: RepeatNameLedger, repeats: string) =>
  !ledger.stopped && !ledger.failedFiles.has(repeats)

/** The ledger once `repeats` answered `result` for the stretch `key` */
export function ledgerAfter(
  ledger: RepeatNameLedger,
  repeats: string,
  key: string,
  result: RepeatNameResult,
) {
  const failedInRow = result.kind === 'failed' ? ledger.failedInRow + 1 : 0
  return result.kind === 'failed'
    ? {
        ...ledger,
        failedFiles: new Set(ledger.failedFiles).add(repeats),
        failedInRow,
        stopped: failedInRow >= FAILED_FILES_BEFORE_STOP,
      }
    : {
        ...ledger,
        names: new Map(ledger.names).set(
          key,
          result.kind === 'named' ? result.name : null,
        ),
        failedInRow,
      }
}
