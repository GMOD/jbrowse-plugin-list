import type { PlacedValues } from './variantEffects'
import type { Model, Structure } from 'molstar/lib/mol-model/structure'

// Per-residue arrays do not belong in a theme's serialized params, so the
// theme looks its values up here by the Mol* model a residue belongs to. A
// superposed structure keeps its units' models, and an ensemble has one model
// per structure, so each model of every load is registered on its own.
/** the values the view's color reads (`color`), the alignment domains' second
 * layer (`alignment-sites`), or a filter mark's color field (markPlacedKey) */
export type PlacedValueKey = string

const registry = new Map<
  PlacedValueKey,
  WeakMap<Model, PlacedValues<number | string>>
>()

export function markPlacedKey(index: number) {
  return `mark-${index}`
}

export function registerPlacedValues(
  key: PlacedValueKey,
  structure: Structure,
  values: PlacedValues<number | string> | undefined,
) {
  const byModel = registry.get(key) ?? new WeakMap()
  registry.set(key, byModel)
  for (const model of structure.models) {
    if (values) {
      byModel.set(model, values)
    } else {
      byModel.delete(model)
    }
  }
}

export function placedValuesOf(key: PlacedValueKey, model: Model) {
  return registry.get(key)?.get(model)
}

const confident = new WeakSet<Model>()

/** Whether a structure's B-factors are model confidence, which pLDDT reads. */
export function registerConfidence(structure: Structure, carries: boolean) {
  for (const model of structure.models) {
    if (carries) {
      confident.add(model)
    } else {
      confident.delete(model)
    }
  }
}

export function carriesConfidence(model: Model) {
  return confident.has(model)
}

const structureIds = new WeakMap<Model, string>()

export function registerStructureId(
  structure: Structure,
  id: string | undefined,
) {
  for (const model of structure.models) {
    if (id === undefined) {
      structureIds.delete(model)
    } else {
      structureIds.set(model, id)
    }
  }
}

export function structureIdOf(model: Model) {
  return structureIds.get(model)
}
