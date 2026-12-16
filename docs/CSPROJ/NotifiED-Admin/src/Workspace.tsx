import { useDialogFocus } from './useDialogFocus'
import { DateTimePicker } from './DateTimePicker'
import { EventManagement, type EventActionSelection } from './EventManagement'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { QRCodeSVG } from 'qrcode.react'
import { getSupabaseClient } from './supabase'
import './Workspace.css'

export type DemoRole = 'organizer' | 'admin'
export type SubmissionKind = 'Organization' | 'Event'
export type SubmissionStatus = 'Pending' | 'Approved' | 'Denied' | 'Needs changes'
export type RegistrationQuestionType = 'short_text' | 'long_text' | 'single_choice'
export interface DemoRegistrationQuestion {
  id: string
  prompt: string
  answerType: RegistrationQuestionType
  required: boolean
  options: string[]
}
export interface DemoEventDetails {
  eventType: 'organization' | 'general'
  venue: string
  venueDetails: string
  startDateTime: string
  endDateTime: string
  category: string
  capacity: string
  registrationRequired: boolean
  registrationDeadline: string
  openToOutsiders: boolean
  posterUrl: string
  contactName: string
  contactEmail: string
  organizations: string[]
  partnerOrganizations: string[]
  eligiblePrograms: string[]
  eligibleYearLevels: number[]
  registrationQuestions?: DemoRegistrationQuestion[]
}

const eventTimeZone = 'Asia/Manila'
const eventInputFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: eventTimeZone,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
})

function parseEventDateTime(value: string) {
  // The picker returns Manila wall time without an offset.
  return new Date(`${value}+08:00`)
}

function formatEventDateTime(value: string) {
  return new Date(value).toLocaleString(undefined, { timeZone: eventTimeZone })
}

