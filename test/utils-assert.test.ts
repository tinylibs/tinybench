import { execFileSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { ModuleKind, ScriptTarget, transpileModule } from 'typescript'
import { expect, test } from 'vitest'

import { runtime, runtimeVersion } from '../src/runtime'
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
  key: 'captureStackTrace' | 'prepareStackTrace' | 'stackTraceLimit',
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

const transpile = (path: URL): string =>
  transpileModule(readFileSync(path, 'utf8'), {
    compilerOptions: {
      module: ModuleKind.ESNext,
      target: ScriptTarget.ESNext,
    },
  }).outputText

// Bun 1.2.x rejects nested `data:` module URLs above a few kilobytes with
// NameTooLong. Transpiled sources go into flat temporary modules instead, so
// every import stays a short relative path on all supported runtimes.
const sandboxDir = mkdtempSync(join(tmpdir(), 'tinybench-assert-'))
const writeModule = (name: string, source: string): string => {
  const path = join(sandboxDir, `${name}.mjs`)
  writeFileSync(path, source, 'utf8')
  return path
}
const cleanupSandbox = (): void => {
  rmSync(sandboxDir, { force: true, recursive: true })
}
process.once('exit', cleanupSandbox)

const errorSource = transpile(new URL('../src/error.ts', import.meta.url)).replace(
  /from ['"]\.\/runtime['"]/,
  "from './runtime.mjs'"
)
writeModule('runtime', transpile(new URL('../src/runtime.ts', import.meta.url)))
const errorModulePath = writeModule('error', errorSource)
writeModule(
  'legacy-runtime',
  `
  import { detectRuntime } from './runtime.mjs';
  const { runtime, version } = detectRuntime({
    Bun: { version: '' },
    process: { versions: { bun: '1.3.0' } },
  });
  export { runtime };
  export const runtimeVersion = version;
`
)
const legacyErrorModulePath = writeModule(
  'legacy-error',
  errorSource.replace('./runtime.mjs', './legacy-runtime.mjs')
)

const runInSubprocess = (script: string): string => {
  const isBun = 'Bun' in globalThis
  const isDeno = 'Deno' in globalThis
  const args = isDeno
    ? ['eval', script]
    : isBun
      ? ['-e', script]
      : ['--input-type=module', '-e', script]
  return execFileSync(process.execPath, args, {
    encoding: 'utf8',
    timeout: 10_000,
  }).trim()
}

const runAssertInSubprocess = (setup: string, message: string): string => {
  const script = `
    import { assert } from ${JSON.stringify(errorModulePath)};
    ${setup}
    try {
      assert(false, ${JSON.stringify(message)});
    } catch (error) {
      console.log(error instanceof Error ? error.message : String(error));
    }
  `
  return runInSubprocess(script)
}

test('assert - uses the shared Bun version fallback', () => {
  const script = `
    const { assert } = await import(${JSON.stringify(legacyErrorModulePath)});
    let probes = 0;
    Object.hasOwn = () => {
      probes++;
      return true;
    };
    Error.stackTraceLimit = 10;
    Error.captureStackTrace = () => {};
    try {
      assert(false, 'shared runtime fallback');
    } catch {}
    console.log(String(probes));
  `
  expect(runInSubprocess(script)).toBe('1')
})

test('assert - does not trigger Error.prepareStackTrace before trimming', () => {
  // Mirrors the version gate in src/error.ts: only Bun below 1.4 probes.
  const isBunLegacy = runtime === 'bun' && /^1\.[0-3]\./.test(runtimeVersion)
  const prepareDesc = Object.getOwnPropertyDescriptor(
    Error,
    'prepareStackTrace'
  )
  const calls: (string | undefined)[] = []
  let caught: unknown
  try {
    Error.prepareStackTrace = (_error, stack) => {
      calls.push(stack[0]?.getFunctionName() ?? undefined)
      return stack
        .map(frame => frame.getFunctionName() ?? '<anonymous>')
        .join('\n')
    }
    const prepareCaller = (): void => {
      assert(false, 'prepareStackTrace test')
    }
    try {
      prepareCaller()
    } catch (error) {
      caught = error
    }
    // V8 and Bun ≥ 1.4 skip the version-gated stack probe, so no formatter
    // call happens before the trimmed read. Bun below 1.4 probes for crash
    // protection, which formats the stack eagerly on JSC.
    if (!isBunLegacy) {
      expect(calls).toEqual([])
    }
    const stack = (caught as Error).stack
    expect(stack).toBeDefined()
  } finally {
    restoreErrorProperty('prepareStackTrace', prepareDesc)
  }

  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).message).toBe('prepareStackTrace test')
  if (!isBunLegacy) {
    expect(calls.length).toBeLessThanOrEqual(1)
  }
  if (calls.length > 0) {
    expect(calls.at(-1)).toBe('prepareCaller')
  }
})

