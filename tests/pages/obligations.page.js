import { Page } from '#pages/page.js'

// The admin panel's "View an indicative obligation" page, where the regulator
// picks a compliance year and a compliance scheme from two radio lists.
class ObligationsPage extends Page {
  async open() {
    await super.open('/obligations')
  }

  get submitButton() {
    return this.page.getByRole('button', { name: 'View indicative obligation' })
  }

  get yearGroup() {
    return this.page.getByRole('group', { name: 'Compliance year' })
  }

  get schemeGroup() {
    return this.page.getByRole('group', { name: 'Compliance scheme' })
  }

  get errorSummary() {
    return this.page.getByRole('alert')
  }

  yearRadio(year) {
    return this.page.getByRole('radio', { name: String(year), exact: true })
  }

  schemeRadio(name) {
    return this.page.getByRole('radio', { name, exact: true })
  }

  errorLink(message) {
    return this.errorSummary.getByRole('link', { name: message })
  }

  async choose({ year, scheme }) {
    if (year) await this.yearRadio(year).check()
    if (scheme) await this.schemeRadio(scheme).check()
  }
}

export { ObligationsPage }
