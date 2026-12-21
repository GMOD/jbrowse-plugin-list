import React from 'react'

// @vitest-environment jsdom
import { SimpleFeature } from '@jbrowse/core/util'
import { render } from '@testing-library/react'
import { afterEach, expect, test, vi } from 'vitest'

import ProteinViewActions from './ProteinViewActions'

import type * as LaunchViewUtils from '../utils/launchViewUtils'
import type { AbstractSessionModel } from '@jbrowse/core/util'

const seen = vi.hoisted(() => ({ sideBySide: [] as unknown[] }))

vi.mock('../utils/launchViewUtils', async importActual => {
  const actual = await importActual<typeof LaunchViewUtils>()
  return {
    ...actual,
    getConditionalProteinLaunches: (
      args: Parameters<typeof actual.getConditionalProteinLaunches>[0],
    ) => {
      seen.sideBySide.push(args.sideBySide)
      return actual.getConditionalProteinLaunches(args)
    },
  }
})

afterEach(() => {
  seen.sideBySide.length = 0
})

function renderActions(sideBySide: boolean) {
  render(
    React.createElement(ProteinViewActions, {
      handleClose: () => {},
      ready: true,
      ready1D: true,
      uniprotId: 'P04637',
      sources: [],
      feature: new SimpleFeature({
        uniqueId: 'g',
        refName: 'chr17',
        start: 0,
        end: 10,
      }),
      view: { id: 'genome', assemblyNames: ['hg38'] } as never,
      session: {
        addTemporaryAssembly: () => {},
      } as unknown as AbstractSessionModel,
      sideBySide,
    }),
  )
}

// The dialog's checkbox must reach the 1D launch it builds, as it does the 3D
// one: dropping the prop here left every unit test green
test.each([true, false])(
  'the dialog hands its sideBySide box (%s) to the 1D launch',
  box => {
    renderActions(box)
    expect(seen.sideBySide.at(-1)).toBe(box)
  },
)
