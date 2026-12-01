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

  async signIn(username, password) {
    await this.usernameInput.fill(username)
    await this.nextButton.click()
    await this.passwordInput.fill(password)
    await this.signInButton.click()
    // "Stay signed in?" appears for some tenants and not for others.
    await this.staySignedInNo.click({ timeout: 5000 }).catch(() => undefined)
  }
}

export { EntraLoginPage }
