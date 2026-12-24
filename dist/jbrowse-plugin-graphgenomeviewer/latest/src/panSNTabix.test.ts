import { PanSNRefNames } from './panSNTabix.ts'

// The index's names are read once and every query awaits that one read. It is
// shared, so it cannot take on one caller's signal: a track fetch the user
// panned away from rejected the read the graph view's cut was also waiting on,
// and the cut failed with an abort nobody had asked of it.
describe('the shared read of the index names', () => {
  const region = { assemblyName: 'hg38', refName: 'chr6', start: 0, end: 10 }
  const adapter = { getConf: () => undefined }

  test('one caller giving up does not fail another waiting on the same read', async () => {
    let release = (_names: string[]) => {}
    let reads = 0
    const file = {
      names: (opts?: { signal?: AbortSignal }) =>
        new Promise<string[]>((resolve, reject) => {
          reads++
          release = resolve
          opts?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'AbortError'))
          })
        }),
    }
    const refNames = new PanSNRefNames(file as never, adapter as never)
    const gaveUp = new AbortController()
    const first = refNames.resolve(region, { signal: gaveUp.signal })
    const second = refNames.resolve(region)
    gaveUp.abort()
    await expect(first).rejects.toMatchObject({ name: 'AbortError' })
    release(['chr6'])
    await expect(second).resolves.toBe('chr6')
    expect(reads).toBe(1)
  })

  test('a read that fails is tried again by the next query', async () => {
    let attempt = 0
    const file = {
      names: () =>
        ++attempt === 1
          ? Promise.reject(new Error('network'))
          : Promise.resolve(['chr6']),
    }
    const refNames = new PanSNRefNames(file as never, adapter as never)
    await expect(refNames.resolve(region)).rejects.toThrow('network')
    await expect(refNames.resolve(region)).resolves.toBe('chr6')
  })
})

describe('a region the file holds no name for', () => {
  const adapter = { getConf: () => undefined }
  const refNamesOf = (names: string[]) =>
    new PanSNRefNames(
      { names: () => Promise.resolve(names) } as never,
      adapter as never,
    )
  const chrM = { assemblyName: 'hg38', refName: 'chrM', start: 0, end: 10 }

  test('is an unmapped assembly where every name is PanSN under another prefix', async () => {
    await expect(
      refNamesOf(['GRCh38#0#chr1', 'HG002#1#chr1']).resolveMapped(chrM),
    ).rejects.toThrow(/hg38 chrM is not in this graph's index/)
  })

  test('is a contig the graph lacks where the reference is named bare', async () => {
    await expect(
      refNamesOf(['chr1', 'HG002#1#chr1']).resolveMapped(chrM),
    ).resolves.toBeUndefined()
  })

  test('is a contig the graph lacks where the index holds no contigs', async () => {
    await expect(refNamesOf([]).resolveMapped(chrM)).resolves.toBeUndefined()
  })

  // an assemblyNameToPanSN hint would send the user to fix a config that is
  // already right
  test('fails a cut by saying the graph has nothing there', async () => {
    await expect(
      refNamesOf(['chr1', 'HG002#1#chr1']).resolveForCut(chrM),
    ).rejects.toThrow('This graph has nothing on hg38 chrM')
  })
})

describe('an assembly mapped to a prefix', () => {
  const mapped = (assemblyNameToPanSN: Record<string, string>) => ({
    getConf: (slot: string) =>
      slot === 'assemblyNameToPanSN' ? assemblyNameToPanSN : undefined,
  })
  const refNamesOf = (names: string[], map: Record<string, string>) =>
    new PanSNRefNames(
      { names: () => Promise.resolve(names) } as never,
      mapped(map) as never,
    )
  const region = { assemblyName: 'GRCh38', refName: 'chr1', start: 0, end: 10 }
  const names = ['GRCh38#0#chr1', 'CHM13#0#chr1']

  test('the file has nothing under is read by its own name, where the file has that', async () => {
    const refNames = refNamesOf(names, { GRCh38: 'final' })
    expect(await refNames.resolveForCut(region)).toBe('GRCh38#0#chr1')
    expect(await refNames.prefixOf('GRCh38')).toBe('GRCh38')
    expect(await refNames.assemblyRefNames({ assemblyName: 'GRCh38' })).toEqual(
      ['chr1'],
    )
  })

  test('the file has is read by it, though the file has the assembly name too', async () => {
    const refNames = refNamesOf(names, { GRCh38: 'CHM13' })
    expect(await refNames.resolveForCut(region)).toBe('CHM13#0#chr1')
  })

  test('of one haplotype the file lacks is not read as its other', async () => {
    const haplotypes = refNamesOf(['HG002#2#chr1'], { HG002: 'HG002#1' })
    await expect(
      haplotypes.resolveForCut({ ...region, assemblyName: 'HG002' }),
    ).rejects.toThrow(/HG002 chr1 is not in this graph's index/)
  })

  test('is unmapped where the file has neither', async () => {
    await expect(
      refNamesOf(names, { hg38: 'final' }).resolveForCut({
        ...region,
        assemblyName: 'hg38',
      }),
    ).rejects.toThrow(/hg38 chr1 is not in this graph's index/)
  })
})
