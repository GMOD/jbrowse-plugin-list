import { openLocation } from '@jbrowse/core/util/io'

import { locationIsSet } from '../locationName.ts'
import { openTabixSlot } from '../panSNTabix.ts'
import { GafFile } from './gafFile.ts'

import type { BaseFeatureDataAdapter } from '@jbrowse/core/data_adapters/BaseAdapter'
import type { FileLocation } from '@jbrowse/core/util/types'

// An adapter's `readsLocation`, read by its `readsIndex` where one is set and
// whole where none is; undefined where no reads are named
export function openGaf(
  adapter: BaseFeatureDataAdapter,
  location: FileLocation,
  index: FileLocation,
) {
  return locationIsSet(location)
    ? new GafFile(
        openLocation(location, adapter.pluginManager),
        locationIsSet(index)
          ? openTabixSlot(adapter, ['readsLocation'], ['readsIndex'])
          : undefined,
      )
    : undefined
}
