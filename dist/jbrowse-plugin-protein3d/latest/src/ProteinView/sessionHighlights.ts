/**
 * The session's highlights on a structure. `session.highlights` is one list of
 * labelled genome regions that every view draws on its own terms: a band on
 * the genome, a column on the alignment, and here the residues the region
 * codes for, on every chain that has them: sticks for an unlabelled
 * highlight, and spheres for a labelled one, with the cartoon around them
 * faded and the label written over the canvas by HighlightLabels on the copy
 * nearest the viewer. A figure or a shared session thus names the same
 * position in each view.
 *
 * Every Mol* cell this makes is tagged `SESSION_HIGHLIGHTS_TAG`. A change
 * rebuilds all of them, since highlights change by hand and a structure holds
 * a few.
 */
import { colord } from '@jbrowse/core/util/colord'
import { labelSeqIdAt, transcriptPos } from 'p2s_mapper'

import loadMolstar from './loadMolstar'
import { drawnTests } from './residueFilter'
import { serialPerPlugin } from './serialPerPlugin'
import {
  SESSION_HIGHLIGHTS_TAG,
  SURFACE_TAG,
  drawnUnder,
  structureRepresentations,
  structureRootCell,
} from './structureCells'

import type { StructureFilter } from './residueFilter'
import type { GenomeNaming } from './util'
import type { Camera } from 'molstar/lib/mol-canvas3d/camera'
import type { Vec3 } from 'molstar/lib/mol-math/linear-algebra'
import type { Structure, Unit } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'
import type { StateObject } from 'molstar/lib/mol-state'
import type { CoordinateMapper } from 'p2s_mapper'

type Molstar = Awaited<ReturnType<typeof loadMolstar>>

export { SESSION_HIGHLIGHTS_TAG } from './structureCells'

// core's default highlight color, which the genome view's band draws in
export const DEFAULT_HIGHLIGHT_COLOR = '#ffb11d'

/** A session highlight: a genome region, 0-based half-open */
export interface GenomeHighlight {
  assemblyName: string
  refName: string
  start: number
  end: number
  label?: string
  color?: string
}

// The genome band draws a translucent highlight over the tracks; Mol* would
// read the alpha into the sphere's color
function opaque(css: string) {
  return colord(css).alpha(1).toHex()
}

const THREE_LETTER: Record<string, string> = {
  A: 'Ala',
  R: 'Arg',
  N: 'Asn',
  D: 'Asp',
  C: 'Cys',
  Q: 'Gln',
  E: 'Glu',
  G: 'Gly',
  H: 'His',
  I: 'Ile',
  L: 'Leu',
  K: 'Lys',
  M: 'Met',
  F: 'Phe',
  P: 'Pro',
  S: 'Ser',
  T: 'Thr',
  W: 'Trp',
  Y: 'Tyr',
  V: 'Val',
}

// a protein change as a paper writes it: E46K, Y220C, R273H
const PROTEIN_CHANGE = /^[A-Z](\d+)[A-Z]$/

/**
 * A label naming a protein change, such as E46K, reads in 3D as the residue
 * this structure has there: Glu46 on wild type, Lys46 on the E46K structure.
 * The genome band keeps the change's name. Any other label is drawn as given.
 */
export function structureLabel(label: string, aa: string | undefined) {
  const match = PROTEIN_CHANGE.exec(label)
  const name = aa ? THREE_LETTER[aa] : undefined
  return match && name ? `${name}${match[1]}` : label
}

/** One highlight's residues on the mapped entity */
export interface ResidueMark {
  entityId: string
  labelSeqIds: number[]
  label?: string
  color: string
}

/**
 * Each highlight's residues on the mapped entity: genome base → transcript
 * residue (`g2p`) → structure residue → `label_seq_id`. A highlight on
 * another assembly or chromosome, or on residues the structure lacks, marks
 * nothing.
 */
