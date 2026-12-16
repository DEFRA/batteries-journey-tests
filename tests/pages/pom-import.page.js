import { Page } from '#pages/page.js'

// The admin panel's temporary "Import an NPWD POM spreadsheet" page
// (/pom-import): upload a workbook and see the submissions it would create,
// or every row error. Nothing is saved.
class PomImportPage extends Page {
  async open() {
    await super.open('/pom-import')
  }

  get fileInput() {
    return this.page.getByLabel('Spreadsheet (.xlsx)')
  }

  get uploadButton() {
    return this.page.getByRole('button', { name: 'Upload' })
  }

  // The submissions, shown as formatted JSON.
  get submissions() {
    return this.page.getByTestId('submissions')
  }

  // "There is a problem" box, for a problem with the file as a whole.
  get errorSummary() {
    return this.page.getByRole('alert')
  }

  errorLink(message) {
    return this.errorSummary.getByRole('link', { name: message })
  }

  // The row errors: Row, Column and Error.
  get errorTable() {
    return this.page.getByRole('table')
  }

  // The error table's row(s) for one Excel row number (a row can have several errors).
  errorRowsFor(excelRow) {
    return this.errorTable.getByRole('row').filter({
      has: this.page.getByRole('cell', {
        name: String(excelRow),
        exact: true
      })
    })
  }

  resultHeading(text) {
    return this.page.getByRole('heading', { name: text })
  }

  // A path to a workbook, or { name, mimeType, buffer } for one made in the test.
  async upload(file) {
    await this.fileInput.setInputFiles(file)
    await this.uploadButton.click()
  }
}

export { PomImportPage }
