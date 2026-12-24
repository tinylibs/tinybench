import type { Fn } from './types'

import { emptyFunction } from './constants'

const isObject = (value: unknown): value is object =>
  value !== null && (typeof value === 'object' || typeof value === 'function')

const getThen = (value: unknown): unknown =>
  isObject(value) ? (value as { then?: unknown }).then : undefined

// Terminal cleanup must not invoke a `then` getter. Native promises with
// accessor-backed `then` use the intrinsic method instead.
const silenceTerminal = (value: object, seen: WeakSet<object>): void => {
  try {
    // The derived promise is intentionally not consumed at the boundary.
    // eslint-disable-next-line @typescript-eslint/no-floating-promises
    Promise.prototype.then.call(value, emptyFunction, emptyFunction)
    seen.add(value)
    return
  } catch {
    // Not a native promise; inspect descriptors without invoking accessors.
  }
  const prototypes = new WeakSet()
  let current: null | object = value
  while (current !== null && !prototypes.has(current)) {
    prototypes.add(current)
    const descriptor = Object.getOwnPropertyDescriptor(current, 'then')
    if (!descriptor) {
      current = Object.getPrototypeOf(current) as null | object
      continue
    }
    if (typeof descriptor.value === 'function') {
      seen.add(value)
      const silencer = value as {
        catch?: (onRejected: (reason: unknown) => unknown) => unknown
      }
      silencer.catch?.(emptyFunction)
    }
    return
  }
}

/**
 * Checks whether a value is a promise-like object.
 * @param maybePromiseLike - the value to check
 * @returns whether the value is a promise-like object
 */
export const isPromiseLike = <T>(
  maybePromiseLike: unknown
): maybePromiseLike is PromiseLike<T> =>
  typeof getThen(maybePromiseLike) === 'function'

const markHandledInternal = (
  value: unknown,
  depth: number,
  seen: WeakSet<object>,
  preReadThen?: unknown
): void => {
  if (!isObject(value) || seen.has(value)) {
    return
  }
  if (depth < -1) {
    silenceTerminal(value, seen)
    return
  }
  const thenFn = preReadThen ?? getThen(value)
  if (typeof thenFn !== 'function') {
    return
  }
  seen.add(value)
  const settle = (settled: unknown): void => {
    markHandled(settled, depth - 1, seen)
  }
  const returned: unknown = Reflect.apply(thenFn, value, [settle, settle])
  markHandled(returned, depth - 1, seen)
}

/**
 * Suppresses rejections of a promise-like value across its rejection channel,
 * the promise its own `then` call returns, and promise-like values it settles
 * with. Only raw handlers are attached, never assimilated: realm-agnostic and
 * bounded. Every value is attached at most once per probe; settled values and
 * returned promises are followed with a budget of `depth` levels, which ends
 * cycles of any shape. A value reached one step past the budget is silenced
 * with intrinsic handlers for native promises, or a single `catch` call for
 * other thenable values when present, without invoking a `then` getter. Accessor-only
 * non-native values are left untouched; anything further surfaces as it is.
 * A thenable settling new values
 * on persistent handlers keeps making work on its own; no probe can detach
 * from it.
 * @param value - the promise-like value to mark handled
 * @param depth - the remaining budget for following settled values
 * @param seen - values already attached to by this probe
 */
export const markHandled = (
  value: unknown,
  depth = 2,
  seen: WeakSet<object> = new WeakSet()
): void => {
  try {
    markHandledInternal(value, depth, seen)
  } catch {
    // Treat a throwing `then` as handled
  }
}

/**
 * Marks a promise-like value handled and detects whether it has a `then`
 * function. The initial `then` read is shared with the handling pass.
 * @param value - the value to inspect and mark handled
 * @returns whether the value is promise-like
 */
export const markHandledAndDetect = (value: unknown): boolean => {
  const then = getThen(value)
  if (typeof then !== 'function') {
    return false
  }
  try {
    markHandledInternal(value, 2, new WeakSet(), then)
  } catch {
    // Treat a throwing `then` as handled
  }
  return true
}

type AsyncFunctionType<A extends unknown[], R> = (...args: A) => PromiseLike<R>

const AsyncFunctionConstructor = (async () => {
  /* no op */
}).constructor as FunctionConstructor

/**
 * Checks whether a function is an async function, only considering runtime support for async syntax.
 * @param fn - the function to check
 * @returns whether the function is an async function
 */
const isAsyncFunction = (
  fn: Fn | null | undefined
): fn is AsyncFunctionType<unknown[], unknown> =>
  typeof fn === 'function' && fn.constructor === AsyncFunctionConstructor

/**
 * Checks whether a function is an async function or returns a promise, considering runtime support for async syntax and promise return.
 * @param fn - the function to check
 * @returns whether the function is an async function or returns a promise
 */
export const isFnAsyncResource = (fn: Fn | null | undefined): boolean => {
  if (fn == null) {
    return false
  }
  if (isAsyncFunction(fn)) {
    return true
  }
  try {
    const fnCall = fn()
    return markHandledAndDetect(fnCall)
  } catch {
    return false
  }
}
