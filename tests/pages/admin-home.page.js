import { HomePage } from '#pages/home.page.js'

// The admin panel home page: the header's account menu shows "Sign in" when
// signed out, and the person's name with "Sign out" when signed in.
class AdminHomePage extends HomePage {
  get signInLink() {
    return this.page.getByRole('link', { name: 'Sign in' })
  }

  get viewObligationLink() {
    return this.page.getByRole('link', {
      name: 'View an indicative obligation'
    })
  }

  get signOutLink() {
    return this.page.getByRole('link', { name: 'Sign out' })
  }

  // The name in the header's account menu ("Signed in as " is hidden text).
  accountName(name) {
    return this.page.getByRole('banner').getByText(name)
  }
}

export { AdminHomePage }
