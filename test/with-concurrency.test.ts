import { getEventListeners } from 'node:events'
import { expect, test } from 'vitest'

import { performanceNowTimestampProvider } from '../src/timestamp'
import { hrtimeNow, withConcurrency } from '../src/utils'
import { asyncSleep } from './utils'

test.each(['completed', 'errored', 'aborted'])(
  'removes all abort listeners after a %s run',
  async state => {
    const first = new AbortController()
    const second = new AbortController()
    const failure = new Error('failure')
    const run = withConcurrency({
      fn: async () => {
        await Promise.resolve()
        if (state === 'errored') throw failure
        if (state === 'aborted') second.abort()
        return 1
      },
      iterations: 1,
      limit: 1,
      signal: [first.signal, second.signal],
    })

    if (state === 'errored') await expect(run).rejects.toBe(failure)
    else expect(await run).toEqual(state === 'aborted' ? [] : [1])

    expect(getEventListeners(first.signal, 'abort')).toEqual([])
    expect(getEventListeners(second.signal, 'abort')).toEqual([])
  }
)

test('removes listeners when the caller mutates the signal array', async () => {
  const controllers = [new AbortController(), new AbortController()]
  const signals = controllers.map(controller => controller.signal)
  const run = withConcurrency({
    fn: async () => {
      await Promise.resolve()
      return 1
    },
    iterations: 1,
    limit: 1,
    signal: signals,
  })

  signals.length = 0

  expect(await run).toEqual([1])
  for (const controller of controllers) {
    expect(getEventListeners(controller.signal, 'abort')).toEqual([])
  }
})

test.each([0, 1])('does not add listeners when signal %i was aborted', async index => {
  const controllers = [new AbortController(), new AbortController()]
  controllers[index]?.abort()
  let calls = 0
  const results = await withConcurrency({
    fn: async () => {
      calls++
      await Promise.resolve()
    },
    iterations: 1,
    limit: 1,
    signal: controllers.map(controller => controller.signal),
  })

  expect(results).toEqual([])
  expect(calls).toBe(0)
  for (const controller of controllers) {
    expect(getEventListeners(controller.signal, 'abort')).toEqual([])
  }
})

test.each(['completed', 'errored', 'aborted'])(
  'removes its abort listener after a %s run',
  async state => {
    const controller = new AbortController()
    const failure = new Error('failure')
    const runs = state === 'aborted' ? 1 : 3

    for (let i = 0; i < runs; i++) {
      const run = withConcurrency({
        fn: async () => {
          await Promise.resolve()
          if (state === 'errored') throw failure
          if (state === 'aborted') controller.abort()
          return i
        },
        iterations: 1,
        limit: 1,
        signal: controller.signal,
      })
      if (state === 'errored') await expect(run).rejects.toBe(failure)
      else expect(await run).toEqual(state === 'aborted' ? [] : [i])

      expect(getEventListeners(controller.signal, 'abort')).toEqual([])
    }
  }
)

test.each(['fn', 'fromMs'])(
  'removes its abort listener when timestamp %s throws during initialization',
  async method => {
    const controller = new AbortController()
    const failure = new Error('timestamp failure')
    let calls = 0

    await expect(
      withConcurrency({
        fn: async () => {
          calls++
          await Promise.resolve()
        },
        iterations: 1,
        limit: 1,
        signal: controller.signal,
        time: 1,
        timestampProvider: {
          ...performanceNowTimestampProvider,
          [method]: () => { throw failure },
        },
      })
    ).rejects.toBe(failure)

    expect(calls).toBe(0)
    expect(getEventListeners(controller.signal, 'abort')).toEqual([])
  }
)

test('runs all iterations with limited concurrency', async () => {
  let runs = 0
  const fn = async () => {
    runs++
    await asyncSleep(10)
    return runs
  }

  const result = await withConcurrency({
    fn,
    iterations: 20,
    limit: 5,
  })

  expect(result.length).toBe(20)
  expect(runs).toBe(20)
})

test('respects concurrency limit (no oversubscription)', async () => {
  let active = 0
  let peak = 0

  const fn = async () => {
    active++
    peak = Math.max(peak, active)
    await asyncSleep(10)
    active--
  }

  await withConcurrency({
    fn,
    iterations: 50,
    limit: 4,
  })

  expect(peak).toBeLessThanOrEqual(4)
})

test('stops after time limit even with unlimited iterations', async () => {
  const start = hrtimeNow()
  let calls = 0
  await withConcurrency({
    fn: async () => {
      calls++
      await asyncSleep(5)
    },
    iterations: 0,
    limit: 10,
    time: 50,
  })
  const elapsed = hrtimeNow() - start
  expect(elapsed).toBeGreaterThanOrEqual(50)
  expect(calls).toBeGreaterThan(0)
})

