import { expect, test } from 'vitest'

import { Bench } from '../src'

test('zero time and iteration budgets still collect one sample (runSync)', () => {
  let runs = 0
  const bench = new Bench({
    iterations: 0,
    throws: true,
    time: 0,
    warmup: false
  })
  // `async: false` skips the async-detection call, which would
  // otherwise invoke the task once before the run.
  bench.add(
    'sample',
    () => {
      runs++
    },
    { async: false }
  )

  const [task] = bench.runSync()

  expect(runs).toBe(1)
  expect(task?.runs).toBe(1)
  expect(task?.result.state).toBe('completed')
  if (task?.result.state === 'completed') {
    expect(task.result.latency.samplesCount).toBe(1)
  }
})

test('zero time and iteration budgets still collect one sample (run)', async () => {
  let runs = 0
  const bench = new Bench({
    iterations: 0,
    throws: true,
    time: 0,
    warmup: false
  })
  // `async: false` skips the async-detection call, which would
  // otherwise invoke the task once before the run.
  bench.add(
    'sample',
    () => {
      runs++
    },
    { async: false }
  )

  const [task] = await bench.run()

  expect(runs).toBe(1)
  expect(task?.runs).toBe(1)
  expect(task?.result.state).toBe('completed')
})

test('zero warmup budgets remain a no-op', () => {
  let runs = 0
  const bench = new Bench({
    iterations: 2,
    throws: true,
    time: 0,
    warmup: true,
    warmupIterations: 0,
    warmupTime: 0
  })
  // `async: false` skips the async-detection call, which would
  // otherwise invoke the task once before the run.
  bench.add(
    'sample',
    () => {
      runs++
    },
    { async: false }
  )

  const [task] = bench.runSync()

  expect(runs).toBe(2)
  expect(task?.result.state).toBe('completed')
})

test.each([
  [{ iterations: Number.NaN, time: 0 }, /`iterations` must be a non-negative number/],
  [{ iterations: -1, time: 0 }, /`iterations` must be a non-negative number/],
  [{ iterations: 0, time: Number.NaN }, /`time` must be a non-negative number/],
  [{ iterations: 0, time: -1 }, /`time` must be a non-negative number/]
])('invalid run budgets are rejected, not coerced (runSync) %o', (options, message) => {
  let runs = 0
  const bench = new Bench({ ...options, warmup: false })
  bench.add(
    'sample',
    () => {
      runs++
    },
    { async: false }
  )

  const [task] = bench.runSync()

  expect(runs).toBe(0)
  expect(task?.result.state).toBe('errored')
  if (task?.result.state === 'errored') {
    expect(task.result.error.message).toMatch(message)
  }
})

test.each([
  [{ iterations: Number.NaN, time: 0 }, /`iterations` must be a non-negative number/],
  [{ iterations: 0, time: -1 }, /`time` must be a non-negative number/]
])('invalid run budgets are rejected, not coerced (run) %o', async (options, message) => {
  let runs = 0
  const bench = new Bench({ ...options, warmup: false })
  bench.add(
    'sample',
    () => {
      runs++
    },
    { async: false }
  )

  const [task] = await bench.run()

  expect(runs).toBe(0)
  expect(task?.result.state).toBe('errored')
  if (task?.result.state === 'errored') {
    expect(task.result.error.message).toMatch(message)
  }
})

test('invalid warmup budgets are rejected', async () => {
  let runs = 0
  const bench = new Bench({
    iterations: 1,
    time: 0,
    warmup: true,
    warmupIterations: Number.NaN,
    warmupTime: 0
  })
  bench.add(
    'sample',
    () => {
      runs++
    },
    { async: false }
  )

  const [task] = await bench.run()

  expect(runs).toBe(0)
  expect(task?.result.state).toBe('errored')
  if (task?.result.state === 'errored') {
    expect(task.result.error.message).toMatch(/`warmupIterations` must be a non-negative number/)
  }
})

test.each(['run', 'runSync'] as const)(
  'abort during setup wins over the one-sample fallback (%s)',
  async (mode) => {
    const controller = new AbortController()
    // Registered before the task's own abort listener, so this
    // suppresses it and the cached aborted flag would stay false.
    controller.signal.addEventListener('abort', (event) => {
      event.stopImmediatePropagation()
    })
    let runs = 0
    const bench = new Bench({
      iterations: 0,
      setup: () => {
        controller.abort()
      },
      signal: controller.signal,
      throws: true,
      time: 0,
      warmup: false
    })
    bench.add(
      'sample',
      () => {
        runs++
      },
      { async: false }
    )

    const [task] = mode === 'run' ? await bench.run() : bench.runSync()

    expect(runs).toBe(0)
    expect(task?.result.state).toBe('aborted')
  }
)

