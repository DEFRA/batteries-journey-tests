import { test, expect } from '#fixtures/index.js'
import { backendHeaders } from '#utils/env.js'
import {
  calculate,
  calculated,
  calculationsUrl,
  forYear,
  lineFor,
  objectId,
  previousYear,
  seedPom,
  upsertBatch,
  year,
  yearBefore
} from '#utils/obligation-calculations.js'
import { patch, submissionFor } from '#utils/pom-submissions.js'

// POST /obligation-calculations?schemeOrgId=&compliancePeriodYear= works out the
// indicative obligation for the compliance year of a submission and for the
// later years it affects, and stores one new version per year. See
// EB312-scenarios.md; the numbers in the comments are the worked examples there.
//
// The POM is put into the submit service first, one submission at a time. Every
// test uses its own scheme. The years are relative to today because the service
// takes the current year from its own clock.
//
// sourceSubmissionIds (21) is returned on each year line and is checked against
// the ids the submit service gave when the POM was created.
//
// Not covered here: the service to service call (33) is checked in the service
// log, and the database edits (scenario 39) are done by hand.

const threeDecimals = /^\d+\.\d{3}$/

// A stored version for one year, with its figures.
const figures = (version) => ({
  obligation: version.obligationTonnes,
  years: version.parameters.windowYearsForCalc
})