test('stops scheduling when an abort listener is suppressed', async () => {
  const controller = new AbortController()
  controller.signal.addEventListener('abort', event => {
    event.stopImmediatePropagation()
  })
  let calls = 0

  const results = await withConcurrency({
    fn: async () => {
      calls++
      controller.abort()
      await Promise.resolve()
      return calls
    },
    iterations: 10,
    limit: 1,
    signal: controller.signal,
  })

  expect(calls).toBe(1)
  expect(results).toEqual([])
})

test('aborts cleanly when signal is triggered', async () => {
  const controller = new AbortController()
  let calls = 0

  const fn = async () => {
    calls++
    await asyncSleep(20)
  }

  const promise = withConcurrency({
    fn,
    iterations: 100,
    limit: 5,
    signal: controller.signal,
  })

  setTimeout(() => {
    controller.abort()
  }, 30)

  const result = await promise
  expect(Array.isArray(result)).toBe(true)

  expect(calls).toBeGreaterThan(0)
})

test('throws on error and stops other workers', async () => {
  let calls = 0
  const fn = async () => {
    calls++
    if (calls === 5) throw new Error('Boom')
    await asyncSleep(5)
  }

  await expect(
    withConcurrency({
      fn,
      iterations: 100,
      limit: 10,
    })
  ).rejects.toThrow(/Boom/)

  expect(calls).toBeGreaterThanOrEqual(5)
  expect(calls).toBeLessThan(100)
})

test('runs exact number of iterations', async () => {
  let runs = 0
  await withConcurrency({
    fn: async () => {
      runs++
      await asyncSleep(2)
    },
    iterations: 30,
    limit: 10,
  })
  expect(runs).toBe(30)
})

test('limit equals iterations', async () => {
  let active = 0
  let peak = 0
  await withConcurrency({
    fn: async () => {
      active++
      peak = Math.max(peak, active)
      await asyncSleep(5)
      active--
    },
    iterations: 8,
    limit: 8,
  })
  expect(peak).toBeLessThanOrEqual(8)
})

test('limit greater than iterations', async () => {
  let runs = 0
  await withConcurrency({
    fn: async () => {
      runs++
      await asyncSleep(3)
    },
    iterations: 5,
    limit: 10,
  })
  expect(runs).toBe(5)
})

test('limit equals zero', async () => {
  const result = await withConcurrency({
    fn: async () => 1, // eslint-disable-line @typescript-eslint/require-await
    iterations: 0,
    limit: 0,
    time: 10,
  })
  expect(Array.isArray(result)).toBe(true)
})

test('time limit stops unlimited iterations', async () => {
  let runs = 0
  const start = hrtimeNow()
  await withConcurrency({
    fn: async () => {
      runs++
      await asyncSleep(3)
    },
    iterations: 0,
    limit: 5,
    time: 50,
  })
  const elapsed = hrtimeNow() - start
  expect(elapsed).toBeGreaterThanOrEqual(50)
  expect(runs).toBeGreaterThan(0)
})

test('abort signal before start returns immediately', async () => {
  const controller = new AbortController()
  controller.abort()
  const result = await withConcurrency({
    fn: async () => 1, // eslint-disable-line @typescript-eslint/require-await
    iterations: 100,
    limit: 10,
    signal: controller.signal,
  })
  expect(result).toEqual([])
})

test('abort during execution stops new tasks', async () => {
  const controller = new AbortController()
  let calls = 0
  const fn = async () => {
    calls++
    await asyncSleep(15)
  }
  const promise = withConcurrency({
    fn,
    iterations: 1000,
    limit: 10,
    signal: controller.signal,
  })
  setTimeout(() => {
    controller.abort()
  }, 25)
  const result = await promise
  expect(Array.isArray(result)).toBe(true)
  expect(calls).toBeGreaterThan(0)
  expect(calls).toBeLessThan(1000)
})

test('throws AggregateError when multiple errors occur', async () => {
  let count = 0
  const fn = async () => {
    count++
    if (count % 2 === 0) throw new Error('even')
    await asyncSleep(2)
  }
  await expect(
    withConcurrency({
      fn,
      iterations: 10,
      limit: 5,
    })
  ).rejects.toThrow(AggregateError)
})

test('throws single error correctly', async () => {
  let count = 0
  // eslint-disable-next-line @typescript-eslint/require-await
  const fn = async () => {
    count++
    if (count === 3) throw new Error('boom')
  }
  await expect(
    withConcurrency({
      fn,
      iterations: 5,
      limit: 2,
    })
  ).rejects.toThrow('boom')
})

