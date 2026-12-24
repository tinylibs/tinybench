import { expect, test } from 'vitest'

import { emptyFunction } from '../src/constants'
import { isPromiseLike, markHandled } from '../src/utils'

test('isPromiseLike', () => {
  expect(isPromiseLike(new Promise(emptyFunction))).toBe(true)
  expect(isPromiseLike(Promise.resolve())).toBe(true)
  expect(isPromiseLike({ then: emptyFunction })).toBe(true)
  expect(isPromiseLike({ then: 'not a function' })).toBe(false)
  expect(isPromiseLike({})).toBe(false)
  expect(isPromiseLike(null)).toBe(false)
  expect(isPromiseLike(undefined)).toBe(false)
  expect(isPromiseLike(123)).toBe(false)
  expect(isPromiseLike('string')).toBe(false)
})

test('markHandled does not read then for seen values', () => {
  let reads = 0
  const value = {
    get then (): never {
      reads++
      throw new Error('seen then read')
    },
  }
  const seen = new WeakSet([value])

  markHandled(value, 2, seen)

  expect(reads).toBe(0)
})

test('markHandled does not read then at terminal depth', () => {
  let reads = 0
  const value = {
    get then (): never {
      reads++
      throw new Error('terminal then read')
    },
  }

  markHandled(value, -2)

  expect(reads).toBe(0)
})

test('markHandled skips objects without then at terminal depth', () => {
  let catchCalls = 0
  const value = {
    catch: (): void => {
      catchCalls++
    },
  }

  markHandled(value, -2)

  expect(catchCalls).toBe(0)
})

test('markHandled terminal cleanup stops on a prototype cycle', () => {
  let prototypeReads = 0
  const proxy: object = new Proxy(
    {},
    {
      getPrototypeOf: () => {
        prototypeReads++
        if (prototypeReads > 2) throw new Error('prototype cycle')
        return proxy
      },
    }
  )

  markHandled(proxy, -2)

  expect(prototypeReads).toBe(1)
})
