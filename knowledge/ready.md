# Ready bubble on a full draining slot

At edge 2, output valid and downstream ready are both high. The slice can accept a new input that same edge. Its specified input ready is one; the witness drives zero. An observer counting only retired bytes could miss the throughput loss.

For this one-entry design, input ready equals empty OR downstream ready. A full-only input gate adds bubbles even if every byte arrives in order. Backpressure itself is legitimate in a general ready/valid interface. Do not apply this full-rate requirement to a design that never promised it.