test('assert - does not probe the stack when stackTraceLimit is invalid', () => {
  // The Bun below-1.4 probe runs after the limit checks: an invalid limit must
  // not trigger the eager formatter call.
  const limitDesc = Object.getOwnPropertyDescriptor(
    Error,
    'stackTraceLimit'
  )
  const prepareDesc = Object.getOwnPropertyDescriptor(
    Error,
    'prepareStackTrace'
  )
  const calls: (string | undefined)[] = []
  let caught: unknown
  try {
    Error.prepareStackTrace = (_error, stack) => {
      calls.push(stack[0]?.getFunctionName() ?? undefined)
      return stack
        .map(frame => frame.getFunctionName() ?? '<anonymous>')
        .join('\n')
    }
    Object.defineProperty(Error, 'stackTraceLimit', {
      configurable: true,
      value: -1,
      writable: true,
    })
    const prepareCaller = (): void => {
      assert(false, 'invalid limit test')
    }
    try {
      prepareCaller()
    } catch (error) {
      caught = error
    }
    expect(calls).toEqual([])
  } finally {
    restoreErrorProperty('stackTraceLimit', limitDesc)
    restoreErrorProperty('prepareStackTrace', prepareDesc)
  }

  expect(caught).toBeInstanceOf(Error)
  expect((caught as Error).message).toBe('invalid limit test')
})

test('assert - probes on Bun below 1.4 when the process global is absent', () => {
  // The probe gate must not depend on globalThis.process: user code can
  // remove it before import, while Bun.version stays available.
  const isBun = 'Bun' in globalThis
  const isDeno = 'Deno' in globalThis
  const script = `
    globalThis.process = undefined;
    const saved = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit');
    Error.stackTraceLimit = undefined;
    if (saved) Object.defineProperty(Error, 'stackTraceLimit', saved);
    const { assert } = await import(${JSON.stringify(errorModulePath)});
    try {
      assert(false, 'no-process test');
    } catch (error) {
      console.log(error instanceof Error ? error.message : String(error));
    }
  `
  const args = isDeno
    ? ['eval', script]
    : isBun
      ? ['-e', script]
      : ['--input-type=module', '-e', script]
  expect(
    execFileSync(process.execPath, args, {
      encoding: 'utf8',
      timeout: 10_000,
    }).trim()
  ).toBe('no-process test')
})

test.each([
  {
    message: 'frozen default limit',
    name: 'frozen Error with default stackTraceLimit',
    setup: 'Object.freeze(Error);',
  },
  {
    message: 'frozen undefined limit',
    name: 'frozen Error with undefined stackTraceLimit',
    setup: 'Error.stackTraceLimit = undefined; Object.freeze(Error);',
  },
  {
    message: 'restored limit descriptor',
    name: 'restored stackTraceLimit descriptor after undefined assignment',
    setup:
      "const saved = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit'); Error.stackTraceLimit = undefined; if (saved) Object.defineProperty(Error, 'stackTraceLimit', saved);",
  },
  {
    message: 'restored deleted descriptor',
    name: 'restored stackTraceLimit descriptor after deletion',
    setup:
      "const saved = Object.getOwnPropertyDescriptor(Error, 'stackTraceLimit'); Reflect.deleteProperty(Error, 'stackTraceLimit'); if (saved) Object.defineProperty(Error, 'stackTraceLimit', saved);",
  },
  {
    message: 'throwing captureStackTrace getter',
    name: 'Error.captureStackTrace getter that throws',
    setup:
      "Object.defineProperty(Error, 'captureStackTrace', { get() { throw new RangeError('getter throws') } });",
  },
])('assert - works in an isolated process with $name', ({ message, setup }) => {
  expect(runAssertInSubprocess(setup, message)).toBe(message)
})
