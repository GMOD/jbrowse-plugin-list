import { snapshotNamesFile, walkFileSample } from './locationName'

test('a walk file gives the sample after the last dot of its prefix', () => {
  expect(walkFileSample('chr22.GRCh38.walks.gz')).toBe('GRCh38')
  expect(walkFileSample('/data/hprc-v2.1-mc-grch38-f5s.GRCh38.walks.gz')).toBe(
    'GRCh38',
  )
  expect(walkFileSample('C:\\data\\pg.CHM13.walks.gz')).toBe('CHM13')
})

test('a digits-only tail, the version of a dotted name, gives no guess', () => {
  expect(walkFileSample('pg.GCA_000005845.2.walks.gz')).toBeUndefined()
  expect(walkFileSample('pg.CHM13v2.0.walks.gz')).toBeUndefined()
})

test('a name with no sample, or no walk suffix, gives none', () => {
  expect(walkFileSample('GRCh38.walks.gz')).toBeUndefined()
  expect(walkFileSample('pg..walks.gz')).toBeUndefined()
  expect(walkFileSample('pg.GRCh38.segs.bed.gz')).toBeUndefined()
})

// the three locations a picked file is held as: a path on desktop, a blob in
// Firefox and Safari, and a file handle in Chrome and Edge
test('a config snapshot names a file however the browser holds the one picked', () => {
  expect(
    [
      { uri: 'https://example.com/reads.gaf' },
      { localPath: '/data/reads.gaf' },
      { name: 'reads.gaf', blobId: 'b1' },
      { name: 'reads.gaf', handleId: 'h1' },
    ].map(snapshotNamesFile),
  ).toEqual([true, true, true, true])
  expect(
    [{ uri: '' }, { name: 'reads.gaf' }, undefined].map(snapshotNamesFile),
  ).toEqual([false, false, false])
})
