import {
  QualityAssessment,
  QualityAssessmentProvider,
} from 'molstar/lib/extensions/model-archive/quality-assessment/prop'
import { OrderedSet } from 'molstar/lib/mol-data/int'
import { hash2, hashString } from 'molstar/lib/mol-data/util/hash-functions'
import { MmcifFormat } from 'molstar/lib/mol-model-formats/structure/mmcif'
import { SecondaryStructureProvider } from 'molstar/lib/mol-model-props/computed/secondary-structure'
import { Sequence } from 'molstar/lib/mol-model/sequence'
import { getProteinOneLetterCode } from 'molstar/lib/mol-model/sequence/constants'
import {
  StructureElement,
  StructureProperties,
  Unit,
} from 'molstar/lib/mol-model/structure'
import {
  MoleculeType,
  SecondaryStructureType,
} from 'molstar/lib/mol-model/structure/model/types'
import { getElementMoleculeType } from 'molstar/lib/mol-model/structure/util'
import { ColorThemeCategory } from 'molstar/lib/mol-theme/color/categories'
import { Color } from 'molstar/lib/mol-util/color'
import { ParamDefinition as PD } from 'molstar/lib/mol-util/param-definition'

import { CRYSTALLIZATION_ADDITIVES } from '../crystallizationAdditives'
import {
  carriesConfidence,
  placedValuesOf,
  structureIdOf,
} from '../placedValueRegistry'
import { residueSiteKey } from '../residueSpec'
import { kyteDoolittle } from '../residueTracks'
import { atomicLocationReader } from '../themeLocation'
import { NO_VALUE_CSS, constantPaint, cssPainterOf } from './paint'
import { PROTEIN_COLOR_THEME } from './themeNames'

import type { ColumnValues, SiteValues } from '../variantEffects'
import type { ScalePaint } from './paint'
import type { Model, Structure } from 'molstar/lib/mol-model/structure'
import type { ColorTheme } from 'molstar/lib/mol-theme/color'
import type { ThemeDataContext } from 'molstar/lib/mol-theme/theme'

/** What a reader answers for a location its field says nothing about. */
export const OFF_FIELD = Symbol('off field')

export type Reader = (l: StructureElement.Location) => unknown

/**
 * What a field reads beside the structure: the mapped entity, whether a
 * model's B-factors are model confidence, the values a placed field (exon, a
 * lookup column) puts on the mapped entity.
 */
export interface ReaderContext {
  entityId: string
  confident: (model: Model) => boolean
  placed: (model: Model) => ColumnValues<number | string> | undefined
  /** the id the `structure` field reads a model by */
  structureOf: (model: Model) => string | undefined
}

// also the fixed grey of a location the field says nothing about, which
// `invalid` leaves alone
const NO_VALUE_COLOR = Color.fromHexStyle(NO_VALUE_CSS)

const MOLECULE_TYPES: Record<MoleculeType, string | undefined> = {
  [MoleculeType.Unknown]: undefined,
  [MoleculeType.Other]: 'other',
  [MoleculeType.Water]: 'water',
  [MoleculeType.Ion]: 'ion',
  [MoleculeType.Lipid]: 'lipid',
  [MoleculeType.Protein]: 'protein',
  [MoleculeType.RNA]: 'RNA',
  [MoleculeType.DNA]: 'DNA',
  [MoleculeType.PNA]: 'PNA',
  [MoleculeType.Saccharide]: 'saccharide',
}

const UNSTRUCTURED: Partial<Record<MoleculeType, string>> = {
  [MoleculeType.DNA]: 'dna',
  [MoleculeType.RNA]: 'rna',
  [MoleculeType.Saccharide]: 'carbohydrate',
  [MoleculeType.Protein]: 'coil',
}

function secondaryStructureReader(structure: Structure | undefined): Reader {
  const computed = structure
    ? SecondaryStructureProvider.get(structure).value
    : undefined
  const { Flag, is } = SecondaryStructureType
  return ({ unit, element }) => {
    const ss = Unit.isAtomic(unit)
      ? {
          computed: computed?.get(unit.invariantId),
          residue: unit.residueIndex[element],
        }
      : undefined
    const type =
      ss?.computed && ss.residue !== undefined
        ? ss.computed.type[ss.computed.getIndex(ss.residue)]
        : undefined
    return type !== undefined && is(type, Flag.Helix)
      ? is(type, Flag.Helix3Ten)
        ? 'threeTenHelix'
        : is(type, Flag.HelixPi)
          ? 'piHelix'
          : 'alphaHelix'
      : type !== undefined && is(type, Flag.Beta)
        ? 'betaStrand'
        : type !== undefined && is(type, Flag.Bend)
          ? 'bend'
          : type !== undefined && is(type, Flag.Turn)
            ? 'turn'
            : (UNSTRUCTURED[getElementMoleculeType(unit, element)] ?? OFF_FIELD)
  }
}