test.describe('POST /obligation-calculations: the calculation', () => {
  test(
    'Should calculate Q1 only against two earlier years (1)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 },
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 10 }
      ])

      const versions = await calculated(request, accessToken, scheme, year)

      expect(versions).toHaveLength(1)
      const [version] = versions
      expect(version.schemeOrgId).toBe(scheme)
      expect(version.compliancePeriodYear).toBe(year)
      expect(version.obligationTonnes).toBe('16.500')
      expect(lineFor(version, year)).toMatchObject({
        tonnes: '10.000',
        quartersOfData: 1,
        annualisedTonnes: '40.000',
        isAnnualisedEstimate: true
      })
      // An earlier year keeps its tonnes and is not an estimate.
      expect(lineFor(version, previousYear)).toMatchObject({
        tonnes: '40.000',
        annualisedTonnes: '40.000'
      })
      expect(lineFor(version, previousYear).isAnnualisedEstimate).toBeFalsy()
      expect(lineFor(version, yearBefore).tonnes).toBe('30.000')
      expect(version.parameters).toMatchObject({
        windowYearsInConfig: 3,
        windowYearsForCalc: 3
      })
    }
  )

  test(
    'Should annualise Q1 and Q2 by 4 over 2 (2)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 },
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 6 },
        { year, quarter: 2, tonnes: 4 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(lineFor(version, year)).toMatchObject({
        tonnes: '10.000',
        quartersOfData: 2,
        annualisedTonnes: '20.000'
      })
      expect(version.obligationTonnes).toBe('13.500')
    }
  )

  test(
    'Should annualise Q1 to Q3 by 4 over 3 (3)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 },
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 3 },
        { year, quarter: 2, tonnes: 3 },
        { year, quarter: 3, tonnes: 3 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(lineFor(version, year)).toMatchObject({
        tonnes: '9.000',
        quartersOfData: 3,
        annualisedTonnes: '12.000'
      })
      expect(version.obligationTonnes).toBe('12.300')
    }
  )

  test(
    'Should not mark a full year as an estimate (4)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 },
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 4 },
        { year, quarter: 2, tonnes: 4 },
        { year, quarter: 3, tonnes: 4 },
        { year, quarter: 4, tonnes: 4 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(lineFor(version, year)).toMatchObject({
        tonnes: '16.000',
        quartersOfData: 4,
        annualisedTonnes: '16.000'
      })
      expect(lineFor(version, year).isAnnualisedEstimate).toBeFalsy()
      expect(version.obligationTonnes).toBe('12.900')
    }
  )

  test(
    'Should list the submissions behind each year line (21)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      const [older, earlier, q1, q2] = await seedPom(
        request,
        accessToken,
        scheme,
        [
          { year: yearBefore, tonnes: 30 },
          { year: previousYear, tonnes: 40 },
          { year, quarter: 1, tonnes: 10 },
          { year, quarter: 2, tonnes: 6 }
        ]
      )

      const [version] = await calculated(request, accessToken, scheme, year)

      // Each line names the submissions it was built from, so the figure can
      // be traced back and reproduced.
      expect(lineFor(version, yearBefore).sourceSubmissionIds).toEqual([
        older.id
      ])
      expect(lineFor(version, previousYear).sourceSubmissionIds).toEqual([
        earlier.id
      ])
      expect([...lineFor(version, year).sourceSubmissionIds].sort()).toEqual(
        [q1.id, q2.id].sort()
      )
    }
  )

  test(
    'Should divide by 2 when there is only one earlier year (5)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 10 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(version.parameters).toMatchObject({
        windowYearsInConfig: 3,
        windowYearsForCalc: 2
      })
      expect(version.obligationTonnes).toBe('18.000')
      // The year with no data is listed with nothing in it.
      expect(lineFor(version, yearBefore)).toMatchObject({
        tonnes: '0.000',
        quartersOfData: 0,
        annualisedTonnes: '0.000'
      })
    }
  )

  test(
    'Should count a zero tonnage return as a year, and a missing year as none (6, 7)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const withZero = objectId()
      await seedPom(request, accessToken, withZero, [
        { year: yearBefore, tonnes: 30 },
        { year: previousYear, tonnes: 0 },
        { year, quarter: 1, tonnes: 10 }
      ])
      const withGap = objectId()
      await seedPom(request, accessToken, withGap, [
        { year: yearBefore, tonnes: 30 },
        { year, quarter: 1, tonnes: 10 }
      ])

      const [zero] = await calculated(request, accessToken, withZero, year)
      const [gap] = await calculated(request, accessToken, withGap, year)

      // 6: (40 + 0 + 30) / 3 * 45%
      expect(figures(zero)).toEqual({ obligation: '10.500', years: 3 })
      // 7: (40 + 30) / 2 * 45%
      expect(figures(gap)).toEqual({ obligation: '15.750', years: 2 })
    }
  )

  test(
    'Should round a midpoint up (8)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 0.002 },
        { year, quarter: 2, tonnes: 0.003 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      // 0.005 * 4 / 2 = 0.010, and 0.010 * 45% = 0.0045 which stores as 0.005.
      expect(lineFor(version, year).annualisedTonnes).toBe('0.010')
      expect(version.obligationTonnes).toBe('0.005')
    }
  )

  test(
    'Should count one quarter when two members file the same quarter (9)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      const created = await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 },
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 5, memberOrgId: objectId() },
        { year, quarter: 1, tonnes: 5, memberOrgId: objectId() }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(lineFor(version, year)).toMatchObject({
        tonnes: '10.000',
        quartersOfData: 1,
        annualisedTonnes: '40.000'
      })
      // The same as scenario 1.
      expect(version.obligationTonnes).toBe('16.500')
      // One quarter, but both members' submissions are listed as its sources.
      expect([...lineFor(version, year).sourceSubmissionIds].sort()).toEqual(
        [created[2].id, created[3].id].sort()
      )
    }
  )

  test(
    'Should keep tonnes to 3 decimal places (10)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: [0.1, 0.2] }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(lineFor(version, year).tonnes).toBe('0.300')
      expect(version.obligationTonnes).toMatch(threeDecimals)
      for (const line of version.placedOnMarketByYear) {
        expect(line.tonnes).toMatch(threeDecimals)
        expect(line.annualisedTonnes).toMatch(threeDecimals)
      }
    }
  )
})

