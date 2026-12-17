/**
 * The connected alignment's features on a structure. jbrowse-plugin-msaview's
 * `connectedDomains` is the data, one feature per accession with its genome
 * regions, its `kind` and the fields the alignment's marks read, and by field
 * the colors the alignment deals them. A lookup of
 * the `msa` source places a field of the smallest feature over each residue
 * through the genome (region → transcript residue → structure residue), live
 * as the alignment changes; the overview's rows read the features as they
 * are.
 */
import { transcriptPos } from 'p2s_mapper'

import { featureFilterLabel, passesPredicate } from './featureFields'
import { placeValues } from './variantEffects'

import type { MsaLookup, MsaAggregate } from './color/setting'
import type { AlignmentScale } from './color/sources'
import type { FeatureFilter } from './featureFields'
import type { GenomeNaming } from './util'
import type { StatusSeverity } from './variantEffectStatus'
import type { CoordinateMapper } from 'p2s_mapper'

export type DomainKind = 'domain' | 'site'

interface GenomeRegion {
  refName: string
  start: number
  end: number
}

/**
 * One accession of msaview's `connectedDomains`. A CDD site is scattered
 * residues, so its regions are many short pieces, often one codon, and a
 * codon split by an intron is two.
 */
export interface ConnectedDomain {
  name: string
  accession: string
  kind: DomainKind
  /** 0-based half-open, one per exon piece, in the transcript's spelling */
  regions: readonly GenomeRegion[]
  /** the value of each field an alignment mark reads, such as `type`, from
   * msaview's `fields` member */
  fields: Readonly<Record<string, string>>
}

/**
 * An ordinal scale the alignment deals a field of its features, pinned to the
 * colors it drew, with its key's title
 */
export interface DomainColor {
  field: string
  scale: {
    domain: readonly string[]
    range: readonly string[]
    names: readonly string[]
  }
  title?: string
}

/**
 * msaview's `connectedDomains`: its features, and by field the colors the
 * alignment deals them, `accession` always among them and each other a
 * field one of its marks colors by.
 */
