import { DEFAULT_NODE_SIZE, nodeSizeOf, sizeOf, sizeUnstated } from './nodeSize'

test('a number is a uniform thickness, an object scales by its field', () => {
  expect(nodeSizeOf(9)).toEqual({ width: 'uniform', px: 9, links: 'uniform' })
  expect(nodeSizeOf({ field: 'depth', value: 4 })).toEqual({
    width: 'depth',
    px: 4,
    links: 'uniform',
  })
  expect(nodeSizeOf(undefined)).toEqual({
    width: 'walks',
    px: 6,
    links: 'walks',
  })
  expect(nodeSizeOf({ field: 'walks', value: 6, links: 'walks' })).toEqual({
    width: 'walks',
    px: 6,
    links: 'walks',
  })
  expect(nodeSizeOf({ value: 5, links: 'walks' })).toEqual({
    width: 'uniform',
    px: 5,
    links: 'walks',
  })
})

test.each([
  ['walks', 'walks'],
  ['walks', 'uniform'],
  ['depth', 'uniform'],
  ['uniform', 'uniform'],
  ['depth', 'walks'],
  ['uniform', 'walks'],
  ['frequency', 'uniform'],
] as const)('nodes %s, links %s survive the trip', (width, links) => {
  const size = { width, px: 5, links }
  expect(nodeSizeOf(sizeOf(size))).toEqual(size)
})

test('a size states nothing where it is unset or spells the default in any form', () => {
  expect(sizeUnstated(undefined)).toBe(true)
  expect(sizeUnstated(DEFAULT_NODE_SIZE)).toBe(true)
  expect(sizeUnstated({ links: 'walks', value: 6, field: 'walks' })).toBe(true)
  expect(sizeUnstated(6)).toBe(false)
  expect(sizeUnstated({ field: 'depth', value: 6 })).toBe(false)
  expect(sizeUnstated({ field: 'walks', value: 8, links: 'walks' })).toBe(false)
})
