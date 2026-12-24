import { expect, test } from 'vitest'

import type { HookMode, Task } from '../src'

import { Bench } from '../src'
import { markHandled } from '../src/utils'

// Integration exception: an unhandled rejection is detected by the runtime
// itself, so these tests observe the platform's own `unhandledRejection`
// channel. Turns are drained through the real task queue; no duration is
// guessed and no channel is faked.
const flushTurns = (turns: number): Promise<void> =>
  new Promise((resolve) => {
    let remaining = turns
    const turn = (): void => {
      if (--remaining === 0) resolve()
      else setTimeout(turn, 0)
    }
    setTimeout(turn, 0)
  })

/**
 * Listens for unhandled rejections and uncaught exceptions on the current
 * runtime.
 * @returns the collected rejection reasons and exceptions and a function to
 *   stop listening
 */
function listenToUnhandledEvents (): {
  exceptions: unknown[]
  reasons: unknown[]
  stop: () => void
} {
  const reasons: unknown[] = []
  const exceptions: unknown[] = []
  const onRejection = (reason: unknown): void => {
    reasons.push(reason)
  }
  const onException = (error: unknown): void => {
    exceptions.push(error)
  }
  process.on('unhandledRejection', onRejection)
  process.on('uncaughtException', onException)
  return {
    exceptions,
    reasons,
    stop: () => {
      process.off('unhandledRejection', onRejection)
      process.off('uncaughtException', onException)
    },
  }
}

const rejecting = (): Promise<never> =>
  Promise.reject(new Error('rejected hook result'))

