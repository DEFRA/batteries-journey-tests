# batteries-journey-tests

Regression E2E suite for **Batteries EPR**, validating UI components and user
journeys across the registration, submissions and obligations services. Built
on [Playwright Test](https://playwright.dev/) (JavaScript, ESM) and run on the
CDP Portal, on GitHub, or locally.

Working on this repo with an AI agent? Start at [AGENTS.md](AGENTS.md).

- [Prerequisites](#prerequisites)
- [Setup](#setup)
- [Running the tests](#running-the-tests)
  - [Against services already running on localhost](#against-services-already-running-on-localhost)
  - [Against the Docker Compose stack](#against-the-docker-compose-stack)
  - [Against a CDP environment](#against-a-cdp-environment)
- [Environment variables](#environment-variables)
- [Folder structure](#folder-structure)
- [Docker Compose stack](#docker-compose-stack)
- [CDP Portal](#cdp-portal)
- [GitHub workflow](#github-workflow)
- [Licence](#licence)

## Prerequisites

- [Node.js](http://nodejs.org/) 26.10.0, pinned in [`.nvmrc`](./.nvmrc). `package.json` requires Node.js 26 or newer (`nvm use` picks up `.nvmrc`)
  - Windows: `nvm-windows` ignores `.nvmrc`, so run `nvm install 26.10.0` and
    `nvm use 26.10.0`. The npm scripts work in PowerShell, `cmd`, Git Bash and
    WSL2; Docker Desktop must use Linux containers.
- [Docker](https://www.docker.com/) with Compose v2
- [AWS CLI](https://aws.amazon.com/cli/) — for poking floci (local AWS) resources
- [awslocal](https://github.com/localstack/awscli-local) (optional) — preconfigured AWS CLI wrapper
- The six service repos cloned next to this one (needed to build them from
  source and for agents to read their code):

  ```
  ../waste-batteries-reg-frontend      ../waste-batteries-reg-backend
  ../waste-batteries-submit-frontend   ../waste-batteries-submit-backend
  ../waste-batteries-obligations-fe    ../waste-batteries-obligations-be
  ```

Previously published images of every service are on
[DEFRA DockerHub](https://hub.docker.com/u/defradigital).

## Setup

```bash
nvm use
npm install
npx playwright install chromium   # add firefox / webkit to test those browsers
```

## Running the tests

Three run modes, chosen with `RUN_MODE` (the npm scripts set it for you).

### Against services already running on localhost

Fastest loop for writing a test. Start the frontends (and the backends they
call) with their own run scripts, e.g. for registration:

```bash
cd ../waste-batteries-reg-frontend
docker compose up -d --wait cdp-defra-id-stub redis   # Defra ID stub + Redis
npm run dev                                            # http://localhost:3000
```

Then:

```bash
npm run test:local
```

The browser is visible and the HTML report opens when the run finishes. Point
at other ports with `REGISTRATION_FRONTEND_URL`, `SUBMISSIONS_FRONTEND_URL` or
`OBLIGATIONS_FRONTEND_URL`.

### Against the Docker Compose stack

Closest local copy of CI. This is the same command the GitHub workflow runs.

```bash
npm run stack:up        # pull DockerHub images, start everything, wait for health
npm run test:github
npm run stack:down
```

On Apple silicon, build the services from the sibling repos instead (see
[Docker Compose stack](#docker-compose-stack)):

```bash
npm run stack:up:build
npm run test:github
```

### Against a CDP environment

```bash
ENVIRONMENT=dev npm run test:e2e
ENVIRONMENT=test npm run test:e2e
```

Targets `https://waste-batteries-*.${ENVIRONMENT}.cdp-int.defra.cloud`. CDP
environments are only reachable from the platform, so this normally runs on the
[CDP Portal](#cdp-portal).

### Other useful commands

```bash
BROWSER=firefox npm run test:github     # chromium (default), firefox, webkit
PROFILE=@smoke npm run test:github      # only tests whose title or tag matches
npm run test:e2e:ui                   # only browser tests (@ui) against a CDP environment
npm run test:e2e:api                  # only API tests (@api) against a CDP environment
npm run test:report                   # reopen the last HTML report
npm run test:local:debug              # step through with the Playwright Inspector
npm run lint && npm run format:check
```

## Environment variables

| Variable                    | Default                                   | Purpose                                                                       |
| --------------------------- | ----------------------------------------- | ----------------------------------------------------------------------------- |
| `RUN_MODE`                  | `local`                                   | `local`, `github` or `e2e` (set by the npm scripts)                           |
| `ENVIRONMENT`               | `dev`                                     | CDP environment for `e2e` mode                                                |
| `BROWSER`                   | `chromium`                                | `chromium`, `firefox` or `webkit`                                             |
| `HEADED`                    | `false` (`true` in `test:local`)          | Show the browser                                                              |
| `PROFILE`                   | —                                         | Filter by title or `@tag` (regex), or run one spec file if it ends in `.js`   |
| `REGISTRATION_FRONTEND_URL` | `http://localhost:3000`                   | Registration frontend (ignored in `e2e` mode)                                 |
| `SUBMISSIONS_FRONTEND_URL`  | `http://localhost:3001`                   | Submissions frontend (ignored in `e2e` mode)                                  |
| `OBLIGATIONS_FRONTEND_URL`  | `http://localhost:3002`                   | Obligations frontend (ignored in `e2e` mode)                                  |
| `ADMIN_FRONTEND_URL`        | `http://localhost:3003`                   | Admin panel frontend (ignored in `e2e` mode)                                  |
| `ADMIN_TEST_USERNAME`       | —                                         | Entra ID test account for the admin specs on TEST (skips if unset)            |
| `ADMIN_TEST_PASSWORD`       | —                                         | Password for that account; never commit it                                    |
| `CDP_API_KEY`               | —                                         | `e2e` mode from a laptop: Developer API key, routes API tests via the gateway |
| `SUBMISSIONS_BACKEND_URL`   | `http://localhost:8085`                   | Submissions backend for API tests (ignored in `e2e` mode)                     |
| `OBLIGATIONS_BACKEND_URL`   | `http://localhost:8086`                   | Obligations backend for API tests (ignored in `e2e` mode)                     |
| `DEFRA_ID_STUB_URL`         | `http://localhost:3200`                   | Defra ID stub that issues API test tokens (ignored in `e2e` mode)             |
| `DEFRA_ID_USER`             | `batteries-journey-autotests@example.com` | Stub user the API tests sign in as                                            |
| `DEFRA_ID_CLIENT_SECRET`    | `test_value`                              | Stub client secret (the stub's dummy value)                                   |
| `HTTP_PROXY`                | —                                         | Egress proxy; set by the CDP Portal                                           |
| `CI`                        | —                                         | Set by `test:github`: one worker, one retry, `test.only` forbidden            |
| `<SERVICE>_TAG`             | `latest`                                  | Compose image tag per service, e.g. `WASTE_BATTERIES_REG_FRONTEND_TAG`        |
| `<SERVICE>_PATH`            | `../<service>`                            | Source location for `compose.build.yml`                                       |
| `ADMIN_STACK`               | —                                         | `true` when the Compose stack has the admin profile; runs `specs/ui/admin`    |

## Folder structure

```
tests/
  specs/      # test files (*.e2e.js)
    ui/       # browser tests, one subfolder per frontend:
              #   registration/, submissions/, obligations/, admin/
    api/      # API tests calling a backend directly, e.g. submissions/
  pages/      # Page Objects (*.page.js)
  flows/      # business workflows spanning several pages
  fixtures/   # test.extend() fixtures
  utils/      # helpers (env.js)
flows/        # journey documentation with status markers
.ai/          # agent rules, skills and the migration plan
docker/
  config/     # defaults.env + one .env per service
  scripts/    # floci and mongodb init scripts
bin/publish-tests.sh   # uploads the report on the CDP Portal
playwright.config.js
compose.yml, compose.build.yml
action.yml             # composite action for running this suite from other repos
```

## Docker Compose stack

[`compose.yml`](compose.yml) runs everything on one network
(`batteries-journey-tests`), so services resolve each other by name:

| Service                           | Host port  | Notes                                                                        |
| --------------------------------- | ---------- | ---------------------------------------------------------------------------- |
| `waste-batteries-reg-frontend`    | 3000       |                                                                              |
| `waste-batteries-submit-frontend` | 3001       |                                                                              |
| `waste-batteries-obligations-fe`  | 3002       |                                                                              |
| three backends                    | 8085, 8086 | submissions and obligations are published, for the admin specs' set-up calls |
| `mongodb`, `redis`                | —          |                                                                              |
| `floci`                           | 4566       | LocalStack substitute: S3, SQS, SNS, DynamoDB                                |
| `cdp-defra-id-stub`               | 3200       | Defra ID sign-in stub                                                        |
| `cdp-uploader`                    | 7337       | File uploads with mocked virus scanning                                      |
| `waste-batteries-admin-panel-fe`  | 3003       | Profile `admin` (see below)                                                  |
| `entra-stub`                      | 8080       | Profile `admin`: stand-in for Entra ID                                       |
| `playwright` (profile)            | —          | Optional: run the suite inside the stack                                     |

- **Image versions**: `docker compose pull` before a run (Compose does not
  auto-pull). Pin a version with its tag variable:
  `WASTE_BATTERIES_REG_FRONTEND_TAG=0.9.0 npm run stack:up`.
- **Build from source**: [`compose.build.yml`](compose.build.yml) builds all
  six services from the sibling repos as `:local` images. To test a service
  branch locally, check it out in the sibling and build only that service:

  ```bash
  git -C ../waste-batteries-reg-frontend switch feature/my-branch
  docker compose -f compose.yml -f compose.build.yml build waste-batteries-reg-frontend
  WASTE_BATTERIES_REG_FRONTEND_TAG=local npm run stack:up
  ```

- **Apple silicon**: DockerHub images are linux/amd64 only. Without Rosetta
  emulation (Rancher Desktop → Preferences → Virtual Machine → Emulation, or
  the Docker Desktop equivalent) the .NET backends fail their health checks.
  `npm run stack:up:build` avoids this by building native images.
- **Configuration**: `docker/config/defaults.env` holds shared settings;
  each service has its own `docker/config/<service>.env`.
- **AWS resources**: scripts in `docker/scripts/floci/` run when floci starts
  (buckets and queues for `cdp-uploader`, the Defra ID stub's DynamoDB table).
  Add service resources there.
- **Adding a service**: copy one of the commented examples at the bottom of
  `compose.yml`, add its `.env` file, and add a build entry in
  `compose.build.yml`.
- **Tests inside the stack**: `docker compose --profile playwright run --rm playwright`.

## Admin panel in the Compose stack

The admin panel specs (`tests/specs/ui/admin`) run in the GitHub pipeline.
The admin panel and its sign-in stand-in are in the Compose profile `admin`,
so a plain `docker compose up` is unchanged. API specs (`tests/specs/api`)
still do not run in the stack; they target a CDP environment. The admin specs
call the submissions and obligations APIs only to create their data.

```bash
docker compose -f compose.yml -f compose.build.yml build waste-batteries-admin-panel-fe
WASTE_BATTERIES_ADMIN_PANEL_FE_TAG=local docker compose --profile admin up --wait -d
ADMIN_STACK=true DEFRA_ID_STUB_URL=http://cdp-defra-id-stub:3200 npm run test:github
```

The last command needs `127.0.0.1 cdp-defra-id-stub` in `/etc/hosts` (see the
token issuer note below).

How it is wired, and why:

- **Entra stub.** `entra-stub` is `navikt/mock-oauth2-server`, with the sign-in
  page copied from the admin panel repo (`docker/config/entra-stub`). In
  `github` mode `EntraLoginPage.signIn` fills that page's form with admin
  claims (`roles: ["admin"]`, `scp: "Obligations.Read"`, and the test account's
  display name) instead of the Microsoft pages. The spec is the same as on
  TEST. The admin panel, the obligations service and the browser all use
  `entra-stub:8080`, so the token issuer matches. Chromium maps that name to
  `127.0.0.1` with a host resolver rule in `playwright.config.js`.
- **Admin panel image.** The published image is the production build. It only
  accepts an `https` sign-in provider and has no dev dependencies, so CI builds
  the admin repo's `development` stage from `main` (`compose.build.yml`) and
  runs it with `NODE_ENV=development`. A `Depends-On:` line for
  `waste-batteries-admin-panel-fe` builds that branch instead.
- **Obligations reads and writes.** The obligations service accepts the stub's
  Entra tokens for reads (`Entra__*` in its env file). Calculating needs a
  Defra ID token from `cdp-defra-id-stub`.
- **Service token.** Outside AWS there is no STS, so the obligations and
  submissions services use a shared development token (`SubmitApi__Mode` and
  `ServiceAuth__Mode` set to `Development`, which needs
  `ASPNETCORE_ENVIRONMENT=Development`).
- **Token issuer.** The Defra ID stub signs tokens with the host the caller
  used, and the backends accept only `cdp-defra-id-stub:3200`. The action adds
  `127.0.0.1 cdp-defra-id-stub` to `/etc/hosts` on the runner and sets
  `DEFRA_ID_STUB_URL` to that name.
- **MongoDB.** It runs as a one-node replica set, because the submissions
  service writes in transactions. The init script must not write: the set has
  no primary yet when it runs.
- **Who gets it.** The action input `admin-panel` turns all of this on. It is
  on for this repo's own runs only, so a service repo calling the workflow
  keeps its current stack. The MongoDB and development-token settings apply to
  every run.

## CDP Portal

Tests run from the CDP Portal under **Test Suites**: select this suite, pick
the environment, optionally set `PROFILE`, then **Run**. The Portal returns
pass/fail and a link to the report.

- Merging to `main` builds and publishes a new image
  (`.github/workflows/publish.yml`); the Portal always runs the latest
  successful build. Check the build is green in GitHub Actions before running.
- `entrypoint.sh` runs the suite in `e2e` mode, then `bin/publish-tests.sh`
  uploads `playwright-report/` (entry point `index.html`) to S3. The container
  exits non-zero if any test fails.
- Runs are killed after **2 hours**; the suite stops itself at 1h55 so the
  report is still published.
- `PROFILE` is passed straight to Playwright as a `grep` filter (title or
  `@tag`). A value ending in `.js` is a spec file name instead and runs only
  that file, for example `PROFILE=pom-submissions-retrieve-data.e2e.js`. The
  Portal does not accept spaces in a profile, so use `.` for a space in a title.

To build and run the image yourself (against the Compose stack):

```bash
docker build -t batteries-journey-tests .
docker run --rm --network batteries-journey-tests_batteries-journey-tests \
  -e RUN_MODE=github \
  -e REGISTRATION_FRONTEND_URL=http://waste-batteries-reg-frontend:3000 \
  batteries-journey-tests
```

(Without `RESULTS_OUTPUT_S3_PATH` the publish step reports that it is unset.)

## GitHub workflow

[`.github/workflows/journey-tests.yml`](.github/workflows/journey-tests.yml)
starts the Compose stack on the runner and runs `npm run test:github`. It runs
on every pull request (via `check-pull-request.yml`) and can be started by hand
or called from another workflow.

**Choosing service versions**, highest priority first:

1. `Depends-On:` lines in the pull request description, one per repo:

   ```
   Depends-On: waste-batteries-reg-frontend#feature/foo
   Depends-On: DEFRA/waste-batteries-obligations-be#bugfix/bar
   ```

2. The `*-branch` inputs when started by hand (Actions → Run Journey Tests on
   GitHub → Run workflow), along with the journey-tests branch and browser.
3. Otherwise the published DockerHub image (`latest`, built from main).

A chosen branch is checked out and built on the runner; the log of the
"Resolve service branches" step shows the ref used for every service.

**From a service repo**, run the suite against a newly built image with the
composite action:

```yaml
- uses: DEFRA/batteries-journey-tests@main
  with:
    waste-batteries-reg-frontend-tag: ${{ steps.version.outputs.tag }}
```

The Playwright report and Compose logs are uploaded as workflow artifacts.

## Licence

THIS INFORMATION IS LICENSED UNDER THE CONDITIONS OF THE OPEN GOVERNMENT LICENCE found at:

<http://www.nationalarchives.gov.uk/doc/open-government-licence/version/3>

The following attribution statement MUST be cited in your products and applications when using this information.

> Contains public sector information licensed under the Open Government licence v3

### About the licence

The Open Government Licence (OGL) was developed by the Controller of Her Majesty's Stationery Office (HMSO) to enable
information providers in the public sector to license the use and re-use of their information under a common open
licence.

It is designed to encourage use and re-use of information freely and flexibly, with only a few conditions.
