import { LENGTH_ONLY_HEADER_TEXT } from '@jbrowse/bandage-core/abridgedKey'
import { ConfigurationSchema } from '@jbrowse/core/configuration'
import WidgetType from '@jbrowse/core/pluggableElementTypes/WidgetType'
import { ElementId } from '@jbrowse/core/util/types/mst'
import { types } from '@jbrowse/mobx-state-tree'
import { lazy } from 'react'

import type PluginManager from '@jbrowse/core/PluginManager'
import type { Instance } from '@jbrowse/mobx-state-tree'

// A hollow stretch's details: the walk it is of, its length, where it sits
// on the haplotype's own contig, and the key of the pane that can load it
const stateModel = types.model('HollowWalkWidget', {
  id: ElementId,
  type: types.literal('HollowWalkWidget'),
  pane: types.string,
  walk: types.string,
  bp: types.number,
  place: types.maybe(types.string),
})

export type HollowWalkWidgetModel = Instance<typeof stateModel>

export default function HollowWalkWidgetF(pluginManager: PluginManager) {
  pluginManager.addWidgetType(
    () =>
      new WidgetType({
        name: 'HollowWalkWidget',
        heading: LENGTH_ONLY_HEADER_TEXT,
        configSchema: ConfigurationSchema('HollowWalkWidget', {}),
        stateModel,
        ReactComponent: lazy(() => import('./HollowWalkWidget')),
      }),
  )
}
