import { test, expect } from '#fixtures/index.js'

test.describe('Home page', () => {
  test(
    'Should be on the "Home" page',
    { tag: ['@smoke', '@ui'] },
    async ({ page, adminHomePage }) => {
      await adminHomePage.open()

      // The service name in the title proves we hit the admin panel frontend.
      await expect(page).toHaveTitle('Home | waste-batteries-admin-panel-fe')
      await expect(adminHomePage.pageHeading).toHaveText('Home')
    }
  )
})
