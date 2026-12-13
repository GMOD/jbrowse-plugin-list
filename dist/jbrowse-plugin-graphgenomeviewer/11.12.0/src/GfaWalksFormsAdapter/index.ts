import AdapterType from '@jbrowse/core/pluggableElementTypes/AdapterType'

import configSchema, { WalkFormsAdapter } from './configSchema.ts'

import type PluginManager from '@jbrowse/core/PluginManager'
import type { AdapterMetadata } from '@jbrowse/core/pluggableElementTypes/AdapterType'

// `.idx` pairs the walk file's directory with it in a host's file selection.
// Held outside the call because AdapterMetadata through 5.0.0-beta.23 has no
// indexSuffixes, and an object literal there would not compile
const adapterMetadata = {
  category: 'Variant adapters',
  indexSuffixes: ['.idx'],
}

export default function GfaWalksFormsAdapterF(pluginManager: PluginManager) {
  const add = (
    name: string,
    schema: typeof configSchema,
    metadata: AdapterMetadata,
  ) =>
    pluginManager.addAdapterType(
      () =>
        new AdapterType({
          name,
          displayName: 'GFA walks structural forms adapter',
          configSchema: schema,
          adapterMetadata: metadata,
          getAdapterClass: () =>
            import('./GfaWalksFormsAdapter.ts').then(r => r.default),
        }),
    )
  add('GfaWalksFormsAdapter', configSchema, adapterMetadata)
  add('WalkFormsAdapter', WalkFormsAdapter, {
    ...adapterMetadata,
    hiddenFromGUI: true,
  })
}
