import AdapterType from '@jbrowse/core/pluggableElementTypes/AdapterType'

import configSchema, { WalkTabixSyntenyAdapter } from './configSchema.ts'

import type PluginManager from '@jbrowse/core/PluginManager'
import type { AdapterMetadata } from '@jbrowse/core/pluggableElementTypes/AdapterType'

// `.idx` pairs the walk file's directory with it in a host's file selection.
// Held outside the call because AdapterMetadata through 5.0.0-beta.23 has no
// indexSuffixes, and an object literal there would not compile
const adapterMetadata = {
  category: 'Synteny adapters',
  indexSuffixes: ['.idx'],
}

export default function GfaWalksSyntenyAdapterF(pluginManager: PluginManager) {
  const add = (
    name: string,
    schema: typeof configSchema,
    metadata: AdapterMetadata,
  ) =>
    pluginManager.addAdapterType(
      () =>
        new AdapterType({
          name,
          displayName: 'GFA walks synteny adapter',
          configSchema: schema,
          // the capabilities GbzBaseSyntenyAdapter declares, for the same
          // reasons: the header lists every haplotype as a lane, and one read
          // of an anchor window answers any pair of lanes, or several. The
          // header's lanesReadAgainstAnchor sets which the display reads
          adapterCapabilities: [
            'getSubgraph',
            'headerLanes',
            'lanePairsOnAnchor',
            'lanePairBatches',
          ],
          adapterMetadata: metadata,
          getAdapterClass: () =>
            import('./GfaWalksSyntenyAdapter.ts').then(r => r.default),
        }),
    )
  add('GfaWalksSyntenyAdapter', configSchema, adapterMetadata)
  add('WalkTabixSyntenyAdapter', WalkTabixSyntenyAdapter, {
    ...adapterMetadata,
    hiddenFromGUI: true,
  })
}
