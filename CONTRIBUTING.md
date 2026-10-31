# Contributing to Hell Yeah PDF

Start with the [README](README.md#get-started) to run the app and the [project structure guide](docs/project-structure.md) to find the right feature. The [documentation index](docs/README.md) separates implementation guides from longer-term plans.

## Before you change code

- Read [AGENTS.md](AGENTS.md). For Next.js changes, read the relevant guides in the installed `node_modules/next/dist/docs/` rather than assuming older examples apply.
- Inspect the worktree and preserve unrelated existing changes.
- Check the [capability inventory](README.md#what-works-today). A dashboard entry does not necessarily have a working implementation.
- Choose a focused task and describe its observable outcome.

## Put code where it belongs

- `app/`: routes and composition.
- `features/<tool>/`: the tool's screen, controller and domain behavior.
- `components/`: reusable workspace/theme/UI pieces.
- `lib/document-runtime/`: shared job contracts, worker transport, operations, adapters and artifact delivery.
- `workers/`: worker entry points.
- `tests/`: architecture rules, shared runtime tests and feature-specific tests.

Do not import another feature's internals. Extract a shared responsibility deliberately if two tools genuinely need it. Keep domain calculations independent of UI and engine code independent of React/toasts.

## Preserve the product's language

- Use the existing fonts, design tokens and light/dark theme behavior.
- Use Phosphor icons through `react-icons/pi` for new product controls.
- Reuse existing button treatments without changing their geometry incidentally.
- Prefer clear states and useful labels over decorative panels or extra steps.
- Make scroll areas, next-step controls and keyboard focus reachable on small screens.

## Check your work

```bash
npm run check
npm run build
```

`check` runs tests, TypeScript and ESLint. `npm run test:architecture` runs only the import/boundary checks. The test scripts are verified with Node.js 22.23.1 and use Node's native TypeScript runner; use a compatible version.

For PDF changes, also exercise the browser flow with synthetic files. Reopen the exported PDF and inspect page order, content, dimensions or rotation as appropriate. Check cancel/retry and edit → download → edit → download when relevant. A toast or screenshot alone does not verify the exported file.

`npm run build` also writes `public/sw.js` (git-ignored) for opt-in offline use. The committed Playwright suite runs with `npm run test:browser`. After `npm run build` it starts the production server itself on port 3100; set `PLAYWRIGHT_BASE_URL` to test a server you already run instead (use `localhost`, not `127.0.0.1`, for `next dev`). Install Chromium with `npx playwright install chromium`, or set `PLAYWRIGHT_CHROMIUM_EXECUTABLE` to an existing compatible executable. Set `PLAYWRIGHT_BASE_URL` to test another port or the production server. See the [preview milestone](docs/pdf-preview-milestone.md) for exact commands and limits.

Use `npm run test:fixtures` and the [merge testing guide](docs/merge-worker-milestone.md) for harmless sample inputs. Never commit personal invoices or private documents as fixtures.

## Explain the handoff

State what changed, how you verified it and what limitations remain. Update the closest implementation guide and any source links affected by file moves. Mark proposals as proposals.

Keep dependency changes intentional and separate where possible. Do not add a backend, upload user documents, change tax policy or deploy as a side effect of a local refactor.