export function sessionHighlightResidues({
  highlights,
  mapping,
  naming,
  entity,
  transcriptToStructure,
  labels,
}: {
  highlights: readonly GenomeHighlight[]
  mapping: { g2p: Record<number, number>; refName: string }
  naming: GenomeNaming
  entity: { entityId: string; seqIds: readonly number[]; seq?: string }
  transcriptToStructure: CoordinateMapper['transcriptToStructure']
  /** whether the session writes labels on its highlights */
  labels: boolean
}): ResidueMark[] {
  const refName = naming.canonicalRefName(mapping.refName)
  // walked in place of a highlight's own bases, which can be a chromosome's
  const codingBases =
    highlights.length > 0 ? Object.keys(mapping.g2p).map(Number) : []
  return highlights.flatMap(h => {
    if (
      !naming.isAssembly(h.assemblyName) ||
      naming.canonicalRefName(h.refName) !== refName
    ) {
      return []
    }
    const labelSeqIds = new Set<number>()
    // the N-terminal residue names the change, whichever strand the bases
    // run on
    let firstPos: number | undefined
    for (const base of codingBases.filter(b => b >= h.start && b < h.end)) {
      const residue = mapping.g2p[base]
      const structurePos =
        residue === undefined
          ? undefined
          : transcriptToStructure(transcriptPos(residue))
      const labelSeqId = labelSeqIdAt(entity, structurePos)
      if (structurePos !== undefined && labelSeqId !== undefined) {
        labelSeqIds.add(labelSeqId)
        firstPos = Math.min(firstPos ?? structurePos, structurePos)
      }
    }
    return labelSeqIds.size > 0
      ? [
          {
            entityId: entity.entityId,
            labelSeqIds: [...labelSeqIds].sort((a, b) => a - b),
            label:
              labels && h.label
                ? structureLabel(
                    h.label,
                    firstPos === undefined ? undefined : entity.seq?.[firstPos],
                  )
                : undefined,
            color: opaque(h.color ?? DEFAULT_HIGHLIGHT_COLOR),
          },
        ]
      : []
  })
}

/**
 * `labelSeqIds` without the residues a labelled mark draws: a seeded
 * selection's solid color would hide the mark's, and the label already
 * points there
 */
export function withoutLabelledResidues(
  labelSeqIds: readonly number[],
  marks: readonly ResidueMark[],
) {
  const labelled = new Set(marks.flatMap(m => (m.label ? m.labelSeqIds : [])))
  return labelSeqIds.filter(id => !labelled.has(id))
}

interface LabelAnchor {
  label: string
  color: string
  labelSeqIds: number[]
  /** the root cell of the structure it labels, by state ref */
  root: string
}

/** The label and color of each labelled residue's anchor cell, by state ref */
const anchorsByPlugin = new WeakMap<PluginContext, Map<string, LabelAnchor>>()

export function labelAnchors(plugin: PluginContext) {
  let anchors = anchorsByPlugin.get(plugin)
  if (!anchors) {
    anchors = new Map()
    anchorsByPlugin.set(plugin, anchors)
  }
  return anchors
}

/** The anchors of the structures that are not hidden: an anchor hangs off the
 * state's root, so hiding its structure leaves it as it was */
export function shownLabelAnchors(plugin: PluginContext) {
  const { cells } = plugin.state.data
  return [...labelAnchors(plugin)].filter(
    ([, { root }]) => !cells.get(root)?.state.isHidden,
  )
}

/**
 * Which copy of a chain a unit is of. An assembly's symmetry mates share their
 * chain's group id, so the operator that placed the unit tells them apart
 */
function chainCopy({ chainGroupId, conformation }: Unit) {
  return `${chainGroupId}:${conformation.operator.name}`
}

/**
 * Each chain's copy of the residues in `loci` and its centre, in the order
 * the structure holds the chains: haemoglobin's four β chains each carry
 * Val6, and the label goes on the copy nearest the viewer
 */
export function copyCenters(
  molstar: Molstar,
  loci: Parameters<Molstar['StructureElement']['Loci']['getBoundary']>[0],
) {
  const { StructureElement } = molstar
  const byChain = new Map<string, (typeof loci.elements)[number][]>()
  for (const element of loci.elements) {
    const chain = chainCopy(element.unit)
    byChain.set(chain, [...(byChain.get(chain) ?? []), element])
  }
  return [...byChain.entries()].map(([chain, elements]) => ({
    chain,
    center: StructureElement.Loci.getBoundary(
      StructureElement.Loci(loci.structure, elements),
    ).sphere.center,
  }))
}