test('result values are collected correctly', async () => {
  const fn = async () => {
    await asyncSleep(Math.random() * 5)
    return 42
  }
  const results = await withConcurrency({
    fn,
    iterations: 10,
    limit: 3,
  })
  expect(results.every(v => v === 42)).toBe(true)
})

test('works with synchronous function returning immediately', async () => {
  const fn = () => 99
  const results = await withConcurrency({
    // @ts-expect-error testing sync function
    fn,
    iterations: 7,
    limit: 3,
  })
  expect(results.length).toBe(7)
  expect(results[0]).toBe(99)
})

test('stress test: random delays and concurrency', async () => {
  for (let i = 0; i < 50; i++) {
    let runs = 0
    await withConcurrency({
      fn: async () => {
        runs++
        await asyncSleep(Math.random() * 5)
      },
      iterations: 20,
      limit: 5,
    })
    expect(runs).toBe(20)
  }
})

test('high concurrency stability', async () => {
  let runs = 0
  await withConcurrency({
    fn: async () => {
      runs++
      await asyncSleep(1)
    },
    iterations: 200,
    limit: 50,
  })
  expect(runs).toBe(200)
})

test('handles long-running tasks correctly', async () => {
  const start = hrtimeNow()
  await withConcurrency({
    fn: async () => {
      await asyncSleep(50)
    },
    iterations: 5,
    limit: 2,
  })
  const elapsed = hrtimeNow() - start
  expect(elapsed).toBeGreaterThanOrEqual(100)
})

test('time limit overrides remaining iterations', async () => {
  let count = 0
  await withConcurrency({
    fn: async () => {
      count++
      await asyncSleep(10)
    },
    iterations: 100,
    limit: 10,
    time: 40,
  })
  expect(count).toBeLessThan(100)
})

test.each([
  [{ iterations: 0, limit: Number.POSITIVE_INFINITY }, /worker count/],
  [
    { iterations: Number.POSITIVE_INFINITY, limit: Number.POSITIVE_INFINITY },
    /worker count/,
  ],
  [{ iterations: 2 ** 32, limit: 2 ** 32 }, /worker count/],
  [{ iterations: 0, limit: 2 ** 32 }, /worker count/],
  [{ iterations: 5, limit: Number.NaN }, /`limit`.*non-negative safe integer/],
  [{ iterations: 5, limit: -1 }, /`limit`.*non-negative safe integer/],
  [{ iterations: 5, limit: 0.5 }, /`limit`.*non-negative safe integer/],
  [{ iterations: Number.NaN, limit: 2 }, /`iterations`.*non-negative safe integer/],
  [{ iterations: -1, limit: 2 }, /`iterations`.*non-negative safe integer/],
  [{ iterations: 1.5, limit: 2 }, /`iterations`.*non-negative safe integer/],
])('rejects invalid options %o', async (options, message) => {
  await expect(
    withConcurrency({ fn: () => Promise.resolve(1), ...options })
  ).rejects.toThrow(message)
})

test('rejects iterations above the safe integer range', async () => {
  await expect(
    withConcurrency({
      fn: () => Promise.reject(new Error('worker started before validation')),
      iterations: 2 ** 53 + 2,
      limit: 1,
    })
  ).rejects.toThrow(/`iterations`.*non-negative safe integer/)
})

test('already-aborted signal resolves empty despite invalid options', async () => {
  const controller = new AbortController()
  controller.abort()
  await expect(
    withConcurrency({
      fn: () => Promise.resolve(1),
      iterations: 0,
      limit: 2 ** 32,
      signal: controller.signal,
      timestampProvider: {
        ...performanceNowTimestampProvider,
        get fn (): never {
          throw new Error('timestamp provider read after abort')
        },
      },
    })
  ).resolves.toEqual([])
})

test('uses the public iterations name in diagnostics', async () => {
  await expect(
    withConcurrency({
      fn: () => Promise.resolve(1),
      iterations: Number.NaN,
      iterationsName: '`warmupIterations`',
      limit: 2,
    })
  ).rejects.toThrow(/`warmupIterations`.*non-negative safe integer/)
})

test.each([0, 1])(
  'resolves empty when the timestamp fn getter aborts (time=%i)',
  async time => {
    const controller = new AbortController()
    // Suppress any later abort listener, as in the reported repro.
    controller.signal.addEventListener('abort', event => {
      event.stopImmediatePropagation()
    })
    let calls = 0
    const results = await withConcurrency({
      fn: async () => {
        calls++
        await Promise.resolve()
        return 1
      },
      iterations: 1,
      limit: 1,
      signal: controller.signal,
      time,
      timestampProvider: {
        ...performanceNowTimestampProvider,
        get fn () {
          controller.abort()
          return () => {
            throw new Error('clock called after abort')
          }
        },
      },
    })

    expect(results).toEqual([])
    expect(calls).toBe(0)
  }
)
