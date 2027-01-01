import { expect, test } from 'vitest'

import { Bench, type Task } from '../src'
import { asyncSleep, sleep } from './utils'

test.each(['async', 'sync'] as const)('events order at task completion (%s)', async (mode) => {
  const bench = new Bench({ iterations: 16, time: 100 })

  bench
    .add(
      'foo',
      mode === 'async'
        ? async () => {
          await asyncSleep(25)
        }
        : () => {
            sleep(25)
          }
    )
    .add(
      'bar',
      mode === 'async'
        ? async () => {
          await asyncSleep(50)
        }
        : () => {
            sleep(50)
          }
    )

  const events: string[] = []

  const fooTask = bench.getTask('foo')

  expect(fooTask).toBeDefined()
  if (!fooTask) return

  const barTask = bench.getTask('bar')

  expect(barTask).toBeDefined()
  if (!barTask) return

  fooTask.addEventListener('complete', () => {
    events.push('foo-complete')
    expect(events).toStrictEqual(['foo-complete'])
  })
  barTask.addEventListener('complete', () => {
    events.push('bar-complete')
    expect(events).toStrictEqual(['foo-complete', 'bar-complete'])
  })

  const tasks = (mode === 'async' ? await bench.run() : bench.runSync()) as [Task, Task]

  expect(tasks.length).toBe(2)
  expect(tasks[0].name).toBe('foo')
  expect(tasks[1].name).toBe('bar')
})
