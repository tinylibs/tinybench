// Bun below 1.4 aborts natively in Error.captureStackTrace when the
// stackTraceLimit property was deleted or assigned and then restored:
// errors created in that state lack a materialized stack, and the native
// capture terminates the process. Probe for the stack only inside that
// window, after the limit checks — the lookup is free on V8 but formats
// the stack eagerly on Bun's JSC, running a custom Error.prepareStackTrace
// before trimming. Detection mirrors detectRuntime: `Bun.version` first,
// `process.versions.bun` as fallback (`process` can be removed).
const globals = globalThis as Record<string, unknown>
const bunVersion =
  (globals.Bun as undefined | { version?: string })?.version ??
  (globals.process as undefined | { versions?: Record<string, string> })
    ?.versions?.bun
const needsStackProbe = /^1\.[0-3]\./.test(bunVersion ?? '')

/**
 * Throws an error if the condition is false.
 * @param condition - the condition to check
 * @param message - the error message to throw if the condition is false
 * @throws {Error} if the condition is false
 */
export const assert = (condition: boolean, message: string): void => {
  if (!condition) {
    const error = new Error(message)
    try {
      const limit = Error.stackTraceLimit
      if (
        typeof Error.captureStackTrace === 'function' &&
        typeof limit === 'number' &&
        limit > 0 &&
        (!needsStackProbe || Object.hasOwn(error, 'stack'))
      ) {
        Error.captureStackTrace(error, assert)
      }
    } catch {
      // Best-effort stack trimming; preserve the original assertion error.
    }
    throw error
  }
}

/**
 * Thrown errors can be of any type. This function converts any value to an Error object.
 * @param value - value to convert to Error
 * @returns an Error — never throws; hostile values fall back to an empty Error
 */
export const toError = (value: unknown): Error => {
  try {
    // `new Error(string)` converts per spec (ToString identity); routing
    // strings through the replaceable `globalThis.String` would let a
    // modified host change thrown-string messages.
    if (typeof value === 'string') {
      return new Error(value)
    }
    switch (typeof value) {
      case 'function':
        return new Error(value.name)
      case 'object':
        if (value !== null) {
          return value instanceof Error
            ? value
            : new Error((value as { message?: string }).message ?? '')
        }
      // eslint-disable-next-line no-fallthrough
      case 'undefined':
        return new Error()
      default:
        return new Error(String(value))
    }
  } catch {
    // Hostile values (a throwing `message`/`name` getter, a Symbol
    // `message`, a Proxy trap, ...) must not make the conversion itself
    // throw: callers rely on toError never throwing so a task error
    // stays an errored result instead of escaping the run.
    return new Error()
  }
}
