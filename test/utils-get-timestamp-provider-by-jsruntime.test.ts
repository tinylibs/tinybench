import { expect, test } from 'vitest'

import { getTimestampProviderByJSRuntime, runtime } from '../src/utils'

test('autoNowFn - node', () => {
  expect(getTimestampProviderByJSRuntime('node').name).toBe('hrtimeNow')
})

test('autoNowFn - deno', () => {
  expect(getTimestampProviderByJSRuntime('deno').name).toBe('performanceNow')
})

test('autoNowFn - bun', () => {
  if (runtime !== 'bun') {
    // Runtime detection can report Bun from `process.versions.bun` without a
    // `Bun` global (for example in a vm context handed the host `process`),
    // so the auto provider must fall back instead of returning undefined.
    expect(getTimestampProviderByJSRuntime('bun').name).toBe('performanceNow')
  } else {
    expect(getTimestampProviderByJSRuntime('bun').name).toBe('bunNanoseconds')
  }
})

test('autoNowFn - unknown runtime defaults to performance.now', () => {
  expect(getTimestampProviderByJSRuntime('unknown').name).toBe('performanceNow')
})
