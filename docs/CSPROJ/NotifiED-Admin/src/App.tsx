import { useState, type FormEvent } from 'react'
import { AdminAccess } from './AdminAccess'
import { OrganizerRegistration } from './OrganizerRegistration'
import { PasswordInput } from './PasswordInput'
import {
  Workspace,
  type DemoOrganization,
  type DemoOrganizationChangeRequest,
  type DemoRole,
  type DemoSubmission,
  type SubmissionStatus,
} from './Workspace'
import { getSupabaseClient } from './supabase'
import type { EventChangeRequest, PublishedEvent } from './EventChangeRequests'
import './App.css'

type DbRow = Record<string, any>

const portalRoles = {
  organizer: { title: 'Organizer', check: 'is_organizer' },
  admin: { title: 'Admin', check: 'is_admin' },
  super_admin: { title: 'Super Admin', check: 'is_super_admin' },
}

type PortalRole = keyof typeof portalRoles

function relation(value: DbRow | DbRow[] | null | undefined): DbRow | undefined {
  return Array.isArray(value) ? value[0] : value ?? undefined
}

function reviewStatus(row: DbRow): SubmissionStatus {
  if (row.status === 'approved') return 'Approved'
  if (row.status === 'rejected' && row.review_decision === 'needs_changes') return 'Needs changes'
  if (row.status === 'rejected') return 'Denied'
  return 'Pending'
}

function organizationFields(row: DbRow): DemoOrganization['fields'] {
  return {
    name: row.name ?? '',
    description: row.description ?? '',
    goals: row.goals ?? '',
    category: relation(row.category)?.name ?? '',
    school: relation(row.school)?.code ?? relation(row.school)?.name ?? '',
    logoUrl: row.logo_url ?? '',
    contacts: (row.contacts ?? []).map((contact: DbRow) => ({
      name: contact.name ?? '', position: contact.position ?? '', email: contact.email ?? '', phone: contact.phone ?? '',
    })),
    socialLinks: (row.social_links ?? []).map((link: DbRow) => ({ platform: link.platform, url: link.url })),
  }
}

function displaySubmittedAt(value: string) {
  return value ? new Date(value).toLocaleString() : 'Unknown date'
}

function describeDatabaseError(error: unknown) {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object') {
    const databaseError = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown }
    const parts = [databaseError.message, databaseError.details, databaseError.hint]
      .filter((part): part is string => typeof part === 'string' && part.length > 0)
    if (typeof databaseError.code === 'string' && databaseError.code) parts.push(`Code ${databaseError.code}`)
    if (parts.length) return parts.join(' — ')
  }
  return String(error)
}

function BrandMark() {
  return (
    <div className="brand-mark" aria-hidden="true">
      <span />
      <span />
      <span />
    </div>
  )
}

function OrganizerIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M3.75 20.25h16.5M5.25 20.25V7.5l6.75-3.75 6.75 3.75v12.75M8.25 9.75h.75m-.75 3h.75m6-3h.75m-.75 3h.75M10.5 20.25v-4.5h3v4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function AdminIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M12 3.75 19.5 6v5.25c0 4.5-3.075 7.425-7.5 9-4.425-1.575-7.5-4.5-7.5-9V6l7.5-2.25Z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="m9 12 2 2 4-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function ArrowIcon() {
  return (
    <svg viewBox="0 0 20 20" fill="none" aria-hidden="true">
      <path d="M4.25 10h11.5m-4.5-4.5 4.5 4.5-4.5 4.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  )
}

