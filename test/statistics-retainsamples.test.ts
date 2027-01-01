import { expect, test } from 'vitest'

import type { BenchOptions, FnOptions } from '../src'

import { Bench } from '../src'

test.each([
  [
    'statistics retainSamples default is false',
    { iterations: 32, time: 100 },
    undefined,
    'undefined'
  ],
  [
    'statistics retainSamples false',
    { iterations: 32, retainSamples: false, time: 100 },
    undefined,
    'undefined'
  ],
  [
    'statistics retainSamples true',
    { iterations: 32, retainSamples: true, time: 100 },
    undefined,
    'object'
  ],
  [
    'statistics retainSamples false on bench level but retainSamples true on task level',
    { iterations: 32, retainSamples: false, time: 100 },
    { retainSamples: true },
    'object'
  ],
  [
    'statistics retainSamples true on bench level but retainSamples false on task level',
    { iterations: 32, retainSamples: true, time: 100 },
    { retainSamples: false },
    'undefined'
  ]
] as [string, BenchOptions, FnOptions | undefined, 'object' | 'undefined'][])(
  '%s',
  (_title, benchOptions, taskOptions, samplesType) => {
    const bench = new Bench(benchOptions)
    bench.add(
      'foo',
      () => {
        // noop
      },
      taskOptions
    )
    bench.runSync()

    const fooTask = bench.getTask('foo')
    expect(fooTask).toBeDefined()
    if (!fooTask) return

    expect(fooTask.result).toBeDefined()

    expect(fooTask.result.state).toBe('completed')
    if (fooTask.result.state !== 'completed') return

    // latency statistics
    expect(fooTask.result.latency).toBeTypeOf('object')
    expect(fooTask.result.latency.samples).toBeTypeOf(samplesType)
  }
)
