import { ConfigurationSchema } from '@jbrowse/core/configuration'
import AdapterType from '@jbrowse/core/pluggableElementTypes/AdapterType'

import type PluginManager from '@jbrowse/core/PluginManager'

export const FORMS_TRACK_REMOVED =
  'The structural forms track (GfaWalksFormsAdapter) was removed from jbrowse-plugin-graphgenomeviewer. Remove this track; its walk file still opens as a graph track, or as walk lanes with GfaWalksSyntenyAdapter'

const REMOVED_ADAPTERS = ['GfaWalksFormsAdapter', 'WalkFormsAdapter']

export default function RemovedAdaptersF(pluginManager: PluginManager) {
  for (const name of REMOVED_ADAPTERS) {
    pluginManager.addAdapterType(
      () =>
        new AdapterType({
          name,
          displayName: 'Removed structural forms adapter',
          configSchema: ConfigurationSchema(
            name,
            {},
            { explicitlyTyped: true },
          ),
          adapterMetadata: { hiddenFromGUI: true },
          getAdapterClass: () => Promise.reject(new Error(FORMS_TRACK_REMOVED)),
        }),
    )
  }
}
