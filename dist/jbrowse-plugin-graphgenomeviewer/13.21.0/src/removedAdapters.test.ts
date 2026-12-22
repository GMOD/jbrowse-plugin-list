import PluginManager from '@jbrowse/core/PluginManager'
import { readConfObject } from '@jbrowse/core/configuration'
import LinearGenomeViewPlugin from '@jbrowse/plugin-linear-genome-view'
import VariantsPlugin from '@jbrowse/plugin-variants'

import GraphGenomeViewPlugin from './index'
import { FORMS_TRACK_REMOVED } from './removedAdapters.ts'

function pluginManager() {
  const pm = new PluginManager([
    new LinearGenomeViewPlugin(),
    new VariantsPlugin(),
    new GraphGenomeViewPlugin(),
  ])
  pm.createPluggableElements()
  pm.configure()
  return pm
}

const savedFormsTrack = (type: string) => ({
  type: 'VariantTrack',
  trackId: 'forms_gstm1',
  name: 'Structural forms at GSTM1',
  assemblyNames: ['hg38'],
  adapter: {
    type,
    walksUri: 'https://jbrowse.org/demos/hprc/hprc-v2.1-mc-grch38-f8.GRCh38',
    pinned: { refName: 'chr1', start: 109680000, end: 109715000 },
    exclude: ['CHM13'],
    maxForms: 8,
  },
  displays: [
    { type: 'LinearVariantDisplay', displayId: 'forms_gstm1-display' },
  ],
})

test.each(['GfaWalksFormsAdapter', 'WalkFormsAdapter'])(
  'a saved %s track still loads as config, hidden from the GUI, and its adapter fails naming the removal',
  async type => {
    const pm = pluginManager()
    const track = pm
      .pluggableConfigSchemaType('track')
      .create(savedFormsTrack(type))
    const adapterType = pm.getAdapterType(type)
    expect(readConfObject(track, ['adapter', 'type'])).toBe(type)
    expect(adapterType.adapterMetadata?.hiddenFromGUI).toBe(true)
    await expect(adapterType.getAdapterClass()).rejects.toThrow(
      FORMS_TRACK_REMOVED,
    )
  },
)

test('a variant display saved with a forms pin still loads', async () => {
  const pm = pluginManager()
  const displayType = pm.getDisplayType('LinearVariantDisplay')
  await displayType.loadStateModel()
  const configuration: unknown = displayType.configSchema.create({
    displayId: 'forms_gstm1-display',
    type: 'LinearVariantDisplay',
  })
  expect(() =>
    displayType.stateModel.create(
      {
        type: 'LinearVariantDisplay',
        configuration,
        formsPinned: { refName: 'chr1', start: 109690000, end: 109700000 },
        formsFloorBp: 1000,
      },
      { pluginManager: pm },
    ),
  ).not.toThrow()
})
