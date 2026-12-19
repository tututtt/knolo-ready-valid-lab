# Missing replacement after simultaneous turnover

The input and output both transfer on edge 2. The receiver takes 11, and the source relinquishes 22. The one-entry slice must remain full. At edge 3 the output is invalid. Byte 22 has no visible slot even though the input handshake completed.

Inspect write priorities when the pop and push enables are both true. A trailing clear of the valid bit can discard the replacement. In this fixture the old byte does not replay: no byte is presented. This diagnosis assumes a registered slot with no intervening bubbles.
