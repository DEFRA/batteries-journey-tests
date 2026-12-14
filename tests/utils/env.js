// Run-mode aware environment settings shared by playwright.config.js and fixtures.
//
// RUN_MODE:
//   local  — services already running on localhost (§7.1a)
//   github — services in Docker Compose, ports published to the host (§7.1b / CI)
//   e2e    — deployed services in a CDP environment selected by ENVIRONMENT

const runModes = ['local', 'github', 'e2e']
const browsers = ['chromium', 'firefox', 'webkit']

export const runMode = process.env.RUN_MODE ?? 'local'
export const environment = process.env.ENVIRONMENT ?? 'dev'
export const browserName = process.env.BROWSER ?? 'chromium'

if (!runModes.includes(runMode)) {
  throw new Error(
    `RUN_MODE must be one of ${runModes.join(', ')} — got "${runMode}"`
  )
}

if (!browsers.includes(browserName)) {
  throw new Error(
    `BROWSER must be one of ${browsers.join(', ')} — got "${browserName}"`
  )
}

const cdpUrl = (service) =>
  `https://${service}.${environment}.cdp-int.defra.cloud`

// Local and Compose ports: registration keeps the frontend default (3000);
// submissions and obligations are remapped so all three can run side by side.
// Each URL can be overridden with its own env var.
const localUrls = {
  registration: 'http://localhost:3000',
  submissions: 'http://localhost:3001',
  obligations: 'http://localhost:3002',
  admin: 'http://localhost:3003'
}

const e2eUrls = {
  registration: cdpUrl('waste-batteries-reg-frontend'),
  submissions: cdpUrl('waste-batteries-submit-frontend'),
  obligations: cdpUrl('waste-batteries-obligations-fe'),
  admin: cdpUrl('waste-batteries-admin-panel-fe')
}

// In e2e mode the CDP Portal injects BASE_URL pointing at the portal gateway,
// not a service — so overrides only apply outside e2e.
const pick = (name, envVar) =>
  runMode === 'e2e' ? e2eUrls[name] : (process.env[envVar] ?? localUrls[name])

export const frontendUrls = {
  registration: pick('registration', 'REGISTRATION_FRONTEND_URL'),
  submissions: pick('submissions', 'SUBMISSIONS_FRONTEND_URL'),
  obligations: pick('obligations', 'OBLIGATIONS_FRONTEND_URL'),
  admin: pick('admin', 'ADMIN_FRONTEND_URL')
}

// CDP runs tests behind an egress proxy and sets HTTP_PROXY.
export const proxyConfig = process.env.HTTP_PROXY
  ? { server: process.env.HTTP_PROXY }
  : undefined

// Backends are API-only. On the CDP Portal (e2e mode) the suite runs inside CDP
// and reaches them by service name. From a laptop CDP blocks direct calls, so
// set CDP_API_KEY (a Developer API key for ENVIRONMENT, from the Portal user
// profile) to go through the ephemeral gateway instead. Outside e2e,
// compose.yml publishes the submissions backend on the host
// (override with SUBMISSIONS_BACKEND_URL).
const apiKey = runMode === 'e2e' ? process.env.CDP_API_KEY : undefined

export const backendUrls = {
  submissions: apiKey
    ? `https://ephemeral-protected.api.${environment}.cdp-int.defra.cloud/waste-batteries-submit-backend`
    : runMode === 'e2e'
      ? cdpUrl('waste-batteries-submit-backend')
      : (process.env.SUBMISSIONS_BACKEND_URL ?? 'http://localhost:8085'),
  // The obligations backend is not published by compose.yml, so outside CDP
  // set OBLIGATIONS_BACKEND_URL to wherever it runs.
  obligations: apiKey
    ? `https://ephemeral-protected.api.${environment}.cdp-int.defra.cloud/waste-batteries-obligations-be`
    : runMode === 'e2e'
      ? cdpUrl('waste-batteries-obligations-be')
      : (process.env.OBLIGATIONS_BACKEND_URL ?? 'http://localhost:8086')
}

// Extra headers every backend call needs (the gateway's key, when used).
export const backendHeaders = apiKey ? { 'x-api-key': apiKey } : {}

// Defra ID stub used to mint bearer tokens for API tests. The client id is the
// audience the backends validate (Jwt__Audience); the secret is the stub's
// dummy value, overridable with DEFRA_ID_CLIENT_SECRET.
export const defraId = {
  url:
    runMode === 'e2e'
      ? cdpUrl('cdp-defra-id-stub')
      : (process.env.DEFRA_ID_STUB_URL ?? 'http://localhost:3200'),
  clientId: '63983fc2-cfff-45bb-8ec2-959e21062b9a',
  clientSecret: process.env.DEFRA_ID_CLIENT_SECRET ?? 'test_value',
  user: process.env.DEFRA_ID_USER ?? 'batteries-journey-autotests@example.com'
}

// Entra ID test account for the admin panel sign-in journey. Set both in the
// environment (or the CDP Portal secrets); they are never kept in the repo.
// Without them the sign-in test skips itself. In the Compose stack (github
// mode) the admin panel signs in against a stub that accepts any user, so a
// fixed name stands in and the password is not used.
export const adminCredentials =
  runMode === 'github'
    ? { username: 'e2e.admin@defra.onmicrosoft.com', password: 'not-used' }
    : {
        username: process.env.ADMIN_TEST_USERNAME,
        password: process.env.ADMIN_TEST_PASSWORD
      }

// True when the Compose stack was started with the admin profile, which adds
// the admin panel and its Entra stub (see compose.yml).
export const adminStack =
  runMode === 'github' && process.env.ADMIN_STACK === 'true'
