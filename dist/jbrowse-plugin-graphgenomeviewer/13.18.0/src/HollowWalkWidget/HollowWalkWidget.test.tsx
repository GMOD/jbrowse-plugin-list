import { fireEvent, render, screen } from '@testing-library/react'

import HollowWalkWidget from './HollowWalkWidget'
import { hollowPanes } from './hollowPanes'

import type { HollowHaplotype } from '../hollowWalks'
import type { HollowPane } from './hollowPanes'
import type { HollowWalkWidgetModel } from './index'

const model = {
  pane: 'p',
  walk: 'HG1#1#c',
  bp: 12_400,
  place: 'c:501-12,900',
} as HollowWalkWidgetModel

const paneWith = (
  held: HollowHaplotype | undefined,
  more: Partial<HollowPane> = {},
): HollowPane => ({
  loadingInFull: undefined,
  walkApp: 'plugin',
  hollowKnown: true,
  hollowHaplotype: () => held,
  unreadError: () => '',
  readsInFull: () => false,
  loadInFull: vi.fn(),
  ...more,
})

const lines = () =>
  [...screen.getByTestId('graph-hollow-details').children].map(
    line => line.textContent,
  )

afterEach(() => {
  hollowPanes.clear()
})

test("a hollow stretch's details lead with what it is and why, where it sits, and Load for its haplotype", () => {
  const pane = paneWith({
    haplotype: 'HG1#1',
    bp: 30_000,
    status: 'loadable',
    named: false,
  })
  hollowPanes.set('p', pane)
  render(<HollowWalkWidget model={model} />)
  expect(lines()).toEqual([
    'HG1#1: 12 kb not read yet',
    'Only the length of this stretch has been read so far.',
    'c:501-12,900',
    'Load HG1#1 in full',
  ])
  fireEvent.click(screen.getByRole('button'))
  expect(pane.loadInFull).toHaveBeenCalledWith('HG1#1')
})

test('while its haplotype loads the button says so and takes no click, the details go on saying Loading once its cut is read and its drawing is still to land, and once it is drawn in full they say that alone', () => {
  hollowPanes.set(
    'p',
    paneWith(
      { haplotype: 'HG1#1', bp: 30_000, status: 'loadable', named: false },
      { loadingInFull: 'HG1#1' },
    ),
  )
  const { unmount } = render(<HollowWalkWidget model={model} />)
  const button = screen.getByRole('button')
  expect(button.textContent).toBe('Loading HG1#1…')
  expect(button).toHaveProperty('disabled', true)
  unmount()
  hollowPanes.set('p', paneWith(undefined, { loadingInFull: 'HG1#1' }))
  const fetched = render(<HollowWalkWidget model={model} />)
  expect(lines()).toEqual(['Loading HG1#1…'])
  fetched.unmount()
  hollowPanes.set(
    'p',
    paneWith(undefined, { readsInFull: haplotype => haplotype === 'HG1#1' }),
  )
  render(<HollowWalkWidget model={model} />)
  expect(lines()).toEqual(['Loaded HG1#1 in full'])
})

test('a pan to where its haplotype has no hollow stretch does not say it was loaded', () => {
  hollowPanes.set('p', paneWith(undefined))
  render(<HollowWalkWidget model={model} />)
  expect(lines()).toEqual(['HG1#1 has no length-only stretch in this view'])
})

test.each([
  [
    'too large to read here',
    {
      status: 'tooLarge' as const,
      advice: { fitsBp: 12_000, zoomHelps: true },
    },
    {},
    'HG1#1: 12 kb too large to read in this region',
    'Only the length of this stretch was read: it is too large to read in this region.',
    'Zoom in to about 12 kb to read it.',
  ],
  [
    'whose sequence could not be read',
    { status: 'failed' as const },
    { unreadError: () => 'network down' },
    'HG1#1: 12 kb could not be read',
    'Only the length of this stretch is drawn: its sequence could not be read.',
    'network down',
  ],
])(
  'a haplotype %s says why only its length is drawn, where the stretch sits, and in place of Load what would read it or the error, in that order',
  (_, held, more, title, why, reason) => {
    hollowPanes.set(
      'p',
      paneWith({ haplotype: 'HG1#1', bp: 30_000, named: false, ...held }, more),
    )
    render(<HollowWalkWidget model={model} />)
    expect(lines()[0]).toBe(title)
    expect(lines()).not.toContain(
      'Only the length of this stretch has been read so far.',
    )
    expect(lines()[1]).toBe(why)
    expect(lines().slice(2)).toEqual(['c:501-12,900', reason])
    expect(screen.queryByRole('button')).toBeNull()
  },
)

test('a haplotype left length only to make room for the others says so, and offers its Load as one not read yet does', () => {
  hollowPanes.set(
    'p',
    paneWith({
      haplotype: 'HG1#1',
      bp: 30_000,
      status: 'crowded',
      named: false,
    }),
  )
  render(<HollowWalkWidget model={model} />)
  expect(lines().slice(0, 2)).toEqual([
    'HG1#1: 12 kb not read, to make room for the others',
    'Only the length of this stretch was read, to make room for the haplotypes read in full. Read alone, this haplotype may fit here.',
  ])
  expect(screen.queryByTestId('graph-hollow-reason')).toBeNull()
  expect(screen.getByRole('button').textContent).toBe('Load HG1#1 in full')
})

test('a haplotype already named that the others left no room for has what would read it in place of Load', () => {
  hollowPanes.set(
    'p',
    paneWith({
      haplotype: 'HG1#1',
      bp: 30_000,
      status: 'crowded',
      named: true,
    }),
  )
  render(<HollowWalkWidget model={model} />)
  expect(lines()).toEqual([
    'HG1#1: 12 kb not read, to make room for the others',
    'Only the length of this stretch was read, to make room for the haplotypes read in full. Read alone, this haplotype may fit here.',
    'c:501-12,900',
    'Read fewer haplotypes in full to read it.',
  ])
  expect(screen.queryByRole('button')).toBeNull()
})

test.each([
  ['whose pane is gone', undefined],
  [
    'whose pane has no cut yet, as in a session opened again,',
    paneWith(undefined, { hollowKnown: false }),
  ],
])(
  'details %s say where the stretch sits, give no reason they cannot know and offer nothing',
  (_, pane) => {
    if (pane) {
      hollowPanes.set('p', pane)
    }
    render(<HollowWalkWidget model={model} />)
    expect(lines()).toEqual(['c:501-12,900'])
  },
)