function toDateTimeLocal(value?: string) {
  if (!value) return ''
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const parts = Object.fromEntries(eventInputFormatter.formatToParts(date).map(({ type, value }) => [type, value]))
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}`
}
export interface DemoOrganizationOfficer {
  name: string
  position: string
}
export interface DemoOrganizationContact {
  name: string
  position: string
  email: string
  phone: string
}
export interface DemoOrganizationSocialLink {
  platform: string
  url: string
}
export interface DemoOrganizationDetails {
  goals: string
  category: string
  categoryId: number
  school: string
  schoolId: number | null
  logoUrl: string
  contacts: DemoOrganizationContact[]
  socialLinks: DemoOrganizationSocialLink[]
  officers: DemoOrganizationOfficer[]
}
export interface OrganizationFields {
  name: string
  description: string
  goals: string
  category: string
  school: string
  logoUrl: string
  contacts: DemoOrganizationContact[]
  socialLinks: DemoOrganizationSocialLink[]
}
type OrganizationScalarField = Exclude<keyof OrganizationFields, 'contacts' | 'socialLinks'>

const ORGANIZATION_CATEGORIES = [
  'Academic',
  'Performing Arts Group',
  'Socio-civic',
  'Special Interest Organizations',
] as const
const EVENT_CATEGORIES = [
  'Academic',
  'Performing Arts Group',
  'Socio-civic',
  'Special Interest Organizations',
] as const
export interface DemoOrganization {
  id: string
  fields: OrganizationFields
}
export interface DemoOrganizationChangeRequest {
  id: string
  organizationId: string
  organizationName: string
  submittedBy: string
  submittedAt: string
  status: SubmissionStatus
  current: OrganizationFields
  proposed: Partial<OrganizationFields>
  reviewNote?: string
  reviewerName?: string
}

export interface DemoSubmission {
  id: string
  kind: SubmissionKind
  title: string
  organization: string
  description: string
  submittedBy: string
  submittedAt: string
  status: SubmissionStatus
  reviewNote?: string
  reviewerName?: string
  publishedEventId?: string
  qrToken?: string
  eventDetails?: DemoEventDetails
  organizationDetails?: DemoOrganizationDetails
}

export const starterSubmissions: DemoSubmission[] = [
  {
    id: 'demo-1',
    kind: 'Organization',
    title: 'Campus Green Collective',
    organization: 'Campus Green Collective',
    description: 'A student group focused on sustainability projects and campus clean-up events.',
    submittedBy: 'organizer@demo.local',
    submittedAt: 'Today, 9:15 AM',
    status: 'Pending',
  },
  {
    id: 'demo-2',
    kind: 'Event',
    title: 'Creative Futures: Student Showcase',
    organization: 'Arts and Media Society',
    description: 'An afternoon showcase for student work, performances, and creative workshops.',
    submittedBy: 'organizer@demo.local',
    submittedAt: 'Yesterday, 3:40 PM',
    status: 'Pending',
  },
  {
    id: 'demo-3',
    kind: 'Event',
    title: 'Welcome Week Volunteer Fair',
    organization: 'Community Service Club',
    description: 'A fair connecting new students with campus and neighborhood volunteer groups.',
    submittedBy: 'organizer@demo.local',
    submittedAt: 'Oct 28, 2026',
    status: 'Approved',
  },
  {
    id: 'demo-4',
    kind: 'Organization',
    title: 'Northstar Debate Society',
    organization: 'Northstar Debate Society',
    description: 'A student debate organization hosting weekly practice sessions and open forums.',
    submittedBy: 'organizer@demo.local',
    submittedAt: 'Oct 24, 2026',
    status: 'Needs changes',
    reviewNote: 'Please add a contact email and clarify the organization goals.',
  },
]

export const starterOrganizations: DemoOrganization[] = [
  {
    id: 'org-arts',
    fields: {
      name: 'Arts and Media Society',
      description: 'A student community for visual arts, media, and creative collaboration.',
      goals: 'Create opportunities for students to learn, share work, and collaborate on creative projects.',
      category: 'Performing Arts Group',
      school: 'SOMA',
      logoUrl: '',
      contacts: [{ name: '', position: '', email: 'arts@demo.local', phone: '' }],
      socialLinks: [],
    },
  },
  {
    id: 'org-community',
    fields: {
      name: 'Community Service Club',
      description: 'A student group organizing volunteer opportunities on and off campus.',
      goals: 'Connect students with service projects that support the campus and surrounding community.',
      category: 'Socio-civic',
      school: '',
      logoUrl: '',
      contacts: [{ name: '', position: '', email: 'service@demo.local', phone: '' }],
      socialLinks: [],
    },
  },
]

type WorkspaceProps = {
  role: DemoRole
  userId: string
  email: string
  dataError: string
  submissions: DemoSubmission[]
  organizations: DemoOrganization[]
  organizationChangeRequests: DemoOrganizationChangeRequest[]
  onSignOut: () => void
  onAddSubmission: (submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) => Promise<void>
  onResubmitOrganizationSubmission: (id: string, submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) => Promise<void>
  onResubmitEventSubmission: (id: string, submission: Omit<DemoSubmission, 'id' | 'submittedAt' | 'status'>) => Promise<void>
  onReviewSubmission: (id: string, status: SubmissionStatus, reviewNote?: string, reviewerName?: string) => Promise<void>
  onAddOrganizationChangeRequest: (request: Omit<DemoOrganizationChangeRequest, 'id' | 'submittedAt' | 'status'>) => Promise<void>
  onReviewOrganizationChangeRequest: (id: string, status: SubmissionStatus, reviewNote?: string, reviewerName?: string) => Promise<void>
  reviewerName: string
}

type Filter = 'All' | SubmissionStatus
type SubmissionKindFilter = 'All' | SubmissionKind

function shortName(email: string) {
  const name = email.split('@')[0]?.replace(/[._-]+/g, ' ').trim()
  return name ? name.replace(/\b\w/g, (letter) => letter.toUpperCase()) : 'Demo User'
}

function safeHttpUrl(value: string) {
  try {
    const url = new URL(value)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : undefined
  } catch {
    return undefined
  }
}

function downloadEventQr(submission: DemoSubmission) {
  const svg = document.getElementById(`event-qr-${submission.id}`)
  if (!(svg instanceof SVGElement)) return
  const source = new XMLSerializer().serializeToString(svg)
  const url = URL.createObjectURL(new Blob([source], { type: 'image/svg+xml;charset=utf-8' }))
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = `${submission.title.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'event'}-qr.svg`
  anchor.click()
  window.setTimeout(() => URL.revokeObjectURL(url), 1000)
}

function printEventQr(submission: DemoSubmission) {
  const svg = document.getElementById(`event-qr-${submission.id}`)
  if (!(svg instanceof SVGElement)) return
  const printWindow = window.open('', '_blank')
  if (!printWindow) return

  const style = printWindow.document.createElement('style')
  style.textContent = 'body{font-family:Arial,sans-serif;text-align:center;padding:32px;color:#172033}h1{font-size:24px}svg{width:320px;height:320px;max-width:80vw}p{color:#52677e}'
  const heading = printWindow.document.createElement('h1')
  heading.textContent = submission.title
  const caption = printWindow.document.createElement('p')
  caption.textContent = 'Scan with the NotifiED mobile app to open this event.'
  printWindow.document.head.append(style)
  printWindow.document.title = `${submission.title} event QR code`
  printWindow.document.body.replaceChildren(heading, svg.cloneNode(true), caption)
  window.setTimeout(() => printWindow.print(), 250)
}

function StatusPill({ status }: { status: SubmissionStatus }) {
  const className = status === 'Needs changes' ? 'needs-changes' : status.toLowerCase()
  return <span className={`status-pill status-pill--${className}`}>{status}</span>
}

function SubmissionCard({
  submission,
  isAdmin,
  onReview,
  onEdit,
  onManageEvent,
  defaultReviewerName,
}: {
  submission: DemoSubmission
  isAdmin: boolean
  onEdit: (submission: DemoSubmission) => void
  onManageEvent: (selection: EventActionSelection) => void
  defaultReviewerName: string
  onReview: WorkspaceProps['onReviewSubmission']
}) {
  const eventId = !isAdmin && submission.kind === 'Event' && submission.status === 'Approved'
    ? submission.publishedEventId : undefined
  const [reviewChoice, setReviewChoice] = useState<'Denied' | 'Needs changes' | null>(null)
  const [reviewReason, setReviewReason] = useState('')
  const [reviewerName, setReviewerName] = useState(defaultReviewerName)
  const [showApprovalConfirm, setShowApprovalConfirm] = useState(false)
  const [reviewError, setReviewError] = useState('')
  const posterUrl = safeHttpUrl(submission.eventDetails?.posterUrl ?? '')

  async function submitReview(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedReason = reviewReason.trim()
    if (!reviewChoice || !trimmedReason) return
    try {
      setReviewError('')
      if (!reviewerName.trim()) {
        setReviewError('Enter your name so the organizer knows who reviewed this submission.')
        return
      }
      await onReview(submission.id, reviewChoice, trimmedReason, reviewerName.trim())
      setReviewChoice(null)
      setReviewReason('')
    } catch (error) {
      setReviewError(error instanceof Error ? error.message : 'Could not save this review decision.')
    }
  }

  return (
    <article className="submission-card">
      <div className={`submission-kind submission-kind--${submission.kind.toLowerCase()}${submission.organizationDetails?.logoUrl ? ' submission-kind--with-logo' : ''}`}>
        {submission.organizationDetails?.logoUrl
          ? <img src={submission.organizationDetails.logoUrl} alt={`${submission.title} logo`} loading="lazy" />
          : submission.kind === 'Organization' ? 'ORG' : 'EVENT'}
      </div>
      <div className="submission-card__body">
        <div className="submission-card__topline">
          <div>
            <p className="submission-card__kind">{submission.kind} submission</p>
            <h3>{submission.title}</h3>
          </div>
          <StatusPill status={submission.status} />
        </div>
        <p className="submission-card__description">{submission.description}</p>
        {submission.eventDetails && (
          <>
            <div className="event-details-summary">
              <span><strong>Type</strong>{submission.eventDetails.eventType === 'organization' ? 'Organization' : 'General'}</span>
              <span><strong>Venue</strong>{submission.eventDetails.venue}</span>
              <span><strong>Start (Manila time)</strong>{formatEventDateTime(submission.eventDetails.startDateTime)}</span>
              <span><strong>Registration</strong>{submission.eventDetails.registrationRequired ? 'Required' : 'Not required'}</span>
              <span><strong>Audience</strong>{submission.eventDetails.eligiblePrograms.length || submission.eventDetails.eligibleYearLevels.length ? 'Selected programs / year levels' : 'Open to all APC students'}{submission.eventDetails.openToOutsiders ? ' + outsiders welcome' : ''}</span>
            </div>
            <details className="event-details-more">
              <summary>View full event details</summary>
              <dl>
                <div><dt>Contact</dt><dd>{submission.eventDetails.contactName} · {submission.eventDetails.contactEmail}</dd></div>
                <div><dt>Category</dt><dd>{submission.eventDetails.category || 'Not specified'}</dd></div>
                <div><dt>{submission.eventDetails.eventType === 'general' ? 'Host name' : 'Hosting organization(s)'}</dt><dd>{submission.eventDetails.eventType === 'general' ? submission.organization : submission.eventDetails.organizations.join(', ') || 'Not specified'}</dd></div>
                <div><dt>Partner organization(s)</dt><dd>{submission.eventDetails.partnerOrganizations.join(', ') || 'None listed'}</dd></div>
                <div><dt>Venue details</dt><dd>{submission.eventDetails.venueDetails || 'Not specified'}</dd></div>
                <div><dt>End time (Manila time)</dt><dd>{formatEventDateTime(submission.eventDetails.endDateTime)}</dd></div>
                <div><dt>Capacity</dt><dd>{submission.eventDetails.capacity || 'Unlimited'}</dd></div>
                <div><dt>Registration deadline (Manila time)</dt><dd>{submission.eventDetails.registrationDeadline ? formatEventDateTime(submission.eventDetails.registrationDeadline) : 'Not specified'}</dd></div>
                <div><dt>Programs</dt><dd>{submission.eventDetails.eligiblePrograms.length ? submission.eventDetails.eligiblePrograms.join(', ') : 'All programs'}</dd></div>
                <div><dt>Year levels</dt><dd>{submission.eventDetails.eligibleYearLevels.length ? submission.eventDetails.eligibleYearLevels.join(', ') : 'All year levels'}</dd></div>
                <div><dt>Outsiders</dt><dd>{submission.eventDetails.openToOutsiders ? 'Welcome' : 'Not included'}</dd></div>
                <div><dt>Additional registration questions</dt><dd>{submission.eventDetails.registrationQuestions?.length
                  ? <ul className="registration-question-review-list">{submission.eventDetails.registrationQuestions.map((question) => <li key={question.id}>
                    <strong>{question.prompt}</strong> <span>{question.required ? 'Required' : 'Optional'} · {question.answerType === 'short_text' ? 'Short text' : question.answerType === 'long_text' ? 'Long text' : `Single choice: ${question.options.join(', ')}`}</span>
                  </li>)}</ul>
                  : 'None'}</dd></div>
                {submission.eventDetails.posterUrl && (
                  <div className="event-poster-detail">
                    <dt>Poster</dt>
                    <dd>{posterUrl ? (
                      <a className="event-poster-preview" href={posterUrl} target="_blank" rel="noreferrer">
                        <img src={posterUrl} alt={`${submission.title} event poster`} loading="lazy" />
                        <span>Open full-size poster</span>
                      </a>
                    ) : 'Poster link must use http or https.'}</dd>
                  </div>
                )}
              </dl>
            </details>
          </>
        )}
        {submission.organizationDetails && (
          <>
            <div className="event-details-summary organization-details-summary">
              <span><strong>Category</strong>{submission.organizationDetails.category}</span>
              <span><strong>Contacts</strong>{submission.organizationDetails.contacts.map((contact) => contact.email).join(', ')}</span>
              {submission.organizationDetails.school && <span><strong>School</strong>{submission.organizationDetails.school}</span>}
            </div>
            <details className="event-details-more">
              <summary>View full organization details</summary>
              <dl>
                <div><dt>Goals</dt><dd>{submission.organizationDetails.goals}</dd></div>
                <div><dt>School</dt><dd>{submission.organizationDetails.school || 'Not specified'}</dd></div>
                <div><dt>Contacts</dt><dd>{submission.organizationDetails.contacts.map((contact) => [contact.name, contact.position, contact.email, contact.phone].filter(Boolean).join(' · ')).join('; ') || 'None listed'}</dd></div>
                <div><dt>Social links</dt><dd>{submission.organizationDetails.socialLinks.map((link) => `${link.platform}: ${link.url}`).join('; ') || 'None listed'}</dd></div>
                <div><dt>Logo picture</dt><dd>{submission.organizationDetails.logoUrl ? <a href={submission.organizationDetails.logoUrl} target="_blank" rel="noreferrer"><img className="organization-review-logo" src={submission.organizationDetails.logoUrl} alt={`${submission.title} logo`} loading="lazy" /></a> : 'Not specified'}</dd></div>
                <div><dt>Initial officers</dt><dd>{submission.organizationDetails.officers.length ? submission.organizationDetails.officers.map((officer) => `${officer.name} — ${officer.position}`).join('; ') : 'None listed'}</dd></div>
              </dl>
            </details>
          </>
        )}
        <div className="submission-card__meta">
          <span>{submission.organization}</span>
          <span>{isAdmin ? `Submitted by ${submission.submittedBy}` : `Submitted ${submission.submittedAt}`}</span>
        </div>
        {submission.status !== 'Pending' && submission.reviewerName && (
          <div className="review-note"><strong>Reviewed by:</strong> {submission.reviewerName}</div>
        )}
        {submission.reviewNote && (
          <div className="review-note"><strong>{submission.reviewerName ? `${submission.reviewerName}:` : 'Review note:'}</strong> {submission.reviewNote}</div>
        )}
        {eventId && (
          <div className="review-actions">
            <button className="button button--primary" type="button" onClick={() => onManageEvent({ eventId, action: 'edit' })}>Edit approved event</button>
            <button className="button button--secondary" type="button" onClick={() => onManageEvent({ eventId, action: 'reschedule' })}>Reschedule</button>
            <button className="button button--secondary" type="button" onClick={() => onManageEvent({ eventId, action: 'cancel' })}>Cancel event</button>
          </div>
        )}
        {!isAdmin && submission.kind === 'Event' && submission.status === 'Approved' && submission.qrToken && (
          <section className="event-qr-card" aria-label={`QR code for ${submission.title}`}>
            <div className="event-qr-card__copy">
              <strong>Event QR code</strong>
              <p>Students can scan this code in the NotifiED mobile app to open this event.</p>
            </div>
            <div className="event-qr-card__code">
              <QRCodeSVG
                id={`event-qr-${submission.id}`}
                value={submission.qrToken}
                size={220}
                level="M"
                marginSize={4}
                title={`QR code for ${submission.title}`}
              />
            </div>
            <div className="event-qr-card__actions">
              <button className="button button--secondary" type="button" onClick={() => downloadEventQr(submission)}>Download QR (SVG)</button>
              <button className="button button--primary" type="button" onClick={() => printEventQr(submission)}>Print QR</button>
            </div>
          </section>
        )}
        {!isAdmin && submission.status === 'Needs changes' && (submission.organizationDetails || submission.eventDetails) && (
          <div className="review-actions">
            <button className="button button--revision" type="button" onClick={() => onEdit(submission)}>
              {submission.kind === 'Event' ? 'Revise and resubmit event' : 'Edit and resubmit'}
            </button>
          </div>
        )}
        {isAdmin && submission.status === 'Pending' && (
          <>
            <div className="review-actions">
              <button className="button button--approve" type="button" onClick={() => { setShowApprovalConfirm(true); setReviewError('') }}>
                Approve
              </button>
              <button className="button button--revision" type="button" onClick={() => { setReviewChoice('Needs changes'); setReviewError('') }}>
                Request changes
              </button>
              <button className="button button--deny" type="button" onClick={() => { setReviewChoice('Denied'); setReviewError('') }}>
                Deny
              </button>
            </div>
            {showApprovalConfirm && (
              <form className="approval-confirmation" role="alertdialog" aria-label="Confirm approval" onSubmit={(event) => {
                event.preventDefault()
                void onReview(submission.id, 'Approved', undefined, reviewerName.trim()).then(() => setShowApprovalConfirm(false)).catch((error) => setReviewError(error instanceof Error ? error.message : 'Could not approve this submission.'))
              }}>
                <p><strong>Approve “{submission.title}”?</strong> This will publish it to the campus app.</p>
                <div className="reviewer-name-field">
                  <label htmlFor={`submission-approve-name-${submission.id}`}>Your name (shown to the organizer)</label>
                  <input id={`submission-approve-name-${submission.id}`} value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} required />
                </div>
                <div className="review-actions">
                  <button className="button button--quiet" type="button" onClick={() => setShowApprovalConfirm(false)}>Cancel</button>
                  <button className="button button--approve" type="submit">Confirm approval</button>
                </div>
              </form>
            )}
            {reviewChoice && (
              <form className="change-reason-form" onSubmit={(event) => { void submitReview(event) }}>
                <label htmlFor={`submission-reviewer-name-${submission.id}`}>Your name</label>
                <input id={`submission-reviewer-name-${submission.id}`} value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} required />
                <label htmlFor={`submission-review-reason-${submission.id}`}>
                  {reviewChoice === 'Denied' ? 'Reason for denial' : 'What needs to change?'}
                </label>
                <textarea id={`submission-review-reason-${submission.id}`} value={reviewReason} onChange={(event) => setReviewReason(event.target.value)} rows={3} required />
                {reviewError && <p className="form-error" role="alert">{reviewError}</p>}
                <div className="review-actions">
                  <button className="button button--quiet" type="button" onClick={() => setReviewChoice(null)}>Cancel</button>
                  <button className={reviewChoice === 'Denied' ? 'button button--deny' : 'button button--revision'} type="submit">Send decision</button>
                </div>
              </form>
            )}
            {reviewError && !reviewChoice && <p className="form-error" role="alert">{reviewError}</p>}
          </>
        )}
      </div>
    </article>
  )
}

function NewSubmissionDialog({
  onClose,
  onSubmit,
  onResubmit,
  onResubmitEvent,
  email,
  initialKind,
  organizations,
  editingSubmission,
}: {
  onClose: () => void
  onSubmit: WorkspaceProps['onAddSubmission']
  onResubmit: WorkspaceProps['onResubmitOrganizationSubmission']
  onResubmitEvent: WorkspaceProps['onResubmitEventSubmission']
  email: string
  initialKind: SubmissionKind
  organizations: DemoOrganization[]
  editingSubmission?: DemoSubmission
}) {
  const editingDetails = editingSubmission?.organizationDetails
  const editingEventDetails = editingSubmission?.eventDetails
  const [kind, setKind] = useState<SubmissionKind>(editingSubmission?.kind ?? initialKind)
  const [title, setTitle] = useState(editingSubmission?.title ?? '')
  const [organization, setOrganization] = useState(editingEventDetails?.eventType === 'general' ? editingSubmission?.organization ?? '' : '')
  const [description, setDescription] = useState(editingSubmission?.description ?? '')
  const [organizationGoals, setOrganizationGoals] = useState(editingDetails?.goals ?? '')
  const [organizationCategory, setOrganizationCategory] = useState(editingDetails ? String(editingDetails.categoryId) : '')
  const [organizationSchool, setOrganizationSchool] = useState(editingDetails?.schoolId ? String(editingDetails.schoolId) : '')
  const [existingOrganizationLogoUrl, setExistingOrganizationLogoUrl] = useState(editingDetails?.logoUrl ?? '')
  const [organizationLogoFile, setOrganizationLogoFile] = useState<File | null>(null)
  const [organizationContacts, setOrganizationContacts] = useState<Array<DemoOrganizationContact & { id: number }>>(
    editingDetails?.contacts.length
      ? editingDetails.contacts.map((contact, id) => ({ ...contact, id: id + 1 }))
      : [{ id: 1, name: '', position: '', email: '', phone: '' }],
  )
  const [organizationSocialLinks, setOrganizationSocialLinks] = useState<Array<DemoOrganizationSocialLink & { id: number }>>(
    editingDetails?.socialLinks.map((link, id) => ({ ...link, id: id + 1 })) ?? [],
  )
  const [officers, setOfficers] = useState<Array<{ id: number; name: string; position: string }>>(
    editingDetails?.officers.map((officer, id) => ({ ...officer, id: id + 1 })) ?? [],
  )
  const [eventType, setEventType] = useState<'organization' | 'general'>(editingEventDetails?.eventType ?? 'organization')
  const [category, setCategory] = useState(editingEventDetails?.category ?? '')
  const [venue, setVenue] = useState(editingEventDetails?.venue ?? '')
  const [venueDetails, setVenueDetails] = useState(editingEventDetails?.venueDetails ?? '')
  const [startDateTime, setStartDateTime] = useState(toDateTimeLocal(editingEventDetails?.startDateTime))
  const [endDateTime, setEndDateTime] = useState(toDateTimeLocal(editingEventDetails?.endDateTime))
  const [capacity, setCapacity] = useState(editingEventDetails?.capacity ?? '')
  const [registrationRequired, setRegistrationRequired] = useState(editingEventDetails?.registrationRequired ?? true)
  const [registrationDeadline, setRegistrationDeadline] = useState(toDateTimeLocal(editingEventDetails?.registrationDeadline))
  const [openToOutsiders, setOpenToOutsiders] = useState(editingEventDetails?.openToOutsiders ?? false)
  const [posterUrl, setPosterUrl] = useState(editingEventDetails?.posterUrl ?? '')
  const [eventPosterFile, setEventPosterFile] = useState<File | null>(null)
  const [contactName, setContactName] = useState(editingEventDetails?.contactName ?? '')
  const [contactEmail, setContactEmail] = useState(editingEventDetails?.contactEmail ?? '')
  const [selectedOrganizations, setSelectedOrganizations] = useState<string[]>(editingEventDetails?.organizations ?? [])
  const [selectedPartnerOrganizations, setSelectedPartnerOrganizations] = useState<string[]>(editingEventDetails?.partnerOrganizations ?? [])
  const [eligiblePrograms, setEligiblePrograms] = useState<string[]>(editingEventDetails?.eligiblePrograms ?? [])
  const [eligibleYearLevels, setEligibleYearLevels] = useState<number[]>(editingEventDetails?.eligibleYearLevels ?? [])
  const [registrationQuestions, setRegistrationQuestions] = useState<DemoRegistrationQuestion[]>(editingEventDetails?.registrationQuestions?.map((question) => ({
    ...question,
    id: question.id || crypto.randomUUID(),
  })) ?? [])
  const [expandedProgramSchools, setExpandedProgramSchools] = useState<number[]>([])
  const [otherProgramsExpanded, setOtherProgramsExpanded] = useState(false)
  const [formError, setFormError] = useState('')
  const [lookupError, setLookupError] = useState('')
  const [categoryOptions, setCategoryOptions] = useState<Array<{ id: number; name: string }>>([])
  const [schoolOptions, setSchoolOptions] = useState<Array<{ id: number; code: string; name: string }>>([])
  const [eventCategoryOptions, setEventCategoryOptions] = useState<Array<{ id: number; name: string }>>([])
  const [venueOptions, setVenueOptions] = useState<Array<{ id: number; name: string }>>([])
  const [programOptions, setProgramOptions] = useState<Array<{ id: number; code: string; name: string; school_id: number | null }>>([])
  const [isSubmitting, setIsSubmitting] = useState(false)

  const demoYearLevels = [1, 2, 3, 4, 11, 12]

  function toggleStringChoice(value: string, current: string[], update: (next: string[]) => void) {
    update(current.includes(value) ? current.filter((item) => item !== value) : [...current, value])
  }

  function toggleYearLevel(value: number) {
    setEligibleYearLevels((current) => current.includes(value)
      ? current.filter((item) => item !== value)
      : [...current, value])
  }

  function openEventToAll() {
    setEligiblePrograms([])
    setEligibleYearLevels([])
  }

  function selectAllPrograms() {
    setEligiblePrograms(programOptions.map((program) => program.code))
  }

  function selectAllYearLevels() {
    setEligibleYearLevels(demoYearLevels)
  }

  function addRegistrationQuestion() {
    setRegistrationQuestions((current) => [...current, {
      id: crypto.randomUUID(),
      prompt: '',
      answerType: 'short_text',
      required: false,
      options: [],
    }])
  }

  function updateRegistrationQuestion(id: string, updates: Partial<DemoRegistrationQuestion>) {
    setRegistrationQuestions((current) => current.map((question) => question.id === id ? { ...question, ...updates } : question))
  }

  function updateRegistrationQuestionOption(questionId: string, optionIndex: number, value: string) {
    setRegistrationQuestions((current) => current.map((question) => question.id === questionId
      ? { ...question, options: question.options.map((option, index) => index === optionIndex ? value : option) }
      : question))
  }

  function toggleProgramSchool(schoolId: number) {
    setExpandedProgramSchools((current) => current.includes(schoolId)
      ? current.filter((id) => id !== schoolId)
      : [...current, schoolId])
  }

  function toggleHostingOrganization(name: string) {
    const selecting = !selectedOrganizations.includes(name)
    setSelectedOrganizations((current) => toggleChoiceValue(name, current))
    if (selecting) {
      setSelectedPartnerOrganizations((current) => current.filter((item) => item !== name))
    }
  }

  function toggleChoiceValue(value: string, current: string[]) {
    return current.includes(value) ? current.filter((item) => item !== value) : [...current, value]
  }

  useEffect(() => {
    let isCurrent = true
    async function loadLookups() {
      try {
        const client = getSupabaseClient()
        const [categoryResult, schoolResult, eventCategoryResult, venueResult, programResult] = await Promise.all([
          client.from('organization_categories').select('id, name').in('name', [...ORGANIZATION_CATEGORIES]),
          client.from('schools').select('id, code, name').order('name'),
          client.from('event_categories').select('id,name').order('name'),
          client.from('venues').select('id,name').order('name'),
          client.from('programs').select('id,code,name,school_id').order('name'),
        ])
        const lookupError = categoryResult.error ?? schoolResult.error ?? eventCategoryResult.error ?? venueResult.error ?? programResult.error
        if (lookupError) throw lookupError
        if (isCurrent) {
          const availableCategories = categoryResult.data ?? []
          setCategoryOptions(ORGANIZATION_CATEGORIES.flatMap((name) => {
            const category = availableCategories.find((option) => option.name === name)
            return category ? [category] : []
          }))
          setSchoolOptions(schoolResult.data ?? [])
          setEventCategoryOptions((eventCategoryResult.data ?? []).filter((option) => EVENT_CATEGORIES.includes(option.name as typeof EVENT_CATEGORIES[number])))
          setVenueOptions(venueResult.data ?? [])
          setProgramOptions(programResult.data ?? [])
          setLookupError('')
        }
      } catch (error) {
        if (isCurrent) setLookupError(error instanceof Error ? error.message : 'Could not load organization categories and schools.')
      }
    }
    void loadLookups()
    return () => { isCurrent = false }
  }, [])

  const programsBySchool = useMemo(() => schoolOptions
    .map((school) => ({
      ...school,
      programs: programOptions.filter((program) => program.school_id === school.id),
    }))
    .filter((school) => school.programs.length > 0), [schoolOptions, programOptions])
  const unassignedPrograms = programOptions.filter((program) => !schoolOptions.some((school) => school.id === program.school_id))
  const isOpenToAllStudents = eligiblePrograms.length === 0 && eligibleYearLevels.length === 0

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setFormError('')
    if (kind === 'Event' && (!startDateTime || !endDateTime)) {
      setFormError('Choose the start and end date and time.')
      document.getElementById(startDateTime ? 'event-end' : 'event-start')?.focus()
      return
    }
    setIsSubmitting(true)
    try {
    if (kind === 'Event') {
      const start = parseEventDateTime(startDateTime)
      const end = parseEventDateTime(endDateTime)
      const deadline = registrationRequired && registrationDeadline ? parseEventDateTime(registrationDeadline) : null
      if (end <= start) {
        setFormError('The event end time must be after the start time.')
        return
      }
      if (deadline && deadline > start) {
        setFormError('The registration deadline must be no later than the event start.')
        return
      }
      if (eventType === 'organization' && selectedOrganizations.length === 0) {
        setFormError('Choose at least one hosting organization for an organization event.')
        return
      }
      const activeRegistrationQuestions = registrationRequired ? registrationQuestions : []
      if (activeRegistrationQuestions.some((question) => !question.prompt.trim())) {
        setFormError('Enter the text for each additional registration question.')
        return
      }
      if (activeRegistrationQuestions.some((question) => question.answerType === 'single_choice'
        && (question.options.filter((option) => option.trim()).length < 2
          || new Set(question.options.map((option) => option.trim().toLowerCase()).filter(Boolean)).size !== question.options.filter((option) => option.trim()).length))) {
        setFormError('Each single-choice question needs at least two unique answer options.')
        return
      }

      let savedPosterUrl = posterUrl.trim()
      if (eventPosterFile) {
        const client = getSupabaseClient()
        const { data: { user }, error: userError } = await client.auth.getUser()
        if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')
        const extension = eventPosterFile.name.split('.').pop()?.toLowerCase() || 'jpg'
        const filePath = `${user.id}/${crypto.randomUUID()}.${extension}`
        const { error: uploadError } = await client.storage
          .from('event-posters')
          .upload(filePath, eventPosterFile, { contentType: eventPosterFile.type, upsert: false })
        if (uploadError) throw new Error(`Poster upload failed: ${uploadError.message}. Check the event-posters Storage bucket and upload policy.`)
        savedPosterUrl = client.storage.from('event-posters').getPublicUrl(filePath).data.publicUrl
      }

      const hostLabel = eventType === 'general' ? organization.trim() : selectedOrganizations.join(', ')
      const eventDetails: DemoEventDetails = {
        eventType,
        venue,
        venueDetails: venueDetails.trim(),
        startDateTime: start.toISOString(),
        endDateTime: end.toISOString(),
        category,
        capacity,
        registrationRequired,
        registrationDeadline: deadline?.toISOString() ?? '',
        openToOutsiders,
        posterUrl: savedPosterUrl,
        contactName: contactName.trim(),
        contactEmail: contactEmail.trim(),
        organizations: eventType === 'general' ? [] : selectedOrganizations,
        partnerOrganizations: selectedPartnerOrganizations,
        eligiblePrograms,
        eligibleYearLevels,
        registrationQuestions: activeRegistrationQuestions.map((question) => ({
          ...question,
          prompt: question.prompt.trim(),
          options: question.answerType === 'single_choice' ? question.options.map((option) => option.trim()).filter(Boolean) : [],
        })),
      }
      const eventSubmission = { kind, title: title.trim(), organization: hostLabel, description: description.trim(), submittedBy: email, eventDetails }
      if (editingSubmission) {
        await onResubmitEvent(editingSubmission.id, eventSubmission)
      } else {
        await onSubmit(eventSubmission)
      }
    } else {
      const categoryOption = categoryOptions.find((option) => String(option.id) === organizationCategory)
      const schoolOption = schoolOptions.find((option) => String(option.id) === organizationSchool)
      if (!categoryOption) {
        setFormError('Choose a category from the database before submitting.')
        return
      }
      let logoUrl = existingOrganizationLogoUrl
      if (organizationLogoFile) {
        const client = getSupabaseClient()
        const { data: { user }, error: userError } = await client.auth.getUser()
        if (userError || !user) throw userError ?? new Error('Your demo session expired. Sign in again.')
        const extension = organizationLogoFile.name.split('.').pop()?.toLowerCase() || 'png'
        const filePath = `${user.id}/${crypto.randomUUID()}.${extension}`
        const { error: uploadError } = await client.storage
          .from('organization-logos')
          .upload(filePath, organizationLogoFile, { contentType: organizationLogoFile.type, upsert: false })
        if (uploadError) throw new Error(`Logo upload failed: ${uploadError.message}. Check the organization-logos Storage bucket and upload policy.`)
        logoUrl = client.storage.from('organization-logos').getPublicUrl(filePath).data.publicUrl
      }

      const organizationDetails: DemoOrganizationDetails = {
        goals: organizationGoals.trim(),
        category: categoryOption.name,
        categoryId: categoryOption.id,
        school: schoolOption?.name ?? '',
        schoolId: schoolOption?.id ?? null,
        logoUrl,
        contacts: organizationContacts.map((contact) => ({
          name: contact.name.trim(),
          position: contact.position.trim(),
          email: contact.email.trim(),
          phone: contact.phone.trim(),
        })),
        socialLinks: organizationSocialLinks.map((link) => ({
          platform: link.platform.trim(),
          url: link.url.trim(),
        })),
        officers: officers.map(({ name, position }) => ({ name: name.trim(), position: position.trim() })),
      }
      const draft = { kind, title: title.trim(), organization: title.trim(), description: description.trim(), submittedBy: email, organizationDetails }
      if (editingSubmission) {
        await onResubmit(editingSubmission.id, draft)
      } else {
        await onSubmit(draft)
      }
    }
    onClose()
    } catch (error) {
      setFormError(error instanceof Error ? error.message : 'Could not submit this proposal.')
    } finally {
      setIsSubmitting(false)
    }
  }

  const dialogRef = useDialogFocus(isSubmitting ? null : onClose)

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (!isSubmitting && event.target === event.currentTarget) onClose() }}>
      <section className="submission-dialog" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="new-submission-title">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">ORGANIZER WORKSPACE</p>
            <h2 id="new-submission-title">{editingSubmission ? kind === 'Event' ? 'Revise event submission' : 'Revise organization proposal' : kind === 'Event' ? 'New event submission' : 'New organization proposal'}</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} disabled={isSubmitting} aria-label="Close form">×</button>
        </div>
        <p className="dialog-intro">{editingSubmission ? 'Update the requested details and send this submission back to the review queue.' : kind === 'Event' ? 'Enter the event details for campus review. You can track its status in your workspace.' : 'Share your organization details with the campus review team.'}</p>
        {editingSubmission?.reviewNote && <div className="review-note"><strong>{editingSubmission.reviewerName ? `${editingSubmission.reviewerName} requested changes:` : 'Admin requested changes:'}</strong> {editingSubmission.reviewNote}</div>}
        {lookupError && kind === 'Organization' && <p className="form-error" role="alert">Could not load form choices: {lookupError}</p>}
        <form className="submission-form" onSubmit={submit} aria-busy={isSubmitting}>
          {!editingSubmission && (
            <>
              <label htmlFor="submission-kind">Submission type</label>
              <select id="submission-kind" value={kind} onChange={(event) => setKind(event.target.value as SubmissionKind)}>
                <option>Organization</option>
                <option>Event</option>
              </select>
            </>
          )}

          <label htmlFor="submission-title">{kind === 'Organization' ? 'Organization name' : 'Event title'}</label>
          <input id="submission-title" value={title} onChange={(event) => setTitle(event.target.value)} placeholder={kind === 'Organization' ? 'e.g. Campus Green Collective' : 'e.g. Student Showcase'} required />

          {kind === 'Organization' ? (
            <>
              <label htmlFor="organization-description">Description</label>
              <textarea id="organization-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe the organization and what it does." rows={4} required />
              <label htmlFor="organization-goals">Goals</label>
              <textarea id="organization-goals" value={organizationGoals} onChange={(event) => setOrganizationGoals(event.target.value)} placeholder="What does the organization aim to accomplish?" rows={3} required />

              <div className="form-two-columns">
                <div>
                  <label htmlFor="organization-category">Category</label>
                  <select id="organization-category" value={organizationCategory} onChange={(event) => setOrganizationCategory(event.target.value)} required disabled={!categoryOptions.length}>
                    <option value="">Choose a category</option>
                    {categoryOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="organization-school">School <span className="optional-label">Optional</span></label>
                  <select id="organization-school" value={organizationSchool} onChange={(event) => setOrganizationSchool(event.target.value)}>
                    <option value="">All schools / not specified</option>
                    {schoolOptions.map((option) => <option key={option.id} value={option.id}>{option.name}</option>)}
                  </select>
                </div>
              </div>

              <fieldset className="choice-fieldset">
                <legend>Contacts</legend>
                <p className="field-help">Add one or more organization contacts. Each contact needs an email address.</p>
                {organizationContacts.map((contact, index) => (
                  <div className="officer-row" key={contact.id}>
                    <strong className="field-subheading">Contact {index + 1}</strong>
                    <div className="form-two-columns">
                      <div>
                        <label htmlFor={`org-contact-name-${contact.id}`}>Name <span className="optional-label">Optional</span></label>
                        <input id={`org-contact-name-${contact.id}`} value={contact.name} onChange={(event) => setOrganizationContacts((current) => current.map((item) => item.id === contact.id ? { ...item, name: event.target.value } : item))} />
                      </div>
                      <div>
                        <label htmlFor={`org-contact-position-${contact.id}`}>Position <span className="optional-label">Optional</span></label>
                        <input id={`org-contact-position-${contact.id}`} value={contact.position} onChange={(event) => setOrganizationContacts((current) => current.map((item) => item.id === contact.id ? { ...item, position: event.target.value } : item))} placeholder="e.g. Secretary" />
                      </div>
                    </div>
                    <div className="form-two-columns">
                      <div>
                        <label htmlFor={`org-contact-email-${contact.id}`}>Email</label>
                        <input id={`org-contact-email-${contact.id}`} type="email" value={contact.email} onChange={(event) => setOrganizationContacts((current) => current.map((item) => item.id === contact.id ? { ...item, email: event.target.value } : item))} placeholder="contact@school.edu" required />
                      </div>
                      <div>
                        <label htmlFor={`org-contact-phone-${contact.id}`}>Phone <span className="optional-label">Optional</span></label>
                        <input id={`org-contact-phone-${contact.id}`} type="tel" value={contact.phone} onChange={(event) => setOrganizationContacts((current) => current.map((item) => item.id === contact.id ? { ...item, phone: event.target.value } : item))} />
                      </div>
                    </div>
                    {organizationContacts.length > 1 && <button className="remove-officer" type="button" onClick={() => setOrganizationContacts((current) => current.filter((item) => item.id !== contact.id))}>Remove contact</button>}
                  </div>
                ))}
                <button className="add-officer" type="button" onClick={() => setOrganizationContacts((current) => [...current, { id: Date.now(), name: '', position: '', email: '', phone: '' }])}>＋ Add contact</button>
              </fieldset>

              <div className="form-two-columns">
                <div>
                  <label htmlFor="organization-logo">Logo picture <span className="optional-label">Optional</span></label>
                  {existingOrganizationLogoUrl && <img className="organization-edit-logo" src={existingOrganizationLogoUrl} alt="Current organization logo" />}
                  <input
                    id="organization-logo"
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={(event) => {
                      const file = event.target.files?.[0] ?? null
                      if (file && file.size > 5 * 1024 * 1024) {
                        setFormError('Choose a logo image smaller than 5 MB.')
                        event.target.value = ''
                        setOrganizationLogoFile(null)
                        return
                      }
                      setFormError('')
                      setOrganizationLogoFile(file)
                      if (file) setExistingOrganizationLogoUrl('')
                    }}
                  />
                  <span className="field-help">PNG, JPG, or WebP, up to 5 MB. Uploaded to the organization-logos bucket.</span>
                </div>
                <div>
                  <label>Social links <span className="optional-label">Optional</span></label>
                  <p className="field-help">Add any social accounts the organization uses.</p>
                  {organizationSocialLinks.map((link, index) => (
                    <div className="officer-row" key={link.id}>
                      <label htmlFor={`org-social-platform-${link.id}`}>Platform {index + 1}</label>
                      <select id={`org-social-platform-${link.id}`} value={link.platform} onChange={(event) => setOrganizationSocialLinks((current) => current.map((item) => item.id === link.id ? { ...item, platform: event.target.value } : item))} required>
                        <option value="">Choose a platform</option>
                        <option>Instagram</option><option>TikTok</option><option>Facebook</option><option>YouTube</option><option>LinkedIn</option><option>X</option><option>Website</option><option>Other</option>
                      </select>
                      <label htmlFor={`org-social-url-${link.id}`}>Link</label>
                      <input id={`org-social-url-${link.id}`} type="url" value={link.url} onChange={(event) => setOrganizationSocialLinks((current) => current.map((item) => item.id === link.id ? { ...item, url: event.target.value } : item))} placeholder="https://" required />
                      <button className="remove-officer" type="button" onClick={() => setOrganizationSocialLinks((current) => current.filter((item) => item.id !== link.id))}>Remove link</button>
                    </div>
                  ))}
                  <button className="add-officer" type="button" onClick={() => setOrganizationSocialLinks((current) => [...current, { id: Date.now(), platform: '', url: '' }])}>＋ Add social link</button>
                </div>
              </div>

              <fieldset className="choice-fieldset">
                <legend>Initial officers <span className="optional-label">Optional</span></legend>
                <p className="field-help">Add a name and position for each officer. You can also submit without a roster.</p>
                {officers.map((officer, index) => (
                  <div className="officer-row" key={officer.id}>
                    <div className="form-two-columns">
                      <div>
                        <label htmlFor={`officer-name-${officer.id}`}>Officer {index + 1} name</label>
                        <input id={`officer-name-${officer.id}`} value={officer.name} onChange={(event) => setOfficers((current) => current.map((item) => item.id === officer.id ? { ...item, name: event.target.value } : item))} required />
                      </div>
                      <div>
                        <label htmlFor={`officer-position-${officer.id}`}>Position</label>
                        <input id={`officer-position-${officer.id}`} value={officer.position} onChange={(event) => setOfficers((current) => current.map((item) => item.id === officer.id ? { ...item, position: event.target.value } : item))} placeholder="e.g. President" required />
                      </div>
                    </div>
                    <button className="remove-officer" type="button" onClick={() => setOfficers((current) => current.filter((item) => item.id !== officer.id))}>Remove officer</button>
                  </div>
                ))}
                <button className="add-officer" type="button" onClick={() => setOfficers((current) => [...current, { id: Date.now(), name: '', position: '' }])}>＋ Add officer</button>
              </fieldset>
            </>
          ) : (
            <>
              <label htmlFor="event-type">Event type</label>
              <select id="event-type" value={eventType} onChange={(event) => {
                const nextType = event.target.value as 'organization' | 'general'
                setEventType(nextType)
                if (nextType === 'general') setSelectedOrganizations([])
                setFormError('')
              }}>
                <option value="organization">Organization event</option>
                <option value="general">General campus event</option>
              </select>

              {eventType === 'general' ? (
                <>
                  <label htmlFor="event-host">Host name</label>
                  <input id="event-host" value={organization} onChange={(event) => setOrganization(event.target.value)} placeholder="Department or campus host" required />
                </>
              ) : (
                <fieldset className="choice-fieldset">
                  <legend>Hosting organization(s)</legend>
                  <p className="field-help">Choose at least one. Multiple organizations can co-host.</p>
                  <div className="organization-choice-list">{organizations.map((item) => (
                    <label className="check-option" key={item.id}>
                      <input type="checkbox" checked={selectedOrganizations.includes(item.fields.name)} onChange={() => toggleHostingOrganization(item.fields.name)} />
                      <span>{item.fields.name}</span>
                    </label>
                  ))}</div>
                </fieldset>
              )}

              <details className="optional-choices">
                <summary>Partner organizations {selectedPartnerOrganizations.length > 0 ? `(${selectedPartnerOrganizations.length} selected)` : <span className="optional-label">Optional</span>}</summary>
              <fieldset className="choice-fieldset" aria-label="Partner organizations">
                <p className="field-help">Choose any organizations partnering with this event.</p>
                <div className="organization-choice-list">{organizations.filter((item) => !selectedOrganizations.includes(item.fields.name)).map((item) => (
                  <label className="check-option" key={item.id}>
                    <input type="checkbox" checked={selectedPartnerOrganizations.includes(item.fields.name)} onChange={() => toggleStringChoice(item.fields.name, selectedPartnerOrganizations, setSelectedPartnerOrganizations)} />
                    <span>{item.fields.name}</span>
                  </label>
                ))}</div>
                {!organizations.length && <span className="field-help">No approved organizations are available.</span>}
              </fieldset>
              </details>

              <label htmlFor="event-description">Event description</label>
              <textarea id="event-description" value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Describe the event for students and reviewers." rows={4} required />

              <div className="form-two-columns">
                <div>
                  <label htmlFor="event-category">Category <span className="optional-label">Optional</span></label>
                  <select id="event-category" value={category} onChange={(event) => setCategory(event.target.value)}>
                    <option value="">Choose a category</option>
                    {eventCategoryOptions.map((option) => <option key={option.id} value={option.name}>{option.name}</option>)}
                  </select>
                </div>
                <div>
                  <label htmlFor="event-venue">Venue</label>
                  <input id="event-venue" list="event-venue-options" value={venue} onChange={(event) => setVenue(event.target.value)} placeholder="Type a venue name" required />
                  <datalist id="event-venue-options">
                    {venueOptions.map((option) => <option key={option.id} value={option.name} />)}
                  </datalist>
                </div>
              </div>
              <label htmlFor="venue-details">Venue details <span className="optional-label">Optional</span></label>
              <input id="venue-details" value={venueDetails} onChange={(event) => setVenueDetails(event.target.value)} placeholder="Room, building, or meeting point" />

              <h3 className="form-section-heading">Event schedule</h3>
              <p className="field-help">All times are Manila time (UTC+8).</p>
              <div className="form-two-columns">
                <DateTimePicker id="event-start" label="Start date and time" value={startDateTime} required
                  onChange={value => { setStartDateTime(value); setFormError('') }} />
                <DateTimePicker id="event-end" label="End date and time" value={endDateTime} required referenceDate={startDateTime}
                  onChange={value => { setEndDateTime(value); setFormError('') }} />
              </div>

              <div className="form-two-columns">
                <div>
                  <label htmlFor="event-capacity">Capacity <span className="optional-label">Optional</span></label>
                  <input id="event-capacity" type="number" min="1" value={capacity} onChange={(event) => setCapacity(event.target.value)} placeholder="Leave blank for unlimited" />
                </div>
                <DateTimePicker id="registration-deadline" label="Registration deadline" value={registrationDeadline}
                  referenceDate={startDateTime} disabled={!registrationRequired}
                  onChange={value => { setRegistrationDeadline(value); setFormError('') }} />
              </div>
              <label className="check-option registration-toggle">
                <input type="checkbox" checked={registrationRequired} onChange={(event) => setRegistrationRequired(event.target.checked)} />
                <span>Registration is required</span>
              </label>

              <fieldset className="choice-fieldset registration-questions-fieldset" disabled={!registrationRequired}>
                <legend>Additional registration questions <span className="optional-label">Optional</span></legend>
                <p className="field-help">Ask for event-specific information after students review their profile. These questions are available when registration is required.</p>
                {registrationRequired && registrationQuestions.map((question, index) => (
                  <div className="registration-question-card" key={question.id}>
                    <div className="registration-question-card__top">
                      <strong>Question {index + 1}</strong>
                      <button className="remove-officer" type="button" onClick={() => setRegistrationQuestions((current) => current.filter((item) => item.id !== question.id))}>Remove</button>
                    </div>
                    <label htmlFor={`registration-question-${question.id}`}>Question</label>
                    <input
                      id={`registration-question-${question.id}`}
                      value={question.prompt}
                      maxLength={300}
                      onChange={(event) => updateRegistrationQuestion(question.id, { prompt: event.target.value })}
                      placeholder="e.g. Do you have any dietary requirements?"
                    />
                    <div className="form-two-columns registration-question-card__settings">
                      <div>
                        <label htmlFor={`registration-question-type-${question.id}`}>Answer type</label>
                        <select
                          id={`registration-question-type-${question.id}`}
                          value={question.answerType}
                          onChange={(event) => {
                            const answerType = event.target.value as RegistrationQuestionType
                            updateRegistrationQuestion(question.id, {
                              answerType,
                              options: answerType === 'single_choice' ? (question.options.length ? question.options : ['', '']) : [],
                            })
                          }}
                        >
                          <option value="short_text">Short text</option>
                          <option value="long_text">Long text</option>
                          <option value="single_choice">Single choice</option>
                        </select>
                      </div>
                      <label className="check-option registration-question-required">
                        <input type="checkbox" checked={question.required} onChange={(event) => updateRegistrationQuestion(question.id, { required: event.target.checked })} />
                        <span>Required for students</span>
                      </label>
                    </div>
                    {question.answerType === 'single_choice' && <div className="registration-question-options">
                      <strong className="field-subheading">Answer options</strong>
                      {question.options.map((option, optionIndex) => (
                        <div className="registration-question-option" key={`${question.id}-${optionIndex}`}>
                          <input aria-label={`Question ${index + 1}, answer option ${optionIndex + 1}`} value={option} maxLength={120} onChange={(event) => updateRegistrationQuestionOption(question.id, optionIndex, event.target.value)} placeholder={`Option ${optionIndex + 1}`} />
                          <button className="remove-officer" type="button" disabled={question.options.length <= 2} onClick={() => updateRegistrationQuestion(question.id, { options: question.options.filter((_, itemIndex) => itemIndex !== optionIndex) })}>Remove</button>
                        </div>
                      ))}
                      <button className="button button--secondary" type="button" disabled={question.options.length >= 20} onClick={() => updateRegistrationQuestion(question.id, { options: [...question.options, ''] })}>+ Add answer option</button>
                    </div>}
                  </div>
                ))}
                {registrationRequired && <button className="button button--secondary registration-question-add" type="button" onClick={addRegistrationQuestion} disabled={registrationQuestions.length >= 10}>+ Add a question</button>}
                {!registrationRequired && <p className="field-help">Turn on event registration to add custom questions.</p>}
                {registrationQuestions.length >= 10 && <p className="field-help">You can add up to 10 additional questions.</p>}
              </fieldset>

              <h3 className="form-section-heading">Poster and contact details</h3>
              <label htmlFor="event-poster">Event poster/photo <span className="optional-label">Optional</span></label>
              <input
                id="event-poster"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(event) => {
                  const file = event.target.files?.[0] ?? null
                  if (file && !['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                    setFormError('Choose a PNG, JPG, or WebP image.')
                    event.target.value = ''
                    return
                  }
                  if (file && file.size > 5 * 1024 * 1024) {
                    setFormError('The event poster must be 5 MB or smaller.')
                    event.target.value = ''
                    return
                  }
                  setFormError('')
                  setEventPosterFile(file)
                }}
              />
              {eventPosterFile ? (
                <div className="event-poster-upload-status">
                  <span>Selected: {eventPosterFile.name}</span>
                  <button className="remove-officer" type="button" onClick={() => setEventPosterFile(null)}>Remove selected photo</button>
                </div>
              ) : posterUrl ? (
                <div className="event-poster-upload-status">
                  <img className="event-poster-current-preview" src={posterUrl} alt="Current event poster" />
                  <button className="remove-officer" type="button" onClick={() => setPosterUrl('')}>Remove current photo</button>
                </div>
              ) : null}
              <span className="field-help">PNG, JPG, or WebP, up to 5 MB. The photo is uploaded to Supabase Storage.</span>

              <div className="form-two-columns">
                <div>
                  <label htmlFor="contact-name">Contact name</label>
                  <input id="contact-name" value={contactName} onChange={(event) => setContactName(event.target.value)} placeholder="Event contact" required />
                </div>
                <div>
                  <label htmlFor="contact-email">Contact email</label>
                  <input id="contact-email" type="email" value={contactEmail} onChange={(event) => setContactEmail(event.target.value)} placeholder="contact@school.edu" required />
                </div>
              </div>

              <fieldset className="choice-fieldset">
                <legend>Who can attend? <span className="optional-label">Optional</span></legend>
                <p className="field-help">Open to all APC students clears program and year restrictions. Outsiders are controlled separately below.</p>
                <div className="audience-actions">
                  <button className="button button--secondary" type="button" onClick={selectAllPrograms} disabled={!programOptions.length}>Select all programs</button>
                  <button
                    className={`button ${isOpenToAllStudents ? 'button--primary' : 'button--secondary'}`}
                    type="button"
                    onClick={openEventToAll}
                    aria-pressed={isOpenToAllStudents}
                  >
                    {isOpenToAllStudents ? 'Open to all APC students (active)' : 'Open to all APC students'}
                  </button>
                </div>
                <p className="audience-status" role="status">
                  {isOpenToAllStudents
                    ? 'Current audience: all APC programs and year levels.'
                    : `Current audience: ${eligiblePrograms.length ? `${eligiblePrograms.length} selected program${eligiblePrograms.length === 1 ? '' : 's'}` : 'all programs'}${eligibleYearLevels.length ? `, ${eligibleYearLevels.length} selected year level${eligibleYearLevels.length === 1 ? '' : 's'}` : ', all year levels'}.`}
                </p>
                <strong className="field-subheading">Programs</strong>
                <div className="program-school-groups">
                  {programsBySchool.map((school) => {
                    const selectedCount = school.programs.filter((program) => eligiblePrograms.includes(program.code)).length
                    return (
                      <div className="program-school-group" key={school.id}>
                        <div className="program-school-header">
                          <button className="program-school-expand" type="button" aria-expanded={expandedProgramSchools.includes(school.id)} onClick={() => toggleProgramSchool(school.id)}>
                            <strong>{school.code || school.name}</strong>
                            <span>{selectedCount ? `${selectedCount} selected` : `${school.programs.length} programs`}</span>
                          </button>
                          <div className="program-school-header-actions">
                            <button type="button" onClick={() => setEligiblePrograms((current) => Array.from(new Set([...current, ...school.programs.map((program) => program.code)])))}>Select all</button>
                            <button type="button" onClick={() => setEligiblePrograms((current) => current.filter((code) => !school.programs.some((program) => program.code === code)))}>Clear</button>
                          </div>
                        </div>
                        {expandedProgramSchools.includes(school.id) && <div className="checkbox-grid">
                          {school.programs.map((option) => (
                            <label className="check-option" key={option.id}>
                              <input type="checkbox" checked={eligiblePrograms.includes(option.code)} onChange={() => toggleStringChoice(option.code, eligiblePrograms, setEligiblePrograms)} />
                              <span className="program-option-label"><span>{option.name}</span><small>{option.code}</small></span>
                            </label>
                          ))}
                        </div>}
                      </div>
                    )
                  })}
                  {unassignedPrograms.length > 0 && (
                    <div className="program-school-group">
                      <div className="program-school-header">
                        <button className="program-school-expand" type="button" aria-expanded={otherProgramsExpanded} onClick={() => setOtherProgramsExpanded((current) => !current)}>
                          <strong>Other programs</strong>
                          <span>{unassignedPrograms.filter((program) => eligiblePrograms.includes(program.code)).length
                            ? `${unassignedPrograms.filter((program) => eligiblePrograms.includes(program.code)).length} selected`
                            : `${unassignedPrograms.length} programs`}</span>
                        </button>
                        <div className="program-school-header-actions">
                          <button type="button" onClick={() => setEligiblePrograms((current) => Array.from(new Set([...current, ...unassignedPrograms.map((program) => program.code)])))}>Select all</button>
                          <button type="button" onClick={() => setEligiblePrograms((current) => current.filter((code) => !unassignedPrograms.some((program) => program.code === code)))}>Clear</button>
                        </div>
                      </div>
                      {otherProgramsExpanded && <div className="checkbox-grid">
                        {unassignedPrograms.map((option) => (
                          <label className="check-option" key={option.id}>
                            <input type="checkbox" checked={eligiblePrograms.includes(option.code)} onChange={() => toggleStringChoice(option.code, eligiblePrograms, setEligiblePrograms)} />
                            <span className="program-option-label"><span>{option.name}</span><small>{option.code}</small></span>
                          </label>
                        ))}
                      </div>}
                    </div>
                  )}
                </div>
                <strong className="field-subheading">Year levels</strong>
                <div className="audience-actions audience-actions--years">
                  <button className="button button--secondary" type="button" onClick={selectAllYearLevels}>Select all year levels</button>
                </div>
                <div className="checkbox-grid checkbox-grid--years">
                  {demoYearLevels.map((year) => (
                    <label className="check-option" key={year}>
                      <input type="checkbox" checked={eligibleYearLevels.includes(year)} onChange={() => toggleYearLevel(year)} />
                      <span>{year === 11 ? 'Grade 11' : year === 12 ? 'Grade 12' : `Year ${year}`}</span>
                    </label>
                  ))}
                </div>
                <label className="check-option outsider-toggle">
                  <input type="checkbox" checked={openToOutsiders} onChange={(event) => setOpenToOutsiders(event.target.checked)} />
                  <span>Outsiders are welcome to attend</span>
                </label>
              </fieldset>
            </>
          )}

          {formError && <p className="form-error" role="alert">{formError}</p>}

          <div className="dialog-actions">
            <button className="button button--quiet" type="button" onClick={onClose}>Cancel</button>
            <button className="button button--primary" type="submit" disabled={isSubmitting}>{isSubmitting ? (editingSubmission ? 'Resubmitting…' : 'Submitting…') : editingSubmission ? 'Resubmit for review' : 'Send for review'}</button>
          </div>
        </form>
      </section>
    </div>
  )
}

function OrganizationChangeDialog({
  organizations,
  pendingOrganizationIds,
  onClose,
  onSubmit,
  email,
}: {
  organizations: DemoOrganization[]
  pendingOrganizationIds: string[]
  onClose: () => void
  onSubmit: WorkspaceProps['onAddOrganizationChangeRequest']
  email: string
}) {
  const firstOrganization = organizations[0]
  const [organizationId, setOrganizationId] = useState(firstOrganization?.id ?? '')
  const [values, setValues] = useState<OrganizationFields>(firstOrganization?.fields ?? {
    name: '', description: '', goals: '', category: '', school: '', logoUrl: '', contacts: [], socialLinks: [],
  })
  const [error, setError] = useState('')
  const selectedOrganization = organizations.find((organization) => organization.id === organizationId)
  const hasPendingRequest = pendingOrganizationIds.includes(organizationId)

  function selectOrganization(nextId: string) {
    const selected = organizations.find((organization) => organization.id === nextId)
    if (!selected) return
    setOrganizationId(nextId)
    setValues({ ...selected.fields })
    setError('')
  }

  function updateField(field: OrganizationScalarField, value: string) {
    setValues((current) => ({ ...current, [field]: value }))
    setError('')
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!selectedOrganization) return
    if (hasPendingRequest) {
      setError('There is already a pending update request for this organization.')
      return
    }

    const proposed: Partial<OrganizationFields> = {}
    for (const field of ['name', 'description', 'goals', 'category', 'school', 'logoUrl'] as OrganizationScalarField[]) {
      const nextValue = values[field].trim()
      if (nextValue && nextValue !== selectedOrganization.fields[field]) proposed[field] = nextValue
    }
    if (JSON.stringify(values.contacts) !== JSON.stringify(selectedOrganization.fields.contacts)) {
      proposed.contacts = values.contacts
    }
    if (JSON.stringify(values.socialLinks) !== JSON.stringify(selectedOrganization.fields.socialLinks)) {
      proposed.socialLinks = values.socialLinks
    }
    if (proposed.contacts?.length === 0) {
      setError('An organization must keep at least one contact email.')
      return
    }
    if (Object.keys(proposed).length === 0) {
      setError('Change at least one field before sending the request.')
      return
    }

    try {
      setError('')
      await onSubmit({
        organizationId,
        organizationName: selectedOrganization.fields.name,
        submittedBy: email,
        current: { ...selectedOrganization.fields },
        proposed,
      })
      onClose()
    } catch (submitError) {
      setError(submitError instanceof Error ? submitError.message : 'Could not submit this update request.')
    }
  }

  const dialogRef = useDialogFocus(onClose)

  return (
    <div className="dialog-backdrop" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}>
      <section className="submission-dialog" ref={dialogRef} tabIndex={-1} role="dialog" aria-modal="true" aria-labelledby="organization-change-title">
        <div className="dialog-heading">
          <div>
            <p className="eyebrow">ORGANIZER WORKSPACE</p>
            <h2 id="organization-change-title">Propose an update</h2>
          </div>
          <button className="icon-button" type="button" onClick={onClose} aria-label="Close form">×</button>
        </div>
        <p className="dialog-intro">Choose an approved organization and edit the details you want reviewed. The update goes live only after Admin approval.</p>
        {organizations.length === 0 ? (
          <div className="form-error">There are no approved organizations available in this demo yet.</div>
        ) : (
          <form className="submission-form" onSubmit={(event) => { void submit(event) }}>
            <label htmlFor="change-organization">Organization</label>
            <select id="change-organization" value={organizationId} onChange={(event) => selectOrganization(event.target.value)}>
              {organizations.map((organization) => <option key={organization.id} value={organization.id}>{organization.fields.name}</option>)}
            </select>

            {hasPendingRequest && <p className="pending-warning">This organization already has an update waiting for review. The SQL allows one pending request per organization.</p>}

            <label htmlFor="change-name">Name</label>
            <input id="change-name" value={values.name} onChange={(event) => updateField('name', event.target.value)} required />

            <label htmlFor="change-description">Description</label>
            <textarea id="change-description" value={values.description} onChange={(event) => updateField('description', event.target.value)} rows={3} required />

            <label htmlFor="change-goals">Goals</label>
            <textarea id="change-goals" value={values.goals} onChange={(event) => updateField('goals', event.target.value)} rows={3} required />

            <div className="form-two-columns">
              <div>
                <label htmlFor="change-category">Category</label>
                <select id="change-category" value={values.category} onChange={(event) => updateField('category', event.target.value)} required>
                  {ORGANIZATION_CATEGORIES.map((name) => <option key={name}>{name}</option>)}
                </select>
              </div>
              <div>
                <label htmlFor="change-school">School <span className="optional-label">Optional</span></label>
                <select id="change-school" value={values.school} onChange={(event) => updateField('school', event.target.value)}>
                  <option value="">No change / not specified</option>
                  <option value="SHS">Senior High School</option><option value="SOAR">School of Architecture</option><option value="SOCIT">School of Computing and Information Technology</option><option value="SOE">School of Engineering</option><option value="SOM">School of Management</option><option value="SOMA">School of Multimedia and Arts</option><option value="GS">Graduate School</option>
                </select>
              </div>
            </div>

            <fieldset className="choice-fieldset">
              <legend>Proposed contacts</legend>
              <p className="field-help">Submitting this list replaces the current contact list after admin approval.</p>
              {values.contacts.map((contact, index) => (
                <div className="officer-row" key={`change-contact-${index}`}>
                  <div className="form-two-columns">
                    <div><label htmlFor={`change-contact-name-${index}`}>Name</label><input id={`change-contact-name-${index}`} value={contact.name} onChange={(event) => setValues((current) => ({ ...current, contacts: current.contacts.map((item, itemIndex) => itemIndex === index ? { ...item, name: event.target.value } : item) }))} /></div>
                    <div><label htmlFor={`change-contact-position-${index}`}>Position</label><input id={`change-contact-position-${index}`} value={contact.position} onChange={(event) => setValues((current) => ({ ...current, contacts: current.contacts.map((item, itemIndex) => itemIndex === index ? { ...item, position: event.target.value } : item) }))} /></div>
                  </div>
                  <div className="form-two-columns">
                    <div><label htmlFor={`change-contact-email-${index}`}>Email</label><input id={`change-contact-email-${index}`} type="email" value={contact.email} onChange={(event) => setValues((current) => ({ ...current, contacts: current.contacts.map((item, itemIndex) => itemIndex === index ? { ...item, email: event.target.value } : item) }))} required /></div>
                    <div><label htmlFor={`change-contact-phone-${index}`}>Phone</label><input id={`change-contact-phone-${index}`} type="tel" value={contact.phone} onChange={(event) => setValues((current) => ({ ...current, contacts: current.contacts.map((item, itemIndex) => itemIndex === index ? { ...item, phone: event.target.value } : item) }))} /></div>
                  </div>
                  <button className="remove-officer" type="button" onClick={() => setValues((current) => ({ ...current, contacts: current.contacts.filter((_, itemIndex) => itemIndex !== index) }))}>Remove contact</button>
                </div>
              ))}
              <button className="add-officer" type="button" onClick={() => setValues((current) => ({ ...current, contacts: [...current.contacts, { name: '', position: '', email: '', phone: '' }] }))}>＋ Add contact</button>
            </fieldset>

            <div className="form-two-columns">
              <div>
                <label htmlFor="change-logo">Logo URL <span className="optional-label">Optional</span></label>
                <input id="change-logo" type="url" value={values.logoUrl} onChange={(event) => updateField('logoUrl', event.target.value)} />
              </div>
              <div>
                <label>Social links <span className="optional-label">Optional</span></label>
                <p className="field-help">Submitting this list replaces the current social links after admin approval.</p>
                {values.socialLinks.map((link, index) => (
                  <div className="officer-row" key={`change-social-${index}`}>
                    <label htmlFor={`change-social-platform-${index}`}>Platform</label>
                    <select id={`change-social-platform-${index}`} value={link.platform} onChange={(event) => setValues((current) => ({ ...current, socialLinks: current.socialLinks.map((item, itemIndex) => itemIndex === index ? { ...item, platform: event.target.value } : item) }))} required>
                      <option value="">Choose a platform</option><option>Instagram</option><option>TikTok</option><option>Facebook</option><option>YouTube</option><option>LinkedIn</option><option>X</option><option>Website</option><option>Other</option>
                    </select>
                    <label htmlFor={`change-social-url-${index}`}>Link</label>
                    <input id={`change-social-url-${index}`} type="url" value={link.url} onChange={(event) => setValues((current) => ({ ...current, socialLinks: current.socialLinks.map((item, itemIndex) => itemIndex === index ? { ...item, url: event.target.value } : item) }))} required />
                    <button className="remove-officer" type="button" onClick={() => setValues((current) => ({ ...current, socialLinks: current.socialLinks.filter((_, itemIndex) => itemIndex !== index) }))}>Remove link</button>
                  </div>
                ))}
                <button className="add-officer" type="button" onClick={() => setValues((current) => ({ ...current, socialLinks: [...current.socialLinks, { platform: '', url: '' }] }))}>＋ Add social link</button>
              </div>
            </div>

            <p className="field-help">Only changed, non-empty values are proposed. At least one field must change. Optional values can’t be cleared in this SQL workflow.</p>
            {error && <p className="form-error" role="alert">{error}</p>}
            <div className="dialog-actions">
              <button className="button button--quiet" type="button" onClick={onClose}>Cancel</button>
              <button className="button button--primary" type="submit" disabled={hasPendingRequest}>Send update for review <span aria-hidden="true">→</span></button>
            </div>
          </form>
        )}
      </section>
    </div>
  )
}

function formatOrganizationField(field: keyof OrganizationFields, value: OrganizationFields[keyof OrganizationFields] | undefined) {
  if (field === 'contacts') {
    return ((value as DemoOrganizationContact[] | undefined) ?? [])
      .map((contact) => [contact.name, contact.position, contact.email, contact.phone].filter(Boolean).join(' · '))
      .join('; ') || 'None listed'
  }
  if (field === 'socialLinks') {
    return ((value as DemoOrganizationSocialLink[] | undefined) ?? [])
      .map((link) => `${link.platform}: ${link.url}`)
      .join('; ') || 'None listed'
  }
  return (value as string | undefined) || '—'
}

function OrganizationChangeCard({
  request,
  isAdmin,
  onReview,
  defaultReviewerName,
}: {
  request: DemoOrganizationChangeRequest
  isAdmin: boolean
  defaultReviewerName: string
  onReview: WorkspaceProps['onReviewOrganizationChangeRequest']
}) {
  const [showReasonField, setShowReasonField] = useState(false)
  const [reviewChoice, setReviewChoice] = useState<'Denied' | 'Needs changes'>('Needs changes')
  const [reason, setReason] = useState('')
  const [reviewError, setReviewError] = useState('')
  const [reviewerName, setReviewerName] = useState(defaultReviewerName)
  const [showApprovalConfirm, setShowApprovalConfirm] = useState(false)
  const fieldLabels: Record<keyof OrganizationFields, string> = {
    name: 'Name', description: 'Description', goals: 'Goals', category: 'Category', school: 'School', logoUrl: 'Logo URL', contacts: 'Contacts', socialLinks: 'Social links',
  }

  function reject(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmedReason = reason.trim()
    if (!trimmedReason) return
    if (!reviewerName.trim()) {
      setReviewError('Enter your name so the organizer knows who reviewed this update.')
      return
    }
    void onReview(request.id, reviewChoice, trimmedReason, reviewerName.trim()).then(() => setShowReasonField(false)).catch((error) => setReviewError(error instanceof Error ? error.message : 'Could not save this review decision.'))
  }

  return (
    <article className="change-request-card">
      <div className="change-request-card__heading">
        <div>
          <p className="submission-card__kind">ORGANIZATION UPDATE REQUEST</p>
          <h3>{request.organizationName}</h3>
        </div>
        <StatusPill status={request.status} />
      </div>
      <div className="change-request-card__meta">
        <span>{isAdmin ? `Submitted by ${request.submittedBy}` : `Submitted ${request.submittedAt}`}</span>
      </div>
      {request.reviewerName && <div className="review-note"><strong>Reviewed by:</strong> {request.reviewerName}</div>}
      <div className="change-request-diff">
        {(Object.keys(request.proposed) as Array<keyof OrganizationFields>).map((field) => (
          <div className="change-request-diff__row" key={field}>
            <strong>{fieldLabels[field]}</strong>
            <span>{formatOrganizationField(field, request.current[field])}</span>
            <span aria-hidden="true">→</span>
            <span>{formatOrganizationField(field, request.proposed[field])}</span>
          </div>
        ))}
      </div>
      {request.reviewNote && <div className="review-note"><strong>{request.reviewerName ? `${request.reviewerName}:` : 'Review note:'}</strong> {request.reviewNote}</div>}
      {isAdmin && request.status === 'Pending' && (
        <div className="review-actions">
          <button className="button button--approve" type="button" onClick={() => { setShowApprovalConfirm(true); setReviewError('') }}>Approve update</button>
          {!showReasonField ? (
            <>
              <button className="button button--revision" type="button" onClick={() => { setReviewChoice('Needs changes'); setShowReasonField(true); setReason('') }}>Request changes</button>
              <button className="button button--deny" type="button" onClick={() => { setReviewChoice('Denied'); setShowReasonField(true); setReason('') }}>Deny update</button>
            </>
          ) : (
            <form className="change-reason-form" onSubmit={reject}>
              <label htmlFor={`change-reason-${request.id}`}>{reviewChoice === 'Denied' ? 'Reason for denial' : 'What needs to change?'}</label>
              <textarea id={`change-reason-${request.id}`} value={reason} onChange={(event) => setReason(event.target.value)} rows={2} required />
              <button className={reviewChoice === 'Denied' ? 'button button--deny' : 'button button--revision'} type="submit">Send decision</button>
              <button className="button button--quiet" type="button" onClick={() => setShowReasonField(false)}>Cancel</button>
            </form>
          )}
          {showApprovalConfirm && (
            <form className="approval-confirmation" role="alertdialog" aria-label="Confirm organization update approval" onSubmit={(event) => {
              event.preventDefault()
              void onReview(request.id, 'Approved', undefined, reviewerName.trim()).then(() => setShowApprovalConfirm(false)).catch((error) => setReviewError(error instanceof Error ? error.message : 'Could not approve this update.'))
            }}>
              <p><strong>Approve this organization update?</strong> The proposed changes will go live.</p>
              <div className="reviewer-name-field">
                <label htmlFor={`change-approve-name-${request.id}`}>Your name (shown to the organizer)</label>
                <input id={`change-approve-name-${request.id}`} value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} required />
              </div>
              <div className="review-actions">
                <button className="button button--quiet" type="button" onClick={() => setShowApprovalConfirm(false)}>Cancel</button>
                <button className="button button--approve" type="submit">Confirm approval</button>
              </div>
            </form>
          )}
          {showReasonField && (
            <div className="reviewer-name-field">
              <label htmlFor={`change-reviewer-name-${request.id}`}>Your name</label>
              <input id={`change-reviewer-name-${request.id}`} value={reviewerName} onChange={(event) => setReviewerName(event.target.value)} required />
            </div>
          )}
          {reviewError && <p className="form-error" role="alert">{reviewError}</p>}
        </div>
      )}
    </article>
  )
}

type WorkspaceSection = 'overview' | 'submissions' | 'event-management' | 'organization-changes'

function currentWorkspaceSection(): WorkspaceSection {
  const hash = window.location.hash.slice(1)
  if (hash === 'submissions' || hash === 'event-management' || hash === 'organization-changes') return hash
  return 'overview'
}

const workspaceIcons: Record<WorkspaceSection, string> = {
  overview: 'M3 3h7v7H3z M14 3h7v7h-7z M3 14h7v7H3z M14 14h7v7h-7z',
  submissions: 'M6 3h9l3 3v15H6z M9 10h6 M9 14h6 M9 18h4',
  'event-management': 'M4 6h16v14H4z M8 3v6 M16 3v6 M4 11h16 M8 15h3 M14 15h2',
  'organization-changes': 'M3 21V9l9-5 9 5v12 M8 21v-5h8v5 M8 11h1 M15 11h1',
}

export function Workspace({
  role,
  userId,
  email,
  dataError,
  reviewerName,
  submissions,
  organizations,
  organizationChangeRequests,
  onSignOut,
  onAddSubmission,
  onResubmitOrganizationSubmission,
  onResubmitEventSubmission,
  onReviewSubmission,
  onAddOrganizationChangeRequest,
  onReviewOrganizationChangeRequest,
}: WorkspaceProps) {
  const [filter, setFilter] = useState<Filter>(role === 'admin' ? 'Pending' : 'All')
  const [section, setSection] = useState(currentWorkspaceSection)
  const [search, setSearch] = useState('')
  const [kindFilter, setKindFilter] = useState<SubmissionKindFilter>('All')
  const [showNewSubmission, setShowNewSubmission] = useState(false)
  const [editingSubmission, setEditingSubmission] = useState<DemoSubmission | undefined>()
  const [newSubmissionKind, setNewSubmissionKind] = useState<SubmissionKind>('Event')
  const [showOrganizationChangeDialog, setShowOrganizationChangeDialog] = useState(false)
  const [eventActivity, setEventActivity] = useState(0)
  const [eventAction, setEventAction] = useState<EventActionSelection | null>(null)
  const isAdmin = role === 'admin'
  const roleSubmissions = isAdmin ? submissions : submissions.filter((submission) => submission.submittedBy.toLowerCase() === email.toLowerCase())
  const roleChangeRequests = isAdmin ? organizationChangeRequests : organizationChangeRequests.filter((request) => request.submittedBy.toLowerCase() === email.toLowerCase())
  const pendingOrganizationIds = organizationChangeRequests.filter((request) => request.status === 'Pending').map((request) => request.organizationId)
  const pendingCount = roleSubmissions.filter((submission) => submission.status === 'Pending').length
  const pendingChangeCount = organizationChangeRequests.filter((request) => request.status === 'Pending').length
  const approvedCount = roleSubmissions.filter((submission) => submission.status === 'Approved').length
  const changesCount = roleSubmissions.filter((submission) => submission.status === 'Needs changes').length

  const searchText = search.trim().toLowerCase()
  const visibleSubmissions = useMemo(() => {
    return roleSubmissions.filter((submission) =>
      (filter === 'All' || submission.status === filter)
      && (kindFilter === 'All' || submission.kind === kindFilter)
      && (!searchText || [submission.title, submission.organization, submission.description]
        .some((value) => value.toLowerCase().includes(searchText))),
    )
  }, [filter, kindFilter, roleSubmissions, searchText])

  const links: Array<{ section: WorkspaceSection; label: string; count?: number }> = [
    { section: 'overview', label: 'Overview' },
    { section: 'submissions', label: isAdmin ? 'Review submissions' : 'My submissions', count: isAdmin ? pendingCount : undefined },
    { section: 'event-management', label: isAdmin ? 'Event changes' : 'Manage events', count: isAdmin ? eventActivity : undefined },
    { section: 'organization-changes', label: 'Organization updates', count: isAdmin ? pendingChangeCount : undefined },
  ]
  const sectionTitle = links.find((link) => link.section === section)?.label ?? 'Overview'

  useEffect(() => {
    function onNavigate() {
      setSection(currentWorkspaceSection())
      window.scrollTo(0, 0)
    }
    window.addEventListener('hashchange', onNavigate)
    return () => window.removeEventListener('hashchange', onNavigate)
  }, [])

  const filters: Filter[] = isAdmin ? ['Pending', 'Approved', 'Needs changes', 'Denied', 'All'] : ['All', 'Pending', 'Approved', 'Needs changes', 'Denied']

  function setSubmissionView(next: Filter) {
    setFilter(next)
    setKindFilter('All')
    setSearch('')
  }

  function startSubmissionEdit(submission: DemoSubmission) {
    setEditingSubmission(submission)
    setNewSubmissionKind(submission.kind)
    setShowNewSubmission(true)
  }

  return (
    <main className="workspace-shell">
      <aside className="workspace-sidebar">
        <a className="workspace-brand" href="#overview" aria-label="NotifiED overview">
          <span className="workspace-brand__mark" aria-hidden="true"><i /><i /><i /></span>
          <span>Notifi<span>ED</span></span>
        </a>
        <nav className="workspace-nav" aria-label="Main navigation">
          {links.map((link) => (
            <a key={link.section} className={`workspace-nav__item${section === link.section ? ' workspace-nav__item--active' : ''}`}
              aria-current={section === link.section ? 'page' : undefined} href={`#${link.section}`}>
              <svg className="nav-glyph" aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={workspaceIcons[link.section]} /></svg>
              <span>{link.label}</span>
              {Boolean(link.count) && <span className="nav-count">{link.count}</span>}
            </a>
          ))}
        </nav>
        <a className="workspace-other-role" href={isAdmin ? '/?workspace=organizer' : '/?workspace=admin'}
          target="_blank" rel="noopener">
          Open {isAdmin ? 'Organizer' : 'Admin'} workspace <span aria-hidden="true">↗</span>
        </a>
        <button className="signout-button" type="button" onClick={onSignOut}>Sign out</button>
      </aside>

      <section className="workspace-main" id="overview">
        <header className="workspace-topbar">
          <div className="breadcrumb">{isAdmin ? 'Admin workspace' : 'Organizer workspace'}</div>
          <div className="workspace-user">
            <span className="workspace-user__avatar" aria-hidden="true">{shortName(email).charAt(0).toUpperCase()}</span>
            <span className="workspace-user__details"><strong>{shortName(email)}</strong><small>{isAdmin ? 'Administrator' : 'Organizer'}</small></span>
          </div>
        </header>

        <div className="workspace-content">
          <div className="workspace-heading">
            <div>
              <h1>{section === 'overview' && !isAdmin ? `Welcome, ${shortName(email).split(' ')[0]}` : sectionTitle}</h1>
              {section === 'overview' && <p className="workspace-subtitle">
                {isAdmin ? 'See what needs review across the campus portal.' : 'Track your proposals and manage published events.'}
              </p>}
            </div>
            {!isAdmin && (
              <div className="workspace-heading__actions">
                <button className="button button--primary new-submission-button" type="button" onClick={() => { setEditingSubmission(undefined); setNewSubmissionKind('Event'); setShowNewSubmission(true) }}>Submit an event</button>
                <button className="button button--secondary new-submission-button" type="button" onClick={() => setShowOrganizationChangeDialog(true)}>Propose organization update</button>
                <button className="button button--secondary new-submission-button" type="button" onClick={() => { setEditingSubmission(undefined); setNewSubmissionKind('Organization'); setShowNewSubmission(true) }}>Create a new organization</button>
              </div>
            )}
          </div>

          {dataError && <div className="form-error" role="alert">Could not load the review queue: {dataError}</div>}

          {section === 'overview' && <>
            <div className="stat-grid">
              <a className="stat-card stat-card--featured" href="#submissions" onClick={() => setSubmissionView(isAdmin ? 'Pending' : 'All')}>
                <span className="stat-card__label">{isAdmin ? 'Submissions to review' : 'Total submissions'}</span>
                <strong>{isAdmin ? pendingCount : roleSubmissions.length}</strong>
              </a>
              <a className="stat-card" href="#submissions" onClick={() => setSubmissionView('Approved')}>
                <span className="stat-card__label">Approved</span>
                <strong>{approvedCount}</strong>
              </a>
              <a className="stat-card" href="#submissions" onClick={() => setSubmissionView('Needs changes')}>
                <span className="stat-card__label">Needs changes</span>
                <strong>{changesCount}</strong>
              </a>
            </div>
            <div className="workspace-shortcuts" aria-label="Workspace shortcuts">
              {links.slice(1).map((link) => <a key={link.section} href={`#${link.section}`}>
                <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65"
                  strokeLinecap="round" strokeLinejoin="round"><path d={workspaceIcons[link.section]} /></svg>
                <strong>{link.label}</strong>
                {Boolean(link.count) && <span>{link.count}</span>}
              </a>)}
            </div>
          </>}

          <section className="submissions-section" id="submissions" aria-label="Submissions" hidden={section !== 'submissions'}>
            <div className="submission-toolbar">
              <input type="search" aria-label="Search submissions" placeholder="Search submissions" value={search} onChange={(event) => setSearch(event.target.value)} />
              <span className="result-count" aria-live="polite">{visibleSubmissions.length} {visibleSubmissions.length === 1 ? 'submission' : 'submissions'}</span>
            </div>
            <div className="filter-row" role="group" aria-label="Filter submissions">
              {filters.map((item) => (
                <button key={item} className={`filter-chip${filter === item ? ' filter-chip--active' : ''}`} type="button" aria-pressed={filter === item} onClick={() => setFilter(item)}>
                  {item === 'Needs changes' ? 'Needs changes' : item}
                  {item === 'Pending' && <span>{pendingCount}</span>}
                </button>
              ))}
            </div>
            <div className="submission-type-filter">
              <span className="submission-type-filter__label">Submission type</span>
              <div className="filter-row" role="group" aria-label="Filter by submission type">
                {(['All', 'Organization', 'Event'] as SubmissionKindFilter[]).map((item) => {
                  const count = item === 'All' ? roleSubmissions.length : roleSubmissions.filter((submission) => submission.kind === item).length
                  const label = item === 'All' ? 'All types' : item === 'Organization' ? 'Organizations' : 'Events'
                  return <button key={item} className={`filter-chip${kindFilter === item ? ' filter-chip--active' : ''}`} type="button" aria-pressed={kindFilter === item} onClick={() => setKindFilter(item)}>
                    {label}<span>{count}</span>
                  </button>
                })}
              </div>
            </div>
            <div className="submission-list">
              {visibleSubmissions.length ? visibleSubmissions.map((submission) => (
                <SubmissionCard key={submission.id} submission={submission} isAdmin={isAdmin} onReview={onReviewSubmission} onEdit={startSubmissionEdit} onManageEvent={setEventAction} defaultReviewerName={reviewerName} />
              )) : (
                <div className="empty-state">
                  <strong>{searchText ? 'No matching submissions' : 'No submissions here yet'}</strong>
                  <p>{searchText ? 'Try a different title or organization name.' : 'Submissions matching these filters will appear here.'}</p>
                </div>
              )}
            </div>
          </section>

          <EventManagement visible={section === 'event-management'} admin={isAdmin} userId={userId} selection={eventAction} onSelectionChange={setEventAction} onActivityChange={setEventActivity} eventIds={roleSubmissions.flatMap(submission =>
            submission.status === 'Approved' && submission.publishedEventId ? [submission.publishedEventId] : [])} />

          <section className="submissions-section" id="organization-changes" hidden={section !== 'organization-changes'}>
            <div className="submissions-section__heading">
              <div>
                <p>{isAdmin ? 'Review proposed changes before they are applied to an approved organization.' : 'Track changes you have proposed to approved organizations.'}</p>
              </div>
              <span className="result-count">{roleChangeRequests.length} {roleChangeRequests.length === 1 ? 'request' : 'requests'}</span>
            </div>
            <div className="change-request-list">
              {roleChangeRequests.length ? roleChangeRequests.map((request) => (
                <OrganizationChangeCard key={request.id} request={request} isAdmin={isAdmin} onReview={onReviewOrganizationChangeRequest} defaultReviewerName={reviewerName} />
              )) : (
                <div className="empty-state">
                  <strong>No organization update requests</strong>
                  <p>{isAdmin ? 'Organizer proposals for approved organizations will appear here.' : 'Use “Propose organization update” to suggest a change to an approved organization.'}</p>
                </div>
              )}
            </div>
          </section>
        </div>
      </section>

      {showNewSubmission && <NewSubmissionDialog
        key={editingSubmission?.id ?? `new-${newSubmissionKind}`}
        email={email}
        organizations={organizations}
        initialKind={newSubmissionKind}
        editingSubmission={editingSubmission}
        onClose={() => { setShowNewSubmission(false); setEditingSubmission(undefined) }}
        onSubmit={onAddSubmission}
        onResubmit={onResubmitOrganizationSubmission}
        onResubmitEvent={onResubmitEventSubmission}
      />}
      {showOrganizationChangeDialog && (
        <OrganizationChangeDialog
          organizations={organizations}
          pendingOrganizationIds={pendingOrganizationIds}
          email={email}
          onClose={() => setShowOrganizationChangeDialog(false)}
          onSubmit={onAddOrganizationChangeRequest}
        />
      )}
    </main>
  )
}
