import AdapterType from '@jbrowse/core/pluggableElementTypes/AdapterType'

import configSchema, { RgfaTabixAdapter } from './configSchema.ts'

import type PluginManager from '@jbrowse/core/PluginManager'
import type { AdapterMetadata } from '@jbrowse/core/pluggableElementTypes/AdapterType'

// `.idx` pairs the walk file's directory with it in a host's file selection.
// Held outside the call because AdapterMetadata through 5.0.0-beta.23 has no
// indexSuffixes, and an object literal there would not compile
const adapterMetadata = {
  category: 'Graph adapters',
  indexSuffixes: ['.idx'],
}

export default function GfaTabixAdapterF(pluginManager: PluginManager) {
  const add = (
    name: string,
    schema: typeof configSchema,
    metadata: AdapterMetadata,
  ) =>
    pluginManager.addAdapterType(
      () =>
        new AdapterType({
          name,
          displayName: 'GFA tabix adapter',
          configSchema: schema,
          // what a graph display needs of its track's adapter, and the
          // reference's segments that its getFeatures gives the segments lane
          adapterCapabilities: ['getSubgraph', 'referenceSegments'],
          adapterMetadata: metadata,
          getAdapterClass: () =>
            import('./GfaTabixAdapter.ts').then(r => r.default),
        }),
    )
  add('GfaTabixAdapter', configSchema, adapterMetadata)
  add('RgfaTabixAdapter', RgfaTabixAdapter, {
    ...adapterMetadata,
    hiddenFromGUI: true,
  })
}
