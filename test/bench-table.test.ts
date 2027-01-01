import { expect, test } from 'vitest'

import { Bench } from '../src'
import { asyncSleep } from './utils'

test.each(['async', 'sync'] as const)('bench table (%s)', async (mode) => {
  const bench = new Bench({ iterations: 32, time: 100 })
  bench.add(
    'foo',
    mode === 'async'
      ? async () => {
        await asyncSleep(1)
      }
      : () => {
          // noop
        }
  )

  if (mode === 'async') {
    await bench.run()
  } else {
    bench.runSync()
  }

  const table = bench.table()

  expect(table).toHaveLength(1)

  if (table[0] == null) return

  expect(table[0]['Task name']).toBe('foo')
  if (mode === 'async' && table[0].Remarks === undefined) return

  expect(table[0].Samples).toBeGreaterThanOrEqual(32)
  expect(table[0]['Latency avg (ns)']).toMatch(/\d+/)
  expect(table[0]['Latency med (ns)']).toMatch(/\d+/)
  expect(table[0]['Throughput avg (ops/s)']).toMatch(/\d+/)
  expect(table[0]['Throughput med (ops/s)']).toMatch(/\d+/)

  bench.remove('foo').add('bar', () => {
    throw new Error('fake')
  })

  if (mode === 'async') {
    await bench.run()
  } else {
    bench.runSync()
  }

  const errorTable = bench.table()

  expect(errorTable).toHaveLength(1)

  if (errorTable[0] == null) return

  expect(errorTable[0]['Task name']).toBe('bar')
  if (mode === 'async') {
    expect(errorTable[0].Error).toBeTypeOf('string')
    expect(errorTable[0].Stack).toBeTypeOf('string')
  } else {
    expect(errorTable[0].Error).toBeDefined()
    expect(errorTable[0].Stack).toBeDefined()
  }
})
