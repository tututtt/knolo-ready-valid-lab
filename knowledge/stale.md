# Old byte after simultaneous replacement

At a full slot with ready asserted and another valid input, pop the old output and push the replacement on the same edge. Do not compare the current output to the input arriving at that edge. The replacement belongs on the next edge.

In the replay witness, edge 2 retires 11 and accepts 22. Edge 3 presents 11 instead of 22. Both the transfer count and output valid look fine. Check whether the data register updates only when empty while the valid bit handles turnover correctly.

Repeat with distinct bytes before drawing conclusions. Identical payloads can mask this problem. Unlike the missing replacement case, this output is valid.
