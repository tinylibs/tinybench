import { expect, test } from 'vitest'

import { getTimestampProviderByJSRuntime } from '../src/utils'

test('autoNowFn - node', () => {
  expect(getTimestampProviderByJSRuntime('node').name).toBe('hrtimeNow')
})

test('autoNowFn - deno', () => {
  expect(getTimestampProviderByJSRuntime('deno').name).toBe('performanceNow')
})

test('autoNowFn - bun uses Bun.nanoseconds', () => {
  const provider = getTimestampProviderByJSRuntime('bun', {
    Bun: { nanoseconds: () => 0 },
  })

  expect(provider.name).toBe('bunNanoseconds')
  expect(provider.fn).toBeTypeOf('function')
})

test('autoNowFn - bun without a Bun global falls back', () => {
  expect(getTimestampProviderByJSRuntime('bun', {}).name).toBe(
    'performanceNow'
  )
})

test('autoNowFn - default runtime returns a provider with callable time functions', () => {
  const { fn, toMs } = getTimestampProviderByJSRuntime()

  expect(typeof fn).toBe('function')
  expect(typeof toMs).toBe('function')
})

test('autoNowFn - unknown runtime defaults to performance.now', () => {
  expect(getTimestampProviderByJSRuntime('unknown').name).toBe('performanceNow')
})
