import {
  Bench,
  type ConsoleTableConverter,
  formatNumber,
  mToNs,
  type Task,
} from '../../src'

// A custom converter for `bench.table()` that renders a compact,
// latency-focused view — omitting the throughput columns (and, for errored
// tasks, the stack trace) the default converter includes. Pass any function
// with the `ConsoleTableConverter` signature to `bench.table()` to customize
// the rows `console.table` prints.
const compactConverter: ConsoleTableConverter = (
  task: Task
): Record<string, number | string> => {
  const state = task.result.state
  /* eslint-disable perfectionist/sort-objects */
  return {
    'Task name': task.name,
    ...(state === 'aborted-with-statistics' || state === 'completed'
      ? {
          'Latency avg (ns)': `${formatNumber(mToNs(task.result.latency.mean))} \xb1 ${formatNumber(task.result.latency.rme)}%`,
          'Latency med (ns)': `${formatNumber(mToNs(task.result.latency.p50))} \xb1 ${formatNumber(mToNs(task.result.latency.mad))}`,
          Samples: task.result.latency.samplesCount,
        }
      : state !== 'errored'
        ? {
            'Latency avg (ns)': 'N/A',
            'Latency med (ns)': 'N/A',
            Samples: 'N/A',
            Remarks: state,
          }
        : {
            Error: task.result.error.message,
          }),
    ...(state === 'aborted-with-statistics' && {
      Remarks: state,
    }),
  }
  /* eslint-enable perfectionist/sort-objects */
}

const bench = new Bench({ name: 'compact table benchmark', time: 100 })

bench
  .add('faster task', () => {
    let sum = 0
    for (let i = 0; i < 1000; i++) {
      sum += Math.sqrt(i)
    }
    // Returning the sum keeps the loop observable to the JIT
    return sum
  })
  .add('slower task', async () => {
    await new Promise(resolve => setTimeout(resolve, 1)) // we wait 1ms :)
  })

await bench.run()

console.log(bench.name)
console.table(bench.table(compactConverter))

// Output:
// compact table benchmark
// ┌─────────┬───────────────┬───────────────────┬───────────────────┬─────────┐
// │ (index) │ Task name     │ Latency avg (ns)  │ Latency med (ns)  │ Samples │
// ├─────────┼───────────────┼───────────────────┼───────────────────┼─────────┤
// │ 0       │ 'faster task' │ '1595.6 ± 0.70%'  │ '1223.0 ± 4.00'   │ 62672   │
// │ 1       │ 'slower task' │ '1160476 ± 5.03%' │ '1173064 ± 46939' │ 87      │
// └─────────┴───────────────┴───────────────────┴───────────────────┴─────────┘
