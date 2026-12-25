import {
  genesOverNode,
  hasGeneSymbol,
  namedGenePins,
} from '@jbrowse/bandage-core/genes/geneNames'
import { keyColumnBox } from '@jbrowse/bandage-core/keyColumn'
import { geneLabelCandidates } from '@jbrowse/bandage-core/labelLayout'

import type { GeneModel, GenePin } from '@jbrowse/bandage-core/genes/genePins'
import type {
  Highlighted,
  LabelLayoutSource,
} from '@jbrowse/bandage-core/labelLayout'

// From this zoom out, gene names are thinned to one per GENE_NAME_BIN_PX of
// drawing width; nearer in, every gene the label layout finds room for is named
export const THIN_GENE_NAMES_BP_PER_PX = 500
export const GENE_NAME_BIN_PX = 120

export interface GeneNameThinning {
  // the pins the label layout names from: every pin, those of a gene left
  // unnamed with a blank name, so their exons are still kept clear
  pins: GenePin[]
  // the pins whose names were taken off
  unnamed: GenePin[]
}

// bandage-core's highlightedBy: a gene named, or one a region covers half of
export function highlightedGene({ genes = [], regions = [] }: Highlighted) {
  const named = new Set(genes)
  return (gene: GeneModel) =>
    named.has(gene.name) ||
    regions.some(
      r =>
        r.refName === gene.refName &&
        Math.min(r.end, gene.end) - Math.max(r.start, gene.start) >=
          (gene.end - gene.start) / 2,
    )
}

const longerFirst = (a: GeneModel, b: GeneModel) => {
  const length = b.end - b.start - (a.end - a.start)
  return length !== 0 ? length : a.name < b.name ? -1 : a.name > b.name ? 1 : 0
}

// Of the genes the label layout would name, at a zoom of `bpPerPx` or wider,
// only the longest whose pin (the gene's midpoint on the drawing) falls in
// each GENE_NAME_BIN_PX column of the drawing, ties by name, and every
// highlighted gene. Columns are counted from the layout's x = 0, so a pan
// keeps the same names. A gene is kept or unnamed whole, every copy of it, so
// no copy on another contig takes the name the reference's gave up. Unnamed
// pins keep their exons and get a blank name, which bandage-core names only
// where no gene has a symbol, so where none has one nothing is thinned
export function thinGeneNames(
  pins: GenePin[],
  {
    bpPerPx,
    pxPerUnit,
    liftedWalks,
    liftedLabels,
    highlighted,
  }: {
    bpPerPx: number | undefined
    pxPerUnit: number
    liftedWalks?: readonly string[]
    // their walks[].labels (liftedLabelsOf)
    liftedLabels?: ReadonlyMap<string, string>
    highlighted: Highlighted
  },
): GeneNameThinning {
  const named = namedGenePins(pins, liftedWalks, liftedLabels)
  if (
    bpPerPx === undefined ||
    bpPerPx < THIN_GENE_NAMES_BP_PER_PX ||
    !(pxPerUnit > 0) ||
    !named.some(n => hasGeneSymbol(n.pin.gene.name))
  ) {
    return { pins, unnamed: [] }
  }
  const isHighlighted = highlightedGene(highlighted)
  const kept = new Set<string>()
  const bins = new Map<number, GeneModel>()
  for (const { pin } of named) {
    const { gene } = pin
    if (isHighlighted(gene)) {
      kept.add(gene.name)
    } else {
      const bin = Math.floor((pin.at.x * pxPerUnit) / GENE_NAME_BIN_PX)
      const best = bins.get(bin)
      if (!best || longerFirst(gene, best) < 0) {
        bins.set(bin, gene)
      }
    }
  }
  for (const gene of bins.values()) {
    kept.add(gene.name)
  }
  const dropped = new Set(
    named.flatMap(({ pin }) =>
      kept.has(pin.gene.name) ? [] : [pin.gene.name],
    ),
  )
  if (dropped.size === 0) {
    return { pins, unnamed: [] }
  }
  const unnamed = pins.filter(pin => dropped.has(pin.gene.name))
  return {
    pins: pins.map(pin =>
      dropped.has(pin.gene.name)
        ? { ...pin, gene: { ...pin.gene, name: '' } }
        : pin,
    ),
    unnamed,
  }
}

// How many of the unnamed genes the pane shows at their own pin, which
// bandage-core's "N of M genes named" would have counted in M had the label
// layout been given them: its own test, on the unnamed pins alone
export function unnamedPinnedCount(m: LabelLayoutSource, unnamed: GenePin[]) {
  if (unnamed.length === 0) {
    return 0
  }
  const { axisScale, translateX, translateY } = m
  const candidates = geneLabelCandidates(
    unnamed,
    p => ({
      x: p.x * axisScale.scaleX + translateX,
      y: p.y * axisScale.scaleY + translateY,
    }),
    m.contigThickness,
    () => false,
    () => 'none',
    {
      box: {
        x0: 0,
        x1: m.keyBoxes ? m.paneWidth : keyColumnBox(m).x0,
        y0: m.referenceStripZonePx ?? 0,
        y1: m.canvasHeight,
      },
      positions: m.nodePositions ?? {},
    },
    m.liftedWalks,
    {},
    m.liftedLabels,
  )
  return candidates.filter(c => c.pinned).length
}

// A gene by what it is, so pins built again for the same genes match
export const geneKey = ({ name, refName, start, end }: GeneModel) =>
  `${name} ${refName}:${start}-${end}`

// The genes over a node, for its hover, and how many of those the drawing
// could name carry no name at this zoom: "ACTB, FSCN1, RNF216 (2 not named at
// this zoom)"
export function geneHoverLine(
  pins: readonly GenePin[],
  nodeId: string,
  notNamed: ReadonlySet<string>,
  labels?: ReadonlyMap<string, string>,
) {
  const genes = genesOverNode(pins, nodeId, labels)
  const unnamed = pins.filter(
    pin =>
      (pin.nodeIds.has(nodeId) || pin.walkedOver?.has(nodeId)) &&
      notNamed.has(geneKey(pin.gene)),
  ).length
  return genes.length === 0
    ? ''
    : unnamed > 0
      ? `${genes.join(', ')} (${unnamed} not named at this zoom)`
      : genes.join(', ')
}

// The genes the drawing could name that no chip names: of namedGenePins', those
// whose name the label layout placed on no chip
export function genesNotNamed(
  pins: GenePin[],
  liftedWalks: readonly string[] | undefined,
  placed: readonly { item: { pin: GenePin } }[],
  labels?: ReadonlyMap<string, string>,
): ReadonlySet<string> {
  const onChips = new Set(placed.map(chip => geneKey(chip.item.pin.gene)))
  return new Set(
    namedGenePins(pins, liftedWalks, labels).flatMap(({ pin }) => {
      const key = geneKey(pin.gene)
      return onChips.has(key) ? [] : [key]
    }),
  )
}
