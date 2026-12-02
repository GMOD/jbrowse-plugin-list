import PluginManager from '@jbrowse/core/PluginManager'
import { readConfObject } from '@jbrowse/core/configuration'
import { isFeatureAdapter } from '@jbrowse/core/data_adapters/BaseAdapter'
import { firstValueFrom } from 'rxjs'
import { toArray } from 'rxjs/operators'

import GfaTabixAdapterF from './GfaTabixAdapter/index.ts'
import GfaWalksFormsAdapterF from './GfaWalksFormsAdapter/index.ts'
import GfaWalksSyntenyAdapterF from './GfaWalksSyntenyAdapter/index.ts'
import { adapterTypeName } from './adapterNames.ts'
import { walkIndexed } from './graphTrackConfig.ts'
import { hasCoarseTier } from './graphTrackReach.ts'

const local = (path: string) => ({
  localPath: path,
  locationType: 'LocalPathLocation',
})

const ecoli = require
  .resolve('./GfaTabixAdapter/test_data/rgfa_ecoli.segs.bed.gz')
  .replace(/\.segs\.bed\.gz$/, '')

const walks =
  require.resolve('./GfaTabixAdapter/test_data/walks8/header.GRCh38.walks.gz')

const walkSlots = {
  walksLocation: local(walks),
  walksIndex: local(`${walks}.idx`),
}

const formerConfigs = [
  {
    type: 'RgfaTabixAdapter',
    segmentsLocation: local(`${ecoli}.segs.bed.gz`),
    segmentsIndex: { location: local(`${ecoli}.segs.bed.gz.tbi`) },
    linksLocation: local(`${ecoli}.links.bed.gz`),
    linksIndex: { location: local(`${ecoli}.links.bed.gz.tbi`) },
    region: { refName: 'chr', assemblyName: 'K12', start: 993236, end: 997574 },
  },
  {
    type: 'WalkTabixSyntenyAdapter',
    ...walkSlots,
    assemblyNames: ['hg38'],
    assemblyNameToPanSN: { hg38: 'GRCh38' },
    region: { refName: 'chr1', assemblyName: 'hg38', start: 0, end: 3600 },
  },
  {
    type: 'WalkFormsAdapter',
    ...walkSlots,
    pinned: { refName: 'chr1', start: 0, end: 3600 },
    region: { refName: 'chr1', assemblyName: 'hg38', start: 0, end: 3600 },
  },
]

function pluginManager() {
  const pm = new PluginManager()
  GfaTabixAdapterF(pm)
  GfaWalksSyntenyAdapterF(pm)
  GfaWalksFormsAdapterF(pm)
  pm.createPluggableElements()
  return pm
}

async function featuresOf(
  pm: PluginManager,
  { region, ...snapshot }: (typeof formerConfigs)[number],
) {
  const config = pm.pluggableConfigSchemaType('adapter').create(snapshot)
  const AdapterClass = await pm.getAdapterType(snapshot.type).getAdapterClass()
  const adapter = new AdapterClass(config)
  return isFeatureAdapter(adapter)
    ? firstValueFrom(adapter.getFeatures(region).pipe(toArray()))
    : []
}

test.each(formerConfigs)(
  '$type still loads a config and reads the fixture, hidden from the GUI',
  async former => {
    const pm = pluginManager()
    const current = adapterTypeName(former.type)
    const formerType = pm.getAdapterType(former.type)
    const currentType = pm.getAdapterType(current)
    expect(current).not.toBe(former.type)
    expect(formerType.adapterMetadata?.hiddenFromGUI).toBe(true)
    expect(currentType.adapterMetadata?.hiddenFromGUI).toBeUndefined()
    expect({ ...formerType.adapterMetadata, hiddenFromGUI: undefined }).toEqual(
      {
        ...currentType.adapterMetadata,
        hiddenFromGUI: undefined,
      },
    )
    expect(formerType.adapterCapabilities).toEqual(
      currentType.adapterCapabilities,
    )
    expect(await formerType.getAdapterClass()).toBe(
      await currentType.getAdapterClass(),
    )

    const [formerFeatures, currentFeatures] = await Promise.all([
      featuresOf(pm, former),
      featuresOf(pm, { ...former, type: current }),
    ])
    expect(formerFeatures.length).toBeGreaterThan(0)
    expect(formerFeatures.map(f => f.toJSON())).toEqual(
      currentFeatures.map(f => f.toJSON()),
    )
  },
)

test('a former name expands its uri shorthand as the current one does', () => {
  const pm = pluginManager()
  const config = pm
    .pluggableConfigSchemaType('adapter')
    .create({ type: 'RgfaTabixAdapter', uri: 'https://example.com/hprc' })
  expect(readConfObject(config, 'segmentsLocation')).toMatchObject({
    uri: 'https://example.com/hprc.segs.bed.gz',
  })
})

test('a former name reads as its current one where the plugin branches on type', () => {
  expect(walkIndexed({ type: 'WalkTabixSyntenyAdapter' })).toBe(true)
  expect(walkIndexed({ type: 'RgfaTabixAdapter', walksUri: 'hprc' })).toBe(true)
  expect(
    hasCoarseTier({
      type: 'RgfaTabixAdapter',
      coarse: { uri: 'hprc.fold10000', foldBelowBp: 10000 },
    }),
  ).toBe(true)
})
