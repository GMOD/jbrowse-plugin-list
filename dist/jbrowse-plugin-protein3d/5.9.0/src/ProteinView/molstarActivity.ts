interface Subscribable<T> {
  subscribe: (next: (value: T) => void) => { unsubscribe: () => void }
}

/** The part of a Mol* plugin its own task toast reads */
export interface MolstarActivitySource {
  events: {
    task: {
      progress: Subscribable<{ id: number; level: string }>
      finished: Subscribable<{ id: number }>
    }
  }
  canvas3d?: { commitQueueSize: Subscribable<number> }
}

/**
 * Says whether Mol* is still working, as its toast over the canvas does: a
 * task it has reported, which it does once one has run 250 ms, or renderables
 * still to commit to the canvas. Returns the unsubscribe.
 */
export function watchMolstarActivity(
  plugin: MolstarActivitySource,
  onChange: (busy: boolean) => void,
) {
  const tasks = new Set<number>()
  let queued = 0
  let busy = false
  const update = () => {
    const now = tasks.size > 0 || queued > 0
    if (now !== busy) {
      busy = now
      onChange(now)
    }
  }
  const subscriptions = [
    plugin.events.task.progress.subscribe(({ id, level }) => {
      if (level === 'background') {
        tasks.add(id)
        update()
      }
    }),
    plugin.events.task.finished.subscribe(({ id }) => {
      tasks.delete(id)
      update()
    }),
    plugin.canvas3d?.commitQueueSize.subscribe(size => {
      queued = size
      update()
    }),
  ]
  return () => {
    for (const subscription of subscriptions) {
      subscription?.unsubscribe()
    }
  }
}
