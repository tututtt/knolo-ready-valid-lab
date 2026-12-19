# When identical payloads hide stale replay

A passing equal-byte test cannot distinguish the reference slice from the stale replay mutant. Both retire four 11s in the always-ready example. The two masked pin traces match on all 17 edges, even though the second design fails with distinct bytes. Repeating the same single-byte payload can conceal both replay and overwrite.

Try 11, 22, 33, 44 with the same ready mask. At edge 2 the old output retires and the slice accepts 22. At edge 3 the reference presents 22, but the replay mutant still presents 11. Transfer counts alone miss that divergence.

Scope: this alias concerns observable pins in these fixtures. It does not identify a fault from an equal-data trace, nor establish correctness for other traffic.
