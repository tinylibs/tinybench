import { expect, test } from 'vitest'

import { Bench, type HookMode } from '../src'
import { sleep } from './utils'

test.each([
  ['bench', 'run'],
  ['task', 'run'],
  ['bench', 'warmup'],
  ['task', 'warmup']
])('stops concurrent scheduling on %s abort during %s', async (source, phase) => {
  const benchController = new AbortController()
  const taskController = new AbortController()
  let clockCalls = 0
  let taskCalls = 0
  const bench = new Bench({
    concurrency: 'task',
    iterations: 0,
    now: () => ++clockCalls,
    signal: benchController.signal,
    threshold: 2,
    time: 10000,
    warmup: phase === 'warmup',
    warmupIterations: 0,
    warmupTime: 10000
  })

  bench.add(
    'task',
    async () => {
      taskCalls++
      const controller = source === 'bench' ? benchController : taskController
      controller.abort()
      await Promise.resolve()
    },
    { signal: taskController.signal }
  )

  await bench.run()

  expect(taskCalls).toBe(1)
  expect(clockCalls).toBeLessThan(20)
  expect(bench.getTask('task')?.result.state).toMatch(/^aborted/)
})

test('stops task-concurrent scheduling when an abort listener is suppressed', async () => {
  const controller = new AbortController()
  controller.signal.addEventListener('abort', (event) => {
    event.stopImmediatePropagation()
  })
  const bench = new Bench({
    concurrency: 'task',
    iterations: 10,
    threshold: 1,
    time: 0,
    warmup: false
  })
  let calls = 0

  bench.add(
    'task',
    async () => {
      calls++
      controller.abort()
      await Promise.resolve()
    },
    { signal: controller.signal }
  )

  await bench.run()

  expect(calls).toBe(1)
  expect(bench.getTask('task')?.result.state).toMatch(/^aborted/)
})

test('abort individual task (async)', async () => {
  const controller = new AbortController()
  const bench = new Bench({ iterations: 16, time: 100 })

  bench.add(
    'task1',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 50))
    },
    { signal: controller.signal }
  )

  bench.add('task2', async () => {
    await new Promise((resolve) => setTimeout(resolve, 50))
  })

  controller.abort()

  await bench.run()

  expect(bench.tasks.length).toEqual(2)

  const task1 = bench.getTask('task1')

  expect(task1).toBeDefined()
  if (!task1) return

  expect(task1.result.state).toBe('aborted')
  if (task1.result.state !== 'aborted') return

  expect(task1.runs).toBe(0) // No iterations ran

  const task2 = bench.getTask('task2')

  expect(task2).toBeDefined()
  if (!task2) return

  expect(task2.result.state).toBe('completed')
  if (task2.result.state !== 'completed') return

  expect(task2.runs).toBeGreaterThan(0)
})

test('abort individual task (sync)', () => {
  const controller = new AbortController()
  const bench = new Bench({ iterations: 16, time: 100 })

  bench.add(
    'task1',
    () => {
      sleep(50)
    },
    { signal: controller.signal }
  )

  bench.add('task2', () => {
    sleep(50)
  })

  controller.abort()

  bench.runSync()

  expect(bench.tasks.length).toEqual(2)

  const task1 = bench.getTask('task1')

  expect(task1).toBeDefined()
  if (!task1) return

  expect(task1.result.state).toBe('aborted')
  if (task1.result.state !== 'aborted') return

  expect(task1.runs).toBe(0)

  const task2 = bench.getTask('task2')

  expect(task2).toBeDefined()
  if (!task2) return

  expect(task2.result.state).toBe('completed')
  if (task2.result.state !== 'completed') return

  expect(task2.runs).toBeGreaterThan(0)
})

test('abort task during execution (async)', async () => {
  const controller = new AbortController()
  const bench = new Bench({ iterations: 50, time: 200 })

  bench.add(
    'long-task',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
    },
    { signal: controller.signal }
  )

  setTimeout(() => {
    controller.abort()
  }, 50)

  await bench.run()

  const task = bench.getTask('long-task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('aborted')
  if (task.result.state !== 'aborted') return

  // Should have completed some iterations before abort
  // Note: Due to timing, this might be 0 if abort happens very quickly
  if (task.runs && task.runs > 0) {
    // If any iterations completed, verify not all completed
    expect(task.runs).toBeLessThan(50)
  } else {
    // If no iterations completed, that's also acceptable (abort was very fast)
    expect(task.runs).toBe(0)
  }
})

test('abort event emission (async)', async () => {
  const controller = new AbortController()
  const bench = new Bench({ iterations: 16, time: 100 })

  let taskAborted = false
  let benchAborted = false

  bench.add(
    'task',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    },
    { signal: controller.signal }
  )

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  task.addEventListener('abort', () => {
    taskAborted = true
  })
  bench.addEventListener('abort', () => {
    benchAborted = true
  })

  controller.abort()
  await bench.run()

  expect(taskAborted).toBe(true)
  expect(benchAborted).toBe(true)
})

