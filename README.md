# R1 Box

A courier at an apartment gate can reserve a bay, deposit a food order and leave. A resident sees the deposit, generates a five-minute pickup pass, and presents it at the gate. The operator records collection and releases the bay. The station measures courier handover time separately from time spent waiting for the resident.

![Gate receipt and handover timeline after a completed synthetic pickup](screenshots/gate.png)

The capture follows one order from courier arrival through simulated deposit to a redeemed pickup pass. The pass is omitted from the captures. The [courier view](screenshots/courier.png) shows where courier time stops, and the [resident view](screenshots/resident.png) shows the collected order.

### Start on an existing computer

Install Node.js 24.x, extract the release, and open a terminal in **r1-box**. The QR encoder is bundled and the database engine is included in Node. No registry, hardware or account is required.

```sh
npm ci --offline --ignore-scripts --no-audit --no-fund
npm test
npm start
```

On Windows PowerShell, `npm.cmd` works when PowerShell prevents execution of npm.ps1. Open the four local URLs printed in the terminal in separate tabs. Each link represents a synthetic station user.

1. As **courier-01**, select **flat-101**, enter an order reference and reserve a bay. Confirm simulated deposit after the handover.
2. In **flat-101**, refresh the inbox or wait for its poll. Issue a pickup pass. The other resident has a separate inbox.
3. At **gate-01**, scan the plain-text QR using a keyboard-emulating reader or paste its equivalent text and confirm pickup. The previous pass expires on reissue. A consumed pass cannot release a second order.
4. Open the handover timeline. The receipt links arrival, deposit, and pickup. The resident can report an issue. The gate operator can mark it reviewed and disable an empty bay for maintenance.

The inbox polls every ten seconds while visible. A resident can refresh immediately. Each view shows up to 100 records, prioritizing active handovers and open disputes. The software cannot sense a door opening, authenticate physical recipients, measure temperature, or send a phone notification. The demo uses four bays, two synthetic residents and one trusted operator. Camera capture and production identity provisioning are outside this release.

[Installation, backup and rollback](docs/deployment.md) · [Architecture](docs/architecture.md) · [Test evidence](docs/testing.md) · [Security](SECURITY.md). MIT except the attributed QR encoder under vendor/qr. Developed with AI assistance.
