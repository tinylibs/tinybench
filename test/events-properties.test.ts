import { expect, expectTypeOf, test } from 'vitest'

import { Bench, type BenchEvent, type BenchLike, type Task } from '../src'

type NativeAddEventListenerParameters = Parameters<EventTarget['addEventListener']>
type NativeRemoveEventListenerParameters = Parameters<EventTarget['removeEventListener']>

test('events properties', () => {
  const bench = new Bench().add('foo', () => undefined)
  const benchLike: BenchLike = bench

  // The native fallback must remain the final overload on every public surface.
  expectTypeOf<
    Parameters<Bench['addEventListener']>
  >().toEqualTypeOf<NativeAddEventListenerParameters>()
  expectTypeOf<
    Parameters<Bench['removeEventListener']>
  >().toEqualTypeOf<NativeRemoveEventListenerParameters>()
  expectTypeOf<
    Parameters<Task['addEventListener']>
  >().toEqualTypeOf<NativeAddEventListenerParameters>()
  expectTypeOf<
    Parameters<Task['removeEventListener']>
  >().toEqualTypeOf<NativeRemoveEventListenerParameters>()
  expectTypeOf<
    Parameters<BenchLike['addEventListener']>
  >().toEqualTypeOf<NativeAddEventListenerParameters>()
  expectTypeOf<
    Parameters<BenchLike['removeEventListener']>
  >().toEqualTypeOf<NativeRemoveEventListenerParameters>()

  const fooTask = bench.getTask('foo')

  if (!fooTask) return

  // Task events

  fooTask.addEventListener('abort', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'abort', 'task'>>()
  })

  fooTask.addEventListener('complete', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'complete', 'task'>>()
  })

  fooTask.addEventListener('cycle', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'cycle', 'task'>>()
  })

  fooTask.addEventListener('error', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'error', 'task'>>()
  })

  fooTask.addEventListener('reset', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'reset', 'task'>>()
  })

  fooTask.addEventListener('start', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'start', 'task'>>()
  })

  fooTask.addEventListener('warmup', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'warmup', 'task'>>()
  })

  fooTask.addEventListener('warning', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'warning', 'task'>>()
  })

  fooTask.addEventListener('custom', (evt) => {
    expectTypeOf(evt).not.toBeAny()
    expectTypeOf(evt).toEqualTypeOf<Event>()
  })

  fooTask.removeEventListener('custom', (evt) => {
    expectTypeOf(evt).not.toBeAny()
    expectTypeOf(evt).toEqualTypeOf<Event>()
  })

  fooTask.removeEventListener('abort', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'abort', 'task'>>()
  })

  // Bench events

  bench.addEventListener('abort', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'abort'>>()
  })

  bench.addEventListener('add', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'add'>>()
  })

  bench.addEventListener('complete', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'complete'>>()
    expectTypeOf(evt.task).toEqualTypeOf<undefined>()
  })

  bench.addEventListener('cycle', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'cycle'>>()
  })

  bench.addEventListener('error', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'error'>>()
  })

  bench.addEventListener('remove', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'remove'>>()
  })

  bench.addEventListener('reset', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'reset'>>()
    expectTypeOf(evt.task).toEqualTypeOf<undefined>()
  })

  bench.addEventListener('start', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'start'>>()
    expectTypeOf(evt.task).toEqualTypeOf<undefined>()
  })

  bench.addEventListener('warning', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'warning'>>()
  })

  bench.addEventListener('warmup', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'warmup'>>()
    expectTypeOf(evt.task).toEqualTypeOf<undefined>()
  })

  bench.addEventListener('custom', (evt) => {
    expectTypeOf(evt).not.toBeAny()
    expectTypeOf(evt).toEqualTypeOf<Event>()
  })

  bench.removeEventListener('custom', (evt) => {
    expectTypeOf(evt).not.toBeAny()
    expectTypeOf(evt).toEqualTypeOf<Event>()
  })

  bench.removeEventListener('abort', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'abort'>>()
  })

  // BenchLike events

  benchLike.addEventListener('abort', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'abort'>>()
  })

  benchLike.removeEventListener('abort', (evt) => {
    expectTypeOf(evt).toEqualTypeOf<BenchEvent<'abort'>>()
  })

  benchLike.addEventListener('custom', (evt) => {
    expectTypeOf(evt).not.toBeAny()
    expectTypeOf(evt).toEqualTypeOf<Event>()
  })

  benchLike.removeEventListener('custom', (evt) => {
    expectTypeOf(evt).not.toBeAny()
    expectTypeOf(evt).toEqualTypeOf<Event>()
  })
})

test('bench abort listeners distinguish global and task aborts', () => {
  const controller = new AbortController()
  const bench = new Bench({ signal: controller.signal, warmup: false }).add(
    'abortable',
    () => undefined,
    { async: false }
  )
  const task = bench.getTask('abortable')
  if (!task) return expect.unreachable()
  const seen: (string | undefined)[] = []
  bench.addEventListener('abort', (event) => {
    expectTypeOf(event.task).toEqualTypeOf<Task | undefined>()
    seen.push(event.task?.name)
  })
  task.addEventListener('abort', (event) => {
    expectTypeOf(event.task).toEqualTypeOf<Task>()
    expect(event.task).toBe(task)
  })
  controller.abort()
  expect(seen).toEqual([undefined, 'abortable'])
})
