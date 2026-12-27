import {
  QualityAssessment,
  QualityAssessmentProvider,
} from 'molstar/lib/extensions/model-archive/quality-assessment/prop'
import { OrderedSet } from 'molstar/lib/mol-data/int'
import { SecondaryStructureProvider } from 'molstar/lib/mol-model-props/computed/secondary-structure'
import { StructureElement, Unit } from 'molstar/lib/mol-model/structure'
import { SyncRuntimeContext } from 'molstar/lib/mol-task/execution/synchronous'
import { AssetManager } from 'molstar/lib/mol-util/assets'

import { OFF_FIELD, colorReader, fieldReader } from './color/proteinColorTheme'
import { passesPredicate } from './featureFields'
import { valueText } from './markEncoding'
import { isPlacedField } from './residueFilter'
import { givesValue, saysNoValue } from './variantEffects'

import type { ReaderContext } from './color/proteinColorTheme'
import type { FieldPredicate } from './fieldPredicates'
import type { ColumnValues } from './variantEffects'
import type { Structure } from 'molstar/lib/mol-model/structure'

/**
 * What a structure's residue table reads beside the structure itself: the
 * mapped entity, whether its B-factors are model confidence, and the values
 * each placed field (exon, a lookup column) puts on the mapped entity.
 */
export interface ResidueTable {
  entityId: string
  confidence: boolean
  /** the id the `structure` color field reads this structure by */
  structureId?: string
  placed: Readonly<Record<string, ColumnValues<number | string> | undefined>>
}

// the computed properties the color theme attaches for itself, which a
// filter reads before any representation is colored by them
async function attachReadFields(
  structure: Structure,
  fields: readonly string[],
) {
  const context = {
    runtime: SyncRuntimeContext,
    assetManager: new AssetManager(),
  }
  if (fields.includes('secondaryStructure')) {
    await SecondaryStructureProvider.attach(
      context,
      structure,
      undefined,
      false,
    )
  }
  if (fields.includes('plddt')) {
    for (const model of structure.models.filter(m =>
      QualityAssessment.isApplicable(m, 'pLDDT'),
    )) {
      await QualityAssessmentProvider.attach(context, model, undefined, false)
    }
  }
}

function tableContext(table: ResidueTable, field: string): ReaderContext {
  return {
    entityId: table.entityId,
    confident: () => table.confidence,
    placed: () => table.placed[field],
    structureOf: () => table.structureId,
  }
}

// each residue of the structure once, at its trace atom (CA, or a nucleic
// acid's), the atom a cartoon colors the residue by, so a per-atom field such
// as bFactor reads what the color shows; a residue with no trace atom, a
// ligand, at its first. An assembly's copies of a chain share their residues
function forEachResidue(
  structure: Structure,
  visit: (l: StructureElement.Location, residue: number) => void,
) {
  const read = new Set<number>()
  const l = StructureElement.Location.create(structure)
  for (const unit of structure.units) {
    if (Unit.isAtomic(unit) && !read.has(unit.invariantId)) {
      read.add(unit.invariantId)
      l.unit = unit
      const traces =
        unit.model.atomicHierarchy.derived.residue.traceElementIndex
      let previous: number | undefined
      OrderedSet.forEach(unit.elements, element => {
        const residue = unit.residueIndex[element]
        if (residue !== undefined && residue !== previous) {
          previous = residue
          const trace = traces[residue]
          l.element = trace === undefined || trace === -1 ? element : trace
          visit(l, residue)
        }
      })
    }
  }
}

/**
 * The values `field` takes on the residues `keys` names, as the color reads
 * them, for a mark's scale: each name once, first seen first, every number,
 * and whether one of them has no value, which the key gives a row.
 */
export async function residueColorValues(
  structure: Structure,
  keys: ReadonlySet<number>,
  field: string,
  table: ResidueTable,
) {
  await attachReadFields(structure, [field])
  const read = colorReader(field, structure, tableContext(table, field))
  const observed = new Set<string>()
  const numbers: number[] = []
  let missing = false
  forEachResidue(structure, (l, residue) => {
    const value = keys.has(residue) ? read(l) : OFF_FIELD
    if (typeof value === 'number') {
      numbers.push(value)
    } else if (typeof value === 'string') {
      observed.add(value)
    } else if (keys.has(residue)) {
      missing = true
    }
  })
  return { observed: [...observed], numbers, missing }
}

/**
 * Mol*'s residue index (MolScript's `residueKey`) of every residue of
 * `structure` that every predicate passes, each field read as the color
 * reads it. A residue its field says nothing about, such as another chain
 * under a lookup column or a ligand under hydrophobicity, passes no
 * predicate; one it gives no value passes only `valid: false`. A placed field
 * that placed no value at all passes no residue, `valid: false` included: the
 * filter fails closed, unless its values by site are for other structures
 * (saysNoValue). An assembly's copies of a chain share its residues.
 */
export async function residuesPassing(
  structure: Structure,
  predicates: readonly FieldPredicate[],
  table: ResidueTable,
) {
  await attachReadFields(
    structure,
    predicates.map(p => p.field),
  )
  const tests = predicates.map(predicate => ({
    predicate,
    read: fieldReader(
      predicate.field,
      structure,
      tableContext(table, predicate.field),
    ),
  }))
  const unplaced = predicates.some(
    p =>
      isPlacedField(p.field) &&
      !givesValue(table.placed[p.field]) &&
      !saysNoValue(table.placed[p.field]),
  )
  const passing = new Set<number>()
  if (!unplaced) {
    forEachResidue(structure, (l, residue) => {
      if (
        tests.every(({ predicate, read }) => {
          const value = read(l)
          return value !== OFF_FIELD && passesPredicate(value, predicate)
        })
      ) {
        passing.add(residue)
      }
    })
  }
  return passing
}

/**
 * The text `field` writes on each residue `keys` names, as Mol*'s residue
 * index and the text, its value read as a filter reads it and written by
 * valueText. A residue the field gives no value writes nothing.
 */
export async function residueTexts(
  structure: Structure,
  keys: ReadonlySet<number>,
  field: string,
  table: ResidueTable,
) {
  await attachReadFields(structure, [field])
  const read = fieldReader(field, structure, tableContext(table, field))
  const texts = new Map<number, string>()
  forEachResidue(structure, (l, residue) => {
    const value = keys.has(residue) ? read(l) : OFF_FIELD
    const text = value === OFF_FIELD ? undefined : valueText(value)
    if (text !== undefined && !texts.has(residue)) {
      texts.set(residue, text)
    }
  })
  return [...texts]
}
