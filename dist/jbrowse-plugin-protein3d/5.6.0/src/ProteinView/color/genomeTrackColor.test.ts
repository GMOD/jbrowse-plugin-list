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

  it('- keeps a session’s values, drops the lookups nothing else reads, and keeps one a filter or mark reads', () => {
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
      {
        type: 'lookup',
        from: { trackId: 'phyloP' },
        ops: [{ op: 'max', field: 'score', as: 'max_score' }],
      },
    ])
    expect(
      trackColorSetting(setting, {
        trackId: 'phyloP',
        stat: 'max',
        read: ['af'],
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

  it('- replaces only the column the color read from a step that gives several, where another is read', () => {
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
      trackColorSetting(setting, {
        trackId: 'cv',
        stat: 'min',
        read: ['variants'],
      }).transform,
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

  it('- keeps the track lookup the color read while a mark reads its column', () => {
    const chosen: { trackId: string; stat: LookupOp } = {
      trackId: 'cv',
      stat: 'mean',
    }
    expect(trackColorSetting(sge, chosen).transform).toEqual([
      {
        type: 'lookup',
        from: { trackId: 'cv' },
        ops: [{ op: 'mean', field: 'score', as: 'mean_score' }],
      },
    ])
    const read = trackColorSetting(sge, { ...chosen, read: ['mean_score'] })
    expect(read.encoding.color?.field).toBe('mean_score_2')
    expect(read.transform).toEqual([
      sge.transform[0],
      {
        type: 'lookup',
        from: { trackId: 'cv' },
        ops: [{ op: 'mean', field: 'score', as: 'mean_score_2' }],
      },
    ])
  })

  it('- names its column past one of the same name a filter reads', () => {
    const counted = checkedColorSetting({
      encoding: { color: { field: 'plddt' } },
      transform: [
        {
          type: 'lookup',
          from: { trackId: 'cv' },
          ops: [{ op: 'count', as: 'count' }],
        },
        {
          type: 'lookup',
          from: { trackId: 'gnomad' },
          ops: [{ op: 'count', as: 'count_2' }],
        },
      ],
    })
    const chosen: { trackId: string; stat: LookupOp } = {
      trackId: 'sge',
      stat: 'count',
    }
    expect(
      trackColorSetting(counted, {
        ...chosen,
        read: ['count', 'count_2'],
      }),
    ).toEqual({
      encoding: { color: { field: 'count_3' } },
      transform: [
        ...counted.transform,
        {
          type: 'lookup',
          from: { trackId: 'sge' },
          ops: [{ op: 'count', as: 'count_3' }],
        },
      ],
    })
    expect(trackColorSetting(counted, chosen).transform).toEqual([
      {
        type: 'lookup',
        from: { trackId: 'sge' },
        ops: [{ op: 'count', as: 'count' }],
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
      trackColorSetting(lifted, { ...chosen, read: ['alphaMissense'] })
        .transform[0],
    ).toEqual(SOURCE_COLORS.alphaMissense.step)
  })
})
