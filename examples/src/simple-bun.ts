import { Bench, nToMs } from '../../src'

const bench = new Bench({
  name: 'simple benchmark bun',
  now: () => nToMs(Bun.nanoseconds()),
  setup: (_task, mode) => {
    // Run the garbage collector before warmup at each cycle
    if (mode === 'warmup') {
      Bun.gc(true)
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
// simple benchmark bun
// ┌───┬─────────────┬──────────────────┬──────────────────┬────────────────────────┬────────────────────────┬─────────┐
// │   │ Task name   │ Latency avg (ns) │ Latency med (ns) │ Throughput avg (ops/s) │ Throughput med (ops/s) │ Samples │
// ├───┼─────────────┼──────────────────┼──────────────────┼────────────────────────┼────────────────────────┼─────────┤
// │ 0 │ faster task │ 1574.1 ± 0.62%   │ 1220.0 ± 5.00    │ 730186 ± 0.17%         │ 819672 ± 3373          │ 63529   │
// │ 1 │ slower task │ 1093544 ± 1.23%  │ 1075586 ± 12444  │ 917 ± 0.97%            │ 930 ± 11               │ 92      │
// └───┴─────────────┴──────────────────┴──────────────────┴────────────────────────┴────────────────────────┴─────────┘
