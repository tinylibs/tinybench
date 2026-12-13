import { execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { expect, test } from 'vitest'

import { assert } from '../src/utils'

test('assert - true', () => {
  expect(() => {
    assert(true, 'everything fine')
  }).not.toThrow()
})

test('assert - false', () => {
  expect(() => {
    assert(false, 'something went wrong')
  }).toThrow(new Error('something went wrong'))
})

test('assert - false stack trace', () => {
  /**
   *
   */
  function testFunction () {
    assert(false, 'stack trace test')
  }

  try {
    testFunction()
  } catch (error) {
    expect(error).toBeInstanceOf(Error)
    if (error instanceof Error) {
      expect(error.stack).toBeDefined()
      if (error.stack) {
        const stackLines = error.stack.split('\n')
        expect(stackLines[0]).toBe('Error: stack trace test')
        // eslint-disable-next-line @typescript-eslint/no-non-null-assertion
        expect(stackLines[1]!.trim().startsWith('at testFunction')).toBe(true)
      }
    }
  }
})

const restoreErrorProperty = (
  key: 'captureStackTrace' | 'stackTraceLimit',
  desc: PropertyDescriptor | undefined
): void => {
  if (desc) {
    Object.defineProperty(Error, key, desc)
    if (key === 'stackTraceLimit' && 'value' in desc && desc.writable) {
      Error.stackTraceLimit = desc.value as number
    }
  } else {
    Reflect.deleteProperty(Error, key)
  }
}

test('assert - works without Error.captureStackTrace or Error.stackTraceLimit', () => {
  const captureDesc = Object.getOwnPropertyDescriptor(
    Error,
    'captureStackTrace'
  )
  const limitDesc = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit')
  let caught: unknown
  let hasCaptureAfter: boolean | undefined
  let hasLimitAfter: boolean | undefined
  try {
    Reflect.deleteProperty(Error, 'captureStackTrace')
    Reflect.deleteProperty(Error, 'stackTraceLimit')
    try {
      assert(false, 'non-v8 runtime error')
    } catch (error) {
      caught = error
    }
    hasCaptureAfter = 'captureStackTrace' in Error
    hasLimitAfter = 'stackTraceLimit' in Error
  } finally {
    restoreErrorProperty('captureStackTrace', captureDesc)
    restoreErrorProperty('stackTraceLimit', limitDesc)
  }

  expect(caught).toBeInstanceOf(Error)
  expect(caught).not.toBeInstanceOf(TypeError)
  expect((caught as Error).message).toBe('non-v8 runtime error')
  expect(hasCaptureAfter).toBe(false)
  expect(hasLimitAfter).toBe(false)
})

test('assert - works when Error.stackTraceLimit is non-writable', () => {
  const limitDesc = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit')
  let caught: unknown
  try {
    Object.defineProperty(Error, 'stackTraceLimit', {
      configurable: true,
      value: 10,
      writable: false,
    })
    try {
      assert(false, 'frozen error constructor')
    } catch (error) {
      caught = error
    }
  } finally {
    restoreErrorProperty('stackTraceLimit', limitDesc)
  }

  expect(caught).toBeInstanceOf(Error)
  expect(caught).not.toBeInstanceOf(TypeError)
  expect((caught as Error).message).toBe('frozen error constructor')
})

test('assert - respects Error.stackTraceLimit = 0', () => {
  const limitDesc = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit')
  let caught: unknown
  let expectedStack: string | undefined
  let limitAfter: number | undefined
  try {
    Error.stackTraceLimit = 0
    expectedStack = new Error('zero limit error').stack
    try {
      assert(false, 'zero limit error')
    } catch (error) {
      caught = error
    }
    limitAfter = Error.stackTraceLimit
  } finally {
    restoreErrorProperty('stackTraceLimit', limitDesc)
  }

  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).message).toBe('zero limit error')
  expect((caught as Error).stack).toBe(expectedStack)
  expect((caught as Error).stack?.includes('\n')).not.toBe(true)
  expect(limitAfter).toBe(0)
})

