import { test, expect } from '#fixtures/index.js'
import { adminCredentials, runMode } from '#utils/env.js'
import { list } from '#utils/pom-submissions.js'
import {
  forYear,
  lineFor,
  objectId,
  previousYear,
  retrieve,
  seedPom,
  waitForCalculation,
  year,
  yearBefore
} from '#utils/obligation-calculations.js'
import { tonnes } from '#pages/obligation-detail.page.js'

// The regulator's journeys through the admin panel.
//
// Two kinds of test, so that nobody changing data can make them fail:
//
// 1. Choosing on the choose page. It offers only four schemes whose data other
//    people use and cannot be undone, so these tests check where the choices
//    lead. The home page journey (BatteryBack, current year) also compares the page with
//    the calculation the API returns. It writes to that scheme only when
//    nothing is calculated yet (see ensureCalculation), and data is never
//    deleted, so once it exists it stays.
// 2. What the detail page shows. Each test makes its own scheme (the page
//    takes any scheme id), puts POM into the submit service, waits for the
//    obligations service to calculate by itself (a few seconds), and opens
//    /obligations/{year}/{schemeOrgId}. Nothing
//    is shared between tests, and the four listed schemes are left alone.
//
// Needs the backends (CDP_API_KEY outside CDP) and an Entra test account
// (ADMIN_TEST_USERNAME, ADMIN_TEST_PASSWORD).

const schemes = [
  { name: 'BatteryBack', id: '000000000000000000000001' },
  { name: 'ERP UK Ltd', id: '000000000000000000000002' },
  {
    name: 'Recycling Lives Compliance Services',
    id: '000000000000000000000003'
  },
  { name: 'Valpak Ltd', id: '000000000000000000000004' }
]

// The Compose stack in CI (github mode) has the POM event consumer switched
// off, so nothing there calculates by itself and a submission never produces a
// calculation. Tests that wait for one run against a deployed environment.
function skipWithoutAutoCalculation() {
  // eslint-disable-next-line playwright/no-skipped-test -- the Compose stack does not calculate
  test.skip(
    runMode === 'github',
    'The Compose stack does not calculate by itself: run against a deployed environment (RUN_MODE=e2e)'
  )
}

// One row per quarter, each with the same tonnage.
const quarters = (year, tonnes, which = [1, 2, 3, 4]) =>
  which.map((quarter) => ({ year, quarter, tonnes }))

// The current calculation the API holds for a listed scheme and year. When there
// is none, it is made: four quarters are submitted if nothing was submitted for
// the year, then the calculation is awaited, as the service makes it by itself.
// Submissions and calculations are never removed, so this happens once and
// later runs only read.
async function ensureCalculation(request, accessToken, scheme, year) {
  const current = async () => {
    const { body } = await retrieve(request, accessToken, {
      compliancePeriodYear: year,
      schemeOrgId: scheme.id
    })
    return body.find((version) => version.isCurrent)
  }
  const existing = await current()
  if (existing) return existing

  const submitted = await list(request, accessToken, {
    schemeOrgId: scheme.id,
    compliancePeriodYears: year
  })
  if (submitted.items.length === 0) {
    await seedPom(request, accessToken, scheme.id, quarters(year, 10))
  }
  await waitForCalculation(request, accessToken, scheme.id, year)
  return current()
}