test('a mid-run sequential abort with a suppressed listener still dispatches abort once', () => {
  const controller = new AbortController()
  // Registered before the task's own abort listener, so this
  // suppresses it and the reconciliation must dispatch instead.
  controller.signal.addEventListener('abort', (event) => {
    event.stopImmediatePropagation()
  })
  const events: string[] = []
  let calls = 0
  const bench = new Bench({
    iterations: 3,
    signal: controller.signal,
    throws: true,
    time: 0,
    warmup: false
  })
  bench.add(
    'sample',
    () => {
      calls++
      if (calls === 1) {
        controller.abort()
      }
    },
    { async: false }
  )
  // `bench.add` returns the Bench; listen on the Task itself so this
  // pins the task-level dispatch, not the bench relay.
  const task = bench.getTask('sample')
  expect(task).toBeDefined()
  if (!task) return
  task.addEventListener('abort', () => events.push('abort'))
  task.addEventListener('complete', () => events.push('complete'))

  const [executed] = bench.runSync()

  expect(calls).toBe(1)
  expect(executed?.result.state).toBe('aborted-with-statistics')
  expect(events.filter((event) => event === 'abort')).toHaveLength(1)
  expect(events.indexOf('abort')).toBeLessThan(events.indexOf('complete'))
})

test('an aborted setup does not read the budgets', () => {
  const controller = new AbortController()
  let afterAll = 0
  const bench = new Bench({
    // A hostile budget must not be converted once the signal aborted:
    // cancellation wins, the result stays `aborted`.
    iterations: Symbol('hostile') as unknown as number,
    setup: () => {
      controller.abort()
    },
    signal: controller.signal,
    throws: true,
    time: 1,
    warmup: false
  })
  bench.add('s', () => 1, {
    afterAll: () => {
      afterAll++
    },
    async: false
  })

  const [executed] = bench.runSync()

  expect(executed?.result.state).toBe('aborted')
  expect(afterAll).toBe(1)
})

test('rejects a non-numeric time budget in task mode', async () => {
  const bench = new Bench({
    concurrency: 'task',
    iterations: 3,
    threshold: 1,
    throws: true,
    time: '2' as unknown as number,
    warmup: false
  })
  bench.add('s', () => 1, { async: false })

  // Task-concurrent mode validates budgets up front: an invalid budget
  // rejects the run instead of silently disabling the time limit.
  await expect(bench.run()).rejects.toThrow(/`time` must be a non-negative number/)
})

test.each(['run', 'runSync'] as const)(
  'a negative sample does not reactivate a disabled time budget (%s)',
  async (mode) => {
    // Clock readings 2, 0, 0, 2, ...: the first sample is negative.
    const readings = [2, 0, 0, 2]
    let runs = 0
    const bench = new Bench({
      iterations: 0,
      now: () => readings.shift() ?? 2,
      throws: true,
      time: 0,
      warmup: false
    })
    bench.add(
      'sample',
      () => {
        runs++
      },
      { async: false }
    )

    const [task] = mode === 'run' ? await bench.run() : bench.runSync()

    expect(runs).toBe(1)
    expect(task?.result.state).toBe('completed')
  }
)

test('zero budgets collect one sample from a real async task (run)', async () => {
  let runs = 0
  const bench = new Bench({
    iterations: 0,
    throws: true,
    time: 0,
    warmup: false
  })
  bench.add('sample', async () => {
    runs++
    await Promise.resolve()
  })

  const [task] = await bench.run()

  expect(runs).toBe(1)
  expect(task?.result.state).toBe('completed')
  if (task?.result.state === 'completed') {
    expect(task.result.latency.samplesCount).toBe(1)
  }
})

test('zero warmup budgets remain a no-op (async warmup)', async () => {
  let runs = 0
  const bench = new Bench({
    iterations: 2,
    throws: true,
    time: 0,
    warmup: true,
    warmupIterations: 0,
    warmupTime: 0
  })
  bench.add(
    'sample',
    () => {
      runs++
    },
    { async: false }
  )

  const [task] = await bench.run()

  expect(runs).toBe(2)
  expect(task?.result.state).toBe('completed')
})
