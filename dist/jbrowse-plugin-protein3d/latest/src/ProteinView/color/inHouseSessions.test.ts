import { storedColorSetting } from './liftColor'
import { cssPainterOf } from './paint'
import { colorKeyOf, resolvedColor, viewPresets } from './resolve'
import { colorNotices } from './setting'

// Each 1.36 color our own sessions and tutorials ship, as jbrowse-components'
// website/scripts/specs and apollo-reviewers' spec_fixed3.json write it, the
// residue lists cut short. The lift is pinned to them: each loads, reads no
// notice, and paints and keys what it painted before.

function lifted(color: unknown) {
  const setting = storedColorSetting({ color })
  const presets = viewPresets(setting, { trackName: id => `track ${id}` })
  return { setting, presets }
}

function keyOf(color: unknown, numbers: number[] = []) {
  const { setting, presets } = lifted(color)
  const resolved = resolvedColor(setting, presets, { numbers })
  return resolved?.kind === 'field'
    ? { key: colorKeyOf(resolved), paint: cssPainterOf(resolved.paint) }
    : undefined
}

const KRAS_G12C = {
  field: 'values',
  values: { 1: 1, 2: 1, 12: 2, 60: 3, 61: 3 },
  scale: 'threshold',
  domain: [1.5, 2.5],
  range: ['#d9dde3', '#d1007a', '#3f8fa6'],
  labels: ['KRAS', 'Residue 12', 'Switch II'],
  title: 'Colored',
}

const BRCA1_POCKET = {
  field: 'values',
  values: { 1646: 0, 1647: 0, 1775: 1 },
  scale: 'threshold',
  domain: [0.5],
  range: ['#e8eaee', '#d1007a'],
  labels: ['BRCA1', 'Residue 1775'],
  title: 'Structure',
}

const TP53_SGE = {
  field: 'track',
  trackId: 'tp53-sge-mean',
  stat: 'mean',
  title: 'p53 function score (Funk 2025)',
  scale: 'threshold',
  domain: [0],
  range: ['#4f8fc6', '#c51b1b'],
  labels: ['p53 works (score ≤ 0)', 'p53 broken (score > 0)'],
}

const BRCA1_SGE = {
  field: 'track',
  trackId: 'brca1-sge-residue-mean',
  stat: 'mean',
  title: 'SGE function score (Findlay 2018)',
  scale: 'linear',
  domainMin: -2.2,
  domainMid: -1,
  domainMax: 0.4,
  range: ['#d7191c', '#d9d9d9', '#2c7bb6'],
  labels: ['loss of function', 'functional'],
}

describe('the 1.36 colors our own sessions ship', () => {
  it.each([
    [
      '- a values highlighter cut at 1.5 and 2.5 (kras_g12c and kin)',
      KRAS_G12C,
    ],
    [
      '- a values highlighter of 0/1 codes cut at 0.5 (brca1_m1775r_pocket)',
      BRCA1_POCKET,
    ],
    ['- a track threshold at 0 (tp53_scan_alphamissense)', TP53_SGE],
    [
      '- a track ramp with a middle and named ends (brca1_sge_alphamissense)',
      BRCA1_SGE,
    ],
    ['- alphaMissense', { field: 'alphaMissense' }],
    ['- mappedChain', { field: 'mappedChain' }],
  ])('%s loads with no notice', (_, color) => {
    const { setting, presets } = lifted(color)
    expect(setting.encoding.color).toBeDefined()
    expect(colorNotices(setting, presets)).toEqual([])
  })

  it('- the highlighter keys its codes by their labels and paints each code', () => {
    const { key, paint } = keyOf(KRAS_G12C)!
    expect(key).toEqual({
      kind: 'table',
      title: 'Colored',
      entries: [
        { label: 'KRAS', color: '#d9dde3' },
        { label: 'Residue 12', color: '#d1007a' },
        { label: 'Switch II', color: '#3f8fa6' },
      ],
    })
    expect([1, 2, 3].map(paint)).toEqual(['#d9dde3', '#d1007a', '#3f8fa6'])
    expect([0, 1].map(keyOf(BRCA1_POCKET)!.paint)).toEqual([
      '#e8eaee',
      '#d1007a',
    ])
  })

  it('- the track threshold reads the mean score, keyed by its labels', () => {
    const { setting } = lifted(TP53_SGE)
    expect(setting.transform).toEqual([
      {
        type: 'lookup',
        from: { trackId: 'tp53-sge-mean' },
        ops: [{ op: 'mean', field: 'score', as: 'value' }],
      },
    ])
    const { key, paint } = keyOf(TP53_SGE)!
    expect(key).toMatchObject({
      title: 'p53 function score (Funk 2025)',
      entries: [
        { label: 'p53 works (score ≤ 0)', color: '#4f8fc6' },
        { label: 'p53 broken (score > 0)', color: '#c51b1b' },
      ],
    })
    expect([-0.5, 0, 0.5].map(paint)).toEqual(['#4f8fc6', '#c51b1b', '#c51b1b'])
  })

  it('- the track ramp keeps its ends, its middle and their names', () => {
    const { key, paint } = keyOf(BRCA1_SGE, [-3, 1])!
    expect(key).toMatchObject({
      kind: 'ramp',
      title: 'SGE function score (Findlay 2018)',
      minLabel: 'loss of function',
      maxLabel: 'functional',
    })
    // equal distances from the middle take equal colors, so only the end
    // farther from it, 0.4, reaches its end color, as 1.36 painted it
    expect(paint(0.4)).toBe('#2c7bb6')
    expect([-2.2, -1].map(paint)).toEqual(['#d73437', '#d8d9d9'])
  })

  it.each([
    ['mapped-chain', 'mappedChain'],
    ['plddt-confidence', 'plddt'],
    ['alphamissense', 'alphaMissense'],
  ])('- colorScheme %s lifts to %s', (colorScheme, field) => {
    expect(storedColorSetting({ colorScheme }).encoding).toEqual({
      color: { field },
    })
  })
})