test('assert - skips Error.captureStackTrace for non-positive or non-numeric stackTraceLimit', () => {
  const captureDesc = Object.getOwnPropertyDescriptor(
    Error,
    'captureStackTrace'
  )
  const limitDesc = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit')
  const invalidLimits: unknown[] = [undefined, -1, Number.NaN, '10']
  let captureCalls = 0
  const caughtMessages: string[] = []
  try {
    Error.captureStackTrace = () => {
      captureCalls += 1
    }
    for (const invalidLimit of invalidLimits) {
      Object.defineProperty(Error, 'stackTraceLimit', {
        configurable: true,
        value: invalidLimit,
        writable: true,
      })
      try {
        assert(false, `limit:${String(invalidLimit)}`)
      } catch (error) {
        caughtMessages.push((error as Error).message)
      }
    }
  } finally {
    restoreErrorProperty('captureStackTrace', captureDesc)
    restoreErrorProperty('stackTraceLimit', limitDesc)
  }

  expect(captureCalls).toBe(0)
  expect(caughtMessages).toEqual([
    'limit:undefined',
    'limit:-1',
    'limit:NaN',
    'limit:10',
  ])
})

test('assert - preserves assertion error when Error.stackTraceLimit getter throws', () => {
  const limitDesc = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit')
  let caught: unknown
  try {
    Object.defineProperty(Error, 'stackTraceLimit', {
      configurable: true,
      get () {
        throw new RangeError('getter boom')
      },
    })
    try {
      assert(false, 'original assertion error')
    } catch (error) {
      caught = error
    }
  } finally {
    restoreErrorProperty('stackTraceLimit', limitDesc)
  }

  expect(caught).toBeInstanceOf(Error)
  expect(caught).not.toBeInstanceOf(RangeError)
  expect((caught as Error).message).toBe('original assertion error')
})

test('assert - works in an isolated process with frozen Error and undefined stackTraceLimit', () => {
  const isBun = 'Bun' in globalThis
  const isDeno = 'Deno' in globalThis
  const distUrl = new URL('../dist/index.js', import.meta.url)
  const srcUrl = new URL('../src/error.ts', import.meta.url)
  const useBuiltEntry = !isBun && !isDeno && existsSync(distUrl)
  const entryHref = (useBuiltEntry ? distUrl : srcUrl).href
  const script = useBuiltEntry
    ? `
      import { Bench } from ${JSON.stringify(entryHref)};
      Error.stackTraceLimit = undefined;
      Object.freeze(Error);
      try {
        new Bench({ now: () => 0, timestampProvider: 'performanceNow' });
      } catch (error) {
        console.log(error instanceof Error ? error.message : String(error));
      }
    `
    : `
      import { assert } from ${JSON.stringify(entryHref)};
      Error.stackTraceLimit = undefined;
      Object.freeze(Error);
      try {
        assert(false, 'frozen undefined limit');
      } catch (error) {
        console.log(error instanceof Error ? error.message : String(error));
      }
    `
  const args = isDeno
    ? ['eval', script]
    : isBun
      ? ['-e', script]
      : ['--input-type=module', '-e', script]
  const stdout = execFileSync(process.execPath, args, {
    encoding: 'utf8',
  }).trim()

  expect(stdout).toBe(
    useBuiltEntry
      ? 'Cannot set both `now` and `timestampProvider` options'
      : 'frozen undefined limit'
  )
})

test('assert - works in an isolated process after restoring stackTraceLimit descriptor', () => {
  const isBun = 'Bun' in globalThis
  const isDeno = 'Deno' in globalThis
  const distUrl = new URL('../dist/index.js', import.meta.url)
  const srcUrl = new URL('../src/error.ts', import.meta.url)
  const useBuiltEntry = !isBun && !isDeno && existsSync(distUrl)
  const entryHref = (useBuiltEntry ? distUrl : srcUrl).href
  const script = useBuiltEntry
    ? `
      import { Bench } from ${JSON.stringify(entryHref)};
      const saved = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit');
      Error.stackTraceLimit = undefined;
      if (saved) Object.defineProperty(Error, 'stackTraceLimit', saved);
      try {
        new Bench({ now: () => 0, timestampProvider: 'performanceNow' });
      } catch (error) {
        console.log(error instanceof Error ? error.message : String(error));
      }
    `
    : `
      import { assert } from ${JSON.stringify(entryHref)};
      const saved = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit');
      Error.stackTraceLimit = undefined;
      if (saved) Object.defineProperty(Error, 'stackTraceLimit', saved);
      try {
        assert(false, 'restored descriptor limit');
      } catch (error) {
        console.log(error instanceof Error ? error.message : String(error));
      }
    `
  const args = isDeno
    ? ['eval', script]
    : isBun
      ? ['-e', script]
      : ['--input-type=module', '-e', script]
  const stdout = execFileSync(process.execPath, args, {
    encoding: 'utf8',
  }).trim()

  expect(stdout).toBe(
    useBuiltEntry
      ? 'Cannot set both `now` and `timestampProvider` options'
      : 'restored descriptor limit'
  )
})
