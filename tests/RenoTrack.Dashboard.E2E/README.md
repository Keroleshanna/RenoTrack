# Dashboard end-to-end tests

They drive the built Dashboard in a real browser against the real API and a real SQL Server. Nothing is
stubbed. What a component test can prove belongs in a component test; these cover what only the whole
system shows: a quote's way from enquiry to paid invoice, what each role can reach, what happens when the
connection drops, and whether every screen fits every device.

## Running them

1. A SQL Server that is reachable and may be written to, for example
   `docker run -e ACCEPT_EULA=Y -e MSSQL_SA_PASSWORD=<password> -p 1433:1433 mcr.microsoft.com/mssql/server:2022-latest`
2. The API published with the Dashboard inside it, as the runtime package has it:

   ```
   (cd src/RenoTrack.Dashboard && npm ci && npm run build)
   dotnet publish src/RenoTrack.Api -c Release -o <folder> \
     -p:DashboardDist="$PWD/src/RenoTrack.Dashboard/dist/RenoTrack.Dashboard/browser"
   ```
3. From this folder:

   ```
   npm ci && npx playwright install chromium
   E2E_API=<folder> E2E_SQL="Server=localhost,1433;User Id=sa;Password=<password>;TrustServerCertificate=True" npm test
   ```

Every run creates a database of its own (`RenoTrackE2E_<time>`) and never touches another one. The
accounts and passwords are fixed test values that exist only in that database.
