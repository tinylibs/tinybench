import type { Task } from './task'
import type {
  BenchEvents,
  BenchEventsOptionalTask,
  BenchEventsWithError,
  BenchEventsWithTask,
  TimerSaturationReason,
} from './types'

// Workerd defines `Event.type` as an accessor, which a subclass cannot narrow
// with a declared property. Remove it from the base type before restoring `K`.
const EventBase: new (type: string) => Omit<Event, 'type'> = globalThis.Event

/**
 * The BenchEvent class represents events that occur during the benchmarking
 * process.
 */
class BenchEvent<
  K extends BenchEvents = BenchEvents,
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- M is part of the public `BenchEvent<K, M>` surface (see `EventListener<E, M>`); it only narrows the `task` accessor below
  M extends 'bench' | 'task' = 'bench'
> extends EventBase {
  declare type: K

  /**
   * The error associated with the event.
   * @returns The error if the event type is one that includes an error; otherwise, undefined
   */
  get error (): K extends BenchEventsWithError ? Error : undefined {
    return this.#error as K extends BenchEventsWithError ? Error : undefined
  }

  /**
   * The reason a `'warning'` event was dispatched.
   * @returns The {@link TimerSaturationReason} for `'warning'` events;
   *   `undefined` for every other event type and for `'warning'` events
   *   dispatched without a reason
   */
  get reason (): K extends 'warning'
    ? TimerSaturationReason | undefined
    : undefined {
    return this.#reason as K extends 'warning'
      ? TimerSaturationReason | undefined
      : undefined
  }

  /**
   * The task associated with the event.
   * @returns The task for task-scoped events and bench events that require one;
   *   for bench `abort`, the relayed task or `undefined` for a global abort.
   *   Other bench events return `undefined`.
   */
  get task (): M extends 'task'
    ? Task
    : K extends BenchEventsWithTask
      ? Task
      : K extends 'abort'
        ? Task | undefined
        : undefined {
    return this.#task as M extends 'task'
      ? Task
      : K extends BenchEventsWithTask
        ? Task
        : K extends 'abort'
          ? Task | undefined
          : undefined
  }

  #error?: Error
  #reason?: TimerSaturationReason
  #task?: Task

  constructor (type: 'warning', task: Task, reason?: TimerSaturationReason)
  constructor (type: BenchEventsWithError, task: Task, error: Error)
  constructor (type: BenchEventsWithTask, task: Task)
  constructor (type: BenchEventsOptionalTask, task?: Task)
  constructor (
    type: BenchEvents,
    task?: Task,
    errorOrReason?: Error | TimerSaturationReason
  ) {
    super(type)
    if (task != null) {
      this.#task = task
    }
    if (typeof errorOrReason === 'string') {
      this.#reason = errorOrReason
    } else if (errorOrReason != null) {
      this.#error = errorOrReason
    }
  }
}

export { BenchEvent }
