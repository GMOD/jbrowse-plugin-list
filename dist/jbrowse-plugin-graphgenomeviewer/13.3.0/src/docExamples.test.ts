import { readFileSync, readdirSync } from 'node:fs'

import { graphSpecOf } from '@jbrowse/bandage-core/grammar/read'

const PAGES = [
  'README.md',
  ...readdirSync('docs')
    .filter(file => file.endsWith('.md'))
    .map(file => `docs/${file}`),
]

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const isFragment = (text: string) => text.trimStart().startsWith('"')

const parsed = (text: string): unknown =>
  JSON.parse(isFragment(text) ? `{${text}}` : text)

const graphDisplays = (value: unknown) =>
  isRecord(value) && Array.isArray(value.displays)
    ? value.displays
        .filter(isRecord)
        .filter(display => display.type === 'LinearGraphDisplay')
        .map(({ type, displayId, ...spec }) => spec)
    : []

const specsIn = (text: string) => {
  const value = parsed(text)
  const displays = graphDisplays(value)
  return displays.length > 0 || !isFragment(text) ? displays : [value]
}

const specs = PAGES.flatMap(page =>
  [...readFileSync(page, 'utf8').matchAll(/```json\n([\s\S]*?)```/g)].flatMap(
    ([, text = '']) => specsIn(text).map(spec => ({ page, spec })),
  ),
)

test('the docs show graph specs to check', () => {
  expect(specs.length).toBeGreaterThan(2)
})

test.each(specs)(
  "a graph spec $page shows is one core's reader accepts",
  ({ spec }) => {
    expect(() => graphSpecOf(spec)).not.toThrow()
  },
)

// gfa-to-tabix 6.0.0 removed the `alleles` subcommand and `build` no longer
// writes `.alleles.bed.gz`, so a page telling a user to run or expect either
// sends them to an unknown subcommand and a file that never appears
test.each(PAGES)('%s names no gfa-to-tabix alleles step', page => {
  expect(readFileSync(page, 'utf8')).not.toMatch(
    /gfa-to-tabix alleles|\.alleles\.bed\.gz/,
  )
})
