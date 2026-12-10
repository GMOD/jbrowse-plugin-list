import { fireEvent, render, screen } from '@testing-library/react'

import GraphGenomeView from './GraphGenomeView'

import type { GraphGenomeViewModel } from '../viewModel'

// A canvas needs a rendering backend jsdom has none of
vi.mock('./GraphCanvas', () => ({ default: () => <div>canvas</div> }))
vi.mock('@jbrowse/core/util', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  getEnv: () => ({ pluginManager: { rootModel: undefined } }),
}))

function view(state: Partial<GraphGenomeViewModel>) {
  const model = {
    hasGraph: false,
    isLoading: false,
    loadCanceled: false,
    canRetryLoad: false,
    statusMessage: '',
    error: undefined,
    cancelLoad: vi.fn(),
    retryLoad: vi.fn(),
    graphTracks: [],
    ...state,
  }
  render(<GraphGenomeView model={model as unknown as GraphGenomeViewModel} />)
  return model
}

function importFormHidden() {
  return screen.getByTestId('graph-import-form').closest('[hidden]') !== null
}

test('a view with nothing to load offers the import form', () => {
  view({})
  expect(screen.queryByTestId('graph-genome-loading')).toBeNull()
  expect(importFormHidden()).toBe(false)
})

test('a view fetching its first graph shows the loading state instead', () => {
  const model = view({
    isLoading: true,
    canCancelLoad: true,
    statusMessage: 'Fetching subgraph',
  })
  expect(screen.getByTestId('graph-genome-loading').textContent).toContain(
    'Fetching subgraph',
  )
  expect(importFormHidden()).toBe(true)

  fireEvent.click(screen.getByTestId('graph-genome-cancel'))
  expect(model.cancelLoad).toHaveBeenCalled()
})

test('a restored view waiting on its assembly shows loading, not the form', () => {
  view({ canRetryLoad: true })
  expect(screen.getByTestId('graph-genome-loading')).toBeTruthy()
  expect(screen.queryByTestId('graph-import-form')).toBeNull()
  expect(screen.queryByTestId('graph-genome-cancel')).toBeNull()
})

test('a launched view whose cut failed offers a retry, not the import form', () => {
  const model = view({
    canRetryLoad: true,
    error: new Error('Region too large'),
  })
  expect(screen.getByText(/Region too large/)).toBeTruthy()
  expect(screen.queryByTestId('graph-import-form')).toBeNull()

  fireEvent.click(screen.getByTestId('reload_button'))
  expect(model.retryLoad).toHaveBeenCalled()
})

test('a launched view whose load was canceled offers a retry', () => {
  const model = view({ canRetryLoad: true, loadCanceled: true })
  expect(screen.getByTestId('graph-genome-load-canceled')).toBeTruthy()

  fireEvent.click(screen.getByTestId('graph-genome-retry'))
  expect(model.retryLoad).toHaveBeenCalled()
})

test('a canceled import goes back to the form', () => {
  view({ loadCanceled: true })
  expect(screen.queryByTestId('graph-genome-load-canceled')).toBeNull()
  expect(importFormHidden()).toBe(false)
})

test('a reload over a drawn graph keeps the canvas', () => {
  view({ hasGraph: true, isLoading: true })
  expect(screen.getByText('canvas')).toBeTruthy()
  expect(screen.queryByTestId('graph-genome-loading')).toBeNull()
})
