import { openLocation } from '@jbrowse/core/util/io'

import { adapterImplementing } from './adapterImplementing'
import { twoBitRunsOfN } from './twoBitRunsOfN'

import type { ReferenceGaps } from '@jbrowse/bandage-core/referenceGaps'
import type PluginManager from '@jbrowse/core/PluginManager'
import type { BaseSequenceAdapter } from '@jbrowse/core/data_adapters/BaseAdapter'
import type { FileLocation, Region } from '@jbrowse/core/util'

/** an assembly's sequence, and what its file calls the chromosome drawn */
export interface ReferenceSequence {
  adapterConfig: Record<string, unknown>
  refName: string
}

// a run shorter than this is bases nobody could call and not a gap, as
// gfa-to-tabix takes it
const LEAST_N = 10
const RUN_OF_N = new RegExp(`[nN]{${LEAST_N},}`, 'g')

// the most bases a window reads off a file that lists none, about 300 kB of a
// bgzipped FASTA
const READ_BP = 1_000_000

// each file's lists, which hold for every window of a chromosome
const lists = new WeakMap<object, Map<string, Promise<ReferenceGaps>>>()

async function listed(
  pluginManager: PluginManager,
  adapter: BaseSequenceAdapter,
  refName: string,
) {
  const held = lists.get(adapter) ?? new Map<string, Promise<ReferenceGaps>>()
  lists.set(adapter, held)
  // read with no signal, as the next window waits for the same list
  const read =
    held.get(refName) ??
    twoBitRunsOfN(
      openLocation(
        adapter.getConf('twoBitLocation') as FileLocation,
        pluginManager,
      ),
      refName,
    ).then(
      (runs): ReferenceGaps =>
        runs?.filter(([start, end]) => end - start >= LEAST_N) ?? 'unread',
    )
  held.set(refName, read)
  try {
    return await read
  } catch (e) {
    held.delete(refName)
    throw e
  }
}

/**
 * Where the reference is N: the whole chromosome's runs from a .2bit, which lists
 * them, else those in the bases of the window, or `unread` where the assembly has
 * no sequence, it can't be read or the window is too wide to read. Never rejects,
 * so a caller can start it and wait for it later.
 */
export async function readReferenceGaps(
  pluginManager: PluginManager,
  {
    sessionId,
    sequence,
    region: { start, end },
    signal,
  }: {
    sessionId: string
    sequence?: ReferenceSequence
    region: Region
    signal?: AbortSignal
  },
): Promise<ReferenceGaps> {
  if (!sequence) {
    return 'unread'
  }
  const { adapterConfig, refName } = sequence
  const from = { sessionId, adapterConfig }
  try {
    const { adapter } = await adapterImplementing<BaseSequenceAdapter>(
      pluginManager,
      from,
      'getSequence',
    )
    if (adapter && adapterConfig.type === 'TwoBitAdapter') {
      return await listed(pluginManager, adapter, refName)
    }
    const bases =
      end - start <= READ_BP
        ? await adapter?.getSequence({ refName, start, end }, { signal })
        : undefined
    return bases?.length === end - start
      ? [...bases.matchAll(RUN_OF_N)].map(
          ({ index, 0: run }) =>
            [start + index, start + index + run.length] as const,
        )
      : 'unread'
  } catch (e) {
    console.warn(
      `[GetSubgraph] the reference's gaps could not be read: ${String(e)}`,
    )
    return 'unread'
  }
}
