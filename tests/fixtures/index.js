import { test as base, expect } from '@playwright/test'

import { AdminHomePage } from '#pages/admin-home.page.js'
import { EntraLoginPage } from '#pages/entra-login.page.js'
import { HomePage } from '#pages/home.page.js'
import { ObligationDetailPage } from '#pages/obligation-detail.page.js'
import { ObligationsPage } from '#pages/obligations.page.js'
import { PomImportPage } from '#pages/pom-import.page.js'
import { getAccessToken } from '#utils/defra-id.js'
import { frontendUrls } from '#utils/env.js'

// Page Objects are created per test from that test's isolated `page`, which
// keeps specs parallel-safe. Specs receive them by name, e.g. ({ homePage }).
// One Home page per frontend: homePage is registration; the others are named
// after their frontend.
const test = base.extend({
  homePage: async ({ page }, use) => {
    await use(new HomePage(page, frontendUrls.registration))
  },
  submissionsHomePage: async ({ page }, use) => {
    await use(new HomePage(page, frontendUrls.submissions))
  },
  obligationsHomePage: async ({ page }, use) => {
    await use(new HomePage(page, frontendUrls.obligations))
  },
  adminHomePage: async ({ page }, use) => {
    await use(new AdminHomePage(page, frontendUrls.admin))
  },
  obligationsPage: async ({ page }, use) => {
    await use(new ObligationsPage(page, frontendUrls.admin))
  },
  obligationDetailPage: async ({ page }, use) => {
    await use(new ObligationDetailPage(page, frontendUrls.admin))
  },
  pomImportPage: async ({ page }, use) => {
    await use(new PomImportPage(page, frontendUrls.admin))
  },
  entraLoginPage: async ({ page }, use) => {
    await use(new EntraLoginPage(page))
  },
  // Defra ID bearer token for API tests, minted per test from the stub.
  accessToken: async ({ request }, use) => {
    await use(await getAccessToken(request))
  }
})

export { test, expect }
