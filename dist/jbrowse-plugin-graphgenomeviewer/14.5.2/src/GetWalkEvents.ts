import { RpcMethodTypeWithRenameRegion } from '@jbrowse/core/pluggableElementTypes'

import { adapterImplementing } from './adapterImplementing'
import { snapshotNamesFile } from './locationName.ts'

import type { EventRows } from './GfaTabixAdapter/walkReader.ts'
import type { EventsLevel } from '@gmod/gfa-tabix'
import type { WalkEvents } from '@jbrowse/bandage-core/walkEvents'
import type { RpcExecuteArgs } from '@jbrowse/core/rpc/RpcRegistry'
import type { Region } from '@jbrowse/core/util'

// The events a coarse cut draws, from the track's events file, read in the
// worker. RpcMethodTypeWithRenameRegion, as GetSubgraph is, so the region's
// refName is the adapter's own before it crosses to the worker.

export interface GetWalkEventsArgs {
  adapterConfig: Record<string, unknown>
  region: Region
  level: EventsLevel
}

declare module '@jbrowse/core/rpc/RpcRegistry' {
  interface RpcRegistry {
    GetWalkEvents: {
      args: GetWalkEventsArgs
      return: WalkEvents | undefined
    }
  }
}

interface EventsAdapter {
  getWalkEvents(
    region: Region,
    opts: { level: EventsLevel; signal?: AbortSignal },
  ): Promise<EventRows | undefined>
}

/**
 * The size from which an events file's rows are in its `coarse` unit, which
 * alone a cut drawing changes of this size or more reads
 */
export const COARSE_EVENTS_BP = 100_000

// Whether a track's adapter names an events file
export const namesEvents = (adapterConfig: Record<string, unknown>) =>
  snapshotNamesFile(adapterConfig.eventsLocation)

const overlaps = (row: { start: number; end: number }, window: Region) =>
  row.start < window.end && row.end > window.start

/**
 * A sequence's rows cut to a window: its events with both ends inside it,
 * and its cover rows and holes over it, under the walk file's name for the
 * sequence, which a cut's backbone nodes state
 */
export function eventsInWindow(rows: EventRows, window: Region): WalkEvents {
  return {
    refName: rows.refName,
    events: rows.events.filter(
      event => event.leavePos >= window.start && event.rejoinPos <= window.end,
    ),
    cover: rows.cover.filter(row => overlaps(row, window)),
    holes: rows.holes.filter(hole => overlaps(hole, window)),
  }
}

export default class GetWalkEvents extends RpcMethodTypeWithRenameRegion<'GetWalkEvents'> {
  name = 'GetWalkEvents' as const

  async execute(args: RpcExecuteArgs<'GetWalkEvents'>) {
    const { region, level, signal } = args
    const { adapter } = await adapterImplementing<EventsAdapter>(
      this.pluginManager,
      args,
      'getWalkEvents',
    )
    const rows = await adapter?.getWalkEvents(region, { level, signal })
    return rows && eventsInWindow(rows, region)
  }
}
