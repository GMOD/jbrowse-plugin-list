import { inViewReference, withViewHalo } from './viewHalo'

const piece = { bp0: 1000, bp1: 2000, x0: 0, y0: 0, x1: 10, y1: 20 }

test('a piece of the drawn reference is cut to the view, its ends where those bp lie along it', () => {
  expect(inViewReference([piece], { start: 1250, end: 1500 })).toEqual([
    { bp0: 1250, bp1: 1500, x0: 2.5, y0: 5, x1: 5, y1: 10 },
  ])
  expect(inViewReference([piece], { start: 0, end: 5000 })).toEqual([piece])
  expect(inViewReference([piece], { start: 2000, end: 3000 })).toEqual([])
})

test('the key gains one line among the marks, after the thicknesses', () => {
  const key = withViewHalo([
    { id: 'node-width', entries: [{ key: 'w', text: 'w' }] },
    { id: 'too-small', entries: [{ key: 't', text: 't' }] },
  ])
  expect(key.map(s => s.id)).toEqual(['node-width', 'halo', 'too-small'])
  expect(key[1]!.entries.map(e => e.text)).toEqual(['shaded: in view'])
})
