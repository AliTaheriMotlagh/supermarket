# Card readers are reached through a bridge service, one per PSP

Each Iranian PSP has its own PC-POS protocol, usually shipped as a Windows library, documented to its customers rather than publicly, and changing with terminal models. The store server therefore speaks one small HTTP contract to a **bridge** beside the terminal, and the bridge wraps the PSP's library; adding a PSP means writing a bridge, not changing the system. A simulator driver serves training and tests.

## Considered Options

- **Implement each PSP protocol in the server**: no extra service, but reverse-engineered protocols without specifications or hardware to test against would fail at the counter.
- **Browser talks to the terminal** (Web Serial / USB): avoids the server hop, but works only in some browsers and still needs each protocol.

## Consequences

The server calls the bridge, so terminals must be reachable from the store server on the LAN. Every charge request is recorded before it is sent and its outcome after, so an approval without a saved receipt is listed at shift close.
