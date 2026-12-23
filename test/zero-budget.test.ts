import { expect, test } from 'vitest'

import { Bench } from '../src'

test('zero time and iteration budgets still collect one sample (runSync)', () => {
  let runs = 0
  const bench = new Bench({
    iterations: 0,
    throws: true,
    time: 0,
    warmup: false,
  })
  bench.add('sample', () => {
    runs++
  })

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
    warmup: false,
  })
  bench.add('sample', () => {
    runs++
  })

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
    warmupTime: 0,
  })
  bench.add('sample', () => {
    runs++
  })

  const [task] = bench.runSync()

  expect(runs).toBe(2)
  expect(task?.result.state).toBe('completed')
})