const bFactorOf: Reader = ({ unit, element }) => {
  const column = unit.model.atomicConformation.B_iso_or_equiv
  return column.isDefined ? column.value(element) : undefined
}

// An experimental structure's B-factors are no confidence, so a model the
// view has not registered as carrying pLDDT reads nothing.
function plddtReader(confident: ReaderContext['confident']): Reader {
  let model: Model | undefined
  let plddt: ReadonlyMap<number, number> | undefined
  return l => {
    if (l.unit.model !== model) {
      model = l.unit.model
      plddt = QualityAssessmentProvider.get(model).value?.pLDDT
    }
    const residue =
      l.unit.model.atomicHierarchy.residueAtomSegments.index[l.element]
    const score =
      (residue === undefined ? undefined : plddt?.get(residue)) ?? bFactorOf(l)
    return !confident(l.unit.model)
      ? OFF_FIELD
      : typeof score !== 'number' || score < 0
        ? undefined
        : score
  }
}

const canonicalByModel = new WeakMap<Model, Map<string, string>>()

function canonicalSequences(model: Model) {
  let byEntity = canonicalByModel.get(model)
  if (!byEntity) {
    byEntity = new Map()
    const entityPoly = MmcifFormat.is(model.sourceData)
      ? model.sourceData.data.db.entity_poly
      : undefined
    for (let i = 0; entityPoly && i < entityPoly.entity_id.rowCount; i++) {
      byEntity.set(
        entityPoly.entity_id.value(i),
        entityPoly.pdbx_seq_one_letter_code_can.value(i).replaceAll(/\s/g, ''),
      )
    }
    canonicalByModel.set(model, byEntity)
  }
  return byEntity
}

// Mol* codes a modified residue (MSE, TPO) as X; the mmCIF canonical sequence
// names its parent, which is where the alignment strip's letters come from.
function oneLetterCode(l: StructureElement.Location) {
  const code = getProteinOneLetterCode(
    StructureProperties.atom.label_comp_id(l),
  )
  const { model } = l.unit
  const entityId = StructureProperties.chain.label_entity_id(l)
  const sequence =
    model.sequence.byEntityKey[model.entities.getEntityIndex(entityId)]
      ?.sequence
  const canonical =
    code === 'X' ? canonicalSequences(model).get(entityId) : undefined
  return sequence?.kind === Sequence.Kind.Protein &&
    canonical?.length === sequence.length
    ? (canonical[sequence.index(StructureProperties.residue.label_seq_id(l))] ??
        code)
    : code
}

// the residue as a paper cites it: its one letter, a modified residue's
// parent's, and its author number, R248
const citationOf: Reader = l =>
  getElementMoleculeType(l.unit, l.element) === MoleculeType.Protein
    ? `${oneLetterCode(l)}${StructureProperties.residue.auth_seq_id(l)}${StructureProperties.residue.pdbx_PDB_ins_code(l)}`
    : OFF_FIELD

const hydrophobicityOf: Reader = l =>
  getElementMoleculeType(l.unit, l.element) === MoleculeType.Protein
    ? kyteDoolittle(oneLetterCode(l))
    : OFF_FIELD

function mappedChainReader(entityId: string): Reader {
  return l =>
    StructureProperties.chain.label_entity_id(l) === entityId
      ? 'mapped'
      : StructureProperties.entity.type(l) === 'non-polymer' &&
          !CRYSTALLIZATION_ADDITIVES.has(
            StructureProperties.atom.label_comp_id(l),
          )
        ? 'ligand'
        : 'other'
}

function siteKeyAt(l: StructureElement.Location) {
  return residueSiteKey(
    StructureProperties.chain.auth_asym_id(l),
    StructureProperties.residue.auth_seq_id(l),
    StructureProperties.residue.pdbx_PDB_ins_code(l),
  )
}

function siteValueAt(
  l: StructureElement.Location,
  { bySite, filled }: SiteValues<number | string>,
) {
  const site = siteKeyAt(l)
  return StructureProperties.entity.type(l) === 'polymer'
    ? bySite.get(site)
    : bySite.has(site) && !filled?.has(site)
      ? bySite.get(site)
      : OFF_FIELD
}

function placedReader(placedOf: ReaderContext['placed']): Reader {
  return l => {
    const placed = placedOf(l.unit.model)
    return placed === undefined
      ? OFF_FIELD
      : 'bySite' in placed
        ? siteValueAt(l, placed)
        : placed.entityId === StructureProperties.chain.label_entity_id(l)
          ? placed.byLabelSeqId.get(StructureProperties.residue.label_seq_id(l))
          : OFF_FIELD
  }
}

