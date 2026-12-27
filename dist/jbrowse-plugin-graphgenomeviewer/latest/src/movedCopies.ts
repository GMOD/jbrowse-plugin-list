import { adapterImplementing } from './adapterImplementing.ts'

import type { MovedCopies } from '@jbrowse/bandage-core/skippedReference'
import type PluginManager from '@jbrowse/core/PluginManager'
import type { Region } from '@jbrowse/core/util'

interface CutArgs {
  sessionId: string
  adapterConfig: Record<string, unknown>
  region: Region
  signal?: AbortSignal
}

interface MovedCopiesAdapter {
  getMovedCopies(
    region: Region,
    opts: { signal?: AbortSignal },
  ): Promise<MovedCopies | undefined>
}

/**
 * Who has near by what the graph has them skip on a window's sequence, by the list
 * beside the track's walk file. Undefined where the track names no list, and `unread`
 * where the list can't be read or trusted. Never rejects, so a caller can start it and
 * wait for it later.
 */
export async function readMovedCopies(
  pluginManager: PluginManager,
  args: CutArgs,
): Promise<MovedCopies | undefined> {
  const { region, signal } = args
  try {
    const { adapter } = await adapterImplementing<MovedCopiesAdapter>(
      pluginManager,
      args,
      'getMovedCopies',
    )
    return await adapter?.getMovedCopies(region, { signal })
  } catch (e) {
    if (!signal?.aborted) {
      console.warn(
        `[GetSubgraph] the list of moved copies could not be read, so no skip is called a deletion: ${String(e)}`,
      )
    }
    return 'unread'
  }
}