function App() {
  const [activeRole, setActiveRole] = useState<PortalRole | null>(null)
  const workspaceRole = activeRole === 'super_admin' ? null : activeRole
  const [signedInEmail, setSignedInEmail] = useState('')
  const [reviewerName, setReviewerName] = useState('')
  const [signInRole, setSignInRole] = useState<PortalRole | null>(null)
  const [registering, setRegistering] = useState(false)
  const [loginEmail, setLoginEmail] = useState('')
  const [loginPassword, setLoginPassword] = useState('')
  const [signingIn, setSigningIn] = useState(false)
  const [signInError, setSignInError] = useState('')
  const [reviewDataError, setReviewDataError] = useState('')
  const [submissions, setSubmissions] = useState<DemoSubmission[]>([])
  const [organizations, setOrganizations] = useState<DemoOrganization[]>([])
  const [organizationChangeRequests, setOrganizationChangeRequests] = useState<DemoOrganizationChangeRequest[]>([])
  const [publishedEventRows, setPublishedEventRows] = useState<PublishedEvent[]>([])
  const [eventChangeRequests, setEventChangeRequests] = useState<EventChangeRequest[]>([])

  async function loadReviewData(role: DemoRole, email: string) {
    const client = getSupabaseClient()
    const { data: { user }, error: userError } = await client.auth.getUser()
    if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')
    let changeQuery = client.from('organization_change_requests')
      .select('*, organization:organizations(id,name,description,goals,category_id,school_id,logo_url,category:organization_categories(name),school:schools(code,name),contacts:organization_contacts(*),social_links:organization_social_links(*)), contacts:organization_change_request_contacts(*), social_links:organization_change_request_social_links(*)')
      .order('submitted_at', { ascending: false })
    if (role !== 'admin') changeQuery = changeQuery.eq('submitted_by', user.id)
    const [organizationResult, eventResult, changeResult, directoryResult, categoryResult, schoolResult, eventRequestsResult] = await Promise.all([
      client.from('organization_submissions')
        .select('*, category:organization_categories(name), school:schools(code,name), contacts:organization_submission_contacts(*), social_links:organization_submission_social_links(*), officers:organization_submission_officers(name,position,student:student(full_name))')
        .order('submitted_at', { ascending: false }),
      client.from('event_submissions')
        .select('*, category:event_categories(name), venue:venues(name), hosting:event_submission_organizations(is_primary,organization_role,organization:organizations(name)), programs:event_submission_eligible_programs(program:programs(code)), years:event_submission_eligible_year_levels(year_level), questions:event_submission_registration_questions(id,prompt,answer_type,is_required,options,sort_order)')
        .order('submitted_at', { ascending: false }),
      changeQuery,
      client.from('organizations')
        .select('id,name,description,goals,category_id,school_id,logo_url,category:organization_categories(name),school:schools(code,name),contacts:organization_contacts(*),social_links:organization_social_links(*)')
        .eq('status', 'active').order('name'),
      client.from('organization_categories').select('id,name'),
      client.from('schools').select('id,code,name'),
      client.from('event_change_requests').select('*').order('created_at', { ascending: false }),
    ])
    const results = [
      { name: 'organization submissions', result: organizationResult },
      { name: 'event submissions', result: eventResult },
      { name: 'organization update requests', result: changeResult },
      { name: 'approved organizations', result: directoryResult },
      { name: 'organization categories', result: categoryResult },
      { name: 'schools', result: schoolResult },
      { name: 'event change requests', result: eventRequestsResult },
    ]
    const failed = results.find(({ result }) => result.error)
    if (failed?.result.error) {
      throw new Error(`Could not load ${failed.name}: ${describeDatabaseError(failed.result.error)}`)
    }

    const approvedEventSubmissionIds = (eventResult.data ?? [])
      .filter((row: DbRow) => row.status === 'approved')
      .map((row: DbRow) => row.id as string)
    let publishedEvents: DbRow[] = []
    if (approvedEventSubmissionIds.length) {
      const { data, error } = await client.from('events')
        .select('id,submission_id,qr_token,title,description,start_datetime,end_datetime,venue_id,venue_details,registration_deadline,status,venue:venues(name)')
        .in('submission_id', approvedEventSubmissionIds)
      if (error) throw new Error(`Could not load event QR codes: ${describeDatabaseError(error)}`)
      publishedEvents = data ?? []
    }
    const publishedEventBySubmission = new Map<string, DbRow>(publishedEvents.map((event) => [event.submission_id, event] as const))
    const submissionById = new Map<string, DbRow>((eventResult.data ?? []).map((row: DbRow) => [row.id, row]))
    const mappedPublishedEvents: PublishedEvent[] = publishedEvents
      .map((row) => ({
        id: row.id,
        title: row.title ?? '',
        description: row.description ?? '',
        start_datetime: row.start_datetime ?? '',
        end_datetime: row.end_datetime ?? '',
        venue_name: relation(row.venue)?.name ?? '',
        venue_details: row.venue_details ?? '',
        registration_deadline: row.registration_deadline ?? '',
        status: String(row.status ?? 'active'),
        submitted_by: submissionById.get(row.submission_id)?.submitted_by ?? '',
      }))
    setPublishedEventRows(role === 'admin' ? mappedPublishedEvents : mappedPublishedEvents.filter((event) => event.submitted_by === user.id))
    const mappedRequests: EventChangeRequest[] = (eventRequestsResult.data ?? [])
      .filter((row: DbRow) => role === 'admin' || row.requested_by === user.id)
      .map((row: DbRow) => ({ ...row, proposed_changes: row.proposed_changes ?? {} }) as EventChangeRequest)
    setEventChangeRequests(mappedRequests)

    const categoryNames = new Map<number, string>((categoryResult.data ?? []).map((item: DbRow) => [item.id, item.name]))
    const schoolNames = new Map<number, string>((schoolResult.data ?? []).map((item: DbRow) => [item.id, item.code || item.name]))
    const sender = (userId: string) => role === 'admin' ? userId : email
    const orgSubmissions: DemoSubmission[] = (organizationResult.data ?? []).map((row: DbRow) => ({
      id: row.id,
      kind: 'Organization',
      title: row.name,
      organization: row.name,
      description: row.description,
      submittedBy: sender(row.submitted_by),
      submittedAt: displaySubmittedAt(row.submitted_at),
      status: reviewStatus(row),
      reviewNote: row.rejection_reason ?? undefined,
      reviewerName: row.reviewed_by_name ?? undefined,
      organizationDetails: {
        goals: row.goals,
        category: relation(row.category)?.name ?? '',
        categoryId: row.category_id,
        school: relation(row.school)?.code ?? relation(row.school)?.name ?? '',
        schoolId: row.school_id,
        logoUrl: row.logo_url ?? '',
        contacts: (row.contacts ?? []).map((contact: DbRow) => ({ name: contact.name ?? '', position: contact.position ?? '', email: contact.email, phone: contact.phone ?? '' })),
        socialLinks: (row.social_links ?? []).map((link: DbRow) => ({ platform: link.platform, url: link.url })),
        officers: (row.officers ?? []).map((officer: DbRow) => ({ name: officer.name ?? relation(officer.student)?.full_name ?? '', position: officer.position })),
      },
    }))
    const eventSubmissions: DemoSubmission[] = (eventResult.data ?? []).map((row: DbRow) => {
      const associatedOrganizations = (row.hosting ?? []).map((item: DbRow) => ({
        name: relation(item.organization)?.name,
        role: item.organization_role ?? 'host',
      })).filter((item: DbRow) => item.name)
      const hosting = associatedOrganizations.filter((item: DbRow) => item.role === 'host').map((item: DbRow) => item.name)
      const partners = associatedOrganizations.filter((item: DbRow) => item.role === 'partner').map((item: DbRow) => item.name)
      return {
        id: row.id,
        kind: 'Event',
        title: row.title,
        organization: row.host_name || hosting.join(', ') || 'General event',
        description: row.description,
        submittedBy: sender(row.submitted_by),
        submittedAt: displaySubmittedAt(row.submitted_at),
        status: reviewStatus(row),
        reviewNote: row.rejection_reason ?? undefined,
        reviewerName: row.reviewed_by_name ?? undefined,
        publishedEventId: publishedEventBySubmission.get(row.id)?.id,
        qrToken: publishedEventBySubmission.get(row.id)?.qr_token,
        eventDetails: {
          eventType: row.event_type,
          venue: relation(row.venue)?.name ?? '',
          venueDetails: row.venue_details ?? '',
          startDateTime: row.start_datetime,
          endDateTime: row.end_datetime,
          category: relation(row.category)?.name ?? '',
          capacity: row.capacity == null ? '' : String(row.capacity),
          registrationRequired: row.registration_required,
          registrationDeadline: row.registration_deadline ?? '',
          openToOutsiders: row.open_to_outsiders ?? false,
          posterUrl: row.poster_url ?? '',
          contactName: row.contact_name,
          contactEmail: row.contact_email,
          organizations: hosting,
          partnerOrganizations: partners,
          eligiblePrograms: (row.programs ?? []).map((item: DbRow) => relation(item.program)?.code).filter(Boolean),
          eligibleYearLevels: (row.years ?? []).map((item: DbRow) => item.year_level),
          registrationQuestions: (row.questions ?? []).map((question: DbRow) => ({
            id: question.id,
            prompt: question.prompt,
            answerType: question.answer_type,
            required: question.is_required,
            options: question.options ?? [],
          })),
        },
      }
    })
    setSubmissions([...orgSubmissions, ...eventSubmissions].sort((a, b) => Date.parse(b.submittedAt) - Date.parse(a.submittedAt)))

    setOrganizations((directoryResult.data ?? []).map((row: DbRow) => ({ id: row.id, fields: organizationFields(row) })))
    setOrganizationChangeRequests((changeResult.data ?? []).map((row: DbRow) => {
      const currentRow = relation(row.organization) ?? {}
      const current = organizationFields(currentRow)
      const proposed: Partial<DemoOrganization['fields']> = {}
      if (row.proposed_name != null) proposed.name = row.proposed_name
      if (row.proposed_description != null) proposed.description = row.proposed_description
      if (row.proposed_goals != null) proposed.goals = row.proposed_goals
      if (row.proposed_category_id != null) proposed.category = categoryNames.get(row.proposed_category_id) ?? ''
      if (row.proposed_school_id != null) proposed.school = schoolNames.get(row.proposed_school_id) ?? ''
      if (row.proposed_logo_url != null) proposed.logoUrl = row.proposed_logo_url
      if (row.replaces_contacts) proposed.contacts = (row.contacts ?? []).map((contact: DbRow) => ({ name: contact.name ?? '', position: contact.position ?? '', email: contact.email, phone: contact.phone ?? '' }))
      if (row.replaces_social_links) proposed.socialLinks = (row.social_links ?? []).map((link: DbRow) => ({ platform: link.platform, url: link.url }))
      return {
        id: row.id,
        organizationId: currentRow.id,
        organizationName: currentRow.name ?? 'Organization',
        submittedBy: sender(row.submitted_by),
        submittedAt: displaySubmittedAt(row.submitted_at),
        status: reviewStatus(row),
        current,
        proposed,
        reviewNote: row.rejection_reason ?? undefined,
        reviewerName: row.reviewed_by_name ?? undefined,
      }
    }))
  }

  function chooseRole(nextRole: PortalRole, email = '') {
    setRegistering(false)
    setLoginEmail(email)
    setLoginPassword('')
    setSignInError('')
    setSignInRole(nextRole)
  }

  async function signInAndOpenWorkspace(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!signInRole || signingIn) return
    setSigningIn(true)
    setSignInError('')
    try {
      const client = getSupabaseClient()
      const { data, error } = await client.auth.signInWithPassword({
        email: loginEmail.trim(),
        password: loginPassword,
      })
      if (error?.code === 'email_not_confirmed') throw new Error('Verify your email before signing in.')
      if (error) throw error
      setLoginPassword('')

      try {
        if (!data.user.email_confirmed_at) throw new Error('Verify your email before signing in.')
        const role = portalRoles[signInRole]
        const { data: authorized, error: roleError } = await client.rpc(role.check)
        if (roleError) throw new Error('Could not check your portal access. Try again or contact the portal team.')
        if (authorized !== true) {
          if (signInRole !== 'organizer' || data.user.user_metadata?.registration_flow !== 'organizer') {
            throw new Error(`This account does not have ${role.title} access.`)
          }
          // Activate the organizer membership on the first verified sign-in.
          const { error: activationError } = await client.rpc('activate_organizer_account')
          if (activationError) throw new Error('Could not activate organizer access. Try again or contact the portal team.')
        }
      } catch (accessError) {
        await client.auth.signOut({ scope: 'local' })
        throw accessError
      }

      const email = data.user.email ?? loginEmail.trim()
      setSignedInEmail(email)
      if (signInRole === 'super_admin') {
        setActiveRole(signInRole)
        return
      }
      setReviewerName(String(data.user.user_metadata?.full_name ?? data.user.user_metadata?.name ?? ''))
      setReviewDataError('')
      setSubmissions([])
      setOrganizations([])
      setOrganizationChangeRequests([])
      setPublishedEventRows([])
      setEventChangeRequests([])
      try {
        await loadReviewData(signInRole, email)
      } catch (loadError) {
        setReviewDataError(`Could not load the Supabase review queue: ${describeDatabaseError(loadError)}`)
      }
      setActiveRole(signInRole)
    } catch (error) {
      setSignInError(error instanceof Error ? error.message : 'Could not sign in.')
    } finally {
      setSigningIn(false)
    }
  }

  async function returnToRoleSelection() {
    await getSupabaseClient().auth.signOut({ scope: 'local' })
    setSignedInEmail('')
    setActiveRole(null)
    resetPortalForm()
  }

  function resetPortalForm() {
    setRegistering(false)
    setSignInRole(null)
    setLoginPassword('')
    setSignInError('')
  }

  async function addSubmission(submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) {
    let id = `demo-${Date.now()}`
    if (submission.kind === 'Organization' && submission.organizationDetails) {
      const client = getSupabaseClient()
      const { data: { user }, error: userError } = await client.auth.getUser()
      if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')

      const details = submission.organizationDetails
      const { data, error } = await client
        .from('organization_submissions')
        .insert({
          submitted_by: user.id,
          name: submission.title,
          description: submission.description,
          goals: details.goals,
          category_id: details.categoryId,
          school_id: details.schoolId,
          logo_url: details.logoUrl || null,
          status: 'pending',
        })
        .select('id')
        .single()
      if (error) throw error
      id = data.id

      if (details.contacts.length) {
        const { error: contactsError } = await client.from('organization_submission_contacts').insert(
          details.contacts.map((contact, index) => ({
            submission_id: data.id,
            name: contact.name || null,
            position: contact.position || null,
            email: contact.email,
            phone: contact.phone || null,
            sort_order: index,
          })),
        )
        if (contactsError) throw contactsError
      }

      if (details.socialLinks.length) {
        const { error: socialLinksError } = await client.from('organization_submission_social_links').insert(
          details.socialLinks.map((link, index) => ({
            submission_id: data.id,
            platform: link.platform,
            url: link.url,
            sort_order: index,
          })),
        )
        if (socialLinksError) throw socialLinksError
      }

      if (details.officers.length) {
        const { error: officerError } = await client.from('organization_submission_officers').insert(
          details.officers.map((officer) => ({
            submission_id: data.id,
            student_id: null,
            name: officer.name,
            position: officer.position,
          })),
        )
        if (officerError) throw officerError
      }
    } else if (submission.kind === 'Event' && submission.eventDetails) {
      const client = getSupabaseClient()
      const { data: { user }, error: userError } = await client.auth.getUser()
      if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')

      const details = submission.eventDetails
      const [{ data: venueId, error: venueError }, categoryResult] = await Promise.all([
        client.rpc('get_or_create_event_venue', { p_venue_name: details.venue }),
        details.category
          ? client.from('event_categories').select('id').eq('name', details.category).single()
          : Promise.resolve({ data: null, error: null }),
      ])
      if (venueError) throw venueError
      if (!venueId) throw new Error('Enter a venue before submitting this event.')
      if (categoryResult.error) throw categoryResult.error

      const organizationNames = [...details.organizations, ...details.partnerOrganizations]
      if (new Set(organizationNames).size !== organizationNames.length) {
        throw new Error('An organization cannot be both a host and a partner for the same event.')
      }
      let eventOrganizations: DbRow[] = []
      if (organizationNames.length) {
        const { data, error } = await client.from('organizations').select('id,name').in('name', organizationNames)
        if (error) throw error
        eventOrganizations = data ?? []
        if (eventOrganizations.length !== organizationNames.length) {
          throw new Error('One or more selected organizations are missing from the approved Supabase organization directory.')
        }
      }

      let programRows: DbRow[] = []
      if (details.eligiblePrograms.length) {
        const { data, error } = await client.from('programs').select('id,code').in('code', details.eligiblePrograms)
        if (error) throw error
        programRows = data ?? []
        if (programRows.length !== details.eligiblePrograms.length) throw new Error('One or more selected programs are not in the Supabase programs table.')
      }

      const { data, error } = await client.from('event_submissions').insert({
        submitted_by: user.id,
        event_type: details.eventType,
        host_name: details.eventType === 'general' ? submission.organization : null,
        title: submission.title,
        description: submission.description,
        category_id: categoryResult.data?.id ?? null,
        venue_id: venueId,
        venue_details: details.venueDetails || null,
        start_datetime: details.startDateTime,
        end_datetime: details.endDateTime,
        capacity: details.capacity ? Number(details.capacity) : null,
        registration_required: details.registrationRequired,
        registration_deadline: details.registrationDeadline || null,
        open_to_outsiders: details.openToOutsiders,
        poster_url: details.posterUrl || null,
        contact_name: details.contactName,
        contact_email: details.contactEmail,
        status: 'pending',
      }).select('id').single()
      if (error) throw error
      id = data.id

      if (eventOrganizations.length) {
        const organizationByName = new Map(eventOrganizations.map((org) => [org.name, org]))
        const hostRows = details.organizations.map((name, index) => ({
          submission_id: data.id,
          organization_id: organizationByName.get(name)!.id,
          is_primary: index === 0,
          organization_role: 'host',
        }))
        const partnerRows = details.partnerOrganizations.map((name) => ({
          submission_id: data.id,
          organization_id: organizationByName.get(name)!.id,
          is_primary: false,
          organization_role: 'partner',
        }))
        const { error: organizationError } = await client.from('event_submission_organizations').insert([...hostRows, ...partnerRows])
        if (organizationError) throw organizationError
      }
      if (programRows.length) {
        const { error: programError } = await client.from('event_submission_eligible_programs').insert(programRows.map((program) => ({ submission_id: data.id, program_id: program.id })))
        if (programError) throw programError
      }
      if (details.eligibleYearLevels.length) {
        const { error: yearError } = await client.from('event_submission_eligible_year_levels').insert(details.eligibleYearLevels.map((yearLevel) => ({ submission_id: data.id, year_level: yearLevel })))
        if (yearError) throw yearError
      }
      if (details.registrationQuestions?.length) {
        const { error: questionsError } = await client.from('event_submission_registration_questions').insert(details.registrationQuestions.map((question, sortOrder) => ({
          submission_id: data.id,
          prompt: question.prompt,
          answer_type: question.answerType,
          is_required: question.required,
          options: question.options,
          sort_order: sortOrder,
        })))
        if (questionsError) throw questionsError
      }
    }

    setSubmissions((current) => [{
      ...submission,
      id,
      submittedAt: 'Just now',
      status: 'Pending',
    }, ...current])
  }

  async function resubmitOrganizationSubmission(id: string, submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) {
    if (submission.kind !== 'Organization' || !submission.organizationDetails) {
      throw new Error('Only organization submissions can be edited here.')
    }
    const details = submission.organizationDetails
    const { error } = await getSupabaseClient().rpc('resubmit_organization_submission', {
      p_submission_id: id,
      p_name: submission.title,
      p_description: submission.description,
      p_goals: details.goals,
      p_category_id: details.categoryId,
      p_school_id: details.schoolId,
      p_logo_url: details.logoUrl || null,
      p_contacts: details.contacts,
      p_social_links: details.socialLinks,
      p_officers: details.officers,
    })
    if (error) throw error

    setSubmissions((current) => current.map((item) => item.id === id
      ? { ...item, ...submission, id, submittedAt: 'Just now', status: 'Pending', reviewNote: undefined, reviewerName: undefined }
      : item))
  }

  async function resubmitEventSubmission(id: string, submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) {
    if (submission.kind !== 'Event' || !submission.eventDetails) {
      throw new Error('Only event submissions can be revised here.')
    }

    const client = getSupabaseClient()
    const { data: { user }, error: userError } = await client.auth.getUser()
    if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')

    const details = submission.eventDetails
    const [{ data: venueId, error: venueError }, categoryResult] = await Promise.all([
      client.rpc('get_or_create_event_venue', { p_venue_name: details.venue }),
      details.category
        ? client.from('event_categories').select('id').eq('name', details.category).single()
        : Promise.resolve({ data: null, error: null }),
    ])
    if (venueError) throw venueError
    if (!venueId) throw new Error('Enter a venue before resubmitting this event.')
    if (categoryResult.error) throw categoryResult.error

    const organizationNames = [...details.organizations, ...details.partnerOrganizations]
    if (new Set(organizationNames).size !== organizationNames.length) {
      throw new Error('An organization cannot be both a host and a partner for the same event.')
    }
    let hostOrganizationIds: string[] = []
    let partnerOrganizationIds: string[] = []
    if (organizationNames.length) {
      const { data, error } = await client.from('organizations').select('id,name').in('name', organizationNames).eq('status', 'active')
      if (error) throw error
      const selectedOrganizations = data ?? []
      if (selectedOrganizations.length !== organizationNames.length) {
        throw new Error('One or more selected organizations are missing from the approved Supabase organization directory.')
      }
      const organizationByName = new Map(selectedOrganizations.map((organization: DbRow) => [organization.name, organization]))
      hostOrganizationIds = details.organizations.map((name) => organizationByName.get(name)!.id)
      partnerOrganizationIds = details.partnerOrganizations.map((name) => organizationByName.get(name)!.id)
    }

    let programIds: number[] = []
    if (details.eligiblePrograms.length) {
      const { data, error } = await client.from('programs').select('id,code').in('code', details.eligiblePrograms)
      if (error) throw error
      const programs = data ?? []
      if (programs.length !== details.eligiblePrograms.length) {
        throw new Error('One or more selected programs are not in the Supabase programs table.')
      }
      programIds = programs.map((program: DbRow) => program.id)
    }

    const { error } = await client.rpc('resubmit_event_submission', {
      p_submission_id: id,
      p_event_type: details.eventType,
      p_host_name: details.eventType === 'general' ? submission.organization : null,
      p_title: submission.title,
      p_description: submission.description,
      p_category_id: categoryResult.data?.id ?? null,
      p_venue_id: venueId,
      p_venue_details: details.venueDetails || null,
      p_start_datetime: details.startDateTime,
      p_end_datetime: details.endDateTime,
      p_capacity: details.capacity ? Number(details.capacity) : null,
      p_registration_required: details.registrationRequired,
      p_registration_deadline: details.registrationRequired && details.registrationDeadline ? details.registrationDeadline : null,
      p_poster_url: details.posterUrl || null,
      p_contact_name: details.contactName,
      p_contact_email: details.contactEmail,
      p_host_organization_ids: hostOrganizationIds,
      p_partner_organization_ids: partnerOrganizationIds,
      p_program_ids: programIds,
      p_year_levels: details.eligibleYearLevels,
      p_open_to_outsiders: details.openToOutsiders,
      p_registration_questions: (details.registrationQuestions ?? []).map((question) => ({
        prompt: question.prompt,
        answer_type: question.answerType,
        is_required: question.required,
        options: question.options,
      })),
    })
    if (error) throw error

    setSubmissions((current) => current.map((item) => item.id === id
      ? { ...item, ...submission, id, submittedAt: 'Just now', status: 'Pending', reviewNote: undefined, reviewerName: undefined }
      : item))
  }

  async function persistReview(table: string, id: string, status: SubmissionStatus, reviewNote?: string, reviewerDisplayName?: string, approvalFunction?: string): Promise<{ publishedEventId?: string; qrToken?: string } | undefined> {
    const client = getSupabaseClient()
    const { data: { user }, error: userError } = await client.auth.getUser()
    if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')
    const savedReviewerName = reviewerDisplayName?.trim()
      || String(user.user_metadata?.full_name ?? user.user_metadata?.name ?? '')
      || user.email?.split('@')[0]
      || 'Admin'

    const organizationReviewFunction = table === 'organization_submissions'
      ? 'review_organization_submission'
      : table === 'organization_change_requests'
        ? 'review_organization_change_request'
        : undefined
    const organizationReviewArgs = (decision: SubmissionStatus) => table === 'organization_submissions'
      ? {
          p_submission_id: id,
          p_decision: decision === 'Approved' ? 'approved' : decision === 'Needs changes' ? 'needs_changes' : 'denied',
          p_review_reason: reviewNote?.trim() || null,
          p_reviewer_name: savedReviewerName,
        }
      : {
          p_request_id: id,
          p_decision: decision === 'Approved' ? 'approved' : decision === 'Needs changes' ? 'needs_changes' : 'denied',
          p_review_reason: reviewNote?.trim() || null,
          p_reviewer_name: savedReviewerName,
        }

    if (organizationReviewFunction) {
      const { error } = await client.rpc(organizationReviewFunction, organizationReviewArgs(status))
      if (error) throw new Error(`Could not save organization review: ${describeDatabaseError(error)}`)
      return
    }

    if (status === 'Approved') {
      if (!approvalFunction) throw new Error('No approval function is configured for this item.')
      const { data: approvedId, error } = await client.rpc(approvalFunction, table === 'organization_change_requests' || table === 'event_change_requests'
        ? { p_request_id: id }
        : { p_submission_id: id })
      if (error) throw error
      const { error: nameError } = await client.from(table).update({ reviewed_by_name: savedReviewerName }).eq('id', id)
      if (nameError) throw nameError
      if (table === 'event_submissions') {
        if (typeof approvedId !== 'string') throw new Error('The event was approved, but its published ID was not returned.')
        const { data: publishedEvent, error: eventError } = await client.from('events')
          .select('id,qr_token')
          .eq('id', approvedId)
          .single()
        if (eventError) throw new Error(`The event was approved, but its QR token could not be loaded: ${describeDatabaseError(eventError)}`)
        return { publishedEventId: publishedEvent.id, qrToken: publishedEvent.qr_token }
      }
      return undefined
    }

    if (!reviewNote?.trim()) throw new Error('Add a reason before sending this decision.')
    const { data, error } = await client.from(table).update({
      status: 'rejected',
      rejection_reason: reviewNote.trim(),
      review_decision: status === 'Needs changes' ? 'needs_changes' : 'denied',
      reviewed_by_name: savedReviewerName,
      reviewed_by: user.id,
      reviewed_at: new Date().toISOString(),
    }).eq('id', id).eq('status', 'pending').select('id').single()
    if (error) throw error
    if (!data) throw new Error('This item is no longer pending review. Refresh the workspace and try again.')
  }

  async function reviewSubmission(id: string, status: SubmissionStatus, reviewNote?: string, reviewName?: string) {
    const submission = submissions.find((item) => item.id === id)
    if (!submission) throw new Error('Submission is no longer available. Refresh the workspace.')
    const publishedEvent = await persistReview(
      submission.kind === 'Organization' ? 'organization_submissions' : 'event_submissions',
      id,
      status,
      reviewNote,
      reviewName,
      submission.kind === 'Organization' ? 'approve_organization_submission' : 'approve_event_submission',
    )
    setSubmissions((current) => current.map((submission) => submission.id === id
      ? { ...submission, status, reviewNote, reviewerName: reviewName?.trim() || reviewerName || signedInEmail.split('@')[0] || 'Admin', ...publishedEvent }
      : submission))
  }

  async function addOrganizationChangeRequest(request: Omit<DemoOrganizationChangeRequest, 'id' | 'submittedAt' | 'status'>) {
    const client = getSupabaseClient()
    const { data: { user }, error: userError } = await client.auth.getUser()
    if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')

    const proposed = request.proposed
    const [categoryResult, schoolResult] = await Promise.all([
      proposed.category ? client.from('organization_categories').select('id').eq('name', proposed.category).single() : Promise.resolve({ data: null, error: null }),
      proposed.school ? client.from('schools').select('id').or(`code.eq.${proposed.school},name.eq.${proposed.school}`).limit(1).single() : Promise.resolve({ data: null, error: null }),
    ])
    if (categoryResult.error) throw categoryResult.error
    if (schoolResult.error) throw schoolResult.error

    const { data, error } = await client.from('organization_change_requests').insert({
      organization_id: request.organizationId,
      submitted_by: user.id,
      proposed_name: proposed.name ?? null,
      proposed_description: proposed.description ?? null,
      proposed_goals: proposed.goals ?? null,
      proposed_category_id: categoryResult.data?.id ?? null,
      proposed_school_id: schoolResult.data?.id ?? null,
      proposed_logo_url: proposed.logoUrl ?? null,
      replaces_contacts: proposed.contacts !== undefined,
      replaces_social_links: proposed.socialLinks !== undefined,
      status: 'pending',
    }).select('id,submitted_at').single()
    if (error) throw error

    if (proposed.contacts?.length) {
      const { error: contactsError } = await client.from('organization_change_request_contacts').insert(proposed.contacts.map((contact, index) => ({
        request_id: data.id,
        name: contact.name || null,
        position: contact.position || null,
        email: contact.email,
        phone: contact.phone || null,
        sort_order: index,
      })))
      if (contactsError) throw contactsError
    }
    if (proposed.socialLinks?.length) {
      const { error: linksError } = await client.from('organization_change_request_social_links').insert(proposed.socialLinks.map((link, index) => ({
        request_id: data.id,
        platform: link.platform,
        url: link.url,
        sort_order: index,
      })))
      if (linksError) throw linksError
    }

    setOrganizationChangeRequests((current) => [{
      ...request,
      id: data.id,
      submittedAt: displaySubmittedAt(data.submitted_at),
      status: 'Pending',
    }, ...current])
  }

  async function reviewOrganizationChangeRequest(id: string, status: SubmissionStatus, reviewNote?: string, reviewName?: string) {
    const request = organizationChangeRequests.find((item) => item.id === id)
    if (!request) throw new Error('Organization update is no longer available. Refresh the workspace.')
    await persistReview('organization_change_requests', id, status, reviewNote, reviewName, 'approve_organization_change_request')
    if (request && status === 'Approved') {
      setOrganizations((current) => current.map((organization) => organization.id === request.organizationId
        ? { ...organization, fields: { ...organization.fields, ...request.proposed } }
        : organization))
    }
    setOrganizationChangeRequests((current) => current.map((item) => item.id === id
      ? { ...item, status, reviewNote, reviewerName: reviewName?.trim() || reviewerName || signedInEmail.split('@')[0] || 'Admin' }
      : item))
  }

  async function submitEventChangeRequest(eventId: string, type: EventChangeRequest['request_type'], changes: Record<string, unknown>, reason: string, requestId?: string) {
    const client = getSupabaseClient()
    const { data, error } = await client.rpc('submit_event_change_request', {
      p_event_id: eventId,
      p_request_type: type,
      p_proposed_changes: changes,
      p_reason: reason,
      p_request_id: requestId ?? null,
    })
    if (error) throw error
    await loadReviewData(workspaceRole ?? 'organizer', signedInEmail)
    if (!data) throw new Error('Request was saved but no request ID was returned.')
  }

  async function reviewEventChangeRequest(id: string, decision: 'approved' | 'denied' | 'needs_changes', reason?: string) {
    const { error } = await getSupabaseClient().rpc('review_event_change_request', {
      p_request_id: id,
      p_decision: decision,
      p_review_reason: reason ?? null,
    })
    if (error) throw error
    await loadReviewData(workspaceRole ?? 'admin', signedInEmail)
  }

  if (activeRole === 'super_admin') {
    return <AdminAccess email={signedInEmail} onSignOut={returnToRoleSelection} />
  }

  if (activeRole) {
    return (
      <Workspace
        role={activeRole}
        email={signedInEmail}
        dataError={reviewDataError}
        reviewerName={reviewerName}
        submissions={submissions}
        organizations={organizations}
        organizationChangeRequests={organizationChangeRequests}
        publishedEvents={publishedEventRows}
        eventChangeRequests={eventChangeRequests}
        onSignOut={returnToRoleSelection}
        onAddSubmission={addSubmission}
        onResubmitOrganizationSubmission={resubmitOrganizationSubmission}
        onResubmitEventSubmission={resubmitEventSubmission}
        onReviewSubmission={reviewSubmission}
        onAddOrganizationChangeRequest={addOrganizationChangeRequest}
        onReviewOrganizationChangeRequest={reviewOrganizationChangeRequest}
        onSubmitEventChangeRequest={submitEventChangeRequest}
        onReviewEventChangeRequest={reviewEventChangeRequest}
      />
    )
  }

  return (
    <main className="portal-shell">
      <section className="welcome-panel" aria-label="About NotifiED">
        <div className="welcome-panel__inner">
          <a className="brand" href="#home" aria-label="NotifiED portal">
            <BrandMark />
            <span>Notifi<span className="brand__accent">ED</span></span>
          </a>

          <div className="welcome-copy">
            <p className="eyebrow eyebrow--light">CAMPUS INFORMATION HUB</p>
            <h1>Good campus<br />days start<br /><em>in the loop.</em></h1>
            <p className="welcome-copy__description">
              One place to share the organizations, events, and updates that bring your campus together.
            </p>
          </div>

          <div className="campus-art" aria-hidden="true">
            <div className="campus-art__orbit campus-art__orbit--one" />
            <div className="campus-art__orbit campus-art__orbit--two" />
            <div className="campus-art__dot campus-art__dot--one" />
            <div className="campus-art__dot campus-art__dot--two" />
            <div className="campus-art__building">
              <div className="campus-art__roof" />
              <div className="campus-art__columns"><i /><i /><i /><i /></div>
              <div className="campus-art__base" />
            </div>
            <div className="campus-art__spark campus-art__spark--one">✳</div>
            <div className="campus-art__spark campus-art__spark--two">✳</div>
          </div>

          <div className="welcome-footnote">
            <span className="status-dot" />
            <span>Built for the people who make campus happen</span>
          </div>
        </div>
      </section>

      <section className="login-panel" id="home" aria-labelledby="login-title">
        <div className="login-panel__topline">
          <span className="demo-tag"><span /> CAMPUS PORTAL</span>
          <span className="login-panel__caption">NotifiED Admin</span>
        </div>

        <div className="login-content">
          {registering ? (
            <OrganizerRegistration onBack={resetPortalForm} onSignIn={(email) => chooseRole('organizer', email)} />
          ) : signInRole ? (
            <>
              <button type="button" className="back-button form-back-button" disabled={signingIn} onClick={resetPortalForm}>Back to portal</button>
              <h2 id="login-title">{portalRoles[signInRole].title} sign-in</h2>
              <form className="login-form" onSubmit={signInAndOpenWorkspace}>
                <label htmlFor="portal-email">Email address</label>
                <input id="portal-email" type="email" autoComplete="username" required disabled={signingIn} value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} />
                <label htmlFor="portal-password">Password</label>
                <PasswordInput id="portal-password" autoComplete="current-password" required disabled={signingIn} value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} />
                <button className="submit-button" disabled={signingIn}>{signingIn ? 'Signing in…' : 'Sign in'}</button>
              </form>
              {signInError && <p className="sign-in-error" role="alert">{signInError}</p>}
            </>
          ) : (
            <>
              <p className="eyebrow">WELCOME TO NOTIFIED</p>
              <h2 id="login-title">Open your <span>workspace</span></h2>

              <div className="role-options">
                <button className="role-card" type="button" onClick={() => chooseRole('organizer')}>
                  <span className="role-card__icon role-card__icon--organizer"><OrganizerIcon /></span>
                  <span className="role-card__copy">
                    <strong>Sign in as Organizer</strong>
                    <span>Submit events and organization updates</span>
                  </span>
                  <span className="role-card__arrow"><ArrowIcon /></span>
                </button>
                <button className="role-card" type="button" onClick={() => chooseRole('admin')}>
                  <span className="role-card__icon role-card__icon--admin"><AdminIcon /></span>
                  <span className="role-card__copy">
                    <strong>Sign in as Admin</strong>
                    <span>Review and approve campus submissions</span>
                  </span>
                  <span className="role-card__arrow"><ArrowIcon /></span>
                </button>
                <button className="role-card" type="button" onClick={() => chooseRole('super_admin')}>
                  <span className="role-card__icon role-card__icon--super-admin"><AdminIcon /></span>
                  <span className="role-card__copy">
                    <strong>Sign in as Super Admin</strong>
                    <span>Grant or revoke Admin access</span>
                  </span>
                  <span className="role-card__arrow"><ArrowIcon /></span>
                </button>
              </div>

              <button type="button" className="back-button" onClick={() => setRegistering(true)}>Register as an Organizer <ArrowIcon /></button>
            </>
          )}
        </div>
        <footer className="login-footer">
          <span>NotifiED · Campus, connected.</span>
          <span>Admin portal</span>
        </footer>
      </section>
    </main>
  )
}

export default App