/**
 * One field's value at a location, the same for the color and for a
 * structure's or a mark's `filter`, so the two never disagree on a residue.
 * `OFF_FIELD` where the field says nothing about the location: another chain
 * under a placed field, a ligand under hydrophobicity.
 */
export function fieldReader(
  field: string,
  structure: Structure | undefined,
  context: ReaderContext,
): Reader {
  return field === ''
    ? () => undefined
    : field === 'residue'
      ? StructureProperties.residue.auth_seq_id
      : field === 'residueCitation'
        ? citationOf
        : field === 'plddt'
          ? plddtReader(context.confident)
          : field === 'bFactor'
            ? bFactorOf
            : field === 'chain'
              ? StructureProperties.chain.auth_asym_id
              : field === 'structure'
                ? ({ unit }) => context.structureOf(unit.model) ?? OFF_FIELD
                : field === 'residueName'
                  ? StructureProperties.atom.label_comp_id
                  : field === 'moleculeType'
                    ? ({ unit, element }) =>
                        MOLECULE_TYPES[getElementMoleculeType(unit, element)] ??
                        'unknown'
                    : field === 'secondaryStructure'
                      ? secondaryStructureReader(structure)
                      : field === 'hydrophobicity'
                        ? hydrophobicityOf
                        : field === 'mappedChain'
                          ? mappedChainReader(context.entityId)
                          : placedReader(context.placed)
}

// The view's color reads a model's confidence and id from the registry its
// recolor fills; a mark's reads them from its residue table, so it paints
// right on a first load that syncs the marks before the recolor registers.
function colorContext(props: PD.Values<Params>): ReaderContext {
  return {
    entityId: props.entityId,
    confident:
      props.confidence === 'registry'
        ? carriesConfidence
        : () => props.confidence === 'yes',
    placed: model => placedValuesOf(props.placed, model),
    structureOf: model =>
      props.structureId === '' ? structureIdOf(model) : props.structureId,
  }
}

/** A field as the color reads it: an exon's number is a name to the color,
 * which deals each its own. */
export function colorReader(
  field: string,
  structure: Structure | undefined,
  context: ReaderContext,
): Reader {
  const read = fieldReader(field, structure, context)
  return field === 'exon'
    ? l => {
        const exon = read(l)
        return typeof exon === 'number' ? String(exon) : exon
      }
    : read
}

function readerOf(
  field: string,
  structure: Structure | undefined,
  props: PD.Values<Params>,
) {
  return colorReader(field, structure, colorContext(props))
}

// The resolved scale is a few members, so it rides in the params; values
// placed on residues come from the registry. `revision` only changes, so a
// recolor after the values arrive is not deduplicated by Mol* as an update
// to identical params.
const Params = {
  revision: PD.Numeric(0, {}, { isHidden: true }),
  field: PD.Text('', { isHidden: true }),
  paint: PD.Value<ScalePaint>(constantPaint(), { isHidden: true }),
  entityId: PD.Text('', { isHidden: true }),
  /** the registry key of the values a placed field reads: the view color's,
   * or a mark's own */
  placed: PD.Text('color', { isHidden: true }),
  /** whether the B-factors are model confidence: as the registry says, or
   * as a mark's residue table says */
  confidence: PD.Select<'registry' | 'yes' | 'no'>(
    'registry',
    [
      ['registry', 'Registry'],
      ['yes', 'Yes'],
      ['no', 'No'],
    ],
    { isHidden: true },
  ),
  /** the id the `structure` field reads, a mark's; empty reads the registry */
  structureId: PD.Text('', { isHidden: true }),
}

type Params = typeof Params

function molstarPainter(paint: ScalePaint) {
  const css = cssPainterOf(paint)
  const colors = new Map<string, Color>()
  return (value: unknown) => {
    const hex = css(value)
    let color = hex === undefined ? NO_VALUE_COLOR : colors.get(hex)
    if (color === undefined && hex !== undefined) {
      color = Color.fromHexStyle(hex)
      colors.set(hex, color)
    }
    return color ?? NO_VALUE_COLOR
  }
}

function ProteinColorTheme(
  ctx: ThemeDataContext,
  props: PD.Values<Params>,
): ColorTheme<Params> {
  const atomicLocation = atomicLocationReader(ctx.structure)
  const read = readerOf(props.field, ctx.structure, props)
  const paint = molstarPainter(props.paint)
  const secondary =
    props.field === 'secondaryStructure' && ctx.structure
      ? SecondaryStructureProvider.get(ctx.structure)
      : undefined
  const registeredIds =
    props.field === 'structure' && ctx.structure
      ? hashString(
          ctx.structure.models.map(m => structureIdOf(m) ?? '').join(','),
        )
      : undefined
  return {
    factory: ProteinColorTheme,
    granularity: 'group',
    preferSmoothing: props.paint.type !== 'ordinal',
    color: location => {
      const l = atomicLocation(location)
      const value = l ? read(l) : OFF_FIELD
      return value === OFF_FIELD ? NO_VALUE_COLOR : paint(value)
    },
    props,
    contextHash: secondary
      ? hash2(secondary.id, secondary.version)
      : (registeredIds ?? -1),
    description: `Colors residues by ${props.field || 'one color'} through the protein view's color scale.`,
  }
}

