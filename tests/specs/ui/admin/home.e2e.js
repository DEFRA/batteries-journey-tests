import { test, expect } from '#fixtures/index.js'
import { adminCredentials } from '#utils/env.js'

test.describe('Home page', () => {
  test(
    'Should sign in with Entra ID and sign out again',
    { tag: ['@ui', '@auth'] },
    async ({ adminHomePage, entraLoginPage }) => {
      // eslint-disable-next-line playwright/no-skipped-test -- needs a real Entra test account
      test.skip(
        !adminCredentials.username || !adminCredentials.password,
        'Set ADMIN_TEST_USERNAME and ADMIN_TEST_PASSWORD to run the sign-in journey'
      )

      await adminHomePage.open()
      await adminHomePage.signInLink.click()
      await entraLoginPage.signIn(
        adminCredentials.username,
        adminCredentials.password
      )

      // Back on the admin panel, the account menu shows who signed in.
      await expect(
        adminHomePage.accountName('BATTERIES AUTOTEST (Defra)')
      ).toBeVisible()
      await expect(adminHomePage.signOutLink).toBeVisible()

      await adminHomePage.signOutLink.click()

      // Signed out: the account menu offers "Sign in" again.
      await expect(adminHomePage.signInLink).toBeVisible()
      await expect(adminHomePage.signOutLink).toBeHidden()
    }
  )
})
