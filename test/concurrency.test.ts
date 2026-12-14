import { expect, test } from 'vitest'

import { Bench, type Task } from '../src'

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
