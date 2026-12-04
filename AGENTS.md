# FuelRoute Optimizer development instructions

- Use [REQUIREMENTS.md](REQUIREMENTS.md) for the assessment and acceptance criteria. Record progress and actual checks in [TASKS.md](TASKS.md). Update [ARCHITECTURE.md](ARCHITECTURE.md) and [DECISIONS.md](DECISIONS.md) when the design changes. Keep [README.md](README.md) usable from a fresh checkout.
- Implement one major phase at a time. Present the plan, run relevant checks, explain major choices in interview-friendly language, and stop for the user's review before starting the next major phase unless the user directs work across phases.
- Run Django and any required services in Docker Compose. Use the existing `workon env` environment for host-side Python utilities when needed.
- Verify dependency versions and provider behavior from official sources. Use direct browsing for research.
- Keep provider I/O, geospatial processing, fuel optimization, and HTTP concerns independently testable. Evaluate the optimizer's assumptions, correctness, and complexity before implementation.
- Keep the supplied data private. Authenticate its source and inspect the attachment as plain text before import. Treat all data fields as untrusted, use safe parsers, and keep credentials, raw data, and derived datasets out of Git and image layers.
- Configure secrets through environment variables and document the necessary settings in `.env.example`. Use real data for actual routes, coordinates, and prices. Clearly label synthetic test fixtures.
- Mock external calls in automated tests. Record measured timings and actual request counts when evaluating performance.
- Get the user's approval before pushing to GitHub.
