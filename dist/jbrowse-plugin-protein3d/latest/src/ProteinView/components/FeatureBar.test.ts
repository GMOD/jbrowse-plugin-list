// @vitest-environment jsdom
import { createElement } from 'react'

import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import stateModelFactory from '../model'
import FeatureBar from './FeatureBar'

import type * as JBrowseCoreUtil from '@jbrowse/core/util'

vi.mock('@jbrowse/core/util', async importActual => {
  const actual = await importActual<typeof JBrowseCoreUtil>()
  return { ...actual, getSession: () => ({ hovered: undefined, views: [] }) }
})

const ProteinView = stateModelFactory()

afterEach(() => {
  cleanup()
})

// a feature on residues 3 to 9, on a structure aligned to itself
function renderBar(type: string) {
  const view = ProteinView.create({
    type: 'ProteinView',
    structures: [{ url: 'a.cif' }],
  })
  const model = view.structures[0]!
  model.setStructureData({
    entities: [
      {
        entityId: '1',
        seq: 'MKCAAYLSCFGK',
        seqIds: Array.from({ length: 12 }, (_, i) => i + 1),
        chains: ['A'],
      },
    ],
  })
  render(
    createElement(FeatureBar, {
      layout: {
        feature: {
          type,
          start: 3,
          end: 9,
          description: '',
          uniqueId: 'feature-1',
        },
        structureStart: 2,
        structureEnd: 9,
        alignmentStart: 2,
        alignmentEnd: 8,
        clipped: false,
        lane: 0,
      },
      top: '0%',
      height: '100%',
      selected: false,
      tabStop: true,
      model,
    }),
  )
  return { model, bar: screen.getByRole('button') }
}

test('a disulfide bond lights and selects its two cysteines, not the loop between', () => {
  const { model, bar } = renderBar('Disulfide bond')
  fireEvent.mouseEnter(bar)
  expect(model.hoverLabelSeqIds).toEqual([3, 9])
  fireEvent.click(bar)
  expect(model.clickedStructureRanges).toEqual([
    { start: 2, end: 3 },
    { start: 8, end: 9 },
  ])
})

test('any other feature lights and selects every residue it covers', () => {
  const { model, bar } = renderBar('Domain')
  fireEvent.mouseEnter(bar)
  expect(model.hoverLabelSeqIds).toEqual([3, 4, 5, 6, 7, 8, 9])
  fireEvent.click(bar)
  expect(model.clickedStructureRanges).toEqual([{ start: 2, end: 9 }])
})
