import { fireEvent, render, screen } from '@testing-library/react'

import ChooseSamplesDialog from './ChooseSamplesDialog'
import ChooseWalksDialog from './ChooseWalksDialog'

test('samples picked that this cut holds no walk of are listed, and kept on confirm', () => {
  const setWalkRowSamples = vi.fn()
  render(
    <ChooseSamplesDialog
      model={{
        walkRowSampleChoices: { samples: ['HG002', 'HG005'], disagreeing: [] },
        walkRowSamples: ['HG005', 'HG002#1', 'NA19240'],
        setWalkRowSamples,
      }}
      onClose={() => {}}
    />,
  )
  for (const name of ['HG005', 'HG002#1', 'NA19240']) {
    expect(screen.getByRole('button', { name })).toBeTruthy()
  }
  fireEvent.click(screen.getByText('Show these samples'))
  expect(setWalkRowSamples).toHaveBeenCalledWith([
    'HG005',
    'HG002#1',
    'NA19240',
  ])
})

test('the walks dialog lists only the walks of this cut, the others lifted being kept without it', () => {
  const liftAmongChoices = vi.fn()
  render(
    <ChooseWalksDialog
      model={{
        walkChoices: [{ name: 'HG002#1#chr6' }] as never,
        walkLayers: [
          { walk: 'HG002#1#chr6' },
          { walk: 'NA19240#1#chr6' },
        ] as never,
        walkLabel: (name: string) => name,
        liftAmongChoices,
      }}
      onClose={() => {}}
    />,
  )
  fireEvent.click(screen.getByText('Highlight these'))
  expect(liftAmongChoices).toHaveBeenCalledWith(['HG002#1#chr6'])
})

test('a cut that lands while the dialog is open changes the samples it offers', () => {
  const dialog = (samples: string[]) => (
    <ChooseSamplesDialog
      model={{
        walkRowSampleChoices: { samples, disagreeing: [] },
        walkRowSamples: ['NA19240'],
        setWalkRowSamples: () => {},
      }}
      onClose={() => {}}
    />
  )
  const { rerender } = render(dialog(['HG002']))
  rerender(dialog(['HG002', 'HG005']))
  fireEvent.mouseDown(screen.getByRole('combobox'))
  expect(screen.getAllByRole('option').map(o => o.textContent)).toEqual([
    'HG002',
    'HG005',
    'NA19240',
  ])
})
