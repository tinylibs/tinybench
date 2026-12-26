import { expect, test } from 'vitest'

import { Bench, type Task } from '../src'

test.each([false, true])(
  'reports a clock error while scheduling the next iteration (throws: %s)',
  async throws => {
    const error = new Error('clock unavailable')
    let sampled = false
    const bench = new Bench({
      concurrency: 'task',
      iterations: 2,
      now: () => {
        if (sampled) throw error
        return 0
      },
      threshold: 1,
      throws,
      time: 100,
      warmup: false,
    })
    bench.add('task', () => 1, {
      afterEach: () => {
        sampled = true
      },
    })

    if (throws) await expect(bench.run()).rejects.toBe(error)
    else await bench.run()

    expect(bench.getTask('task')?.result).toMatchObject({
      error,
      state: 'errored',
    })
  }
)

test('concurrency error (sync) - concurrency task', () => {
  const bench = new Bench({
    concurrency: 'task',
    throws: true,
  })

  bench.add('foo', () => 1)

  expect(() => {
    bench.runSync()
  }).toThrow('Cannot use `concurrency` option when using `runSync`')
})

test('concurrency error (sync) - concurrency bench', () => {
  const bench = new Bench({
    concurrency: 'bench',
    throws: true,
  })

  bench.add('foo', () => 1)

  expect(() => {
    bench.runSync()
  }).toThrow('Cannot use `concurrency` option when using `runSync`')
})

test('concurrency error (sync) - task runSync', () => {
  const bench = new Bench({
    concurrency: 'bench',
    throws: true,
  })

  bench.add('foo', () => 1)

  const [task] = bench.tasks as [Task]

  expect(() => {
    task.runSync()
  }).toThrow('Cannot use `concurrency` option when using `runSync`')
})