test.describe('POST /obligation-calculations: which years are recalculated', () => {
  // Data for all three years, each in Q1 only.
  const threeYears = [
    { year: yearBefore, tonnes: 30 },
    { year: previousYear, tonnes: 40 },
    { year, quarter: 1, tonnes: 10 }
  ]

  test(
    'Should recalculate only the current year for a current year submission (11)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, threeYears)

      const versions = await calculated(request, accessToken, scheme, year)

      expect(versions.map((v) => v.compliancePeriodYear)).toEqual([year])
    }
  )

  test(
    'Should recalculate this year and next for a submission a year back (12)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, threeYears)

      const versions = await calculated(
        request,
        accessToken,
        scheme,
        previousYear
      )

      expect(versions.map((v) => v.compliancePeriodYear).sort()).toEqual([
        previousYear,
        year
      ])
      // The window for previousYear is three years back, and only two have data.
      expect(
        forYear(versions, previousYear).parameters.windowYearsForCalc
      ).toBe(2)
    }
  )

  test(
    'Should recalculate three years for a submission two years back (13)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, threeYears)

      const versions = await calculated(
        request,
        accessToken,
        scheme,
        yearBefore
      )

      expect(versions.map((v) => v.compliancePeriodYear).sort()).toEqual([
        yearBefore,
        previousYear,
        year
      ])
      expect(new Set(versions.map((v) => v.schemeOrgId))).toEqual(
        new Set([scheme])
      )
    }
  )

  test(
    'Should change a later total when an earlier year changes (14)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, quarter: 1, tonnes: 30 },
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 10 }
      ])
      const [first] = await calculated(request, accessToken, scheme, year)
      expect(first.obligationTonnes).toBe('16.500')

      // 2024 goes from 30 to 36.
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, quarter: 2, tonnes: 6 }
      ])
      const versions = await calculated(
        request,
        accessToken,
        scheme,
        yearBefore
      )

      const latest = forYear(versions, year)
      expect(lineFor(latest, yearBefore).tonnes).toBe('36.000')
      // (40 + 40 + 36) / 3 * 45%
      expect(latest.obligationTonnes).toBe('17.400')
      expect(latest.version).toBe(first.version + 1)
      expect(latest.supersedesCalculationId).toBe(first.id)
    }
  )

  test(
    'Should skip a year that has no data of its own (15)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 },
        { year, quarter: 1, tonnes: 10 }
      ])

      const versions = await calculated(
        request,
        accessToken,
        scheme,
        yearBefore
      )

      // previousYear has nothing of its own, although its window holds yearBefore.
      expect(versions.map((v) => v.compliancePeriodYear).sort()).toEqual([
        yearBefore,
        year
      ])
    }
  )

  test(
    'Should return an empty list when the submission year has no data (16)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 }
      ])

      const { response, body } = await calculate(request, accessToken, {
        schemeOrgId: scheme,
        compliancePeriodYear: previousYear
      })

      expect(response.status()).toBe(200)
      expect(body).toEqual([])
    }
  )

  test(
    'Should refuse a scheme with no POM at all (17, 23)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()

      const { response, body } = await calculate(request, accessToken, {
        schemeOrgId: scheme,
        compliancePeriodYear: year
      })

      expect(response.status()).toBe(400)
      expect(JSON.stringify(body)).toContain(
        'No current POM submissions were found for this scheme'
      )

      // Nothing was stored by the refused run: the next one starts at version 1.
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])
      const [version] = await calculated(request, accessToken, scheme, year)
      expect(version.version).toBe(1)
      expect(version.supersedesCalculationId).toBeNull()
    }
  )
})

