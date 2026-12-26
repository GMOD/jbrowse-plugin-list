import { adapterImplementing } from './adapterImplementing'

import type { ReferenceGaps } from '@jbrowse/bandage-core/referenceGaps'
import type PluginManager from '@jbrowse/core/PluginManager'
import type { BaseSequenceAdapter } from '@jbrowse/core/data_adapters/BaseAdapter'
import type { Region } from '@jbrowse/core/util'

/** an assembly's sequence, and what its file calls the chromosome drawn */
export interface ReferenceSequence {
  adapterConfig: Record<string, unknown>
  refName: string
}

// What JBrowse's TwoBitAdapter has from 5.0 on: a .2bit lists the runs of N of each
// sequence, so they cost no bases
interface ListsRunsOfN {
  getRunsOfN(
    refName: string,
    opts: { signal?: AbortSignal },
  ): Promise<{ start: number; end: number }[] | undefined>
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

async function listed(adapter: ListsRunsOfN, refName: string) {
  const held = lists.get(adapter) ?? new Map<string, Promise<ReferenceGaps>>()
  lists.set(adapter, held)
  // read with no signal, as the next window waits for the same list
  const read =
    held.get(refName) ??
    adapter
      .getRunsOfN(refName, {})
      .then(
        (runs): ReferenceGaps =>
          runs
            ?.filter(({ start, end }) => end - start >= LEAST_N)
            .map(({ start, end }) => [start, end] as const) ?? 'unread',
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
 * Where the reference is N: the whole chromosome's runs from a file that lists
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
    const { adapter: lister } = await adapterImplementing<ListsRunsOfN>(
      pluginManager,
      from,
      'getRunsOfN',
    )
    if (lister) {
      return await listed(lister, refName)
    }
    const { adapter } = await adapterImplementing<BaseSequenceAdapter>(
      pluginManager,
      from,
      'getSequence',
    )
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