test.each(['bench', 'task'] as const)(
  'emits abort once when teardown aborts with a suppressed listener (%s)',
  async (source) => {
    const controller = new AbortController()
    controller.signal.addEventListener('abort', (event) => {
      event.stopImmediatePropagation()
    })
    const bench = new Bench({
      concurrency: 'task',
      iterations: 1,
      ...(source === 'bench' ? { signal: controller.signal } : {}),
      teardown: () => {
        controller.abort()
      },
      threshold: 1,
      time: 0,
      warmup: false
    })
    bench.add('task', () => 1, {
      async: false,
      ...(source === 'task' ? { signal: controller.signal } : {})
    })
    const task = bench.getTask('task')
    expect(task).toBeDefined()
    if (!task) return

    let taskAbortEvents = 0
    let benchAbortEvents = 0
    task.addEventListener('abort', () => {
      taskAbortEvents++
    })
    bench.addEventListener('abort', () => {
      benchAbortEvents++
    })

    await bench.run()

    expect(task.result.state).toBe('aborted-with-statistics')
    expect(task.runs).toBe(1)
    expect(taskAbortEvents).toBe(1)
    expect(benchAbortEvents).toBe(1)
  }
)

test('abort signal precedence (async)', async () => {
  const benchController = new AbortController()
  const taskController = new AbortController()
  const bench = new Bench({
    iterations: 16,
    signal: benchController.signal,
    time: 100
  })

  bench.add(
    'task',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    },
    { signal: taskController.signal }
  )

  taskController.abort()

  await bench.run()

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('aborted')
  expect(task.runs).toBe(0)
})

test('abort bench-level signal (async)', async () => {
  const benchController = new AbortController()
  const bench = new Bench({
    iterations: 16,
    signal: benchController.signal,
    time: 100
  })

  bench.add('task1', async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

  bench.add('task2', async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

  benchController.abort()

  await bench.run()

  const task1 = bench.getTask('task1')
  const task2 = bench.getTask('task2')

  expect(task1).toBeDefined()
  if (!task1) return

  expect(task2).toBeDefined()
  if (!task2) return

  expect(task1.result.state).toBe('aborted')
  expect(task1.runs).toBe(0)
  expect(task2.result.state).toBe('aborted')
  expect(task2.runs).toBe(0)
})

test.each(['run', 'runSync'] as const)(
  'skips run setup when a listener suppresses an abort in warmup teardown (%s)',
  async (method) => {
    const controller = new AbortController()
    controller.signal.addEventListener('abort', (event) => {
      event.stopImmediatePropagation()
    })
    const events: ('abort' | HookMode | undefined)[] = []
    const bench = new Bench({
      iterations: 1,
      setup: (_task, mode) => {
        events.push(mode)
      },
      teardown: (_task, mode) => {
        if (mode === 'warmup') controller.abort()
      },
      time: 0,
      warmupIterations: 1,
      warmupTime: 0
    })
    bench.add('task', () => 1, { async: false, signal: controller.signal })
    bench.getTask('task')?.addEventListener('abort', () => {
      events.push('abort')
    })

    const [task] = method === 'run' ? await bench.run() : bench.runSync()

    expect(events).toEqual(['warmup', 'abort'])
    expect(task?.result.state).toBe('aborted')
  }
)

test('abort task during warmup (async)', async () => {
  const controller = new AbortController()
  const bench = new Bench({
    iterations: 16,
    time: 100,
    warmup: true,
    warmupTime: 50
  })

  bench.add(
    'task',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    },
    { signal: controller.signal }
  )

  controller.abort()

  await bench.run()

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('aborted')
  if (task.result.state !== 'aborted') return

  expect(task.runs).toBe(0)
})

test('abort with task concurrency (async)', async () => {
  const controller = new AbortController()
  const bench = new Bench({
    concurrency: 'task',
    iterations: 10,
    threshold: 2,
    time: 50,
    warmupIterations: 0
  })

  bench.add(
    'concurrent-task',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    },
    { signal: controller.signal }
  )

  const run = bench.run()

  setTimeout(() => {
    controller.abort()
  }, 20)

  await run

  const task = bench.getTask('concurrent-task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('aborted')
  if (task.result.state !== 'aborted') return

  // only some iterations should have run
  expect(task.runs).toBeGreaterThan(0)
  expect(task.runs).toBeLessThan(10)
})

test('abort state no signal (async)', async () => {
  const bench = new Bench({ iterations: 16, time: 100 })

  bench.add('task', async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })

  await bench.run()

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('completed')
  if (task.result.state !== 'completed') return

  expect(task.runs).toBeGreaterThan(0)
})

test('abort state with inactive signal (async)', async () => {
  const controller = new AbortController()
  const bench = new Bench({ iterations: 16, time: 100 })

  bench.add(
    'task',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    },
    { signal: controller.signal }
  )

  // don't abort
  await bench.run()

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('completed')
  if (task.result.state !== 'completed') return

  expect(task.runs).toBeGreaterThan(0)
})

test('abort state after completion (async)', async () => {
  const controller = new AbortController()
  const bench = new Bench({ iterations: 16, time: 100 })

  bench.add(
    'task',
    async () => {
      await new Promise((resolve) => setTimeout(resolve, 10))
    },
    { signal: controller.signal }
  )

  await bench.run()

  // Abort after run completes
  controller.abort()

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('completed')
  if (task.result.state !== 'completed') return

  expect(task.runs).toBeGreaterThan(0)
})
