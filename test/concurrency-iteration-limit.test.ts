import { expect, test } from 'vitest'

import { Bench } from '../src'
import { asyncSleep } from './utils'

test('iteration limit not exceeded with task concurrency', async () => {
  const bench = new Bench({
    concurrency: 'task',
    iterations: 10,
    threshold: 3,
    time: 10000,
    warmup: false,
  })

  let callCount = 0

  bench.add('task', async () => {
    callCount++
    await asyncSleep(5)
  })

  await bench.run()

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('completed')
  if (task.result.state !== 'completed') return

  expect(callCount).toBe(10)
  expect(task.runs).toBe(10)
  expect(task.result.latency.samplesCount).toBe(10)
})

test('iteration limit not exceeded with high concurrency', async () => {
  const bench = new Bench({
    concurrency: 'task',
    iterations: 100,
    threshold: 10,
    time: 10000,
    warmup: false,
  })

  let callCount = 0

  bench.add('fast-task', async () => {
    callCount++
    await asyncSleep(1)
  })

  await bench.run()

  const task = bench.getTask('fast-task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('completed')
  if (task.result.state !== 'completed') return

  expect(callCount).toBe(100)
  expect(task.runs).toBe(100)
  expect(task.result.latency.samplesCount).toBe(100)
})

test('iteration limit edge case - limit equals threshold', async () => {
  const bench = new Bench({
    concurrency: 'task',
    iterations: 5,
    threshold: 5,
    time: 10000,
    warmup: false,
  })

  let callCount = 0

  bench.add('task', async () => {
    callCount++
    await asyncSleep(10)
  })

  await bench.run()

  const task = bench.getTask('task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('completed')
  if (task.result.state !== 'completed') return

  expect(callCount).toBe(5)
  expect(task.runs).toBe(5)
})

test('iteration limit with very fast tasks', async () => {
  const bench = new Bench({
    concurrency: 'task',
    iterations: 20,
    threshold: 4,
    time: 10000,
    warmup: false,
  })

  const callTimestamps: number[] = []

  // eslint-disable-next-line @typescript-eslint/require-await
  bench.add('instant-task', async () => {
    callTimestamps.push(Date.now())
  })

  await bench.run()

  const task = bench.getTask('instant-task')

  expect(task).toBeDefined()
  if (!task) return

  expect(task.result.state).toBe('completed')
  if (task.result.state !== 'completed') return

  expect(callTimestamps.length).toBe(20)
  expect(task.runs).toBe(20)
})

test.each([-1, 0, 0.5, Number.NaN])(
  'rejects invalid threshold %s before normalization',
  async threshold => {
    const bench = new Bench({
      concurrency: 'task',
      iterations: 1,
      threshold,
      time: 10000,
      warmup: false,
    })
    bench.add('task', async () => {
      await asyncSleep(1)
    })
    await bench.run()
    const task = bench.getTask('task')
    expect(task?.result.state).toBe('errored')
    if (task?.result.state !== 'errored') return
    expect(task.result.error.message).toMatch(
      /`threshold` must be a positive safe integer or Infinity/
    )
  }
)

test('names warmupIterations in warmup diagnostics', async () => {
  const bench = new Bench({
    concurrency: 'task',
    iterations: 1,
    threshold: 2,
    time: 10000,
    warmupIterations: Number.NaN,
  })
  bench.add('task', async () => {
    await asyncSleep(1)
  })
  await bench.run()
  const task = bench.getTask('task')
  expect(task?.result.state).toBe('errored')
  if (task?.result.state !== 'errored') return
  expect(task.result.error.message).toMatch(/`warmupIterations`/)
})

test('already-aborted bench stays aborted despite invalid options', async () => {
  const controller = new AbortController()
  controller.abort()
  const bench = new Bench({
    concurrency: 'task',
    iterations: 0,
    signal: controller.signal,
    threshold: 2 ** 32,
    time: 10000,
    warmup: false,
  })
  bench.add('task', async () => {
    await asyncSleep(1)
  })
  await bench.run()
  expect(bench.getTask('task')?.result.state).toBe('aborted')
})

test('setup-time abort with suppressed listener stays aborted', async () => {
  const controller = new AbortController()
  // Registered before the task's own abort listener, so this
  // suppresses it and the aborted flag would otherwise stay false.
  controller.signal.addEventListener('abort', event => {
    event.stopImmediatePropagation()
  })
  const bench = new Bench({
    concurrency: 'task',
    iterations: 1,
    setup: () => {
      controller.abort()
    },
    signal: controller.signal,
    threshold: 0,
    throws: true,
    time: 10000,
    warmup: false,
  })
  bench.add('task', async () => {
    await asyncSleep(1)
  })
  await bench.run()
  expect(bench.getTask('task')?.result.state).toBe('aborted')
})

test('setup-time task-level abort with suppressed listener stays aborted', async () => {
  const controller = new AbortController()
  controller.signal.addEventListener('abort', event => {
    event.stopImmediatePropagation()
  })
  const bench = new Bench({
    concurrency: 'task',
    iterations: 1,
    setup: () => {
      controller.abort()
    },
    threshold: 0,
    throws: true,
    time: 10000,
    warmup: false,
  })
  bench.add(
    'task',
    async () => {
      await asyncSleep(1)
    },
    { signal: controller.signal }
  )
  await bench.run()
  expect(bench.getTask('task')?.result.state).toBe('aborted')
})

test.each(['run', 'warmup'] as const)(
  'timestamp getter cancellation wins over threshold validation during %s',
  async mode => {
    const controller = new AbortController()
    let armed = false
    let calls = 0
    const bench = new Bench({
      concurrency: 'task',
      iterations: 1,
      setup: () => {
        armed = true
      },
      signal: controller.signal,
      threshold: 0,
      throws: true,
      time: 0,
      timestampProvider: {
        get fn () {
          if (armed) controller.abort()
          return () => 0
        },
        fromMs: value => value,
        name: 'custom',
        toMs: Number,
      },
      warmup: false,
      warmupIterations: 1,
      warmupTime: 0,
    })
    bench.add(
      'task',
      () => {
        calls++
      },
      { async: false }
    )
    const task = bench.getTask('task')
    if (!task) return expect.unreachable()

    if (mode === 'run') await bench.run()
    else await task.warmup()

    expect(controller.signal.aborted).toBe(true)
    expect(task.result.state).toBe('aborted')
    expect(calls).toBe(0)
  }
)