test.describe('POST /obligation-calculations: versions and what is stored', () => {
  test(
    'Should add a new version on every run (18)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 10 }
      ])

      const [first] = await calculated(request, accessToken, scheme, year)
      const [second] = await calculated(request, accessToken, scheme, year)

      expect(first.version).toBe(1)
      expect(first.supersedesCalculationId).toBeNull()
      expect(second.version).toBe(2)
      expect(second.supersedesCalculationId).toBe(first.id)
      expect(second.isCurrent).toBe(true)
      expect(second.id).not.toBe(first.id)
      // The same data gives the same result.
      expect(second.obligationTonnes).toBe(first.obligationTonnes)
      expect(second.placedOnMarketByYear).toEqual(first.placedOnMarketByYear)
    }
  )

  test(
    'Should record the trigger (19)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(version.trigger).toMatchObject({
        type: 'manual',
        reason: `POM submission for scheme ${scheme} in ${year}`
      })
      expect(version.trigger.actor).toBeTruthy()
      expect(version.calculatedAtUtc).toBeTruthy()
    }
  )

  test(
    'Should copy the parameters onto the version (20)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 10 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(version.parameters).toEqual({
        target: { type: 'percentage', value: '45.00' },
        windowYearsInConfig: 3,
        windowYearsForCalc: 2,
        denominatorRule: 'yearsWithData'
      })
    }
  )

  test(
    'Should use only the current version of an amended submission (22)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      const member = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30, memberOrgId: member },
        { year: previousYear, tonnes: 40, memberOrgId: member },
        { year, quarter: 1, tonnes: 10, memberOrgId: member }
      ])

      // previousYear goes from 40 to 20. Same scheme, member, year and quarter.
      const amended = await patch(
        request,
        accessToken,
        submissionFor({
          schemeOrgId: scheme,
          memberOrgId: member,
          year: previousYear,
          quarter: 'Quarter 1',
          tonnage: [['Alkaline', '20.000']]
        })
      )
      expect(amended.status(), 'amend').toBe(200)

      const [version] = await calculated(request, accessToken, scheme, year)

      expect(lineFor(version, previousYear).tonnes).toBe('20.000')
      // (40 + 20 + 30) / 3 * 45%
      expect(version.obligationTonnes).toBe('13.500')
    }
  )

  test(
    'Should trim spaces around the scheme id (24)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])

      const { response, body } = await calculate(request, accessToken, {
        schemeOrgId: ` ${scheme} `,
        compliancePeriodYear: year
      })

      expect(response.status()).toBe(200)
      expect(body[0].schemeOrgId).toBe(scheme)
    }
  )
})

test.describe('POST /obligation-calculations: refusals', () => {
  const scheme = objectId()

  // Calls the endpoint and returns the status and the problem text.
  const refusal = async (request, accessToken, params) => {
    const { response, body } = await calculate(request, accessToken, params)
    return { status: response.status(), text: JSON.stringify(body) }
  }

  test(
    'Should refuse a missing schemeOrgId (25)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const { status, text } = await refusal(request, accessToken, {
        compliancePeriodYear: year
      })
      expect(status).toBe(400)
      expect(text).toContain('SchemeOrgId')
    }
  )

  test(
    'Should not refuse a schemeOrgId only because it is not an ObjectId (26)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      // The service stores the scheme id as text and no longer checks its shape.
      // The submit service still does, so the call may fail further on, but it
      // must not come back as the old ObjectId refusal, and it must not be a
      // server error.
      const { status, text } = await refusal(request, accessToken, {
        schemeOrgId: 'not-an-id',
        compliancePeriodYear: year
      })
      expect(text).not.toContain('must be an ObjectId')
      expect(status).toBeLessThan(500)
    }
  )

  test(
    'Should refuse a year after the current year (27)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const { status, text } = await refusal(request, accessToken, {
        schemeOrgId: scheme,
        compliancePeriodYear: year + 1
      })
      expect(status).toBe(400)
      expect(text).toContain(
        'compliancePeriodYear cannot be after the current year.'
      )
    }
  )

  for (const badYear of [999, 10000]) {
    test(
      `Should refuse the year ${badYear} (28)`,
      { tag: ['@obligations', '@api'] },
      async ({ request, accessToken }) => {
        const { status, text } = await refusal(request, accessToken, {
          schemeOrgId: scheme,
          compliancePeriodYear: badYear
        })
        expect(status).toBe(400)
        expect(text).toContain('compliancePeriodYear must be a calendar year.')
      }
    )
  }

  test(
    'Should refuse a missing compliancePeriodYear (29)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const { response } = await calculate(request, accessToken, {
        schemeOrgId: scheme
      })
      expect(response.status()).toBe(400)
    }
  )

  test(
    'Should refuse a compliancePeriodYear that is not a number (30)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const { response } = await calculate(request, accessToken, {
        schemeOrgId: scheme,
        compliancePeriodYear: 'abc'
      })
      expect(response.status()).toBe(400)
    }
  )

  test(
    'Should answer 401 without a token or with a bad one (31)',
    { tag: ['@obligations', '@api'] },
    async ({ request }) => {
      const url = `${calculationsUrl}?schemeOrgId=${scheme}&compliancePeriodYear=${year}`

      const none = await request.post(url, { headers: backendHeaders })
      expect(none.status(), 'no token').toBe(401)

      const bad = await request.post(url, {
        headers: { ...backendHeaders, Authorization: 'Bearer not-a-token' }
      })
      expect(bad.status(), 'bad token').toBe(401)
    }
  )
})

