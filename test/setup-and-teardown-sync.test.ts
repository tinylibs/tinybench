import { expect, test } from 'vitest'

import { Bench, type Hook, type HookMode, type Task } from '../src'

test('setup and teardown (sync)', () => {
  const calls: string[] = []
  const setupCalls: [Task | undefined, string | undefined][] = []
  const teardownCalls: [Task | undefined, string | undefined][] = []
  const setup: Hook = (task, event) => {
    setupCalls.push([task, event])
    calls.push('setup')
  }
  const teardown: Hook = (task, event) => {
    teardownCalls.push([task, event])
    calls.push('teardown')
  }
  const bench = new Bench({
    iterations: 32,
    setup,
    teardown,
    time: 100,
  })
  bench.add('foo', () => {
    // noop
  })
  const fooTask = bench.getTask('foo')

  bench.runSync()

  expect(setupCalls.length).toBe(2)
  expect(setupCalls[0]![0]).toBe(fooTask) // eslint-disable-line @typescript-eslint/no-non-null-assertion
  expect(setupCalls[0]![1]).toBe('warmup') // eslint-disable-line @typescript-eslint/no-non-null-assertion
  expect(setupCalls[1]![0]).toBe(fooTask) // eslint-disable-line @typescript-eslint/no-non-null-assertion
  expect(setupCalls[1]![1]).toBe('run') // eslint-disable-line @typescript-eslint/no-non-null-assertion

  expect(teardownCalls.length).toBe(2)
  expect(teardownCalls[0]![0]).toBe(fooTask) // eslint-disable-line @typescript-eslint/no-non-null-assertion
  expect(teardownCalls[0]![1]).toBe('warmup') // eslint-disable-line @typescript-eslint/no-non-null-assertion
  expect(teardownCalls[1]![0]).toBe(fooTask) // eslint-disable-line @typescript-eslint/no-non-null-assertion
  expect(teardownCalls[1]![1]).toBe('run') // eslint-disable-line @typescript-eslint/no-non-null-assertion

  expect(calls).toStrictEqual(['setup', 'teardown', 'setup', 'teardown'])
})

test('setup and teardown (sync) - async setup throws (warmup path)', () => {
  const phases: (HookMode | undefined)[] = []
  const bench = new Bench({
    iterations: 32,
    setup: (_task, mode) => {
      phases.push(mode)
      return Promise.resolve()
    },
    time: 100,
  })
  bench.add('foo', () => {
    // noop
  })

  expect(() => {
    bench.runSync()
  }).toThrow('`setup` function must be sync when using `runSync()`')
  expect(phases).toStrictEqual(['warmup'])
})

test('setup and teardown (sync) - async setup throws (run path)', () => {
  const phases: (HookMode | undefined)[] = []
  const bench = new Bench({
    iterations: 32,
    setup: (_task, mode) => {
      phases.push(mode)
      return Promise.resolve()
    },
    time: 100,
    warmup: false,
  })
  bench.add('foo', () => {
    // noop
  })

  expect(() => {
    bench.runSync()
  }).toThrow('`setup` function must be sync when using `runSync()`')
  expect(phases).toStrictEqual(['run'])
})

test('setup and teardown (sync) - async teardown throws (warmup path)', () => {
  const phases: (HookMode | undefined)[] = []
  const bench = new Bench({
    iterations: 32,
    setup: () => {
      // noop
    },
    teardown: (_task, mode) => {
      phases.push(mode)
      return Promise.resolve()
    },
    time: 100,
  })
  bench.add('foo', () => {
    // noop
  })

  expect(() => {
    bench.runSync()
  }).toThrow('`teardown` function must be sync when using `runSync()`')
  expect(phases).toStrictEqual(['warmup'])
})

test('setup and teardown (sync) - async teardown throws (run path)', () => {
  const phases: (HookMode | undefined)[] = []
  const bench = new Bench({
    iterations: 32,
    setup: () => {
      // noop
    },
    teardown: (_task, mode) => {
      phases.push(mode)
      return Promise.resolve()
    },
    time: 100,
    warmup: false,
  })
  bench.add('foo', () => {
    // noop
  })

  expect(() => {
    bench.runSync()
  }).toThrow('`teardown` function must be sync when using `runSync()`')
  expect(phases).toStrictEqual(['run'])
})
