# Output changes during a stall

Edge 2 presents 11 while the receiver is not ready. The upstream source offers 22, but its input is not accepted. At edge 3 the output changes to 22. The receiver has never taken 11.

A held output must stay valid with the same data through the sampling edge that releases backpressure, unless reset intervenes. Check that the payload write enable follows acceptance, not just input valid. Verify the source also keeps 22 stable while blocked. This differs from replay on a simultaneous transfer.
