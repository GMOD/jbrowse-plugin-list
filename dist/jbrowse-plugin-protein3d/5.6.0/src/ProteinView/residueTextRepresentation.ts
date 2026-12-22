import { OrderedSet } from 'molstar/lib/mol-data/int'
import { TextBuilder } from 'molstar/lib/mol-geo/geometry/text/text-builder'
import { BoundaryHelper } from 'molstar/lib/mol-math/geometry/boundary-helper'
import { Vec3 } from 'molstar/lib/mol-math/linear-algebra'
import { Representation } from 'molstar/lib/mol-repr/representation'
import { ComplexRepresentation } from 'molstar/lib/mol-repr/structure/complex-representation'
import {
  ComplexTextParams,
  ComplexTextVisual,
} from 'molstar/lib/mol-repr/structure/complex-visual'
import {
  StructureRepresentationProvider,
  StructureRepresentationStateBuilder,
} from 'molstar/lib/mol-repr/structure/representation'
import {
  ElementIterator,
  eachSerialElement,
  getSerialElementLoci,
} from 'molstar/lib/mol-repr/structure/visual/util/element'
import { MarkerAction } from 'molstar/lib/mol-util/marker-action'
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition'

import { READABLE_TEXT_SCALE } from './markEncoding'

import type { Text } from 'molstar/lib/mol-geo/geometry/text/text'
import type { Structure } from 'molstar/lib/mol-model/structure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

/** The text written on one residue, by Mol*'s residue index. */
export type ResidueText = readonly [residue: number, text: string]

/** One label: its text at the residue's bounding sphere. */
export interface ResidueLabel {
  text: string
  center: Vec3
  radius: number
  /** the serial index of the residue's first atom, the label's group */
  group: number
}

const boundary = new BoundaryHelper('98')

// the bounding sphere of a residue's atoms, as Mol*'s residue label finds it
function sphereOf(positions: readonly Vec3[]) {
  boundary.reset()
  for (const p of positions) {
    boundary.includePosition(p)
  }
  boundary.finishedIncludeStep()
  for (const p of positions) {
    boundary.radiusPosition(p)
  }
  const { center, radius } = boundary.getSphere()
  return { center: Vec3.clone(center), radius }
}

/**
 * A label for each residue of `structure` that `texts` writes on, at the
 * residue's bounding sphere, as a site text mark's is at its site: every
 * copy of the residue an assembly holds gets one.
 */
export function residueLabels(
  structure: Structure,
  texts: readonly ResidueText[],
) {
  const byResidue = new Map(texts)
  const labels: ResidueLabel[] = []
  const { units, serialMapping } = structure
  for (const [i, unit] of units.entries()) {
    const residueOf = unit.model.atomicHierarchy.residueAtomSegments.index
    const offset = serialMapping.cumulativeUnitElementCount[i] ?? 0
    let run:
      | { residue: number; text?: string; group: number; positions: Vec3[] }
      | undefined
    const flush = () => {
      if (run?.text !== undefined) {
        labels.push({
          text: run.text,
          group: run.group,
          ...sphereOf(run.positions),
        })
      }
    }
    OrderedSet.forEach(unit.elements, (element, j) => {
      const residue = residueOf[element] ?? -1
      if (run?.residue !== residue) {
        flush()
        run = {
          residue,
          text: byResidue.get(residue),
          group: offset + j,
          positions: [],
        }
      }
      if (run.text !== undefined) {
        run.positions.push(unit.conformation.position(element, Vec3()))
      }
    })
    flush()
  }
  return labels
}

const ResidueTextParams = {
  ...ComplexTextParams,
  texts: PD.Value<readonly ResidueText[]>([], { isHidden: true }),
}

type ResidueTextParams = typeof ResidueTextParams

function createResidueText(
  _ctx: unknown,
  structure: Structure,
  _theme: unknown,
  props: PD.Values<ResidueTextParams>,
  text?: Text,
) {
  const labels = residueLabels(structure, props.texts)
  const builder = TextBuilder.create(
    props,
    labels.length,
    labels.length / 2,
    text,
  )
  // in front of the residue as a site text mark's label is, at one size
  for (const { text, center, radius, group } of labels) {
    const [x = 0, y = 0, z = 0] = center
    builder.add(text, x, y, z, radius / 0.9, READABLE_TEXT_SCALE, group)
  }
  return builder.getText()
}

function ResidueTextVisual(materialId: number) {
  return ComplexTextVisual<ResidueTextParams>(
    {
      defaultProps: PD.getDefaultValues(ResidueTextParams),
      createGeometry: createResidueText,
      createLocationIterator: ElementIterator.fromStructure,
      getLoci: getSerialElementLoci,
      eachLocation: eachSerialElement,
      setUpdateState: (state, newProps, currentProps) => {
        state.createGeometry = newProps.texts !== currentProps.texts
      },
    },
    materialId,
  )
}

const ResidueTextRepresentationParams = {
  ...ResidueTextParams,
  visuals: PD.MultiSelect(['text'], [['text', 'Text']]),
}

/**
 * Text written on many residues as one representation, one geometry for
 * every label, where Mol*'s measurement label is a selection and a
 * representation for each. Drawn over a component of the residues it writes
 * on, so it follows the structure wherever superposition moves it.
 */
export const ResidueTextRepresentationProvider =
  StructureRepresentationProvider({
    name: 'protein3d-residue-text',
    label: 'Residue text',
    description: 'Writes a text on each of a set of residues',
    factory: (ctx, getParams) => {
      const repr = Representation.createMulti(
        'Residue text',
        ctx,
        getParams,
        StructureRepresentationStateBuilder,
        {
          text: (ctx, getParams) =>
            ComplexRepresentation(
              'Residue text',
              ctx,
              getParams,
              ResidueTextVisual,
            ),
        },
      )
      repr.setState({ pickable: false, markerActions: MarkerAction.None })
      return repr
    },
    getParams: () => ResidueTextRepresentationParams,
    defaultValues: PD.getDefaultValues(ResidueTextRepresentationParams),
    defaultColorTheme: { name: 'uniform' },
    defaultSizeTheme: { name: 'uniform' },
    isApplicable: structure => structure.elementCount > 0,
  })

/** Registers the residue text representation with `plugin`, once. */
export function registerResidueText(plugin: PluginContext) {
  const { registry } = plugin.representation.structure
  if (registry.get(ResidueTextRepresentationProvider.name).name === '') {
    registry.add(ResidueTextRepresentationProvider)
  }
}