export interface ConnectedDomains {
  features: readonly ConnectedDomain[]
  colors: Readonly<Record<string, DomainColor>>
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function strings(value: unknown) {
  return Array.isArray(value) &&
    value.every((v): v is string => typeof v === 'string')
    ? value
    : undefined
}

function featureOf(value: unknown): ConnectedDomain[] {
  return isRecord(value) &&
    typeof value.name === 'string' &&
    typeof value.accession === 'string' &&
    Array.isArray(value.regions)
    ? [
        {
          name: value.name,
          accession: value.accession,
          kind: value.kind === 'site' ? 'site' : 'domain',
          fields: Object.fromEntries(
            Object.entries(isRecord(value.fields) ? value.fields : {}).filter(
              (entry): entry is [string, string] =>
                typeof entry[1] === 'string',
            ),
          ),
          regions: value.regions.filter(
            (r): r is GenomeRegion =>
              isRecord(r) &&
              typeof r.refName === 'string' &&
              typeof r.start === 'number' &&
              typeof r.end === 'number',
          ),
        },
      ]
    : []
}

function colorOf(field: string, color: unknown): DomainColor[] {
  const { scale, legend } = isRecord(color) ? color : {}
  const { domain, range, names } = isRecord(scale) ? scale : {}
  const title = isRecord(legend) ? legend.title : undefined
  const [d, r, n] = [strings(domain), strings(range), strings(names)]
  const drawn = d && r ? d.slice(0, r.length) : undefined
  return drawn && r
    ? [
        {
          field,
          scale: { domain: drawn, range: r, names: n ?? drawn },
          ...(typeof title === 'string' ? { title } : {}),
        },
      ]
    : []
}

/**
 * The one reader of msaview's `connectedDomains`, duck-typed because the
 * store can pair any two versions: `{ features, colors }`, each color an
 * ordinal channel `{ field, scale: { domain, range, names }, legend }` under
 * the field it colors. Undefined for anything else, for no features and for
 * no `accession` color. A value past the end of `range` has no color, so the
 * reader drops it from `domain`.
 */
export function readConnectedDomains(
  value: unknown,
): ConnectedDomains | undefined {
  const { features, colors } = isRecord(value) ? value : {}
  const read = Array.isArray(features) ? features.flatMap(featureOf) : []
  const dealt = Object.fromEntries(
    Object.entries(isRecord(colors) ? colors : {}).flatMap(([field, color]) =>
      colorOf(field, color).map(c => [field, c]),
    ),
  )
  return read.length > 0 && Object.hasOwn(dealt, 'accession')
    ? { features: read, colors: dealt }
    : undefined
}

/** The part of msaview's MsaView model read here */
interface MsaViewLike {
  type: string
  connectedViewId?: string
  connectedDomains?: unknown
}

/**
 * The alignments connected to a genome view, and the domains of the first
 * that shows any
 */
export function connectedAlignmentDomains(
  views: readonly MsaViewLike[],
  connectedViewId: string | undefined,
) {
  const alignments = connectedViewId
    ? views.filter(
        v => v.type === 'MsaView' && v.connectedViewId === connectedViewId,
      )
    : []
  let domains: ConnectedDomains | undefined
  for (const view of alignments) {
    domains ??= readConnectedDomains(view.connectedDomains)
  }
  return { alignments: alignments.length, domains }
}

/**
 * The scale the alignment deals a field of its features, if it colors by it.
 * `name` and `kind` have none: the view reads them from the contract's own
 * members, and a mark coloring by its own `name` or `kind` colors the
 * annotation's raw values.
 */
export function alignmentScaleOf(domains: ConnectedDomains | undefined) {
  return (field: string): AlignmentScale | undefined => {
    const color =
      domains &&
      field !== 'name' &&
      field !== 'kind' &&
      Object.hasOwn(domains.colors, field)
        ? domains.colors[field]
        : undefined
    return color
      ? {
          scale: color.scale,
          ...(color.title === undefined ? {} : { title: color.title }),
        }
      : undefined
  }
}

/** A feature's value for a field an alignment lookup reads: the contract's
 * own member, else the one `fields` carries */
export function featureValue(feature: ConnectedDomain, field: string) {
  return field === 'accession'
    ? feature.accession
    : field === 'name'
      ? feature.name
      : field === 'kind'
        ? feature.kind
        : feature.fields[field]
}

/** A feature on the transcript */
export interface PlacedDomain {
  feature: ConnectedDomain
  /** 0-based transcript residues with a base of their codon in a region */
  positions: ReadonlySet<number>
}

/** Each feature on the transcript through `g2p`, less one off it. */
export function placeOnTranscript(
  features: readonly ConnectedDomain[],
  mapping: { g2p: Record<number, number>; refName: string },
  { canonicalRefName }: GenomeNaming,
): PlacedDomain[] {
  const refName = canonicalRefName(mapping.refName)
  return features.flatMap(feature => {
    const positions = new Set<number>()
    for (const region of feature.regions) {
      if (canonicalRefName(region.refName) === refName) {
        for (let base = region.start; base < region.end; base++) {
          const pos = mapping.g2p[base]
          if (pos !== undefined) {
            positions.add(pos)
          }
        }
      }
    }
    return positions.size === 0 ? [] : [{ feature, positions }]
  })
}

/**
 * The value the smallest feature over each transcript residue gives `field`,
 * so where two overlap the smaller draws on top, as in the alignment. Size is
 * the residues a feature covers on the transcript, a tie going to the later.
 */
export function smallestByTranscriptPos(
  placed: readonly PlacedDomain[],
  field: string,
) {
  const byPos = new Map<number, string>()
  for (const { feature, positions } of placed.toSorted(
    (a, b) => b.positions.size - a.positions.size,
  )) {
    const value = featureValue(feature, field)
    if (value !== undefined) {
      for (const pos of positions) {
        byPos.set(pos, value)
      }
    }
  }
  return byPos
}

interface EmptyColumn {
  message: string
  quiet?: true
  severity?: StatusSeverity
}

const quiet = true

/** The fields the alignment's features carry: the contract's own members,
 * then each one `fields` holds */
function carriedFields(features: readonly ConnectedDomain[]) {
  return [
    ...new Set([
      'accession',
      'name',
      'kind',
      ...features.flatMap(f => Object.keys(f.fields)).toSorted(),
    ]),
  ]
}

/** Whether a step's filter is one the lift writes, `kind` `domain` or `site`
 * alone: an alignment with none of that kind is a common sight */
function isKindLayer(filter: FeatureFilter) {
  const [only, ...rest] = filter
  return (
    rest.length === 0 &&
    only?.field === 'kind' &&
    (only.equal === 'domain' || only.equal === 'site') &&
    Object.values(only).filter(v => v !== undefined).length === 2
  )
}

/**
 * Where an `msa` lookup column stands on a structure: the column's values
 * placed on the mapped entity, or why it stays empty. Reads the first
 * alignment connected to the structure's genome view that shows any domain,
 * so it follows the alignment as its features change. Waits, with no
 * message, for the structure's alignment to the transcript unless
 * `alignmentFailure` says it will not come. An alignment that is not there,
 * shows nothing, has none of the kind a lifted step reads, or shows nothing
 * the step passes on this structure leaves the column `quiet`: empty as a
 * matter of course, not a failure. A filter on a field no feature carries,
 * a step of the session's own that passes no feature, or features on no
 * sequence the transcript's name canonicalizes to, is not quiet.
 */
export function msaColumnStatus({
  views,
  connectedViewId,
  mapping,
  naming,
  entity,
  transcriptToStructure,
  alignmentFailure,
  step,
  aggregate,
}: {
  views: readonly MsaViewLike[]
  connectedViewId: string | undefined
  mapping: { g2p: Record<number, number>; refName: string } | undefined
  /** the connected genome view's assembly */
  naming: GenomeNaming
  entity: { entityId: string; seqIds: readonly number[] } | undefined
  transcriptToStructure: CoordinateMapper['transcriptToStructure'] | undefined
  alignmentFailure?: string
  step: MsaLookup
  aggregate: MsaAggregate
}) {
  const { alignments, domains } = connectedAlignmentDomains(
    views,
    connectedViewId,
  )
  const filter = step.from.filter ?? []
  const passing = (domains?.features ?? []).filter(feature =>
    filter.every(p => passesPredicate(featureValue(feature, p.field), p)),
  )
  const placed =
    mapping && passing.length > 0
      ? placeOnTranscript(passing, mapping, naming)
      : []
  const featureRefNames = [
    ...new Set(passing.flatMap(f => f.regions.map(r => r.refName))),
  ]
  const transcriptRefName = mapping
    ? naming.canonicalRefName(mapping.refName)
    : undefined
  const sharesRefName = featureRefNames.some(
    r => naming.canonicalRefName(r) === transcriptRefName,
  )
  const carried = carriedFields(domains?.features ?? [])
  const unknown = filter.find(p => !carried.includes(p.field))?.field
  const empty: EmptyColumn | undefined = !connectedViewId
    ? { message: 'No genome view to read alignment domains through', quiet }
    : alignments === 0
      ? {
          message: "No alignment is connected to this structure's genome view",
          quiet,
        }
      : !domains
        ? { message: 'The connected alignment shows no domains', quiet }
        : !mapping
          ? { message: 'No transcript to place alignment domains on' }
          : passing.length === 0 && unknown !== undefined
            ? {
                message: `The connected alignment's features carry no field ${unknown}; they carry ${carried.join(', ')}`,
                severity: 'error',
              }
            : passing.length === 0
              ? {
                  message: `The connected alignment shows no feature where ${featureFilterLabel(filter)}`,
                  ...(isKindLayer(filter) ? { quiet } : {}),
                }
              : placed.length === 0 && !sharesRefName
                ? {
                    message: `The alignment's features and this transcript share no sequence name: the features lie on ${featureRefNames.join(', ')}, the transcript on ${mapping.refName}`,
                  }
                : placed.length === 0
                  ? {
                      message:
                        "None of the alignment's domains fall on this transcript",
                      quiet,
                    }
                  : undefined
  const values =
    empty === undefined && entity && transcriptToStructure
      ? placeValues(
          smallestByTranscriptPos(placed, aggregate.field),
          pos => transcriptToStructure(transcriptPos(pos)),
          entity,
        )
      : undefined
  return empty
    ? { pending: false, ...empty }
    : values
      ? values.byLabelSeqId.size > 0
        ? { pending: false, placed: values }
        : { pending: false, placed: values, quiet }
      : { pending: alignmentFailure === undefined, message: alignmentFailure }
}

/** A run of residues that sit in consecutive alignment columns */
export interface DomainBar {
  /** 0-based half-open structure positions */
  structureStart: number
  structureEnd: number
  /** inclusive alignment columns */
  alignmentStart: number
  alignmentEnd: number
}

/** One row of the overview's "From the alignment" section */
export interface DomainRow {
  accession: string
  label: string
  color: string
  kind: DomainKind
  bars: DomainBar[]
}

/**
 * The overview's rows: one per accession, in the color object's domain order,
 * each with a bar per run of its residues that the structure has. A site's
 * bars sit on its own residues only, so they are scattered.
 */
export function domainRows({
  domains,
  mapping,
  naming,
  transcriptToStructure,
  structureToAlignment,
}: {
  domains: ConnectedDomains
  mapping: { g2p: Record<number, number>; refName: string }
  naming: GenomeNaming
  transcriptToStructure: CoordinateMapper['transcriptToStructure']
  structureToAlignment: CoordinateMapper['structureToAlignment']
}): DomainRow[] {
  const scale: DomainColor['scale'] = domains.colors.accession?.scale ?? {
    domain: [],
    range: [],
    names: [],
  }
  return placeOnTranscript(domains.features, mapping, naming)
    .flatMap(placed => {
      const index = scale.domain.indexOf(placed.feature.accession)
      return index === -1 ? [] : [{ ...placed, index }]
    })
    .toSorted((a, b) => a.index - b.index)
    .flatMap(({ feature, index, positions }) => {
      const cells = [...positions]
        .flatMap(pos => {
          const structurePos = transcriptToStructure(transcriptPos(pos))
          const column =
            structurePos === undefined
              ? undefined
              : structureToAlignment(structurePos)
          return structurePos === undefined || column === undefined
            ? []
            : [{ structurePos, column }]
        })
        .toSorted((a, b) => a.column - b.column)
      const bars: DomainBar[] = []
      for (const { structurePos, column } of cells) {
        const last = bars.at(-1)
        if (
          last?.alignmentEnd === column - 1 &&
          last.structureEnd === structurePos
        ) {
          last.alignmentEnd = column
          last.structureEnd = structurePos + 1
        } else {
          bars.push({
            structureStart: structurePos,
            structureEnd: structurePos + 1,
            alignmentStart: column,
            alignmentEnd: column,
          })
        }
      }
      return bars.length > 0
        ? [
            {
              accession: feature.accession,
              label: scale.names[index] ?? feature.name,
              color: scale.range[index]!,
              kind: feature.kind,
              bars,
            },
          ]
        : []
    })
}
