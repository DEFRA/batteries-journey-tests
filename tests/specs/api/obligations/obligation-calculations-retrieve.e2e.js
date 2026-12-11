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
  retrieve,
  seedPom,
  year,
  yearBefore
} from '#utils/obligation-calculations.js'
import { toMillisecond } from '#utils/pom-submissions.js'

// GET /obligation-calculations?compliancePeriodYear=&schemeOrgId= returns every
// stored version for a compliance year, current and historical, newest version
// first within each scheme (schemes in ascending id order). The scheme is
// optional. A year with nothing stored is an empty list, not an error. See
// EB313-scenarios.md; the numbers in the test names are the scenarios there.
//
// The data is made by the calculate route (test only) from POM put into the
// submit service first, one submission at a time. Every test uses its own
// scheme. The years are relative to today because the service takes the
// current year from its own clock.
//
// Not covered here: the Entra token and the production routes (the service's
// own tests), a read by a different user (needs a second token), and the
// gateway refusing a call without its key (the gateway, not the service).

const threeDecimals = /^\d+\.\d{3}$/
const versionsOf = (items) => items.map((item) => item.version)

// The read of one scheme and year, expecting 200.
async function read(request, accessToken, scheme, onYear) {
  const { response, body } = await retrieve(request, accessToken, {
    schemeOrgId: scheme,
    compliancePeriodYear: onYear
  })
  expect(response.status(), 'retrieve').toBe(200)
  return body
}

test.describe('GET /obligation-calculations: what comes back', () => {
  test(
    'Should return the figure, the year lines, the parameters, the trigger and the source ids (1-8)',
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
      const [written] = await calculated(request, accessToken, scheme, year)

      const items = await read(request, accessToken, scheme, year)

      // One current first version, and the same document the calculate wrote (5).
      expect(items).toHaveLength(1)
      const [item] = items
      expect(item).toEqual(written)
      expect(item).toMatchObject({
        version: 1,
        isCurrent: true,
        supersedesCalculationId: null,
        updatedAtUtc: null,
        schemeOrgId: scheme,
        compliancePeriodYear: year
      })
      expect(item.calculatedAtUtc).toBeTruthy()

      // Per-year sums: 30, 40, and 16 over 2 quarters annualised to 32 (2).
      // (30 + 40 + 32) / 3 = 34, and 45% of that is 15.3.
      expect(item.obligationTonnes).toBe('15.300')
      expect(lineFor(item, yearBefore)).toMatchObject({
        tonnes: '30.000',
        quartersOfData: 1
      })
      expect(lineFor(item, previousYear)).toMatchObject({
        tonnes: '40.000',
        quartersOfData: 1
      })
      expect(lineFor(item, year)).toMatchObject({
        tonnes: '16.000',
        quartersOfData: 2,
        annualisedTonnes: '32.000',
        isAnnualisedEstimate: true
      })

      // Parameters (3) and trigger (4).
      expect(item.parameters).toEqual({
        target: { type: 'percentage', value: '45.00' },
        windowYearsInConfig: 3,
        windowYearsForCalc: 3,
        denominatorRule: 'yearsWithData'
      })
      expect(item.trigger).toMatchObject({
        type: 'manual',
        reason: `POM submission for scheme ${scheme} in ${year}`
      })
      expect(item.trigger.actor).toBeTruthy()

      // Figures are text with exactly 3 decimals (6).
      expect(item.obligationTonnes).toMatch(threeDecimals)
      for (const line of item.placedOnMarketByYear) {
        expect(line.tonnes).toMatch(threeDecimals)
        expect(line.annualisedTonnes).toMatch(threeDecimals)
      }

      // Each line names the submissions behind it (8).
      expect(lineFor(item, yearBefore).sourceSubmissionIds).toEqual([older.id])
      expect(lineFor(item, previousYear).sourceSubmissionIds).toEqual([
        earlier.id
      ])
      expect([...lineFor(item, year).sourceSubmissionIds].sort()).toEqual(
        [q1.id, q2.id].sort()
      )
    }
  )

  test(
    'Should show a zero tonnage return as a figure, not as missing (7)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 0 }
      ])
      await calculated(request, accessToken, scheme, year)

      const [item] = await read(request, accessToken, scheme, year)

      expect(item.obligationTonnes).toBe('0.000')
      expect(lineFor(item, year)).toMatchObject({
        tonnes: '0.000',
        quartersOfData: 1
      })
      expect(item.parameters.windowYearsForCalc).toBe(1)
    }
  )
})

