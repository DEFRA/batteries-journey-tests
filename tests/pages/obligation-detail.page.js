import { expect } from '@playwright/test'

import { Page } from '#pages/page.js'

// How the page writes tonnes: three decimals and a thousands separator.
const tonnes = (value) =>
  Number(value).toLocaleString('en-GB', {
    minimumFractionDigits: 3,
    maximumFractionDigits: 3
  })

// The admin panel's indicative obligation page for one scheme and year:
// /obligations/{year}/{schemeOrgId}. The scheme caption is not read here. It
// comes from a hardcoded list of four schemes, so a scheme made by a test has
// none.
class ObligationDetailPage extends Page {
  async open(year, schemeOrgId) {
    await super.open(`/obligations/${year}/${schemeOrgId}`)
  }

  get backLink() {
    return this.page.getByRole('link', { name: 'Back to obligations' })
  }

  // Shown instead of a figure when no calculation is stored.
  get chooseAgainLink() {
    return this.page.getByRole('link', {
      name: 'Choose a different year or compliance scheme'
    })
  }

  noCalculationText(year) {
    return this.page.getByText(
      `There are no calculations for this compliance scheme in ${year}.`
    )
  }

  // "This year's total is estimated…", shown only when a year has fewer than
  // four quarters.
  get estimateNote() {
    return this.page.getByText(
      "This year's total is estimated using the data submitted so far."
    )
  }

  // The figure under the heading, for example "36.000 tonnes".
  obligation(tonnes) {
    return this.page.getByText(`${tonnes} tonnes`, { exact: true })
  }

  // The table row whose first cell is exactly this label, for example
  // "2025 (estimated)".
  yearRow(label) {
    return this.page.getByRole('row').filter({
      has: this.page.getByRole('cell', { name: label, exact: true })
    })
  }

  async expectYearRow(label, tonnes) {
    await expect(this.yearRow(label).getByRole('cell')).toHaveText([
      label,
      tonnes
    ])
  }

  // The first cell is a label matching the pattern, for example a year with
  // "reported" in brackets.
  async expectRowLike(labelPattern, value) {
    const row = this.page.getByRole('row').filter({
      has: this.page.getByRole('cell', { name: labelPattern })
    })
    await expect(row.getByRole('cell').last()).toHaveText(value)
  }

  /**
   * The page shows what a stored calculation holds: the obligation and a row
   * for each year in the window. A year the API flags as an estimate (the
   * compliance year, when it has fewer than four quarters) has a "reported"
   * row and an "(estimated)" row, and the estimate line appears. Any other
   * year is one row. The reported row's label counts the quarters, for example
   * "2026 (2 quarters reported)"; only the word "reported" is checked here.
   */
  async expectShows(calculation) {
    await expect(
      this.obligation(tonnes(calculation.obligationTonnes))
    ).toBeVisible()
    const lines = calculation.placedOnMarketByYear
    if (lines.some((line) => line.isAnnualisedEstimate)) {
      await expect(this.estimateNote).toBeVisible()
    } else {
      await expect(this.estimateNote).toBeHidden()
    }
    for (const line of lines) {
      const year = String(line.year)
      if (line.quartersOfData === 0) {
        await this.expectYearRow(year, 'No data')
      } else if (line.isAnnualisedEstimate) {
        await this.expectRowLike(
          new RegExp(`^${year} \\(.*reported\\)$`),
          tonnes(line.tonnes)
        )
        await this.expectYearRow(
          `${year} (estimated)`,
          tonnes(line.annualisedTonnes)
        )
      } else {
        await this.expectYearRow(year, tonnes(line.tonnes))
      }
    }
  }

  // The two lines under "Calculation", for example
  // "(40.000 + 80.000 + 120.000) ÷ 3 = 80.000 tonnes" and
  // "80.000 × 45% = 36.000 tonnes".
  async expectCalculation({ average, obligation }) {
    await expect(this.page.getByText(average, { exact: true })).toBeVisible()
    await expect(this.page.getByText(obligation, { exact: true })).toBeVisible()
  }
}

export { ObligationDetailPage, tonnes }
