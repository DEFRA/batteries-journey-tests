import { runMode } from '#utils/env.js'

// The Microsoft Entra ID sign-in pages the admin panel sends people to. Not
// part of the service, so the locators follow Microsoft's own pages.
class EntraLoginPage {
  /** @param {import('@playwright/test').Page} page */
  constructor(page) {
    this.page = page
  }

  get usernameInput() {
    return this.page.getByRole('textbox', { name: /email|phone|skype/i })
  }

  get passwordInput() {
    return this.page.getByRole('textbox', { name: /password/i })
  }

  get nextButton() {
    return this.page.getByRole('button', { name: 'Next' })
  }

  get signInButton() {
    return this.page.getByRole('button', { name: 'Sign in' })
  }

  get staySignedInNo() {
    return this.page.getByRole('button', { name: 'No' })
  }

  // The Compose stack's stub asks for a username and the claims to put in the
  // tokens. These are the ones Entra gives an admin, plus the scope the
  // obligations service needs on the access token.
  async signInAtStub(username) {
    await this.page.getByLabel('Username').fill(username)
    await this.page.getByLabel('ID token claims (JSON)').fill(
      JSON.stringify({
        oid: '00000000-0000-0000-0000-0000000000e2',
        name: 'BATTERIES AUTOTEST (Defra)',
        preferred_username: username,
        roles: ['admin'],
        scp: 'Obligations.Read'
      })
    )
    await this.page.getByRole('button', { name: 'Sign in' }).click()
  }

  async signIn(username, password) {
    if (runMode === 'github') return this.signInAtStub(username)
    await this.usernameInput.fill(username)
    await this.nextButton.click()
    await this.passwordInput.fill(password)
    await this.signInButton.click()
    // "Stay signed in?" appears for some tenants and not for others.
    await this.staySignedInNo.click({ timeout: 5000 }).catch(() => undefined)
  }
}

export { EntraLoginPage }