test.describe('GET /obligation-calculations: history', () => {
  test(
    'Should return every version newest first, with the older figures kept (9, 10, 11, 13, 18)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])
      await calculated(request, accessToken, scheme, year)
      // Q2 changes the figure: 16 over 2 quarters is 32, and 45% of that is 14.4.
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 2, tonnes: 6 }
      ])
      await calculated(request, accessToken, scheme, year)
      await calculated(request, accessToken, scheme, year)

      const items = await read(request, accessToken, scheme, year)

      // Newest first, and only the newest is current (11, 18).
      expect(versionsOf(items)).toEqual([3, 2, 1])
      expect(items.map((item) => item.isCurrent)).toEqual([true, false, false])

      // Each version points at the one below it, and the one below was updated
      // when it was replaced (9).
      expect(items[0].supersedesCalculationId).toBe(items[1].id)
      expect(items[1].supersedesCalculationId).toBe(items[2].id)
      expect(items[2].supersedesCalculationId).toBeNull()
      expect(items[0].updatedAtUtc).toBeNull()
      expect(toMillisecond(items[1].updatedAtUtc)).toBe(
        toMillisecond(items[0].calculatedAtUtc)
      )
      expect(toMillisecond(items[2].updatedAtUtc)).toBe(
        toMillisecond(items[1].calculatedAtUtc)
      )

      // The first version keeps the figure and the line it had (10).
      expect(items[2].obligationTonnes).toBe('18.000')
      expect(lineFor(items[2], year)).toMatchObject({
        tonnes: '10.000',
        quartersOfData: 1
      })
      expect(items[1].obligationTonnes).toBe('14.400')
      expect(lineFor(items[1], year)).toMatchObject({
        tonnes: '16.000',
        quartersOfData: 2
      })

      // There is no way to ask for the current version only (13).
      const { response, body } = await retrieve(
        request,
        accessToken,
        `schemeOrgId=${scheme}&compliancePeriodYear=${year}&returnCurrentOnly=true`
      )
      expect(response.status()).toBe(200)
      expect(versionsOf(body)).toEqual([3, 2, 1])
    }
  )

  test(
    'Should return every version in one response, with no paging (12)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      test.setTimeout(3 * 60 * 1000)
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])
      for (let run = 0; run < 12; run++) {
        await calculated(request, accessToken, scheme, year)
      }

      const items = await read(request, accessToken, scheme, year)

      expect(versionsOf(items)).toEqual([12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1])
      expect(items.filter((item) => item.isCurrent)).toHaveLength(1)
    }
  )

  test(
    'Should give a later year its own history when an earlier year is calculated (14, 17)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year: previousYear, tonnes: 40 },
        { year, quarter: 1, tonnes: 10 }
      ])
      // Calculating last year also writes a version for this year.
      await calculated(request, accessToken, scheme, previousYear)

      const first = await read(request, accessToken, scheme, year)
      expect(versionsOf(first)).toEqual([1])
      expect(first[0].trigger.reason).toBe(
        `POM submission for scheme ${scheme} in ${previousYear}`
      )

      await calculated(request, accessToken, scheme, previousYear)

      // Each year reads back only its own versions.
      const current = await read(request, accessToken, scheme, year)
      expect(versionsOf(current)).toEqual([2, 1])
      expect(current.map((item) => item.compliancePeriodYear)).toEqual([
        year,
        year
      ])
      const last = await read(request, accessToken, scheme, previousYear)
      expect(versionsOf(last)).toEqual([2, 1])
      expect(last.map((item) => item.compliancePeriodYear)).toEqual([
        previousYear,
        previousYear
      ])
    }
  )

  test(
    'Should not change anything when it reads, and only the calculate writes (35, 36)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])
      expect(await read(request, accessToken, scheme, year)).toEqual([])

      const [written] = await calculated(request, accessToken, scheme, year)
      const reads = [
        await read(request, accessToken, scheme, year),
        await read(request, accessToken, scheme, year),
        await read(request, accessToken, scheme, year)
      ]
      for (const items of reads) expect(items).toEqual([written])

      // Three reads did not use up a version.
      const next = forYear(
        await calculated(request, accessToken, scheme, year),
        year
      )
      expect(next.version).toBe(2)
    }
  )
})

