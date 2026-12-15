import { test, expect } from '#fixtures/index.js'
import { backendUrls } from '#utils/env.js'
import {
  authHeaders,
  base,
  create,
  currentYear,
  objectId
} from '#utils/pom-submissions.js'

/**
 * Shared by the obligation calculation API specs: the URL, the call, and a
 * helper that puts POM into the submit service for the calculation to read.
 */

export const calculationsUrl = `${backendUrls.obligations}/obligation-calculations`

// The years the tests use, relative to today because the service works out the
// current year from its own clock. See EB312-scenarios.md.
export const year = currentYear
export const previousYear = currentYear - 1
export const yearBefore = currentYear - 2

export { objectId }

// Pause between the creates for one scheme: the submit service answers 500 when
// several creates for one scheme arrive together.
const pauseMs = 300

// A submission may not repeat a chemistry, so each tonnage line gets its own.
const chemistries = ['Alkaline', 'Lithium', 'Lead acid', 'Nickel']

/**
 * Puts POM into the submit service, one submission at a time.
 * Each row is { year, quarter (1 to 4, default 1), tonnes, memberOrgId? }. `tonnes` is one number
 * or an array, one entry per tonnage line. The BPRN year follows the row's year.
 *
 * @returns {Promise<object[]>} the created submissions, in order
 */
export async function seedPom(request, accessToken, schemeOrgId, rows) {
  const defaultMember = objectId()
  const created = []
  for (const row of rows) {
    const tonnes = [row.tonnes].flat().map((t) => Number(t).toFixed(3))
    created.push(
      await create(
        request,
        accessToken,
        { schemeOrgId, memberOrgId: row.memberOrgId ?? defaultMember },
        {
          year: row.year,
          // The obligations service reads only "Quarter 1" to "Quarter 4" and
          // refuses anything else (such as "Q1") with a 400.
          quarter: `Quarter ${row.quarter ?? 1}`,
          tonnage: tonnes.map((t, i) => [chemistries[i], t])
        }
      )
    )
    await new Promise((resolve) => setTimeout(resolve, pauseMs))
  }
  return created
}

/**
 * POST /obligation-calculations. The status is not checked, so a test can
 * assert on a refusal as well as on a success. The response is attached to the
 * report before the caller asserts.
 */
export async function calculate(request, accessToken, params, headers = {}) {
  const search = new URLSearchParams()
  for (const [name, value] of Object.entries(params)) {
    if (value !== undefined) search.append(name, String(value))
  }
  const response = await request.post(`${calculationsUrl}?${search}`, {
    headers: { ...authHeaders(accessToken), ...headers }
  })
  const text = await response.text()
  const isJson = /json/.test(response.headers()['content-type'] ?? '')
  await test.info().attach(`calculate response (${response.status()})`, {
    body: text,
    contentType: isJson ? 'application/json' : 'text/plain'
  })
  return { response, body: isJson ? JSON.parse(text) : undefined }
}

/**
 * GET /obligation-calculations. The status is not checked, so a test can assert
 * on a refusal as well as on a success. `query` is a string or an object. The
 * response is attached to the report before the caller asserts.
 *
 * @returns {Promise<{response: object, text: string, body: any}>} `body` is the parsed JSON, if any
 */
export async function retrieve(request, accessToken, query, headers) {
  const search =
    typeof query === 'string' ? query : new URLSearchParams(query).toString()
  const response = await request.get(`${calculationsUrl}?${search}`, {
    headers: headers ?? authHeaders(accessToken)
  })
  const text = await response.text()
  const isJson = /json/.test(response.headers()['content-type'] ?? '')
  await test.info().attach(`retrieve response (${response.status()})`, {
    body: text,
    contentType: isJson ? 'application/json' : 'text/plain'
  })
  // A refusal such as a 401 can say JSON and send no body.
  return {
    response,
    text,
    body: isJson && text ? JSON.parse(text) : undefined
  }
}

// Calculates and expects 200. Returns the stored versions.
export async function calculated(request, accessToken, schemeOrgId, onYear) {
  const { response, body } = await calculate(request, accessToken, {
    schemeOrgId,
    compliancePeriodYear: onYear
  })
  expect(response.status(), 'calculate').toBe(200)
  return body
}

/**
 * The service calculates by itself once POM is submitted, a few seconds later.
 * Polls the stored calculations until the current version for the year
 * satisfies `ready`, then returns it. `ready` matters because each submission
 * can produce a version, so the first one to appear may not have all the POM.
 */
export async function waitForCalculation(
  request,
  accessToken,
  schemeOrgId,
  onYear,
  ready = () => true
) {
  let versions = []
  await expect
    .poll(
      async () => {
        const { body } = await retrieve(request, accessToken, {
          compliancePeriodYear: onYear,
          schemeOrgId
        })
        versions = body ?? []
        const current = versions.find((version) => version.isCurrent)
        return Boolean(current) && ready(current, versions)
      },
      {
        message: `a calculation for ${onYear} to appear for scheme ${schemeOrgId}`,
        timeout: 90_000,
        intervals: [2_000, 3_000, 5_000]
      }
    )
    .toBe(true)
  return versions
}

// The stored version for one compliance year, from a calculate response.
export const forYear = (versions, onYear) =>
  versions.find((version) => version.compliancePeriodYear === onYear)

// The placed-on-market line for one year inside a stored version.
export const lineFor = (version, onYear) =>
  version.placedOnMarketByYear.find((line) => line.year === onYear)

/**
 * POST /pom-submissions/upsert-batch, expecting 200. Each item is a body for
 * submissionFor(). A batch may hold different years, quarters and members.
 *
 * @returns {Promise<object[]>} one result per item, with its `action`
 */
export async function upsertBatch(request, accessToken, items) {
  const response = await request.post(`${base}/upsert-batch`, {
    headers: authHeaders(accessToken),
    data: items
  })
  expect(response.status(), 'upsert batch').toBe(200)
  return response.json()
}
