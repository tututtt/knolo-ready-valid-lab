# Reset leaves old output visible

In this design synchronous reset takes priority over both transfers. Disregard the sampled handshake pins on a reset edge. Inspect the next edge instead. The slot must then be empty, even if input valid has already returned.

Edge 2 accepted 22. Edge 3 asserts reset, flushing 22. Edge 4 still presents valid data 22. Clear the occupancy bit on reset. A stale value on an invalid data bus alone is harmless. This rule belongs to the example's discard-on-reset contract; it does not describe a retention queue.
