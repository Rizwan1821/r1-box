# Private station installation
Use a supported Node.js 24.x distribution. Runtime dependencies: Node with node:sqlite and the vendored QR module. The package lock declares zero external npm dependencies. No separate build is required. On Linux run the README commands. On Windows:
```powershell
Set-Location "$HOME\Downloads"
Expand-Archive .\R1-Box.zip -DestinationPath .\RIZ-Box-Release
Set-Location .\RIZ-Box-Release\r1-box
code .
node --version
npm.cmd ci --offline --ignore-scripts --no-audit --no-fund
npm.cmd test
npm.cmd start
```
For a prepopulated demonstration, use a new path. In PowerShell run `node scripts/demo.js runtime/walkthrough.sqlite3`, then `$env:R1_BOX_DB="runtime/walkthrough.sqlite3"` and `npm.cmd start`. On Linux: `node scripts/demo.js runtime/walkthrough.sqlite3` followed by `R1_BOX_DB=runtime/walkthrough.sqlite3 npm start`. The seed script refuses to overwrite a file. The 33-second interval in the synthetic example was seeded; field performance has not been measured.
Optional process variables R1_BOX_PORT (default 8782) and R1_BOX_DB (default runtime/handovers.sqlite3) are documented in .env.example. SQLite applies the schema on first launch. The loopback-only simulator requires no TLS setup, public DNS, paid hosting, or account. A working local setup is the deployment target. Never forward it onto a shared network.
Stop the process before backing up the database. Copy the file to encrypted storage, open a restored copy with the DB override and verify the timeline. Treat paths, aliases, receipts and event times as private. For upgrades extract a fresh release, test with a copy, and keep the previous binary/source and its matched DB for rollback. Only the operator should be able to read the runtime folder. Restarting rotates every role link; still-valid unconsumed pickup passes expire at their original deadlines.
Common errors: choose another port for EADDRINUSE. Use Node 24 for node:sqlite. An expired reservation needs a new reference. Regenerate a stale pickup pass in the correct resident tab. A full station needs a pickup or an empty bay re-enabled. Local clock changes affect expiry and measured durations; use a synchronized host for a pilot.
