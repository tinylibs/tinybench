import type { TimestampProvider, TimestampValue } from './types'

import { assert, toError } from './error'
import { performanceNowTimestampProvider } from './timestamp'

interface WithConcurrencyOptions<R> {
  /**
   * The function to execute concurrently.
   */
  fn: () => Promise<R>
  /**
   * The number of iterations to execute. Zero disables this limit and requires
   * a finite `limit`.
   */
  iterations: number
  /**
   * Public option name for `iterations` in diagnostics (for example
   * `warmupIterations` during warmup).
   */
  iterationsName?: string
  /**
   * The maximum number of concurrent executions. Zero spawns no workers.
   */
  limit: number
  /**
   * Public option name for `limit` in diagnostics (for example
   * `threshold`).
   */
  limitName?: string
  /**
   * The smallest finite limit accepted by this caller.
   */
  minimumLimit?: 0 | 1
  /**
   * An AbortSignal or a list of signals; aborting any of them cancels the
   * execution.
   */
  signal?: AbortSignal | AbortSignal[] | undefined
  /**
   * Time budget for starting iterations, in milliseconds. Already-started
   * calls are awaited without a completion deadline. Zero disables this
   * time limit; the iteration limit still applies.
   */
  time?: number
  /**
   * The high-resolution timestamp function to use.
   * @returns a timestamp
   */
  timestampProvider?: TimestampProvider
}

/**
 * Creates a concurrency limiter that can execute functions with a maximum concurrency limit.
 * @param options - The resource containing the function to execute and other options
 * @returns A promise that resolves to an array of results.
 * @throws {Error} if a single error occurs during execution
 * @throws {AggregateError} if multiple errors occur during execution
 */
export const withConcurrency = async <R>(
  options: WithConcurrencyOptions<R>
): Promise<R[]> => {
  const {
    fn,
    iterations,
    iterationsName = '`iterations`',
    limit,
    limitName = '`limit`',
    minimumLimit = 0,
    signal,
    time = 0,
    timestampProvider = performanceNowTimestampProvider,
  } = options

  let isRunning = true
  const onAbort = () => (isRunning = false)
  const signals = Array.isArray(signal) ? [...signal] : signal ? [signal] : []

  // Skip provider access on cancellation, and recheck in case the getter aborts.
  const isAborted = () =>
    signals.length > 0 && signals.some(signal => signal.aborted)
  const canContinue = () => {
    isRunning = isRunning && !isAborted()
    return isRunning
  }
  if (!canContinue()) return []
  const timestampFn = timestampProvider.fn.bind(timestampProvider)
  if (!canContinue()) return []

  // Reject values that would silently run a different number of
  // iterations than requested or stall the counter (finite values
  // above Number.MAX_SAFE_INTEGER). Zero `iterations` disables the
  // iteration cap; only zero `limit` is a no-op. Infinity is allowed
  // for either option while the worker count stays finite (for
  // example the default Bench `threshold` with a finite cap).
  for (const [name, value, minimum] of [
    [limitName, limit, minimumLimit],
    [iterationsName, iterations, 0],
  ] as const) {
    assert(
      value === Infinity ||
        (Number.isSafeInteger(value) && value >= minimum),
      `${name} must be a ${minimum === 0 ? 'non-negative' : 'positive'} safe integer or Infinity`
    )
  }

  const maxWorkers =
    iterations === 0 ? limit : Math.max(0, Math.min(limit, iterations))

  // Array.from throws a RangeError for lengths of 2 ** 32 or more;
  // fail clearly instead. This is only that allocation guard, not a
  // practical memory bound. It also rejects an infinite worker count
  // (iterations 0 or Infinity with an infinite limit).
  assert(
    maxWorkers < 2 ** 32,
    `worker count too large; reduce ${limitName} or ${iterationsName}`
  )

  const errors: Error[] = []
  const results: R[] = []

  let nextIndex = 0

  const hasTimeLimit = Number.isFinite(time) && time > 0
  const hasIterationsLimit = iterations > 0
  let targetTime: TimestampValue = 0

  // Recheck abort state on every scheduling step so a suppressed listener
  // cannot keep launching iterations.
  const doNext = () => {
    if (!canContinue() || (hasIterationsLimit && nextIndex++ >= iterations)) {
      return false
    }
    if (!hasTimeLimit) return true

    const now = timestampFn()
    if (canContinue() && now < targetTime) return true

    isRunning = false
    return false
  }

  const pushResult = (r: R) => {
    canContinue() && results.push(r)
  }
  const pushError = (e: unknown) => {
    errors.push(toError(e))
  }

  for (const signal of signals) {
    signal.addEventListener('abort', onAbort)
  }

  const worker = async () => {
    try {
      while (doNext()) {
        pushResult(await fn())
      }
    } catch (err) {
      isRunning = false
      pushError(err)
    }
  }

  try {
    if (hasTimeLimit) {
      targetTime =
        (timestampFn() as number) + (timestampProvider.fromMs(time) as number)
    }
    const promises = Array.from({ length: maxWorkers }, () => worker())
    await Promise.allSettled(promises)
  } finally {
    for (const signal of signals) {
      signal.removeEventListener('abort', onAbort)
    }
  }

  if (errors.length === 0) return results
  if (errors.length === 1) throw errors[0] // eslint-disable-line @typescript-eslint/only-throw-error
  throw new AggregateError(
    errors,
    'Multiple errors occurred during concurrent execution'
  )
}
