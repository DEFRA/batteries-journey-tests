import { fileURLToPath } from 'node:url'

import { test, expect } from '#fixtures/index.js'
import { adminCredentials, frontendUrls } from '#utils/env.js'

// The workbooks are made by the admin panel's e2e/fixtures/make-fixtures.py.
const workbook = (name) =>
  fileURLToPath(new URL(`../../../fixtures/${name}`, import.meta.url))

const pageHeading = 'Import an NPWD POM spreadsheet'

// The regulator uploads an NPWD workbook on the temporary /pom-import page
// (EB-382, EB-544). The page shows what would be submitted, or what is wrong
// with the file. Nothing is saved, so no test changes data. Needs an Entra
// test account (ADMIN_TEST_USERNAME, ADMIN_TEST_PASSWORD).
test.describe('Import an NPWD POM workbook', () => {
  test.beforeEach(async ({ adminHomePage, entraLoginPage, pomImportPage }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- needs a real Entra test account
    test.skip(
      !adminCredentials.username || !adminCredentials.password,
      'Set ADMIN_TEST_USERNAME and ADMIN_TEST_PASSWORD to use the POM import page'
    )

    await adminHomePage.open()
    await adminHomePage.signInLink.click()
    await entraLoginPage.signIn(
      adminCredentials.username,
      adminCredentials.password
    )
    await expect(adminHomePage.signOutLink).toBeVisible()

    await pomImportPage.open()
    await expect(pomImportPage.resultHeading(pageHeading)).toBeVisible()
  })

  test(
    'Should list the submissions in a valid workbook',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.upload(workbook('handmade-valid.xlsx'))

      // 8 data rows, one with every tonnage blank, so 7 submissions.
      await expect(pomImportPage.resultHeading('7 submissions')).toBeVisible()
      await expect(pomImportPage.resultHeading(/error/)).toBeHidden()

      // Every member with tonnes is listed, and the all-blank row is not.
      await expect(pomImportPage.submissions).toContainText('Harbour Cells Ltd')
      await expect(pomImportPage.submissions).toContainText(
        'Northgate Power plc'
      )
      await expect(pomImportPage.submissions).toContainText(
        'Quayside Batteries'
      )
      await expect(pomImportPage.submissions).not.toContainText(
        'Empty Quarter Ltd'
      )

      // Tonnes are written with three decimals, whatever the cell held:
      // 12.5, a blank cell, 11 and the text "3.250".
      await expect(pomImportPage.submissions).toContainText('"12.500"')
      await expect(pomImportPage.submissions).toContainText('"0.000"')
      await expect(pomImportPage.submissions).toContainText('"11.000"')
      await expect(pomImportPage.submissions).toContainText('"3.250"')
    }
  )

  test(
    'Should use the singular for a workbook with one submission',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.upload(workbook('handmade-one-row.xlsx'))

      await expect(pomImportPage.resultHeading('1 submission')).toBeVisible()
      await expect(pomImportPage.resultHeading('1 submissions')).toBeHidden()
      await expect(pomImportPage.submissions).toContainText('Harbour Cells Ltd')
      await expect(pomImportPage.submissions).toContainText('"12.500"')
    }
  )

  test(
    'Should list every row error against its row and show no submissions',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.upload(workbook('handmade-row-errors.xlsx'))

      // Rows 5 to 12 and 14 have one error each and row 13 has four. Row 4 is
      // valid, but one error means nothing is accepted.
      await expect(pomImportPage.resultHeading('13 errors')).toBeVisible()
      await expect(pomImportPage.submissions).toBeHidden()
      await expect(pomImportPage.errorRowsFor(4)).toHaveCount(0)

      const tonnesError =
        'Lead Acid Tonnes must be a number of 0 or more with up to 3 decimal places'
      const expected = [
        [5, 'BPRN is missing'],
        [6, 'BPRN, year and quarter already used on row 4'],
        [7, tonnesError], // "abc"
        [8, tonnesError], // -1.5
        [9, tonnesError], // 1.2345, four decimal places
        [10, 'Scheme name "Acme Recycling" is not recognised'],
        [11, 'Company Name is missing'],
        [12, 'Quarter must be Q1, Q2, Q3 or Q4'],
        [14, 'Scheme Reference Number is missing']
      ]
      for (const [row, message] of expected) {
        await expect(pomImportPage.errorRowsFor(row)).toHaveCount(1)
        await expect(pomImportPage.errorRowsFor(row)).toContainText(message)
      }

      // Row 13 has every kind of fault at once, and all four are reported.
      const row13 = pomImportPage.errorRowsFor(13)
      await expect(row13).toHaveCount(4)
      await expect(row13.filter({ hasText: 'is not recognised' })).toHaveCount(
        1
      )
      await expect(row13.filter({ hasText: 'BPRN is missing' })).toHaveCount(1)
      await expect(
        row13.filter({ hasText: 'Reporting Year must be a 4 digit year' })
      ).toHaveCount(1)
      await expect(row13.filter({ hasText: tonnesError })).toHaveCount(1)
    }
  )

  test(
    'Should ask for a spreadsheet when none is chosen',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.uploadButton.click()

      await expect(pomImportPage.errorSummary).toBeVisible()
      await expect(
        pomImportPage.errorLink('Select a spreadsheet')
      ).toBeVisible()
      await expect(pomImportPage.submissions).toBeHidden()
    }
  )

  test(
    'Should ask for a spreadsheet when the file is empty',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      // A file with no bytes at all, which is not a workbook with no rows.
      await pomImportPage.upload(workbook('empty-file.xlsx'))

      await expect(
        pomImportPage.errorLink('Select a spreadsheet')
      ).toBeVisible()
      await expect(pomImportPage.submissions).toBeHidden()
    }
  )

  test(
    'Should reject a workbook with no rows with tonnes',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.upload(workbook('handmade-headers-only.xlsx'))

      await expect(pomImportPage.resultHeading('1 error')).toBeVisible()
      await expect(pomImportPage.errorTable).toContainText(
        'The spreadsheet has no rows with tonnes'
      )
    }
  )

  test(
    'Should name a column that is missing',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.upload(workbook('handmade-missing-column.xlsx'))

      await expect(pomImportPage.resultHeading('1 error')).toBeVisible()
      await expect(pomImportPage.errorTable).toContainText(
        'Column "Other Tonnes" is missing'
      )
      await expect(pomImportPage.submissions).toBeHidden()
    }
  )

  test(
    'Should report one error for each missing column',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.upload(workbook('handmade-two-missing-columns.xlsx'))

      await expect(pomImportPage.resultHeading('2 errors')).toBeVisible()
      await expect(pomImportPage.errorTable).toContainText(
        'Column "Other Tonnes" is missing'
      )
      await expect(pomImportPage.errorTable).toContainText(
        'Column "Scheme Reference Number" is missing'
      )
      await expect(pomImportPage.submissions).toBeHidden()
    }
  )

  test(
    'Should report only the file error when a row also has an error',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      // "Other Tonnes" is missing, and the one row has quarter 5. The file is
      // rejected before any row is checked, so only the column is reported.
      await pomImportPage.upload(
        workbook('handmade-missing-column-and-bad-row.xlsx')
      )

      await expect(pomImportPage.resultHeading('1 error')).toBeVisible()
      await expect(pomImportPage.errorTable).toContainText(
        'Column "Other Tonnes" is missing'
      )
      await expect(pomImportPage.errorTable).not.toContainText(
        'Quarter must be Q1, Q2, Q3 or Q4'
      )
      await expect(pomImportPage.submissions).toBeHidden()
    }
  )

  test(
    'Should name the column the NPWD template lacks',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      // The template as NPWD sent it has no "Scheme Reference Number".
      await pomImportPage.upload(workbook('npwd-template-headers-only.xlsx'))

      await expect(pomImportPage.errorTable).toContainText(
        'Column "Scheme Reference Number" is missing'
      )
    }
  )

  test(
    'Should reject a file that is not an Excel workbook',
    { tag: ['@ui', '@pom-import'] },
    async ({ pomImportPage }) => {
      await pomImportPage.upload({
        name: 'not-a-workbook.xlsx',
        // A browser labels a file by its extension, so this is what it would send
        mimeType:
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        buffer: Buffer.from('This is plain text, not a workbook.')
      })

      await expect(pomImportPage.errorTable).toContainText(
        'The file must be an Excel .xlsx spreadsheet'
      )
      await expect(pomImportPage.submissions).toBeHidden()
    }
  )
})

test.describe('Import an NPWD POM workbook when signed out', () => {
  test(
    'Should send a signed-out visitor to sign in',
    { tag: ['@ui', '@pom-import', '@auth'] },
    async ({ page, pomImportPage }) => {
      await pomImportPage.open()

      // Away from the admin panel, to the Entra sign-in, with no upload form.
      await expect(page).not.toHaveURL(
        new RegExp(
          `^${frontendUrls.admin.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`
        )
      )
      await expect(pomImportPage.fileInput).toBeHidden()
    }
  )
})
