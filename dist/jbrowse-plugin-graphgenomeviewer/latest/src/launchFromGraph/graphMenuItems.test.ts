import { expect, test, vi } from 'vitest'

import { nodeLaunchMenuItems } from './graphMenuItems'

import type { LinearTarget } from './graphMenuItems'
import type { MenuItem } from '@jbrowse/core/ui'

const labels = (items: MenuItem[]) =>
  items.flatMap(item => ('label' in item ? [item.label] : []))

const target = (assembly: string, start: number): LinearTarget => ({
  assembly,
  location: {
    sample: assembly,
    haplotype: undefined,
    refName: 'chr6',
    start,
    end: start + 1000,
  },
})

const reference = target('hg38', 32_540_000)

test('a node on one loaded haplotype opens it from a flat item', () => {
  const items = nodeLaunchMenuItems({
    own: [target('NA20809.2', 32_480_000)],
    reference,
    highlight: undefined,
    onShowLinear: () => {},
  })
  expect(labels(items)).toEqual([
    'Open in NA20809.2 — chr6:32,480,001-32,481,000',
    'Open in hg38 — around this node',
  ])
})

test('a node on several walks lists every haplotype, picking none', () => {
  const onShowLinear = vi.fn()
  const own = [target('HG00097.1', 100), target('NA20809.2', 200)]
  const [openIn] = nodeLaunchMenuItems({
    own,
    reference,
    highlight: undefined,
    onShowLinear,
  })
  expect(openIn).toMatchObject({ label: 'Open in', type: 'subMenu' })
  const subMenu =
    openIn && 'subMenu' in openIn && Array.isArray(openIn.subMenu)
      ? openIn.subMenu
      : []
  expect(labels(subMenu)).toEqual([
    'HG00097.1 — chr6:101-1,100',
    'NA20809.2 — chr6:201-1,200',
  ])
  const [, second] = subMenu
  if (second && 'onClick' in second) {
    second.onClick()
  }
  expect(onShowLinear).toHaveBeenCalledWith(own[1])
})

test('the reference item is dropped where an own target is already on it', () => {
  const items = nodeLaunchMenuItems({
    own: [target('hg38', 32_540_000)],
    reference,
    highlight: undefined,
    onShowLinear: () => {},
  })
  expect(labels(items)).toEqual(['Open in hg38 — chr6:32,540,001-32,541,000'])
})
