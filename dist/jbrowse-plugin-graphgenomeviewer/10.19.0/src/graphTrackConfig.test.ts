import {
  configHaplotypes,
  cutsByHaplotype,
  graphReferenceAssembly,
  trackLanes,
} from './graphTrackConfig'

function track(assemblyNames: string[]) {
  return { trackId: 'graph', assemblyNames } as never
}

test('a track cuts for the assemblies it names after its reference', () => {
  expect(trackLanes(track(['hg38', 'HG00097.1', 'HG00099.1']))).toEqual([
    'HG00097.1',
    'HG00099.1',
  ])
})

test('a track naming only its reference cuts for every haplotype', () => {
  expect(trackLanes(track(['hg38']))).toBeUndefined()
})

test('a track is cut on the first assembly it names', () => {
  expect(graphReferenceAssembly(track(['hg38', 'NA20809.2']))).toBe('hg38')
})

test('a GBZ cut and a walk-indexed rGFA cut read the haplotype set', () => {
  expect(cutsByHaplotype({ type: 'GbzBaseSyntenyAdapter' })).toBe(true)
  expect(
    cutsByHaplotype({
      type: 'GfaTabixAdapter',
      walksLocation: { uri: 'chr22.walks.gz' },
    }),
  ).toBe(true)
  expect(
    cutsByHaplotype({ type: 'GfaTabixAdapter', walksLocation: { uri: '' } }),
  ).toBe(false)
  expect(cutsByHaplotype({ type: 'GfaTabixAdapter' })).toBe(false)
  expect(cutsByHaplotype({ type: 'GfaTabixAdapter', walksUri: 'chr22' })).toBe(
    true,
  )
})

test('only a walk-indexed track names a default haplotype set', () => {
  const walks = { type: 'GfaTabixAdapter', walksUri: 'chr22' }
  expect(
    configHaplotypes({ ...walks, defaultHaplotypes: ['HG002', 'NA19240#1'] }),
  ).toEqual(['HG002', 'NA19240#1'])
  expect(configHaplotypes({ ...walks, defaultHaplotypes: [] })).toBeUndefined()
  expect(
    configHaplotypes({
      type: 'GfaTabixAdapter',
      defaultHaplotypes: ['HG002'],
    }),
  ).toBeUndefined()
})
