# RenoTrack Dashboard

The staff application (Admin and Inspector), in Angular. It talks to the API over HTTP only. Rules: `CLAUDE.md` §23.

```bash
npm ci
npm start          # http://localhost:4200, needs the API running with its https launch profile
npm run lint
npm run test:ci
npm run build      # the API's runtime package contains this output (RUNBOOK.md)
```

End-to-end tests are in `tests/RenoTrack.Dashboard.E2E`.