/**
 * Whether a Mol* pick landed on `chain`'s copy of the residues: a hit on the
 * same chain's cartoon in front of them does not count
 */
export function pickHitsCopy(
  molstar: Molstar,
  loci: { kind: string } | undefined,
  chain: string,
  labelSeqIds: readonly number[],
) {
  const { StructureElement, StructureProperties: SP } = molstar
  if (!loci || !StructureElement.Loci.is(loci)) {
    return false
  }
  const location = StructureElement.Loci.getFirstLocation(loci)
  return (
    location !== undefined &&
    chainCopy(location.unit) === chain &&
    labelSeqIds.includes(SP.residue.label_seq_id(location))
  )
}

// how far around a labelled residue the cartoon fades, and how much
const FADE_RADIUS = 12
const FADE_TRANSPARENCY = 0.75

/**
 * Make each structure's highlight marks match `marks`: the old ones go, and
 * each mark gets its residues in its color on every chain that has them. A
 * labelled mark also gets an anchor cell, the selection HighlightLabels
 * points its label at, and fades the cartoon around it.
 */
async function drawHighlights({
  plugin,
  structures,
}: {
  plugin: PluginContext
  structures: readonly {
    molstarStructure: Structure
    marks: readonly ResidueMark[]
    /** whether its labels are written, true but for an ensemble's models after
     * the first, whose copies of one label would pile up on each residue */
    labels: boolean
    /** which of those residues are drawn, when the structure draws part of a
     * chain; a highlight on a residue it leaves out would otherwise draw
     * spheres in empty space */
    filter?: StructureFilter
    /** the residues its filter passes per residue, once known */
    residueKeys?: ReadonlySet<number>
  }[]
}) {
  const molstar = await loadMolstar()
  const {
    Color,
    MolScriptBuilder: MS,
    Script,
    StateSelection,
    StateTransforms,
    createStructureRepresentationParams,
    formatMolScript,
  } = molstar
  const anchors = labelAnchors(plugin)
  const update = plugin.state.data.build()
  const existing = plugin.state.data.select(
    StateSelection.Generators.root.subtree().withTag(SESSION_HIGHLIGHTS_TAG),
  )
  anchors.clear()
  for (const cell of existing) {
    update.delete(cell.transform.ref)
  }
  for (const {
    molstarStructure,
    marks,
    labels,
    filter,
    residueKeys,
  } of structures) {
    const root = structureRootCell(plugin, molstar, molstarStructure)
    // the root holds the file's coordinates, and a superposition hangs its
    // transform under it
    const placed =
      plugin.helpers.substructureParent.get(molstarStructure)?.transform.ref
    if (!root || placed === undefined) {
      continue
    }
    const { chainTest, residueTest } = drawnTests(MS, {
      filter,
      residueKeys,
    })
    const labelled = []
    for (const { entityId, labelSeqIds, label, color } of marks) {
      const marked = MS.core.set.has([
        MS.set(...labelSeqIds),
        MS.ammp('label_seq_id'),
      ])
      const expression = MS.struct.generator.atomGroups({
        'entity-test': MS.core.rel.eq([MS.ammp('label_entity_id'), entityId]),
        'residue-test': residueTest
          ? MS.core.logic.and([marked, residueTest])
          : marked,
        ...(chainTest ? { 'chain-test': chainTest } : {}),
      })
      update
        .to(root)
        .apply(
          StateTransforms.Model.StructureComponent,
          {
            type: { name: 'expression', params: expression },
            nullIfEmpty: true,
            label: label ?? 'Session highlight',
          },
          drawnUnder(root, SESSION_HIGHLIGHTS_TAG),
        )
        .apply(
          StateTransforms.Representation.StructureRepresentation3D,
          createStructureRepresentationParams(plugin, molstarStructure, {
            ...(label
              ? { type: 'spacefill', typeParams: { sizeFactor: 1 } }
              : {
                  type: 'ball-and-stick',
                  typeParams: { sizeFactor: 0.3, sizeAspectRatio: 0.6 },
                }),
            color: 'uniform',
            colorParams: { value: Color.fromHexStyle(color) },
          }),
          drawnUnder(root, SESSION_HIGHLIGHTS_TAG),
        )
      if (label) {
        labelled.push(expression)
      }
      if (label && labels) {
        const anchor = update.toRoot().apply(
          StateTransforms.Model.MultiStructureSelectionFromExpression,
          {
            selections: [{ key: 'a', ref: placed, expression }],
            isTransitive: true,
            label,
          },
          { dependsOn: [placed], tags: [SESSION_HIGHLIGHTS_TAG] },
        )
        anchors.set(anchor.ref, {
          label,
          color,
          labelSeqIds,
          root: root.transform.ref,
        })
      }
    }
    if (labelled.length > 0) {
      const hotspots = MS.struct.combinator.merge(labelled)
      const around = Script(
        formatMolScript(
          MS.struct.modifier.exceptBy({
            0: MS.struct.modifier.includeSurroundings({
              0: hotspots,
              radius: FADE_RADIUS,
              'as-whole-residues': true,
            }),
            by: hotspots,
          }),
        ),
        'mol-script',
      )
      // a surface stays as opaque as its opacity says, whichever drew first
      for (const representation of structureRepresentations(
        plugin,
        molstar,
        root,
      ).filter(r => !r.transform.tags?.includes(SURFACE_TAG))) {
        update
          .to(representation)
          .apply(
            StateTransforms.Representation
              .TransparencyStructureRepresentation3DFromScript,
            { layers: [{ script: around, value: FADE_TRANSPARENCY }] },
            { tags: [SESSION_HIGHLIGHTS_TAG] },
          )
      }
    }
  }
  await update.commit()
}

