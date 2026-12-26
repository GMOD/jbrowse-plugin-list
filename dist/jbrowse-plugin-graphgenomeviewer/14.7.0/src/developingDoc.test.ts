import { readFileSync, readdirSync } from 'node:fs'

const sorted = (names: Iterable<string>) => [...names].toSorted()

test('DEVELOPING.md has a row for every end-to-end suite in test/, and for no other', () => {
  expect(
    sorted(
      [
        ...readFileSync('DEVELOPING.md', 'utf8').matchAll(
          /^\| `(\w+\.test\.ts)`/gm,
        ),
      ].map(([, suite = '']) => suite),
    ),
  ).toEqual(sorted(readdirSync('test').filter(f => f.endsWith('.test.ts'))))
})