test.describe('GET /obligation-calculations: filters', () => {
  test(
    'Should filter by scheme, or return every scheme for the year in scheme order (15, 16, 19, 20)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const [one, two] = [objectId(), objectId()]
      await seedPom(request, accessToken, one, [
        { year, quarter: 1, tonnes: 10 }
      ])
      await seedPom(request, accessToken, two, [
        { year, quarter: 1, tonnes: 20 }
      ])
      await calculated(request, accessToken, one, year)
      await calculated(request, accessToken, one, year)
      await calculated(request, accessToken, two, year)

      // One scheme: only that scheme (15).
      const onlyOne = await read(request, accessToken, one, year)
      expect(versionsOf(onlyOne)).toEqual([2, 1])
      expect(onlyOne.every((item) => item.schemeOrgId === one)).toBe(true)

      // Spaces around the id are trimmed (19).
      const { body: trimmed } = await retrieve(
        request,
        accessToken,
        `schemeOrgId=%20${one}%20&compliancePeriodYear=${year}`
      )
      expect(trimmed).toEqual(onlyOne)

      // No scheme, and a blank scheme, both mean every scheme (16, 20).
      for (const query of [
        `compliancePeriodYear=${year}`,
        `schemeOrgId=&compliancePeriodYear=${year}`
      ]) {
        const { response, body } = await retrieve(request, accessToken, query)
        expect(response.status(), query).toBe(200)
        expect(body.every((item) => item.compliancePeriodYear === year)).toBe(
          true
        )
        expect(body.filter((item) => item.schemeOrgId === one)).toEqual(onlyOne)
        expect(
          versionsOf(body.filter((item) => item.schemeOrgId === two))
        ).toEqual([1])

        // Schemes in ascending id order, the newest version first in each.
        const ordered = body.every((item, index) => {
          const before = body[index - 1]
          if (!before) return true
          return (
            before.schemeOrgId < item.schemeOrgId ||
            (before.schemeOrgId === item.schemeOrgId &&
              before.version > item.version)
          )
        })
        expect(ordered, query).toBe(true)
      }
    }
  )
})

test.describe('GET /obligation-calculations: nothing stored', () => {
  test(
    'Should answer 200 and an empty list when there is nothing to return (21-27)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      // A scheme with no calculation, as a plain empty JSON list (22, 27).
      const { response, text } = await retrieve(request, accessToken, {
        schemeOrgId: objectId(),
        compliancePeriodYear: year
      })
      expect(response.status()).toBe(200)
      expect(response.headers()['content-type']).toContain('application/json')
      expect(text.trim()).toBe('[]')

      // A year with nothing at all, and a future year (23, 24).
      for (const empty of [2001, 2099]) {
        const { response: other, body } = await retrieve(request, accessToken, {
          compliancePeriodYear: empty
        })
        expect(other.status(), String(empty)).toBe(200)
        expect(body, String(empty)).toEqual([])
      }

      // A scheme calculated for this year has nothing for next year, and
      // nothing for last year (25, 21).
      const scheme = objectId()
      await seedPom(request, accessToken, scheme, [
        { year, quarter: 1, tonnes: 10 }
      ])
      await calculated(request, accessToken, scheme, year)
      expect(await read(request, accessToken, scheme, year + 1)).toEqual([])
      expect(await read(request, accessToken, scheme, previousYear)).toEqual([])

      // A skipped calculation leaves nothing to read: only last year has POM (26).
      const skipped = objectId()
      await seedPom(request, accessToken, skipped, [
        { year: previousYear, tonnes: 40 }
      ])
      const result = await calculate(request, accessToken, {
        schemeOrgId: skipped,
        compliancePeriodYear: year
      })
      expect(result.body).toEqual([])
      expect(await read(request, accessToken, skipped, year)).toEqual([])
    }
  )
})

