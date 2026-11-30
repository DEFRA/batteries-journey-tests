import { test, expect } from '#fixtures/index.js'
import { backendHeaders, backendUrls } from '#utils/env.js'
import { Mongo } from '#utils/mongo.js'
import { currentYear, objectId, viaGateway } from '#utils/pom-submissions.js'

// Unique scheme and member per call: a second submission for the same member
// and quarter is rejected, so tests never share them.
const validSubmission = (overrides = {}) => ({
  schemeOrgId: objectId(),
  memberOrgId: objectId(),
  memberName: 'Journey Test Member Ltd',
  memberBprn: `BPRN-EA-${currentYear}-000001`,
  schemeMembershipRef: 'SM-0001',
  compliancePeriodYear: currentYear,
  compliancePeriodQuarter: 'Q1',
  dataBasis: 'Actual',
  tonnageEntries: [
    { classification: { chemistry: 'Alkaline' }, tonnes: '12.500' }
  ],
  ...overrides
})

// Posts a submission and attaches both bodies to the report (not logged:
// no-console). The bearer token is not attached. The response is attached
// before the caller asserts, so a failed run still shows what came back.
// Problem responses are application/problem+json, which the report would offer
// as a download, so any JSON is attached as application/json to show inline.
async function postSubmission(request, accessToken, submission) {
  await test.info().attach('request body', {
    body: JSON.stringify(submission, null, 2),
    contentType: 'application/json'
  })

  const response = await request.post(
    `${backendUrls.submissions}/pom-submissions`,
    {
      headers: { ...backendHeaders, Authorization: `Bearer ${accessToken}` },
      data: submission
    }
  )

  const responseText = await response.text()
  await test.info().attach(`response body (${response.status()})`, {
    body: responseText,
    contentType: /json/.test(response.headers()['content-type'] ?? '')
      ? 'application/json'
      : 'text/plain'
  })
  return { response, responseText }
}

// The submission and its outbox event are saved in one transaction, so the
// event exists as soon as the 201 is returned, not yet sent. The relay polls
// every 5 seconds, so this reads straight after the response, then waits for
// the relay to send it.
async function expectOutboxEventCreatedThenSent({
  schemeOrgId,
  compliancePeriodYear
}) {
  // A run from a laptop uses CDP_API_KEY (the gateway) and cannot reach the
  // database, so the check is for runs inside CDP only.
  if (viaGateway || !Mongo.isConfigured) {
    test.info().annotations.push({
      type: 'skipped',
      description:
        'Outbox check runs only inside CDP (no CDP_API_KEY, MONGO_URI set)'
    })
    return
  }

  // A secondary can lag a moment behind the write, so wait for the row to be
  // visible. It is still unsent: the relay only polls every 5 seconds.
  let events = []
  try {
    await expect
      .poll(
        async () => {
          events = await Mongo.findOutboxEvents(schemeOrgId)
          return events.length
        },
        { timeout: 10 * 1000, intervals: [250] }
      )
      .toBeGreaterThan(0)
  } catch (error) {
    const found = await Mongo.describeOutbox(schemeOrgId)
    throw new Error(
      `No outbox row for scheme ${schemeOrgId}. Mongo has: ${JSON.stringify(found, null, 2)}`,
      { cause: error }
    )
  }
  const [outboxEvent, ...otherEvents] = events
  expect(otherEvents).toHaveLength(0)
  expect(outboxEvent).toMatchObject({
    eventType: 'PomSubmissionCreated',
    compliancePeriodYear,
    sent: false
  })
  expect(outboxEvent.sentAtUtc).toBeUndefined()

  await expect
    .poll(
      async () => {
        const [event] = await Mongo.findOutboxEvents(schemeOrgId)
        return event.sent
      },
      { timeout: 30 * 1000, intervals: [1000] }
    )
    .toBe(true)
  const [sentEvent] = await Mongo.findOutboxEvents(schemeOrgId)
  expect(sentEvent).toMatchObject({
    _id: expect.stringMatching(/^[0-9a-f-]{36}$/),
    eventType: 'PomSubmissionCreated',
    schemaVersion: 1,
    subjectId: `${schemeOrgId}:${compliancePeriodYear}`,
    partitionKey: schemeOrgId,
    occurredAtUtc: expect.any(Date),
    actorId: expect.any(String),
    correlationId: expect.any(String),
    sent: true,
    compliancePeriodYear,
    sentAtUtc: expect.any(Date),
    expiresAtUtc: expect.any(Date)
  })
  expect(sentEvent.schemeOrgId.toString()).toBe(schemeOrgId)
  expect(Number(sentEvent.version)).toBeGreaterThan(0)
  expect(sentEvent.sentAtUtc.getTime()).toBeGreaterThanOrEqual(
    sentEvent.occurredAtUtc.getTime()
  )
  expect(sentEvent.expiresAtUtc.getTime()).toBeGreaterThan(
    sentEvent.sentAtUtc.getTime()
  )
}

