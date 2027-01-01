import { Bench } from '../../src'

const bench = new Bench({ name: 'simple benchmark', time: 100 })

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
// simple benchmark
// ┌─────────┬───────────────┬───────────────────┬───────────────────┬────────────────────────┬────────────────────────┬─────────┐
// │ (index) │ Task name     │ Latency avg (ns)  │ Latency med (ns)  │ Throughput avg (ops/s) │ Throughput med (ops/s) │ Samples │
// ├─────────┼───────────────┼───────────────────┼───────────────────┼────────────────────────┼────────────────────────┼─────────┤
// │ 0       │ 'faster task' │ '1580.3 ± 0.56%'  │ '1222.0 ± 2.00'   │ '732814 ± 0.19%'       │ '818331 ± 1342'        │ 63280   │
// │ 1       │ 'slower task' │ '1149237 ± 2.22%' │ '1123848 ± 45568' │ '876 ± 1.53%'          │ '890 ± 37'             │ 88      │
// └─────────┴───────────────┴───────────────────┴───────────────────┴────────────────────────┴────────────────────────┴─────────┘
