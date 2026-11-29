import AdapterType from '@jbrowse/core/pluggableElementTypes/AdapterType'

import configSchema from './configSchema.ts'

import type PluginManager from '@jbrowse/core/PluginManager'

// `.idx` pairs the walk file's directory with it in a host's file selection.
// Held outside the call because AdapterMetadata through 5.0.0-beta.23 has no
// indexSuffixes, and an object literal there would not compile
const adapterMetadata = {
  category: 'Graph adapters',
  indexSuffixes: ['.idx'],
}

export default function RgfaTabixAdapterF(pluginManager: PluginManager) {
  pluginManager.addAdapterType(
    () =>
      new AdapterType({
        name: 'RgfaTabixAdapter',
        displayName: 'Indexed rGFA adapter',
        configSchema,
        // what a graph display needs of its track's adapter, and the
        // reference's segments that its getFeatures gives the segments lane
        adapterCapabilities: ['getSubgraph', 'referenceSegments'],
        adapterMetadata,
        getAdapterClass: () =>
          import('./RgfaTabixAdapter.ts').then(r => r.default),
      }),
  )
}
