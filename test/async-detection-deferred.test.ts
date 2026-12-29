import { expect, test } from 'vitest'

import { Bench, type Concurrency } from '../src'

const delay = 20

for (const concurrency of [null, 'bench', 'task'] as Concurrency[]) {
  for (const warmup of [false, true]) {
    test(`promise-returning task relying on beforeAll is awaited (concurrency: ${String(concurrency)}, warmup: ${String(warmup)})`, async () => {
      const bench = new Bench({
        concurrency,
        iterations: 2,
        time: 0,
        warmup,
        warmupIterations: 1,
        warmupTime: 0,
      })
      let client: undefined | { query: () => Promise<void> }
      let settled = 0

      bench.add(
        'query',
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        () => client!.query(),
        {
          afterAll: () => {
            client = undefined
          },
          beforeAll: () => {
            client = {
              query: () =>
                new Promise(resolve => {
                  setTimeout(() => {
                    settled++
                    resolve()
                  }, delay)
                }),
            }
          },
        }
      )
      await bench.run()

      const result = bench.getTask('query')?.result
      expect(result?.state).toBe('completed')
      if (result?.state !== 'completed') return
      expect(settled).toBe(warmup ? 3 : 2)
      // Timers may fire up to 1 ms early.
      expect(result.latency.min).toBeGreaterThanOrEqual(delay - 1)
    })
  }
}

test('sync task relying on beforeAll is still measured', async () => {
  const bench = new Bench({ iterations: 2, time: 0, warmup: false })
  let values: number[] | undefined

  bench.add(
    'sort',
    () => {
      // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
      values!.sort()
    },
    {
      beforeAll: () => {
        values = [2, 1]
      },
    }
  )
  await bench.run()

  expect(bench.getTask('sort')?.result.state).toBe('completed')
  expect(values).toStrictEqual([1, 2])
})

test('overriddenDuration of a promise-returning task relying on beforeAll is used', async () => {
  const bench = new Bench({ iterations: 2, time: 0, warmup: false })
  let overriddenDuration: number | undefined

  bench.add(
    'foo',
    () => {
      if (overriddenDuration === undefined) throw new Error('not ready')
      return Promise.resolve({ overriddenDuration })
    },
    {
      beforeAll: () => {
        overriddenDuration = 42
      },
    }
  )
  await bench.run()

  const result = bench.getTask('foo')?.result
  expect(result?.state).toBe('completed')
  if (result?.state !== 'completed') return
  expect(result.latency.mean).toBe(42)
})

test('runSync still rejects a promise-returning task relying on beforeAll', () => {
  const bench = new Bench({ iterations: 1, time: 0, warmup: false })
  let ready = false

  bench.add(
    'foo',
    () => {
      if (!ready) throw new Error('not ready')
      return Promise.resolve()
    },
    {
      beforeAll: () => {
        ready = true
      },
    }
  )
  bench.runSync()

  const result = bench.getTask('foo')?.result
  expect(result?.state).toBe('errored')
  if (result?.state !== 'errored') return
  expect(result.error.message).toContain('must be sync when using `runSync()`')
})
