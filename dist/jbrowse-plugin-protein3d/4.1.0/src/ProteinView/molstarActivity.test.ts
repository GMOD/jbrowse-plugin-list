import { BehaviorSubject, Subject } from 'rxjs'
import { expect, test } from 'vitest'

import { watchMolstarActivity } from './molstarActivity'

function plugin() {
  return {
    events: {
      task: {
        progress: new Subject<{ id: number; level: string }>(),
        finished: new Subject<{ id: number }>(),
      },
    },
    canvas3d: { commitQueueSize: new BehaviorSubject(0) },
  }
}

function watched(source: ReturnType<typeof plugin>) {
  const seen: boolean[] = []
  const stop = watchMolstarActivity(source, busy => seen.push(busy))
  return { seen, stop }
}

test('a task Mol* reports is work until it finishes', () => {
  const source = plugin()
  const { seen } = watched(source)
  source.events.task.progress.next({ id: 1, level: 'background' })
  source.events.task.progress.next({ id: 1, level: 'background' })
  expect(seen).toEqual([true])
  source.events.task.finished.next({ id: 1 })
  expect(seen).toEqual([true, false])
})

test('a task too short for Mol* to report is not work', () => {
  const source = plugin()
  const { seen } = watched(source)
  source.events.task.progress.next({ id: 1, level: 'none' })
  source.events.task.finished.next({ id: 1 })
  expect(seen).toEqual([])
})

test('work lasts until every task and the render queue are done', () => {
  const source = plugin()
  const { seen } = watched(source)
  source.events.task.progress.next({ id: 1, level: 'background' })
  source.events.task.progress.next({ id: 2, level: 'background' })
  source.canvas3d.commitQueueSize.next(12)
  source.events.task.finished.next({ id: 1 })
  source.events.task.finished.next({ id: 2 })
  expect(seen).toEqual([true])
  source.canvas3d.commitQueueSize.next(0)
  expect(seen).toEqual([true, false])
})

test('a plugin without a canvas reports its tasks', () => {
  const { events } = plugin()
  const seen: boolean[] = []
  watchMolstarActivity({ events }, busy => seen.push(busy))
  events.task.progress.next({ id: 1, level: 'background' })
  expect(seen).toEqual([true])
})

test('nothing is heard after the unsubscribe', () => {
  const source = plugin()
  const { seen, stop } = watched(source)
  stop()
  source.events.task.progress.next({ id: 1, level: 'background' })
  source.canvas3d.commitQueueSize.next(3)
  expect(seen).toEqual([])
})
