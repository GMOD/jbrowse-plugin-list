import { staleFiles } from '@jbrowse/autogen'

import { GENERATOR, configDocBlocks } from '../scripts/autogen/configDoc.ts'

test('docs/config.md shows the config schemas as they are: run pnpm autogen where it does not', () => {
  expect(staleFiles(configDocBlocks(), GENERATOR)).toEqual([])
})
