# The register prices from its own copy of the catalog

Each register holds the whole catalog in memory (fetched by delta since the last version, cached on the device) and resolves scans, searches and prices locally, with the same pricing code the server uses; the server re-prices every receipt and refuses it if the paid total differs. Scans therefore cost microseconds whatever the network does, and the register keeps selling during an outage: receipts wait in an outbox and are sent later with a client-generated id, so a receipt sent twice is recorded once.

## Considered Options

- **Ask the server for each scan**: one source of truth, but every scan waits on the network and a cable fault stops the lane.

## Consequences

Pricing lives in one shared package that must stay free of server and browser dependencies (enforced by the boundary rules). A price change reaches registers within a minute; a receipt made offline before the change is refused when sent and shown to the manager to resolve.