test.describe('View obligation calculations', () => {
  test.beforeEach(async ({ adminHomePage, entraLoginPage }) => {
    // eslint-disable-next-line playwright/no-skipped-test -- needs a real Entra test account
    test.skip(
      !adminCredentials.username || !adminCredentials.password,
      'Set ADMIN_TEST_USERNAME and ADMIN_TEST_PASSWORD to view the obligation pages'
    )

    await adminHomePage.open()
    await adminHomePage.signInLink.click()
    await entraLoginPage.signIn(
      adminCredentials.username,
      adminCredentials.password
    )
    await expect(adminHomePage.signOutLink).toBeVisible()
  })

  test(
    'Should go from the home page to a scheme and year and back',
    { tag: ['@ui', '@obligations'] },
    async ({
      page,
      request,
      accessToken,
      adminHomePage,
      obligationsPage,
      obligationDetailPage
    }) => {
      skipWithoutAutoCalculation()

      // BatteryBack is one of the four listed schemes. The calculation is read
      // from the API (and made first if nothing is stored), then the page is
      // checked against it.
      const current = await ensureCalculation(
        request,
        accessToken,
        schemes[0],
        year
      )
      expect(
        current,
        `BatteryBack ${year} has no calculation even after submitting`
      ).toBeDefined()

      await adminHomePage.viewObligationLink.click()
      await expect(page).toHaveURL(/\/obligations$/)
      await expect(obligationsPage.pageHeading).toHaveText(
        'View an indicative obligation'
      )
      await obligationsPage.choose({ year, scheme: 'BatteryBack' })
      await obligationsPage.submitButton.click()

      await expect(page).toHaveURL(
        new RegExp(`/obligations/${year}/${schemes[0].id}$`)
      )
      await expect(page).toHaveTitle(
        `${year} indicative obligation | waste-batteries-admin-panel-fe`
      )
      await expect(obligationDetailPage.pageHeading).toHaveText(
        `${year} indicative obligation`
      )
      // The figure and every year row match the API.
      await obligationDetailPage.expectShows(current)

      await obligationDetailPage.backLink.click()

      await expect(page).toHaveURL(/\/obligations$/)
      await expect(obligationsPage.pageHeading).toHaveText(
        'View an indicative obligation'
      )
    }
  )

  test(
    'Should open the page for each scheme in the list',
    { tag: ['@ui', '@obligations'] },
    async ({ page, obligationsPage, obligationDetailPage }) => {
      for (const scheme of schemes) {
        await obligationsPage.open()
        await obligationsPage.choose({ year, scheme: scheme.name })
        await obligationsPage.submitButton.click()

        await expect(page).toHaveURL(
          new RegExp(`/obligations/${year}/${scheme.id}$`)
        )
        await expect(obligationDetailPage.pageHeading).toHaveText(
          new RegExp(`^(No )?${year} indicative obligation$`)
        )
      }
    }
  )

  test(
    'Should ask for a year and a scheme when neither is chosen',
    { tag: ['@ui', '@obligations'] },
    async ({ page, obligationsPage }) => {
      await obligationsPage.open()

      await obligationsPage.submitButton.click()

      await expect(page).toHaveTitle(
        'Error: View an indicative obligation | waste-batteries-admin-panel-fe'
      )
      await expect(obligationsPage.errorSummary).toContainText(
        'There is a problem'
      )
      await expect(
        obligationsPage.yearGroup.getByText('Select a compliance year')
      ).toBeVisible()
      await expect(
        obligationsPage.schemeGroup.getByText('Select a compliance scheme')
      ).toBeVisible()

      // Each link in the summary moves focus to the first radio of its list.
      await obligationsPage.errorLink('Select a compliance year').click()
      await expect(obligationsPage.yearRadio(2027)).toBeFocused()
      await obligationsPage.errorLink('Select a compliance scheme').click()
      await expect(obligationsPage.schemeRadio('BatteryBack')).toBeFocused()
    }
  )

  test(
    'Should keep the year when no scheme is chosen',
    { tag: ['@ui', '@obligations'] },
    async ({ obligationsPage }) => {
      await obligationsPage.open()
      await obligationsPage.choose({ year })

      await obligationsPage.submitButton.click()

      await expect(
        obligationsPage.schemeGroup.getByText('Select a compliance scheme')
      ).toBeVisible()
      await expect(
        obligationsPage.errorLink('Select a compliance year')
      ).toBeHidden()
      await expect(obligationsPage.yearRadio(year)).toBeChecked()
    }
  )

  test(
    'Should show 0.000 tonnes when every quarter was submitted as zero',
    { tag: ['@ui', '@obligations'] },
    async ({ page, request, accessToken, obligationDetailPage }) => {
      skipWithoutAutoCalculation()

      const schemeOrgId = objectId()
      await seedPom(request, accessToken, schemeOrgId, quarters(year, 0))
      await waitForCalculation(
        request,
        accessToken,
        schemeOrgId,
        year,
        (current) => lineFor(current, year)?.quartersOfData === 4
      )

      await obligationDetailPage.open(year, schemeOrgId)

      await expect(page).toHaveTitle(
        `${year} indicative obligation | waste-batteries-admin-panel-fe`
      )
      await expect(obligationDetailPage.pageHeading).toHaveText(
        `${year} indicative obligation`
      )
      await expect(obligationDetailPage.obligation('0.000')).toBeVisible()
      // A full year of zeros is a year with data: one row, no estimate.
      await obligationDetailPage.expectYearRow(String(year), '0.000')
      await expect(obligationDetailPage.estimateNote).toBeHidden()
      await obligationDetailPage.expectCalculation({
        average: '(0.000) ÷ 1 = 0.000 tonnes',
        obligation: '0.000 × 45% = 0.000 tonnes'
      })
    }
  )

  test(
    'Should show a reported row and an estimated row when only some quarters were submitted as zero',
    { tag: ['@ui', '@obligations'] },
    async ({ request, accessToken, obligationDetailPage }) => {
      skipWithoutAutoCalculation()

      const schemeOrgId = objectId()
      await seedPom(
        request,
        accessToken,
        schemeOrgId,
        quarters(year, 0, [1, 2, 3])
      )
      await waitForCalculation(
        request,
        accessToken,
        schemeOrgId,
        year,
        (current) => lineFor(current, year)?.quartersOfData === 3
      )

      await obligationDetailPage.open(year, schemeOrgId)

      await expect(obligationDetailPage.obligation('0.000')).toBeVisible()
      await obligationDetailPage.expectYearRow(
        `${year} (3 quarters reported)`,
        '0.000'
      )
      await obligationDetailPage.expectYearRow(`${year} (estimated)`, '0.000')
      await expect(obligationDetailPage.estimateNote).toBeVisible()
      // The page shows an estimate because the API says the year is one.
      const { body } = await retrieve(request, accessToken, {
        compliancePeriodYear: year,
        schemeOrgId
      })
      expect(lineFor(forYear(body, year), year)).toMatchObject({
        quartersOfData: 3,
        isAnnualisedEstimate: true
      })
      await obligationDetailPage.expectCalculation({
        average: '(0.000) ÷ 1 = 0.000 tonnes',
        obligation: '0.000 × 45% = 0.000 tonnes'
      })
    }
  )

  test(
    'Should average three years of data when the compliance year has all four quarters',
    { tag: ['@ui', '@obligations'] },
    async ({ request, accessToken, obligationDetailPage }) => {
      skipWithoutAutoCalculation()

      const schemeOrgId = objectId()
      await seedPom(request, accessToken, schemeOrgId, [
        ...quarters(yearBefore, 10),
        ...quarters(previousYear, 20),
        // Four quarters of 249,999.75: the year totals 999,999 tonnes, the
        // largest whole-tonne figure with six digits.
        ...quarters(year, 249999.75)
      ])
      await waitForCalculation(
        request,
        accessToken,
        schemeOrgId,
        year,
        (current) =>
          Math.abs(Number(current.obligationTonnes) - 150017.85) < 0.001
      )

      await obligationDetailPage.open(year, schemeOrgId)

      await expect(obligationDetailPage.pageHeading).toHaveText(
        `${year} indicative obligation`
      )
      await expect(obligationDetailPage.obligation('150,017.850')).toBeVisible()
      await obligationDetailPage.expectYearRow(String(yearBefore), '40.000')
      await obligationDetailPage.expectYearRow(String(previousYear), '80.000')
      await obligationDetailPage.expectYearRow(String(year), '999,999.000')
      await expect(obligationDetailPage.estimateNote).toBeHidden()
      await obligationDetailPage.expectCalculation({
        average: '(40.000 + 80.000 + 999,999.000) ÷ 3 = 333,373.000 tonnes',
        obligation: '333,373.000 × 45% = 150,017.850 tonnes'
      })
    }
  )

  // Scenario 29 in EB327-scenarios.md. Q2 and Q3 were submitted. The page no
  // longer names the quarters (which counted up from Q1 and said "Q1, Q2"),
  // so the label says how many quarters were reported.
  test(
    'Should label a year with only Q2 and Q3 submitted by how many quarters were reported',
    { tag: ['@ui', '@obligations'] },
    async ({ request, accessToken, obligationDetailPage }) => {
      skipWithoutAutoCalculation()

      const schemeOrgId = objectId()
      await seedPom(request, accessToken, schemeOrgId, [
        { year, quarter: 2, tonnes: 10 },
        { year, quarter: 3, tonnes: 20 }
      ])
      await waitForCalculation(
        request,
        accessToken,
        schemeOrgId,
        year,
        (current) => lineFor(current, year)?.quartersOfData === 2
      )

      await obligationDetailPage.open(year, schemeOrgId)

      // 10 + 20 = 30 submitted, annualised to 30 × 4 ÷ 2 = 60.
      await expect(obligationDetailPage.obligation('27.000')).toBeVisible()
      await obligationDetailPage.expectYearRow(
        `${year} (2 quarters reported)`,
        '30.000'
      )
      await obligationDetailPage.expectYearRow(`${year} (estimated)`, '60.000')
      await expect(obligationDetailPage.estimateNote).toBeVisible()
      await obligationDetailPage.expectCalculation({
        average: '(60.000) ÷ 1 = 60.000 tonnes',
        obligation: '60.000 × 45% = 27.000 tonnes'
      })
    }
  )

  test(
    'Should show only the current version after a recalculation',
    { tag: ['@ui', '@obligations'] },
    async ({ request, accessToken, obligationDetailPage }) => {
      skipWithoutAutoCalculation()

      const schemeOrgId = objectId()
      await seedPom(request, accessToken, schemeOrgId, [
        { year, quarter: 1, tonnes: 10 },
        { year, quarter: 2, tonnes: 10 },
        { year, quarter: 3, tonnes: 30 }
      ])
      await waitForCalculation(
        request,
        accessToken,
        schemeOrgId,
        year,
        (current) => lineFor(current, year)?.quartersOfData === 3
      )
      // A fourth quarter arrives and the service calculates the year again.
      await seedPom(request, accessToken, schemeOrgId, [
        { year, quarter: 4, tonnes: 10 }
      ])
      const versions = await waitForCalculation(
        request,
        accessToken,
        schemeOrgId,
        year,
        (current, all) =>
          lineFor(current, year)?.quartersOfData === 4 && all.length > 1
      )
      const current = versions.find((version) => version.isCurrent)
      const superseded = versions.filter(
        (version) =>
          !version.isCurrent &&
          version.obligationTonnes !== current.obligationTonnes
      )
      expect(superseded.length).toBeGreaterThan(0)

      await obligationDetailPage.open(year, schemeOrgId)

      await obligationDetailPage.expectShows(current)
      for (const old of superseded) {
        await expect(
          obligationDetailPage.obligation(tonnes(old.obligationTonnes))
        ).toBeHidden()
      }
    }
  )

  test(
    'Should say there are no calculations for a scheme with none stored',
    { tag: ['@ui', '@obligations'] },
    async ({ page, obligationDetailPage }) => {
      // A scheme made up for this test has nothing stored, so nothing needs
      // seeding and nothing is left behind.
      await obligationDetailPage.open(year, objectId())

      await expect(obligationDetailPage.pageHeading).toHaveText(
        `No ${year} indicative obligation`
      )
      await expect(obligationDetailPage.noCalculationText(year)).toBeVisible()
      await expect(obligationDetailPage.estimateNote).toBeHidden()

      await obligationDetailPage.chooseAgainLink.click()
      await expect(page).toHaveURL(/\/obligations$/)

      await page.goBack()
      await obligationDetailPage.backLink.click()
      await expect(page).toHaveURL(/\/obligations$/)
    }
  )
})
