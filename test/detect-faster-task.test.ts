import { expect, test } from 'vitest'

import { Bench } from '../src'
import { asyncSleep, sleep } from './utils'

test.each(['async', 'sync'] as const)(
  'detect faster task (%s)',
  async (mode) => {
    const bench = new Bench({ iterations: 32, time: 100 })
    bench
      .add(
        'faster',
        mode === 'async'
          ? async () => {
            await asyncSleep(1)
          }
          : () => {
              sleep(1)
            }
      )
      .add(
        'slower',
        mode === 'async'
          ? async () => {
            await asyncSleep(50)
          }
          : () => {
              sleep(50)
            }
      )

    if (mode === 'async') await bench.run()
    else bench.runSync()

    const fasterTask = bench.getTask('faster')
    const slowerTask = bench.getTask('slower')

    expect(fasterTask).toBeDefined()
    if (!fasterTask) return

    expect(slowerTask).toBeDefined()
    if (!slowerTask) return

    expect(fasterTask.result.state).toBe('completed')
    if (fasterTask.result.state !== 'completed') return

    expect(slowerTask.result.state).toBe('completed')
    if (slowerTask.result.state !== 'completed') return

    expect(fasterTask.result.latency.mean).toBeLessThan(
      slowerTask.result.latency.mean
    )
    expect(fasterTask.result.latency.min).toBeLessThan(
      slowerTask.result.latency.min
    )
    expect(fasterTask.result.latency.max).toBeLessThan(
      slowerTask.result.latency.max
    )

    expect(fasterTask.result.throughput.mean).toBeGreaterThan(
      slowerTask.result.throughput.mean
    )
    expect(fasterTask.result.throughput.min).toBeGreaterThan(
      slowerTask.result.throughput.min
    )
    expect(fasterTask.result.throughput.max).toBeGreaterThan(
      slowerTask.result.throughput.max
    )
  }
)
