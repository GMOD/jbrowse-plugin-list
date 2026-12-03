import { colorSettingOf } from '../../test_data/colorSetting'
import { trackColorSetting } from './genomeTrackColor'
import { checkedColorSetting } from './setting'
import { SOURCE_COLORS } from './sources'

import type { LookupOp } from './setting'

const sge = checkedColorSetting({
  encoding: {
    color: {
      field: 'mean_score',
      scale: {
        type: 'threshold',
        domain: ['0'],
        range: ['#4f8fc6', '#c51b1b'],
        names: ['works', 'broken'],
      },
      legend: { title: 'p53 function score' },
    },
  },
  transform: [
    {
      type: 'lookup',
      from: { trackId: 'sge', filter: [{ field: 'FILTER', equal: 'PASS' }] },
      ops: [{ op: 'mean', field: 'score', as: 'mean_score' }],
    },
  ],
})

describe('trackColorSetting', () => {
  it('- keeps the filter, colors and names of the same track over as many intervals', () => {
    expect(
      trackColorSetting(sge, { trackId: 'sge', stat: 'max', cuts: [0.5] }),
    ).toEqual({
      encoding: {
        color: {
          field: 'max_score',
          scale: {
            type: 'threshold',
            domain: [0.5],
            range: ['#4f8fc6', '#c51b1b'],
            names: ['works', 'broken'],
          },
          legend: { title: 'p53 function score' },
        },
      },
      transform: [
        {
          type: 'lookup',
          from: {
            trackId: 'sge',
            filter: [{ field: 'FILTER', equal: 'PASS' }],
          },
          ops: [{ op: 'max', field: 'score', as: 'max_score' }],
        },
      ],
    })
  })

  it('- drops colors and names the new cuts do not match, and all of it for another track', () => {
    expect(
      trackColorSetting(sge, { trackId: 'sge', stat: 'mean', cuts: [0, 1] })
        .encoding.color?.scale,
    ).toEqual({
      type: 'threshold',
      domain: [0, 1],
      range: undefined,
      names: undefined,
    })
    expect(
      trackColorSetting(sge, { trackId: 'phyloP', stat: 'count' }),
    ).toEqual({
      encoding: { color: { field: 'count' } },
      transform: [
        {
          type: 'lookup',
          from: { trackId: 'phyloP' },
          ops: [{ op: 'count', as: 'count' }],
        },
      ],
    })
  })

  it('- leaves the view’s other lookups and replaces the one the color read', () => {
    const dms = {
      type: 'lookup',
      from: { values: { 248: -2.1 } },
      as: 'dms',
    } as const
    const af = {
      type: 'lookup',
      from: { trackId: 'af' },
      ops: [{ op: 'max', field: 'INFO.AF', as: 'af' }],
    } as const
    const setting = checkedColorSetting({
      encoding: { color: { field: 'mean_score' } },
      transform: [dms, sge.transform[0], af],
    })
    expect(
      trackColorSetting(setting, {
        trackId: 'phyloP',
        stat: 'max',
      }).transform,
    ).toEqual([
      dms,
      af,
      {
        type: 'lookup',
        from: { trackId: 'phyloP' },
        ops: [{ op: 'max', field: 'score', as: 'max_score' }],
      },
    ])
  })

  it('- drops another lookup that gives the column it writes', () => {
    const other = {
      type: 'lookup',
      from: { trackId: 'other' },
      ops: [{ op: 'max', as: 'max_score' }],
    } as const
    const setting = checkedColorSetting({
      encoding: { color: { field: 'mean_score' } },
      transform: [...sge.transform, other],
    })
    expect(
      trackColorSetting(setting, { trackId: 'sge', stat: 'max' }).transform,
    ).toHaveLength(1)
  })

  it('- replaces only the column the color read from a step that gives several', () => {
    const setting = checkedColorSetting({
      encoding: { color: { field: 'af' } },
      transform: [
        {
          type: 'lookup',
          from: { trackId: 'cv', filter: [{ field: 'FILTER', equal: 'PASS' }] },
          ops: [
            { op: 'max', field: 'INFO.AF', as: 'af' },
            { op: 'count', as: 'variants' },
          ],
        },
      ],
    })
    expect(
      trackColorSetting(setting, { trackId: 'cv', stat: 'min' }).transform,
    ).toEqual([
      {
        type: 'lookup',
        from: { trackId: 'cv', filter: [{ field: 'FILTER', equal: 'PASS' }] },
        ops: [{ op: 'count', as: 'variants' }],
      },
      {
        type: 'lookup',
        from: { trackId: 'cv', filter: [{ field: 'FILTER', equal: 'PASS' }] },
        ops: [{ op: 'min', field: 'INFO.AF', as: 'min_INFO_AF' }],
      },
    ])
  })

  it('- drops the named-source lookup the color read, unless a structure filter tests its column', () => {
    const lifted = colorSettingOf({ field: 'alphaMissense' })
    const chosen: { trackId: string; stat: LookupOp } = {
      trackId: 'sge',
      stat: 'mean',
    }
    expect(trackColorSetting(lifted, chosen).transform).toEqual([
      {
        type: 'lookup',
        from: { trackId: 'sge' },
        ops: [{ op: 'mean', field: 'score', as: 'mean_score' }],
      },
    ])
    expect(
      trackColorSetting(lifted, { ...chosen, filtered: ['alphaMissense'] })
        .transform[0],
    ).toEqual(SOURCE_COLORS.alphaMissense.step)
  })
})