test.describe('POST /pom-submissions', () => {
  test.afterAll(async () => {
    await Mongo.close()
  })

  test(
    'Should create a first submission for a scheme member and quarter',
    { tag: ['@smoke', '@api', '@outbox'] },
    async ({ request, accessToken }) => {
      const submission = validSubmission()
      const { response, responseText } = await postSubmission(
        request,
        accessToken,
        submission
      )

      expect(response.status()).toBe(201)

      const created = JSON.parse(responseText)
      expect(response.headers().location).toBe(`/pom-submissions/${created.id}`)
      expect(created).toMatchObject({
        id: expect.stringMatching(/^[0-9a-f]{24}$/),
        status: 'Submitted',
        version: 1,
        isCurrent: true,
        supersedesSubmissionId: null,
        schemeOrgId: submission.schemeOrgId,
        memberOrgId: submission.memberOrgId,
        memberName: submission.memberName,
        memberBprn: submission.memberBprn,
        schemeMembershipRef: submission.schemeMembershipRef,
        compliancePeriodYear: submission.compliancePeriodYear,
        compliancePeriodQuarter: submission.compliancePeriodQuarter,
        dataBasis: submission.dataBasis,
        // The service sets the activity and the battery category.
        tonnageEntries: [
          {
            id: expect.stringMatching(/^[0-9a-f]{24}$/),
            activity: 'Placed',
            classification: {
              batteryCategory: 'Portable',
              chemistry: 'Alkaline'
            },
            tonnes: '12.500'
          }
        ]
      })

      await expectOutboxEventCreatedThenSent(submission)
    }
  )

  test(
    'Should refuse a second current submission for the same member and quarter',
    { tag: '@api' },
    async ({ request, accessToken }) => {
      const submission = validSubmission()

      const first = await postSubmission(request, accessToken, submission)
      expect(first.response.status()).toBe(201)

      const second = await postSubmission(request, accessToken, submission)
      expect(second.response.status()).toBe(400)
      expect(JSON.parse(second.responseText).errors).toEqual({
        Submission: [
          'A current submission already exists for this scheme, member, year and quarter.'
        ]
      })
    }
  )

  test(
    'Should return every validation error at once',
    { tag: '@api' },
    async ({ request, accessToken }) => {
      const { response, responseText } = await postSubmission(
        request,
        accessToken,
        validSubmission({
          schemeOrgId: 'not-an-id',
          memberOrgId: 'not-an-id',
          memberName: '',
          memberBprn: `BPRN-XX-${currentYear}-1`,
          schemeMembershipRef: '',
          compliancePeriodYear: 0,
          compliancePeriodQuarter: '',
          dataBasis: '',
          tonnageEntries: [
            { classification: { chemistry: '' }, tonnes: '12.5' }
          ]
        })
      )

      expect(response.status()).toBe(400)
      const { errors } = JSON.parse(responseText)
      expect(errors).toEqual({
        SchemeOrgId: ['schemeOrgId must be an ObjectId.'],
        MemberOrgId: ['memberOrgId must be an ObjectId.'],
        MemberName: ["'Member Name' must not be empty."],
        MemberBprn: [
          'memberBprn must match BPRN-{EA|NRW|SEPA|NIEA}-{year}-{6 digits}.'
        ],
        SchemeMembershipRef: ["'Scheme Membership Ref' must not be empty."],
        CompliancePeriodYear: ['compliancePeriodYear must be a calendar year.'],
        CompliancePeriodQuarter: [
          "'Compliance Period Quarter' must not be empty."
        ],
        DataBasis: ["'Data Basis' must not be empty."],
        'TonnageEntries[0].Tonnes': [
          'tonnes must be a string decimal with exactly 3 digits after the decimal point.'
        ],
        'TonnageEntries[0].Classification.Chemistry': [
          "'Classification Chemistry' must not be empty."
        ]
      })
    }
  )

  test(
    'Should refuse a classification reported more than once',
    { tag: '@api' },
    async ({ request, accessToken }) => {
      const { response, responseText } = await postSubmission(
        request,
        accessToken,
        validSubmission({
          tonnageEntries: [
            { classification: { chemistry: 'Alkaline' }, tonnes: '1.000' },
            { classification: { chemistry: 'Alkaline' }, tonnes: '2.000' }
          ]
        })
      )

      expect(response.status()).toBe(400)
      expect(JSON.parse(responseText).errors).toEqual({
        TonnageEntries: [
          'Each classification can only be reported once in a submission.'
        ]
      })
    }
  )

  test(
    'Should refuse a BPRN whose year differs from the compliance year',
    { tag: '@api' },
    async ({ request, accessToken }) => {
      const { response, responseText } = await postSubmission(
        request,
        accessToken,
        validSubmission({ memberBprn: `BPRN-EA-${currentYear - 1}-000001` })
      )

      expect(response.status()).toBe(400)
      expect(JSON.parse(responseText).errors).toEqual({
        MemberBprn: [
          'memberBprn must be the registration for compliancePeriodYear.'
        ]
      })
    }
  )

  test(
    'Should refuse a submission with no tonnage entries',
    { tag: '@api' },
    async ({ request, accessToken }) => {
      const { response, responseText } = await postSubmission(
        request,
        accessToken,
        validSubmission({ tonnageEntries: [] })
      )

      expect(response.status()).toBe(400)
      expect(JSON.parse(responseText).errors).toEqual({
        TonnageEntries: ["'Tonnage Entries' must not be empty."]
      })
    }
  )
})
