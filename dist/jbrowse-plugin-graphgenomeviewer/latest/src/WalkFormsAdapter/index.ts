import AdapterType from '@jbrowse/core/pluggableElementTypes/AdapterType'

import configSchema from './configSchema.ts'

import type PluginManager from '@jbrowse/core/PluginManager'

// `.idx` pairs the walk file's directory with it in a host's file selection.
// Held outside the call because AdapterMetadata through 5.0.0-beta.23 has no
// indexSuffixes, and an object literal there would not compile
const adapterMetadata = {
  category: 'Variant adapters',
  indexSuffixes: ['.idx'],
}

export default function WalkFormsAdapterF(pluginManager: PluginManager) {
  pluginManager.addAdapterType(
    () =>
      new AdapterType({
        name: 'WalkFormsAdapter',
        displayName: 'Walk-file structural forms adapter',
        configSchema,
        adapterMetadata,
        getAdapterClass: () =>
          import('./WalkFormsAdapter.ts').then(r => r.default),
      }),
  )
}
