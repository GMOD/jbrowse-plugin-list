import type { PlacedValues } from './variantEffects'
import type { Model, Structure } from 'molstar/lib/mol-model/structure'

// Per-residue arrays do not belong in a theme's serialized params, so the
// theme looks its values up here by the Mol* model a residue belongs to. A
// superposed structure keeps its units' models, and an ensemble has one model
// per structure, so each model of every load is registered on its own.
/** the values the view's color reads, or the alignment domains' second layer */
export type PlacedValueKey = 'color' | 'alignment-sites'

const registry: Record<
  PlacedValueKey,
  WeakMap<Model, PlacedValues<number | string>>
> = {
  color: new WeakMap(),
  'alignment-sites': new WeakMap(),
}

export function registerPlacedValues(
  key: PlacedValueKey,
  structure: Structure,
  values: PlacedValues<number | string> | undefined,
) {
  for (const model of structure.models) {
    if (values) {
      registry[key].set(model, values)
    } else {
      registry[key].delete(model)
    }
  }
}

export function placedValuesOf(key: PlacedValueKey, model: Model) {
  return registry[key].get(model)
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