test.describe('POST /obligation-calculations: other cases', () => {
  test(
    'Should count the distinct quarters across members, even when members miss quarters (42)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      const [memberA, memberB] = [objectId(), objectId()]
      // Member A files Q1 and Q2. Member B files only Q3.
      const created = await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30, memberOrgId: memberA },
        { year: previousYear, tonnes: 40, memberOrgId: memberA },
        { year, quarter: 1, tonnes: 6, memberOrgId: memberA },
        { year, quarter: 2, tonnes: 4, memberOrgId: memberA },
        { year, quarter: 3, tonnes: 5, memberOrgId: memberB }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      // 15 tonnes over Q1, Q2 and Q3: 15 * 4 / 3 = 20.
      expect(lineFor(version, year)).toMatchObject({
        tonnes: '15.000',
        quartersOfData: 3,
        annualisedTonnes: '20.000',
        isAnnualisedEstimate: true
      })
      // (20 + 40 + 30) / 3 * 45%
      expect(version.obligationTonnes).toBe('13.500')
      // Both members' submissions are listed as sources of the year line.
      expect([...lineFor(version, year).sourceSubmissionIds].sort()).toEqual(
        created
          .slice(2)
          .map((submission) => submission.id)
          .sort()
      )
    }
  )

  test(
    'Should not calculate the current year until it has a submission of its own (43)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: yearBefore, tonnes: 30 },
        { year: previousYear, tonnes: 40 }
      ])

      // The window has data for two years, but the current year has none, as on
      // 1 January before any Q1 data arrives.
      const { response, body } = await calculate(request, accessToken, {
        schemeOrgId: scheme,
        compliancePeriodYear: year
      })
      expect(response.status()).toBe(200)
      expect(body).toEqual([])

      // Once the year has its own submission it is calculated, as version 1:
      // the empty call stored nothing.
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])
      const [version] = await calculated(request, accessToken, scheme, year)
      expect(version.obligationTonnes).toBe('16.500')
      expect(version.version).toBe(1)
      expect(version.supersedesCalculationId).toBeNull()
    }
  )

  test(
    'Should calculate a first year with a zero tonnage return as 0.000 (44)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 0 }
      ])

      const [version] = await calculated(request, accessToken, scheme, year)

      // The ticket says a first year has no obligation. The service stores a
      // calculation of 0.000, with only the current year in the window.
      expect(version.obligationTonnes).toBe('0.000')
      expect(version.parameters.windowYearsForCalc).toBe(1)
      // One quarter is fewer than four, so the year is an estimate even though
      // 0 x 4 / 1 is still 0.
      expect(lineFor(version, year)).toMatchObject({
        tonnes: '0.000',
        quartersOfData: 1,
        annualisedTonnes: '0.000',
        isAnnualisedEstimate: true
      })
    }
  )

  test(
    'Should cope with two calculations for the same scheme and year at the same moment (45)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 10 }
      ])
      const params = { schemeOrgId: scheme, compliancePeriodYear: year }

      const calls = await Promise.all([
        calculate(request, accessToken, params),
        calculate(request, accessToken, params)
      ])

      // Either both succeed (versions 1 and 2), or one is refused because the
      // other wrote first. The outcome varies, so both are allowed. Never a 500.
      const codes = calls.map(({ response }) => response.status())
      for (const code of codes) expect([200, 400]).toContain(code)
      const succeeded = codes.filter((code) => code === 200).length
      expect(succeeded).toBeGreaterThanOrEqual(1)
      const refused = calls.filter(({ response }) => response.status() === 400)
      for (const { body } of refused) {
        expect(JSON.stringify(body)).toContain(
          'A current obligation calculation already exists for this scheme and compliance year.'
        )
      }

      // The chain is still sound: the next version follows the successful ones.
      const [next] = await calculated(request, accessToken, scheme, year)
      expect(next.version).toBe(succeeded + 1)
      expect(next.isCurrent).toBe(true)
    }
  )

  test(
    'Should calculate from POM created through a batch upsert (35)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const schemeOrgId = objectId()
      const memberOrgId = objectId()
      const item = (itemYear, tonnes) =>
        submissionFor({
          schemeOrgId,
          memberOrgId,
          year: itemYear,
          quarter: 'Quarter 1',
          tonnage: [['Alkaline', tonnes]]
        })

      // One batch holds three different years.
      const results = await upsertBatch(request, accessToken, [
        item(yearBefore, '30.000'),
        item(previousYear, '40.000'),
        item(year, '10.000')
      ])
      expect(results.map((result) => result.action)).toEqual([
        'Created',
        'Created',
        'Created'
      ])

      // The same as scenario 1.
      const [version] = await calculated(
        request,
        accessToken,
        schemeOrgId,
        year
      )
      expect(version.obligationTonnes).toBe('16.500')
      expect(version.version).toBe(1)
    }
  )

  test(
    'Should use POM amended and added through a batch upsert (36)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const schemeOrgId = objectId()
      const memberOrgId = objectId()
      const item = (itemYear, quarter, tonnes) =>
        submissionFor({
          schemeOrgId,
          memberOrgId,
          year: itemYear,
          quarter,
          tonnage: [['Alkaline', tonnes]]
        })

      await upsertBatch(request, accessToken, [
        item(yearBefore, 'Quarter 1', '30.000'),
        item(previousYear, 'Quarter 1', '40.000'),
        item(year, 'Quarter 1', '10.000')
      ])
      const [first] = await calculated(request, accessToken, schemeOrgId, year)
      expect(first.obligationTonnes).toBe('16.500')

      // Amend the earlier year to 20 and add a second quarter of 6.
      const results = await upsertBatch(request, accessToken, [
        item(previousYear, 'Quarter 1', '20.000'),
        item(year, 'Quarter 2', '6.000')
      ])
      expect(results.map((result) => result.action)).toEqual([
        'Amended',
        'Created'
      ])

      const [version] = await calculated(
        request,
        accessToken,
        schemeOrgId,
        year
      )
      // The current year is 10 + 6 = 16 over 2 quarters: 16 * 4 / 2 = 32.
      expect(lineFor(version, year)).toMatchObject({
        tonnes: '16.000',
        quartersOfData: 2,
        annualisedTonnes: '32.000'
      })
      expect(lineFor(version, previousYear).tonnes).toBe('20.000')
      // (32 + 20 + 30) / 3 * 45%
      expect(version.obligationTonnes).toBe('12.300')
      expect(version.version).toBe(2)
      expect(version.supersedesCalculationId).toBe(first.id)
    }
  )
})