export function syncSessionHighlightMarks(
  args: Parameters<typeof drawHighlights>[0],
) {
  return serialPerPlugin(args.plugin, () => drawHighlights(args))
}

/**
 * The residues a session-highlight anchor cell selects, read through Mol*'s
 * own type guard: the first selection of a MultiStructureSelectionFromExpression
 * cell, undefined for any other cell or before it builds.
 */
export function anchorLoci(molstar: Molstar, obj: StateObject | undefined) {
  return molstar.PluginStateObject.Molecule.Structure.Selections.is(obj)
    ? obj.data[0]?.loci
    : undefined
}

/**
 * The camera that looks at the whole structure from the side the first copy
 * of its labelled residues sits on, at the distance Mol* frames the scene
 * from, or undefined when nothing is labelled or the residues average out at
 * the centre. A residue facing away from the camera hides behind the fold,
 * so a label there points at nothing visible.
 */
export function highlightCameraSnapshot(
  plugin: PluginContext,
  molstar: Molstar,
) {
  const { Vec3 } = molstar
  const mean = Vec3()
  let n = 0
  let sphere: { center: Vec3; radius: number } | undefined
  for (const [ref] of shownLabelAnchors(plugin)) {
    const loci = anchorLoci(molstar, plugin.state.data.cells.get(ref)?.obj)
    const first = loci ? copyCenters(molstar, loci)[0] : undefined
    if (loci && first) {
      Vec3.add(mean, mean, first.center)
      sphere ??= loci.structure.boundary.sphere
      n++
    }
  }
  if (!sphere) {
    return undefined
  }
  const target = Vec3.clone(sphere.center)
  const { radius } = sphere
  const outward = Vec3.sub(Vec3(), Vec3.scale(mean, mean, 1 / n), target)
  if (Vec3.magnitude(outward) < 1) {
    return undefined
  }
  Vec3.normalize(outward, outward)
  return (camera: Pick<Camera, 'getFocus' | 'state'>) => {
    const focus = camera.getFocus(target, radius)
    const distance = Vec3.distance(focus.position!, target)
    // the camera's up, levelled into the plane the new view faces
    const up = Vec3.clone(camera.state.up)
    Vec3.scaleAndAdd(up, up, outward, -Vec3.dot(up, outward))
    return {
      ...focus,
      position: Vec3.scaleAndAdd(Vec3(), target, outward, distance),
      ...(Vec3.magnitude(up) > 1e-6 ? { up: Vec3.normalize(up, up) } : {}),
    }
  }
}
