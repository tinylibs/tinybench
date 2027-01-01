import type { Samples, SortedSamples } from '../src/types'

import { sortFn } from '../src/utils'

const nil32 =
  typeof SharedArrayBuffer !== 'undefined' &&
  typeof Atomics !== 'undefined' &&
  new Int32Array(new SharedArrayBuffer(4))

const platform = await (async () => {
  try {
    return await import('node:os').then((mod) => mod.platform())
  } catch {
    return 'unknown'
  }
})()

/**
 * Synchronously blocks the event loop for the specified number of milliseconds.
 * Uses Atomics.wait on Linux when available; otherwise busy-waits.
 * Use only in test or non-production code.
 * @param ms amount of time to sleep in milliseconds
 */
export const sleep =
  nil32 !== false && platform === 'linux'
    ? (ms: number): void => {
        if (Atomics.wait(nil32, 0, 0, ms) !== 'timed-out') {
          throw new Error('Atomics.wait returned unexpected value')
        }
      }
    : (ms: number): void => {
        const target = performance.now() + ms
        while (target > performance.now()) {
          // noop
        }
      }

/**
 * Asynchronously waits for the specified number of milliseconds without blocking the event loop.
 * Use this for testing asynchronous behavior.
 * @param ms amount of time to wait in milliseconds
 * @returns A Promise that resolves after the specified delay
 */
export const asyncSleep = (ms: number): Promise<void> => {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * Sorts samples and returns a new sorted array.
 * @param samples - samples to sort
 * @returns new sorted samples
 */
export const toSortedSamples = (samples: Samples): SortedSamples =>
  [...samples].sort(sortFn) as SortedSamples

// Integration exception: unhandled rejections and uncaught exceptions are
// detected by the runtime itself, so tests observe those platform channels.
// Turns are drained through the real task queue; no duration is guessed and
// no channel is faked.
export const flushTurns = (turns: number): Promise<void> =>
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
export function listenToUnhandledEvents (): {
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
    }
  }
}
