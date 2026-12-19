# Which byte disappeared?

A local Knolo lab for a one-entry ready/valid pipeline. It pairs a portable knowledge image with a pin-level checker and a small SystemVerilog experiment. No account, model, HDL simulator or network is needed for the main demo after the npm install.

A source hands over **22** as the receiver takes **11**. Two failures are possible on the next edge. Knolo returns the same two articles in the same order for both. Inspecting one signal changes which article should be cited.

| After the swap | Output valid | Output byte | Evidence to use |
| --- | ---: | ---: | --- |
| Reference | 1 | 22 | The replacement survived |
| Stale replay | 1 | 11 | [First hit](knowledge/stale.md) |
| Missing replacement | 0 | irrelevant | [Second hit](knowledge/drop.md) |

Run `npm run demo -- alias` to see a harder case. With four identical inputs, the reference and faulty implementation produce identical masked traces. With distinct bytes, the replay appears at edge 3. The monitor cannot infer the hidden implementation from an indistinguishable trace.

## Run locally

Use Node 22 or later and npm. The recorded run used Node 24.15.0 and Icarus Verilog 12 on Windows.

```sh
npm ci --ignore-scripts --no-fund --no-audit
npm test
npm run demo -- drop
npm run demo -- stale
npm run demo -- alias
npm run verify
```

The tests include 4,096 independently generated legal request/readiness pairs. The verifier rebuilds the V5 image from [seven notes](knowledge), checks the bytes, starts the published Knolo MCP server over stdio and replays nine cases. It checks each stored bundle and a fresh, caller-redacted export with `knolo receipt verify` and `knolo receipt cite`. The query result must match across replays. Receipt IDs and timestamps can change.

Other demonstrations are `hold`, `flush`, `ready`, `reference`, `pending` and `source`. The last two use a shortened capture and a deliberately altered source respectively.

## Read an Icarus VCD directly

To see why edge ordering matters, compile the [short capture bench](rtl/capture.sv) with Icarus. Run in a fresh checkout. The bench writes `trace.vcd` in the working directory, replacing any file with that name.

```sh
iverilog -g2012 -s capture -o capture.vvp rtl/slice.sv rtl/capture.sv
vvp capture.vvp +mode=1
npm run demo -- trace.vcd capture.dut
```

Look at edge 3, immediately **before tick #35000** in this 1 ps trace. Mode 1 has already lost 22. Try mode 2 for a valid output of 11, or mode 0 for the reference. The reader also accepts `capture` as the scope for the top-level pins. The two scopes must produce identical samples.

For your own VCD, select one dotted module scope with the eight names below. Use single-bit logic for the controls, and eight-bit vectors for both data ports. The reader supports the conventional Icarus ASCII layout with one declaration or value change per line. It keeps only these pin values and the extracted samples.

| Clock and reset | Source | Receiver |
| --- | --- | --- |
| `clk`, `rst` | `iv`, `ir`, `din[7:0]` | `ov`, `ready`, `dout[7:0]` |

Start with clock low and reset active on the first rising edge. Drive stimulus before the sampling tick. For a rising edge at time T, the reader uses the last values at times **strictly less than T**. It ignores every update at T for that sample, even an output line written before the clock line. This removes file-order dependence for nonblocking register updates. A zero-delay testbench race cannot be resolved from this view. Tick numbers use the VCD's own timescale. The reader rejects unknown clocks, unknown sampled controls or active payloads, dump gaps and multiple transitions of the clock at one tick.

## Bring a CSV trace

Save the following as `capture.csv` and run `npm run demo -- capture.csv`. The first data row is edge 0. The final row shows the missing replacement.

```csv
rst,iv,ir,din,ov,ready,dout
1,0,0,0,0,0,0
0,1,1,11,0,1,0
0,1,1,22,1,1,11
0,1,1,33,0,1,0
```

- Supply one settled sample immediately before each rising edge. Begin with synchronous active-high reset. Reset discards the slot, cancels upstream holds and takes priority over both handshakes.
- Input transfers when `iv && ir`. Output transfers when `ov && ready`. Data fields are unsigned decimal bytes. Boolean fields must be 0 or 1. Replace invalid-lane data with 0. The parser rejects unknown logic.
- This slot has no combinational bypass. An accepted input occupies the next cycle. The input-ready equation `!ov || ready` is a specific full-rate design requirement. It is stricter than general ready/valid flow control.
- A blocked source must hold its offer through acceptance. The monitor checks this first, checks the visible slot, and checks throughput last. It stops at the first discrepancy. Counts on an error row cover prior edges. A truncated trace with an occupied slot ends as `pending`.
- The console shows your trace locally. Only a fixed query chosen by the monitor reaches the local server. The pack includes only the seven notes. Unsupported observations produce no article.

The pages describe the included fixtures. Use the edge and byte values from **your** trace when comparing a new example.

### When the checker withholds a citation

Suppose the slice retires 11 and accepts 22. A valid 11 at the next edge matches the replay example. A valid 99 produces a generic data mismatch with no article. Similarly, the ready-bubble article applies only when a full slot can drain and input ready stays low. A wrong ready value under other conditions is still reported.

