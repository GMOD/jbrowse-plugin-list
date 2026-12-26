import { residueSiteKey } from './residueSpec'

import type { Structure, Unit } from 'molstar/lib/mol-model/structure'

/** Whether each residue is a polymer's, by its site key (residueSiteKey) */
export type ResidueSites = ReadonlyMap<string, boolean>

function addAtomicUnit(sites: Map<string, boolean>, unit: Unit.Atomic) {
  const { model, elements, chainIndex, residueIndex } = unit
  const { chains, residues } = model.atomicHierarchy
  const { entities } = model
  let previous: number | undefined
  for (let i = 0; i < elements.length; i++) {
    const element = elements[i]!
    const residue = residueIndex[element]!
    if (residue !== previous) {
      previous = residue
      const chain = chainIndex[element]!
      const entity = entities.getEntityIndex(
        chains.label_entity_id.value(chain),
      )
      const site = residueSiteKey(
        chains.auth_asym_id.value(chain),
        residues.auth_seq_id.value(residue),
        residues.pdbx_PDB_ins_code.value(residue),
      )
      // a docked ligand may take the chain and number of a polymer's residue
      sites.set(
        site,
        sites.get(site) === true ||
          entities.data.type.value(entity) === 'polymer',
      )
    }
  }
}

const sitesOf = new WeakMap<Structure, ResidueSites>()

// An assembly's copies of a chain share their units' residues, so each
// invariant unit is read once.
function sitesOfModel(structure: Structure): ResidueSites {
  const known = sitesOf.get(structure)
  if (known) {
    return known
  }
  const sites = new Map<string, boolean>()
  const read = new Set<number>()
  for (const unit of structure.units) {
    // only an atomic unit has residues, a coarse one spheres or gaussians;
    // Mol*'s own Unit.isAtomic would load Mol* with the view model
    if ('residueIndex' in unit && !read.has(unit.invariantId)) {
      read.add(unit.invariantId)
      addAtomicUnit(sites, unit)
    }
  }
  sitesOf.set(structure, sites)
  return sites
}

/**
 * Every residue of a load's structures, which values keyed by site are placed
 * on. An ensemble's models need not hold the same residues.
 */
export function residueSites(structures: readonly Structure[]): ResidueSites {
  const [first, ...rest] = structures.map(sitesOfModel)
  if (!first || rest.length === 0) {
    return first ?? new Map()
  }
  const sites = new Map(first)
  for (const model of rest) {
    for (const [site, polymer] of model) {
      sites.set(site, sites.get(site) === true || polymer)
    }
  }
  return sites
}
