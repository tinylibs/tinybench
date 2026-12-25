import { describe, expect, test } from 'vitest'

import { Bench, type Task } from '../src'
import { sleep } from './utils'

// If running in CI, allow a bit more leeway for the mean value
const maxMeanValue = process.env.CI ? 1100 : 1002

describe.each(['async', 'sync'] as const)('%s', mode => {
  test.each(['hrtimeNow', 'performanceNow'] as const)(
    '%s basic (' + mode + ')',
    async timestampProvider => {
      const bench = new Bench({
        iterations: 16,
        time: 100,
        timestampProvider,
      })
      bench
        .add(
          'foo',
          mode === 'async'
            ? async () => {
              await new Promise(resolve => setTimeout(resolve, 50))
            }
            : () => {
                sleep(50)
              }
        )
        .add(
          'bar',
          mode === 'async'
            ? async () => {
              await new Promise(resolve => setTimeout(resolve, 100))
            }
            : () => {
                sleep(100)
              }
        )

      if (mode === 'async') await bench.run()
      else bench.runSync()

      expect(bench.tasks.length).toEqual(2)

      const tasks = bench.tasks as [Task, Task]

      const expectLatency = (latency: number, threshold: number): void => {
        if (mode === 'async') {
          expect(Math.ceil(latency)).toBeGreaterThanOrEqual(threshold)
        } else {
          expect(latency).toBeGreaterThan(threshold)
        }
      }

      expect(tasks[0].name).toEqual('foo')

      expect(tasks[0].result.state).toBe('completed')
      if (tasks[0].result.state !== 'completed') return

      if (mode === 'async') {
        expect(tasks[0].result.totalTime).toBeGreaterThanOrEqual(50)
      } else {
        expect(tasks[0].result.totalTime).toBeGreaterThan(50)
      }
      expectLatency(tasks[0].result.latency.mean, 50)
      // throughput mean is ops/s, period is ms unit value
      expect(
        tasks[0].result.throughput.mean * tasks[0].result.period
      ).toBeGreaterThan(999)
      expect(
        tasks[0].result.throughput.mean * tasks[0].result.period
      ).toBeLessThan(maxMeanValue)

      expect(tasks[1].name).toEqual('bar')

      expect(tasks[1].result.state).toBe('completed')
      if (tasks[1].result.state !== 'completed') return

      if (mode === 'async') {
        expect(tasks[1].result.totalTime).toBeGreaterThanOrEqual(100)
      } else {
        expect(tasks[1].result.totalTime).toBeGreaterThan(100)
      }
      expectLatency(tasks[1].result.latency.mean, 100)
      // throughput mean is ops/s, period is ms unit value
      expect(
        tasks[1].result.throughput.mean * tasks[1].result.period
      ).toBeGreaterThan(999)
      expect(
        tasks[1].result.throughput.mean * tasks[1].result.period
      ).toBeLessThan(maxMeanValue)
    }
  )
})
