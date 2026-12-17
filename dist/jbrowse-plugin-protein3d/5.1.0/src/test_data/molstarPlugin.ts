import { liftChains } from '../ProteinView/residueFilter'
import { loadStructure } from '../ProteinView/structurePipeline'
import { caOnlyMmcif } from './molstarStructure'
import { POCKET_MMCIF, shiftedPocket } from './pocketStructure'

import type { StructureFilter } from '../ProteinView/residueFilter'
import type { TestAssembly, TestChain } from './molstarStructure'
import type { PluginContext } from 'molstar/lib/mol-plugin/context'

/** Load a CA-only mmCIF into a headless plugin the way the view loads one.
 * Needs the jsdom environment: Mol*'s layout listens on `document`. */
export async function loadCaOnly(
  plugin: PluginContext,
  chains: TestChain[],
  options?: {
    models?: number
    assemblies?: TestAssembly[]
    assembly?: string
    /** the author chains drawn, as a spec's `chains`, which lifts to a
     * `chain` predicate in front of `filter` */
    drawChains?: string[]
    filter?: StructureFilter
  },
) {
  return loadStructure({
    plugin,
    data: caOnlyMmcif(chains, options),
    assembly: options?.assembly,
    filter: liftChains({ chains: options?.drawChains, filter: options?.filter })
      .filter,
  })
}

/** The 6OIM pocket (see pocketStructure), loaded the way the view loads one. */
export async function loadPocket(plugin: PluginContext, dx = 0) {
  const { structures } = await loadStructure({
    plugin,
    data: dx === 0 ? POCKET_MMCIF : shiftedPocket(dx),
  })
  const [structure] = structures
  if (!structure) {
    throw new Error('the pocket did not load')
  }
  return { structure, structures }
}