test('runSync() reads a stateful then getter once and handles rejection', async () => {
  let thenReads = 0
  let rejected: Promise<never> | undefined
  const thenable = {
    get then (): (() => Promise<never> | undefined) | undefined {
      thenReads++
      if (thenReads > 1) {
        return undefined
      }
      return () => rejected
    },
  }
  const bench = new Bench({
    iterations: 1,
    throws: false,
    time: 0,
    warmup: false,
  })
  bench.add(
    'task',
    () => {
      rejected = Promise.reject(new Error('stateful then getter'))
      return thenable
    },
    { async: false }
  )

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  bench.runSync()
  await flushTurns(3)
  stop()

  expect(thenReads).toBe(1)
  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('runSync() retries a throwing then function handed out by the same getter', async () => {
  let thenCalls = 0
  let rejected: Promise<never> | undefined
  const bench = new Bench({
    iterations: 1,
    throws: false,
    time: 0,
    warmup: false,
  })
  bench.add('task', () => 1, {
    async: false,
    beforeEach: () => {
      rejected = Promise.reject(new Error('stable throwing then'))
      const nativeThen = Promise.prototype.then.bind(rejected)
      const thenFn = (
        onFulfilled: Parameters<typeof nativeThen>[0],
        onRejected: Parameters<typeof nativeThen>[1]
      ): unknown => {
        thenCalls++
        if (thenCalls === 1) {
          throw new Error('first then call')
        }
        return nativeThen(onFulfilled, onRejected)
      }
      Reflect.defineProperty(rejected, 'then', {
        configurable: true,
        value: thenFn,
      })
      return rejected
    },
  })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  bench.runSync()
  await flushTurns(3)
  stop()

  expect(thenCalls).toBe(2)
  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('a native promise with an accessor then at terminal depth leaks nothing', async () => {
  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  let reads = 0
  const rejected = Promise.reject(new Error('native accessor'))
  Reflect.defineProperty(rejected, 'then', {
    configurable: true,
    get: () => {
      reads++
      return Promise.prototype.then.bind(rejected)
    },
  })

  markHandled(rejected, -2)
  await flushTurns(3)
  stop()

  // Two reads, as on released versions: the promise-like check, then the
  // `catch` the terminal cleanup hands its rejection to.
  expect(reads).toBe(2)
  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
})

test('a proxy whose then only a get trap exposes leaks nothing at terminal depth', async () => {
  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  const backing = Promise.reject(new Error('get trap then'))
  const boundThen: unknown = backing.then.bind(backing)
  const value = new Proxy(
    { catch: backing.catch.bind(backing) },
    {
      get: (target, key): unknown =>
        key === 'then' ? boundThen : Reflect.get(target, key),
    }
  )

  markHandled(value, -2)
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
})

test('an accessor then with a bound catch leaks nothing at terminal depth', async () => {
  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  const backing = Promise.reject(new Error('accessor then bound catch'))
  const boundThen: unknown = backing.then.bind(backing)
  const value = {
    catch: backing.catch.bind(backing),
    get then (): unknown {
      return boundThen
    },
  }

  markHandled(value, -2)
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
})

test('a promise overriding then with its own function at terminal depth leaks nothing', async () => {
  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  const backing = Promise.reject(new Error('overridden then'))
  const value = Object.assign(Promise.resolve(), {
    then: backing.then.bind(backing),
  })

  markHandled(value, -2)
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
})

test('a proxy hiding then behind a throwing descriptor trap leaks nothing', async () => {
  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  const backing = Promise.reject(new Error('throwing descriptor trap'))
  const value = new Proxy(
    { catch: backing.catch.bind(backing), then: backing.then.bind(backing) },
    {
      getOwnPropertyDescriptor: () => {
        throw new Error('descriptor trap')
      },
    }
  )

  markHandled(value, -2)
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
})

test('a rejected promise whose then getter throws on the first read leaks nothing', async () => {
  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  let firstRead = true
  const rejected = Promise.reject(new Error('throwing first then'))
  Reflect.defineProperty(rejected, 'then', {
    configurable: true,
    get: () => {
      if (firstRead) {
        firstRead = false
        return () => {
          throw new Error('unusable then')
        }
      }
      return Promise.prototype.then.bind(rejected)
    },
  })

  markHandled(rejected)
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
})

test('terminal cleanup terminates on a prototype chain a trap keeps extending', async () => {
  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  const fabricated = (): object =>
    new Proxy(
      {},
      {
        getPrototypeOf: () => fabricated(),
      }
    )

  markHandled(fabricated(), -2)
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
})

const taskSources = [
  'fn',
  'beforeAll',
  'beforeEach',
  'afterEach',
  'afterAll',
] as const

test.each(taskSources)(
  'runSync() keeps a rejecting %s result handled',
  async (source) => {
    const bench = new Bench({
      iterations: 2,
      throws: false,
      time: 0,
      warmup: false,
    })
    bench.add(
      'task',
      source === 'fn' ? () => rejecting() : () => 1,
      source === 'fn' ? {} : { [source]: () => rejecting() }
    )

    const { reasons, stop } = listenToUnhandledEvents()
    bench.runSync()
    await flushTurns(3)
    stop()

    expect(reasons).toEqual([])
    const expected =
      source === 'fn'
        ? 'task function must be sync when using `runSync()`'
        : `\`${source}\` function must be sync when using \`runSync()\``
    const result = bench.getTask('task')?.result
    if (result?.state !== 'errored') {
      expect.fail(`expected an errored task, got ${String(result?.state)}`)
    }
    expect(result.error.message).toBe(expected)
  }
)

test.each([
  ['setup', 'run'],
  ['setup', 'warmup'],
  ['teardown', 'run'],
  ['teardown', 'warmup'],
] as const)(
  'runSync() keeps a rejecting bench %s result handled during %s',
  async (source, phase) => {
    const modes: HookMode[] = []
    const bench = new Bench({
      iterations: 2,
      [source]: (_task: Task, mode: HookMode) => {
        modes.push(mode)
        return rejecting()
      },
      throws: false,
      time: 0,
      warmup: phase === 'warmup',
      warmupIterations: 2,
      warmupTime: 0,
    })
    bench.add('task', () => 1)

    const { reasons, stop } = listenToUnhandledEvents()
    let thrown: Error | undefined
    try {
      bench.runSync()
    } catch (error) {
      // bench-level hook violations throw out of `runSync()`
      thrown = error as Error
    }
    await flushTurns(3)
    stop()

    expect(reasons).toEqual([])
    expect(modes).toEqual([phase])
    expect(thrown?.message).toBe(
      `\`${source}\` function must be sync when using \`runSync()\``
    )
  }
)

test('a task returning a thenable whose `then` call rejects leaks no unhandled rejection', async () => {
  const thenable = {
    then (resolve: (value?: unknown) => void): Promise<void> {
      resolve(undefined)
      return Promise.reject(new Error('late'))
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add(
    'task',
    () => thenable,
    { async: false }
  )

  const { reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(bench.getTask('task')?.result).toMatchObject({
    error: {
      message: 'task function must be sync when using `runSync()`',
    },
    state: 'errored',
  })
})

test('a thenable fulfilling with a rejected promise leaks no unhandled rejection', async () => {
  const thenable = {
    then (resolve: (value: unknown) => void): void {
      resolve(Promise.reject(new Error('nested')))
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => thenable, {
    async: false,
  })

  const { reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(bench.getTask('task')?.result).toMatchObject({
    error: {
      message: 'task function must be sync when using `runSync()`',
    },
    state: 'errored',
  })
})

test.each(['overriddenDuration', 'overriddenIterationCost'] as const)(
  'a rejected promise in `%s` leaks no unhandled rejection',
  async (field) => {
    const thenable = {
      then (resolve: (value: unknown) => void): void {
        resolve(Promise.reject(new Error('nested')))
      },
    }
    const bench = new Bench({ time: 5, warmup: false })
    bench.add('task', () => ({ [field]: thenable }))

    const { reasons, stop } = listenToUnhandledEvents()
    await bench.run()
    await flushTurns(3)
    stop()

    expect(reasons).toEqual([])
    expect(bench.getTask('task')?.result.state).toBe('completed')
  }
)

test('a fulfillment thenable returning a rejected promise leaks no unhandled rejection', async () => {
  const inner = {
    then (resolve: (value: unknown) => void): Promise<void> {
      resolve(1)
      return Promise.reject(new Error('late'))
    },
  }
  const outer = {
    then (resolve: (value: unknown) => void): void {
      resolve(inner)
    },
  }
  const bench = new Bench({ time: 5, warmup: false })
  bench.add(
    'task',
    () => ({ overriddenDuration: outer })
  )

  const { reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('completed')
})

test('a fulfillment value whose `then` getter throws throws no exception', async () => {
  const boom = new Error('boom')
  const thenable = {
    then (resolve: (value: unknown) => void): void {
      setTimeout(() => {
        resolve({
          get then (): never {
            throw boom
          },
        })
      }, 0)
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => thenable, {
    async: false,
  })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result).toMatchObject({
    error: {
      message: 'task function must be sync when using `runSync()`',
    },
    state: 'errored',
  })
})

test('a self-fulfilling thenable completes the probe without endless work', async () => {
  const self: { then(resolve: (value: unknown) => void): void } = {
    then (resolve: (value: unknown) => void): void {
      resolve(self)
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => self, {
    async: false,
  })

  const { reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('a throwing `then` getter at the terminal depth throws no exception', async () => {
  const boom = new Error('terminal-boom')
  const inner = {
    get then (): never {
      throw boom
    },
  }
  const mid = {
    then (resolve: (value: unknown) => void): void {
      resolve(inner)
    },
  }
  const outer = {
    then (resolve: (value: unknown) => void): void {
      resolve(mid)
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => outer, {
    async: false,
  })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('a rejected promise returned by a returned thenable leaks no unhandled rejection', async () => {
  const inner = {
    then (resolve: (value: unknown) => void): Promise<void> {
      resolve(1)
      return Promise.reject(new Error('returned-chain'))
    },
  }
  const outer = {
    then (): unknown {
      return inner
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => outer, {
    async: false,
  })

  const { reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('a native promise rejecting with itself terminates without leaks', async () => {
  const selfRejecting: Promise<number> = Promise.resolve().then(() => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- a promise may reject with itself
    throw selfRejecting
  })
  const bench = new Bench({ warmup: false })
  bench.add('task', () => selfRejecting, { async: false })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(3)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('mutually rejecting native promises terminate without leaks', async () => {
  // `b` rejects with `a` (pending); `a` later rejects with `b`: a cycle fully
  // reachable at probe time.
  const a = new Promise<number>((_resolve, reject) => {
    setTimeout(() => {
      // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- rejection reasons may be promises (cycle test)
      reject(b)
    }, 0)
  })
  // eslint-disable-next-line @typescript-eslint/prefer-promise-reject-errors -- rejection reasons may be promises (cycle test)
  const b: Promise<number> = Promise.reject(a)
  const bench = new Bench({ warmup: false })
  bench.add('task', () => b, { async: false })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(5)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

const foreignRealm = await import('node:vm').catch(() => undefined)

const testForeign = foreignRealm == null ? test.skip : test

testForeign(
  'a foreign-realm rejected promise at terminal depth leaks no unhandled rejection',
  async () => {
    if (foreignRealm == null) {
      return
    }
    const context = foreignRealm.createContext({})
    const foreign = foreignRealm.runInContext(
      'new Promise((_resolve, reject) => { globalThis.rejecter = reject })',
      context
    ) as Promise<unknown>
    const rejectForeign = foreignRealm.runInContext(
      'globalThis.rejecter',
      context
    ) as (reason: unknown) => void

    const inner = {
      then (resolve: (value: unknown) => void): void {
        resolve(foreign)
      },
    }
    const mid = {
      then (resolve: (value: unknown) => void): void {
        resolve(inner)
      },
    }
    const outer = {
      then (resolve: (value: unknown) => void): void {
        resolve(mid)
      },
    }
    const bench = new Bench({ warmup: false })
    bench.add('task', () => outer, {
      async: false,
    })

    const { exceptions, reasons, stop } = listenToUnhandledEvents()
    await bench.run()
    rejectForeign(new Error('cross-realm'))
    await flushTurns(5)
    stop()

    expect(reasons).toEqual([])
    expect(exceptions).toEqual([])
    expect(bench.getTask('task')?.result.state).toBe('errored')
  }
)

test('a thenable returning a rejected promise at the last followed depth leaks nothing', async () => {
  const third = {
    then (): Promise<unknown> {
      return Promise.reject(new Error('deep-returned'))
    },
  }
  const second = {
    then (resolve: (value: unknown) => void): void {
      resolve(third)
    },
  }
  const first = {
    then (resolve: (value: unknown) => void): void {
      resolve(second)
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => first, {
    async: false,
  })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(5)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('a thenable returning a rejected promise at the boundary attach leaks nothing', async () => {
  const fourth = {
    then (): Promise<unknown> {
      return Promise.reject(new Error('boundary-returned'))
    },
  }
  const third = {
    then (resolve: (value: unknown) => void): void {
      resolve(fourth)
    },
  }
  const second = {
    then (resolve: (value: unknown) => void): void {
      resolve(third)
    },
  }
  const first = {
    then (resolve: (value: unknown) => void): void {
      resolve(second)
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => first, { async: false })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(5)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('a rejection reason at the boundary attach leaks nothing', async () => {
  const rejected = Promise.reject(new Error('boundary-reason'))
  const fourth = {
    then (_resolve: unknown, reject: (reason: unknown) => void): void {
      reject(rejected)
    },
  }
  const third = {
    then (resolve: (value: unknown) => void): void {
      resolve(fourth)
    },
  }
  const second = {
    then (resolve: (value: unknown) => void): void {
      resolve(third)
    },
  }
  const first = {
    then (resolve: (value: unknown) => void): void {
      resolve(second)
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => first, { async: false })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(5)
  stop()

  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})

test('a boundary value reached through both channels silences its catch once', async () => {
  let catchCalls = 0
  const boundary = {
    catch (): void {
      catchCalls++
    },
    then (): void {
      // never reached: the boundary only calls `catch`
    },
  }
  const fourth = {
    then (resolve: (value: unknown) => unknown): unknown {
      resolve(boundary)
      return boundary
    },
  }
  const third = {
    then (resolve: (value: unknown) => void): void {
      resolve(fourth)
    },
  }
  const second = {
    then (resolve: (value: unknown) => void): void {
      resolve(third)
    },
  }
  const first = {
    then (resolve: (value: unknown) => void): void {
      resolve(second)
    },
  }
  const bench = new Bench({ warmup: false })
  bench.add('task', () => first, { async: false })

  const { exceptions, reasons, stop } = listenToUnhandledEvents()
  await bench.run()
  await flushTurns(5)
  stop()

  expect(catchCalls).toBe(1)
  expect(reasons).toEqual([])
  expect(exceptions).toEqual([])
  expect(bench.getTask('task')?.result.state).toBe('errored')
})