test.describe('GET /obligation-calculations: bad requests', () => {
  const yearError = 'compliancePeriodYear must be a calendar year.'

  test(
    'Should refuse a missing or invalid year (28, 29, 30, 33)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      // Missing, with and without a scheme, and with the wrong filter name.
      for (const query of ['', `schemeOrgId=${objectId()}`, 'year=2026']) {
        const { response, body } = await retrieve(request, accessToken, query)
        expect(response.status(), query).toBe(400)
        expect(body.errors, query).toEqual({
          compliancePeriodYear: ['compliancePeriodYear is required.']
        })
      }

      // Out of range.
      for (const bad of ['999', '0', '-2026', '10000']) {
        const { response, body } = await retrieve(request, accessToken, {
          compliancePeriodYear: bad
        })
        expect(response.status(), bad).toBe(400)
        expect(body.errors, bad).toEqual({ compliancePeriodYear: [yearError] })
      }

      // The limits are accepted.
      for (const limit of ['1000', '9999']) {
        const { response, body } = await retrieve(request, accessToken, {
          compliancePeriodYear: limit
        })
        expect(response.status(), limit).toBe(200)
        expect(body, limit).toEqual([])
      }

      // Not a whole number: refused as a bad request.
      for (const bad of ['abc', '2026.5', '2026a']) {
        const { response } = await retrieve(request, accessToken, {
          compliancePeriodYear: bad
        })
        expect(response.status(), bad).toBe(400)
      }
    }
  )

  test(
    'Should take a scheme id as plain text, and report only the year error when both are wrong (31, 32, 34)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      // The service stores the scheme id as text, exactly as given, and no longer
      // checks its shape. An id of any shape is a filter that matches nothing.
      const unknownSchemes = [
        'not-an-id',
        'abcdef0123456789abcdef0',
        'abcdef0123456789abcdef012',
        'abcdef0123456789abcdefg1',
        objectId().toUpperCase()
      ]
      for (const unknown of unknownSchemes) {
        const { response, body } = await retrieve(request, accessToken, {
          schemeOrgId: unknown,
          compliancePeriodYear: year
        })
        expect(response.status(), unknown).toBe(200)
        expect(body, unknown).toEqual([])
      }

      // Scheme and year both wrong: only the year is refused.
      const both = await retrieve(request, accessToken, {
        schemeOrgId: 'bad',
        compliancePeriodYear: 0
      })
      expect(both.response.status()).toBe(400)
      expect(both.body.errors).toEqual({ compliancePeriodYear: [yearError] })

      // Two years in one request are not supported, and must not be a server error.
      const twoYears = await retrieve(
        request,
        accessToken,
        'compliancePeriodYear=2025&compliancePeriodYear=2026'
      )
      expect([200, 400]).toContain(twoYears.response.status())
    }
  )

  test(
    'Should refuse a method other than GET and POST (37)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const url = `${calculationsUrl}?compliancePeriodYear=${year}`
      const options = {
        headers: { ...backendHeaders, Authorization: `Bearer ${accessToken}` }
      }
      expect((await request.put(url, options)).status(), 'PUT').toBe(405)
      expect((await request.patch(url, options)).status(), 'PATCH').toBe(405)
      expect((await request.delete(url, options)).status(), 'DELETE').toBe(405)
    }
  )
})

test.describe('GET /obligation-calculations: access', () => {
  test(
    'Should read with a Defra ID token and refuse a missing or bad token (38, 39)',
    { tag: ['@obligations', '@api'] },
    async ({ request, accessToken }) => {
      const query = { compliancePeriodYear: 2001 }

      const allowed = await retrieve(request, accessToken, query)
      expect(allowed.response.status(), 'token').toBe(200)

      const noToken = await retrieve(request, accessToken, query, {
        ...backendHeaders
      })
      expect(noToken.response.status(), 'no token').toBe(401)

      const badToken = await retrieve(request, accessToken, query, {
        ...backendHeaders,
        Authorization: 'Bearer not-a-token'
      })
      expect(badToken.response.status(), 'bad token').toBe(401)
    }
  )
})
