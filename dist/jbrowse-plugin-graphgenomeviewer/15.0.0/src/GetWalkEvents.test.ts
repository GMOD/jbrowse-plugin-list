import { eventsInWindow } from './GetWalkEvents.ts'
import Adapter from './GfaTabixAdapter/GfaTabixAdapter.ts'
import configSchema from './GfaTabixAdapter/configSchema.ts'

// The events fixture walkFiles.test.ts describes: a hole at 4000-6000, a
// 2 kb event at 1000-3000 and three coarse ones at 7000-127000
const prefix = require
  .resolve('./GfaTabixAdapter/test_data/walks8/events.GRCh38.walks.gz')
  .replace(/\.walks\.gz$/, '')

const local = (path: string) => ({
  localPath: path,
  locationType: 'LocalPathLocation',
})

const window = (start: number, end: number) => ({
  refName: 'chr1',
  assemblyName: 'hg38',
  start,
  end,
})

async function rows() {
  const adapter = new Adapter(
    configSchema.create({
      walksLocation: local(`${prefix}.walks.gz`),
      eventsLocation: local(`${prefix}.walks.gz.events.gz`),
      assemblyNameToPanSN: { hg38: 'GRCh38' },
    }),
  )
  return (await adapter.getWalkEvents(window(0, 128_000), {
    level: 'all',
  }))!
}

test("a cut's events are those with both ends inside it, under the walk file's name for the sequence, with the cover rows and holes over it", async () => {
  const all = await rows()
  const cut = eventsInWindow(all, window(500, 4000))
  expect(cut.refName).toBe('GRCh38#0#chr1')
  expect(cut.events.map(e => [e.leavePos, e.rejoinPos])).toEqual([[1000, 3000]])
  expect(cut.cover).toEqual([{ start: 0, end: 127_000, haps: [0, 1, 2] }])
  expect(cut.holes).toEqual([])
  const wide = eventsInWindow(all, window(0, 128_000))
  expect(wide.events).toHaveLength(4)
  expect(wide.holes).toEqual([
    { refName: 'GRCh38#0#chr1', start: 4000, end: 6000 },
  ])
  // an event with an end past the cut is not the cut's
  expect(eventsInWindow(all, window(2000, 128_000)).events).toHaveLength(3)
})