For the replay check, an observable turnover is a simultaneous transfer with a following non-reset sample. On a clean trace with at least one observable turnover, the checker flags a blind spot if every such turnover uses equal bytes. Other transfers can use distinct bytes. A reset before the next sample cancels that comparison.

## Check the evidence without running the simulator

- [Image](evidence/slice.v5) · [Decisions and complete verify/cite outputs](evidence/transcript.json) · [Drop bundle](evidence/drop.json) · [Replay bundle](evidence/stale.json)
- SHA-256 `4cf97f2b097bf5137f2312c91cf5df37c7f104e8b928ca02f79332741cf4addb`
- stateRoot `sha256-0c6b8bfd9b46f62b9ce4fe422c1fa5a02b83dfbaa0c7d153a3021476d638c301`

```sh
node node_modules/@knolo/cli/bin/knolo.mjs receipt verify evidence/drop.json --pack evidence/slice.v5
node node_modules/@knolo/cli/bin/knolo.mjs receipt cite evidence/drop.json --pack evidence/slice.v5
```

The shared query is `old byte simultaneous replacement`. [The monitor](scripts/monitor.mjs) computes the observation from the pins. [The selector](scripts/cases.mjs) requires exactly one full match at the pinned root for the corresponding source. It reads the full object with `knolo_get` and compares the text to the local page. The receipt attests to retrieval of the **set**. Selecting the explanation is a separate, tested decision. A valid receipt alone cannot establish circuit behavior.

## Reproduce all 1,536 simulations

With `iverilog` and `vvp` on PATH, run `npm run simulate`. This compiles [the slice and testbench](rtl/slice.sv) and checks the full stream digest, eight example traces and counts against [runs.json](runs.json). It also compares three independent VCD captures in both scopes with the corresponding six sampled rows. Every configuration covers 64 downstream readiness masks on edges 1–6, with and without a second reset at edge 3. Edges 7–16 drain. The source offers four bytes per run, repeating 11 or sending 11, 22, 33, 44. The monitor sees no fault selector.

| First discrepancy by variant | Distinct inputs, out of 128 | Equal inputs, out of 128 |
| --- | ---: | ---: |
| Reference | 0 | 0 |
| Missing replacement | 128 | 128 |
| Stale replay | 128 | 0 |
| Overwrite during stall | 96 | 0 |
| Reset retained data | 64 | 64 |
| Input-ready bubble | 128 | 128 |

The reset fault is observable only in the 64 runs per column with a second reset. The stall fault needs a blocked output and a distinguishable incoming byte. These are counts for a bounded schedule, not a proof over arbitrary streams.

## Optional integration check

Can an agent recover enough RTL from the code index to reproduce the failure?
And what should a host say when it only has a search result, without the trace?

The [review checkout](https://github.com/tututtt/knolo-core/tree/422b6ce0b7a7363c9636c800bbabb012cc81188e) combines three proposed changes to Knolo. It includes the [RTL index](https://github.com/HiveForensics-AI/knolo-core/pull/1983), the [Magentic adapter](https://github.com/HiveForensics-AI/knolo-core/pull/1984) and [Box section boundaries](https://github.com/HiveForensics-AI/knolo-core/pull/1986). These are review builds. The regular lab above uses published packages and works independently.

Use a fresh Python 3.13 environment, Node 24.24 or later in the 24.x series, Icarus Verilog and Git. Start in this lab after `npm ci`. The commands assume the sibling directory `knolo-review` is unused. They use a local checkout that you trust and have reviewed.

```sh
git clone --depth 1 --branch verify/combined-lanes https://github.com/tututtt/knolo-core.git ../knolo-review
git -C ../knolo-review rev-parse HEAD
# Expected 422b6ce0b7a7363c9636c800bbabb012cc81188e
cd ../knolo-review
npm ci --ignore-scripts --no-audit --no-fund
npm run build --workspace @knolo/code
npm run build --workspace @knolo/box
npm run build --workspace @knolo/mcp
python -m pip install -r examples/magentic/requirements.txt
cd ../knolo-ready-valid-lab
node scripts/crosscheck.mjs ../knolo-review
```

Set `PYTHON` to the interpreter path if the command is not `python`. The check reads the three module bodies from the index and compiles the extracted `slice` and `capture` in a temporary directory. The control finishes clean. Mode 1 drops the replacement and mode 2 replays the old byte, both at edge 3.

Box then rebuilds the seven notes. The script checks that the exported image is byte-for-byte identical to the published fixture. Magentic sends nine concurrent lookups to a local MCP process and replays the resulting receipts in a fresh process. Six lookups return an excerpt. The other three (`alias`, `stale`, `drop`) match multiple articles, so this host withholds a quote. The trace-aware demo can go further because it also sees the pins.

## Rebuild or adapt

After intentional changes, `node scripts/simulate.mjs --record` replaces the simulation record. `npm run build` replaces the image, transcript and receipts. Update the pins and measurements here if they change. Ordinary verification leaves the recorded files untouched. Git stores the V5 file as binary and the text fixtures with LF line endings.

This example was developed with OpenAI Codex. The circuit, stimuli, notes and tests were created for this lab. All traces are synthetic. Distributed under [Apache-2.0](LICENSE).
