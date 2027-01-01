import { Bench } from '../../src'

const bench = new Bench({
  name: 'simple benchmark gc',
  setup: (_task, mode) => {
    // Run the garbage collector before warmup at each cycle
    if (mode === 'warmup' && typeof globalThis.gc === 'function') {
      globalThis.gc()
    }
  },
  time: 100
})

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
    await new Promise((resolve) => setTimeout(resolve, 1)) // we wait 1ms :)
  })

await bench.run()

console.log(bench.name)
console.table(bench.table())

// Output:
// simple benchmark gc
// ┌─────────┬───────────────┬───────────────────┬───────────────────┬────────────────────────┬────────────────────────┬─────────┐
// │ (index) │ Task name     │ Latency avg (ns)  │ Latency med (ns)  │ Throughput avg (ops/s) │ Throughput med (ops/s) │ Samples │
// ├─────────┼───────────────┼───────────────────┼───────────────────┼────────────────────────┼────────────────────────┼─────────┤
// │ 0       │ 'faster task' │ '1492.8 ± 0.36%'  │ '1273.0 ± 54.00'  │ '725660 ± 0.14%'       │ '785546 ± 34799'       │ 66987   │
// │ 1       │ 'slower task' │ '1160046 ± 2.69%' │ '1153624 ± 66912' │ '967 ± 22.46%'         │ '867 ± 52'             │ 87      │
// └─────────┴───────────────┴───────────────────┴───────────────────┴────────────────────────┴────────────────────────┴─────────┘