/**
 * The values a field takes on the residues `structures` draw, for the deal
 * and a ramp's open ends: each name once, first seen first, and every number.
 * A unit holds one chain, so a chain is read once a unit, and a B-factor, an
 * atom's own, off every atom. A residue number is read off the polymers
 * alone, so a ligand numbered past the chain's end takes the ramp's top color
 * rather than stretching it.
 */
export function structureFieldValues(
  field:
    | 'plddt'
    | 'chain'
    | 'residueName'
    | 'residueCitation'
    | 'bFactor'
    | 'hydrophobicity'
    | 'residue',
  structures: readonly Structure[],
) {
  const observed = new Set<string>()
  const numbers: number[] = []
  for (const structure of structures) {
    const read = readerOf(field, structure, PD.getDefaultValues(Params))
    const l = StructureElement.Location.create(structure)
    const record = () => {
      const value = read(l)
      if (typeof value === 'number') {
        numbers.push(value)
      } else if (typeof value === 'string') {
        observed.add(value)
      }
    }
    const units = structure.units
      .filter(Unit.isAtomic)
      .filter(
        unit =>
          field !== 'residue' ||
          StructureProperties.entity.type(
            StructureElement.Location.create(
              structure,
              unit,
              OrderedSet.start(unit.elements),
            ),
          ) === 'polymer',
      )
    for (const unit of units) {
      l.unit = unit
      if (field === 'chain') {
        l.element = OrderedSet.start(unit.elements)
        record()
      } else {
        let previous: number | undefined
        OrderedSet.forEach(unit.elements, element => {
          const residue = unit.residueIndex[element]
          if (field === 'bFactor' || residue !== previous) {
            l.element = element
            record()
          }
          previous = residue
        })
      }
    }
  }
  return { observed: [...observed], numbers }
}

const CAN_LACK_VALUE = [
  'plddt',
  'bFactor',
  'secondaryStructure',
  'hydrophobicity',
]

export function drawsNoValue(
  field: string,
  paint: ScalePaint,
  drawn: readonly Structure[],
  placed?: ColumnValues<number | string>,
) {
  const css = cssPainterOf(paint)
  return (
    (CAN_LACK_VALUE.includes(field) ||
      (placed !== undefined && 'bySite' in placed)) &&
    drawn.some(structure => {
      const read = readerOf(field, structure, PD.getDefaultValues(Params))
      const l = StructureElement.Location.create(structure)
      return structure.units.filter(Unit.isAtomic).some(unit => {
        l.unit = unit
        let previous: number | undefined
        return Array.from(unit.elements).some(element => {
          const residue = unit.residueIndex[element]
          const first = residue !== previous
          previous = residue
          l.element = element
          const value = first ? read(l) : OFF_FIELD
          return value !== OFF_FIELD && css(value) === undefined
        })
      })
    })
  )
}

function pLDDTModels(structure: Structure | undefined) {
  return (structure?.models ?? []).filter(model =>
    QualityAssessment.isApplicable(model, 'pLDDT'),
  )
}

function provider<N extends string>(
  name: N,
  ensureCustomProperties?: ColorTheme.Provider<
    Params,
    N
  >['ensureCustomProperties'],
): ColorTheme.Provider<Params, N> {
  return {
    name,
    label: 'Protein view color',
    category: ColorThemeCategory.Residue,
    factory: ProteinColorTheme,
    getParams: () => Params,
    defaultValues: PD.getDefaultValues(Params),
    isApplicable: ctx => !!ctx.structure,
    ...(ensureCustomProperties ? { ensureCustomProperties } : {}),
  }
}

export const PROTEIN_COLOR_THEME_PROVIDERS = [
  provider(PROTEIN_COLOR_THEME),
  provider('protein-color-secondary-structure', {
    attach: async (ctx, data) => {
      if (data.structure) {
        await SecondaryStructureProvider.attach(
          ctx,
          data.structure,
          undefined,
          true,
        )
      }
    },
    detach: data => {
      if (data.structure) {
        SecondaryStructureProvider.ref(data.structure, false)
      }
    },
  }),
  provider('protein-color-plddt', {
    attach: async (ctx, data) => {
      for (const model of pLDDTModels(data.structure)) {
        await QualityAssessmentProvider.attach(ctx, model, undefined, true)
      }
    },
    detach: data => {
      for (const model of pLDDTModels(data.structure)) {
        QualityAssessmentProvider.ref(model, false)
      }
    },
  }),
]
