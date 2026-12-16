import { useState, type FormEvent } from 'react'
export type PublishedEvent = {
  id: string
  title: string
  description: string
  start_datetime: string
  end_datetime: string
  venue_name: string
  venue_details: string
  registration_deadline: string
  status: string
  submitted_by: string
}
export type EventChangeRequest = {
  id: string
  event_id: string
  requested_by: string
  request_type: 'edit' | 'reschedule' | 'cancel'
  proposed_changes: Record<string, unknown>
  reason: string
  status: 'pending' | 'approved' | 'denied' | 'needs_changes'
  review_reason?: string | null
  reviewer_id?: string | null
  created_at: string
  event?: PublishedEvent
}
type Props = {
  isAdmin: boolean
  events: PublishedEvent[]
  requests: EventChangeRequest[]
  onSubmit: (eventId: string, type: EventChangeRequest['request_type'], changes: Record<string, unknown>, reason: string, requestId?: string) => Promise<void>
  onReview: (id: string, decision: 'approved' | 'denied' | 'needs_changes', reason?: string) => Promise<void>
}

const dateValue = (value: string) => {
  if (!value) return ''
  const date = new Date(value)
  const parts = new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(date)
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`
}
const prettyDate = (value: unknown) => typeof value === 'string' && value ? new Date(value).toLocaleString(undefined, { timeZone: 'Asia/Manila' }) : '—'
const labels: Record<string, string> = { title: 'Title', description: 'Description', start_datetime: 'Starts', end_datetime: 'Ends', venue_name: 'Venue', venue_details: 'Venue details' }

function statusLabel(status: EventChangeRequest['status']) {
  return status === 'needs_changes' ? 'Needs changes' : status[0].toUpperCase() + status.slice(1)
}
function displayValue(key: string, value: unknown) {
  return key.endsWith('_datetime') ? prettyDate(value) : typeof value === 'string' && value ? value : '—'
}

function RequestForm({ event, initial, requestId, defaultType, onSubmit, onClose }: {
  event: PublishedEvent
  initial?: EventChangeRequest
  defaultType?: EventChangeRequest['request_type']
  requestId?: string
  onSubmit: Props['onSubmit']
  onClose: () => void
}) {
  const [type, setType] = useState<EventChangeRequest['request_type']>(initial?.request_type ?? defaultType ?? 'edit')
  const [reason, setReason] = useState(initial?.reason ?? '')
  const [title, setTitle] = useState(String(initial?.proposed_changes.title ?? event.title))
  const [description, setDescription] = useState(String(initial?.proposed_changes.description ?? event.description))
  const [start, setStart] = useState(dateValue(String(initial?.proposed_changes.start_datetime ?? event.start_datetime)))
  const [end, setEnd] = useState(dateValue(String(initial?.proposed_changes.end_datetime ?? event.end_datetime)))
  const [venue, setVenue] = useState(String(initial?.proposed_changes.venue_name ?? event.venue_name))
  const [venueDetails, setVenueDetails] = useState(String(initial?.proposed_changes.venue_details ?? event.venue_details ?? ''))
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  async function submit(formEvent: FormEvent) {
    formEvent.preventDefault()
    setError('')
    if (!reason.trim()) { setError('Give a reason for this request.'); return }
    const changes: Record<string, unknown> = {}
    if (type !== 'cancel') {
      if (title !== event.title) changes.title = title
      if (description !== event.description) changes.description = description
      if (type === 'reschedule' || start !== dateValue(event.start_datetime) || end !== dateValue(event.end_datetime)) {
        if (!start || !end) { setError('Enter a start and end time.'); return }
        changes.start_datetime = new Date(`${start}:00+08:00`).toISOString()
        changes.end_datetime = new Date(`${end}:00+08:00`).toISOString()
      }
      if (venue !== event.venue_name) changes.venue_name = venue
      if (venueDetails !== (event.venue_details ?? '')) changes.venue_details = venueDetails
      if (type === 'reschedule' && !changes.start_datetime) {
        changes.start_datetime = new Date(`${start}:00+08:00`).toISOString()
        changes.end_datetime = new Date(`${end}:00+08:00`).toISOString()
      }
      if (Object.keys(changes).length === 0) { setError('Change at least one event detail.'); return }
    }
    setSaving(true)
    try { await onSubmit(event.id, type, changes, reason.trim(), requestId); onClose() }
    catch (submitError) { setError(submitError instanceof Error ? submitError.message : 'Could not submit the request.') }
    finally { setSaving(false) }
  }

  return <form className="event-change-form" onSubmit={(eventArg) => { void submit(eventArg) }}>
    <label>Request type<select value={type} onChange={(eventArg) => setType(eventArg.target.value as EventChangeRequest['request_type'])}><option value="edit">Edit</option><option value="reschedule">Reschedule</option><option value="cancel">Cancel</option></select></label>
    {type !== 'cancel' && <>
      <div className="event-change-current"><strong>Current</strong><span>{event.title}</span><span>{prettyDate(event.start_datetime)} – {prettyDate(event.end_datetime)}</span><span>{event.venue_name || '—'}</span></div>
      <div className="event-change-fields">
        <label>Proposed title<input value={title} onChange={(e) => setTitle(e.target.value)} /></label>
        <label>Proposed description<textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} /></label>
        <label>Proposed start<input type="datetime-local" value={start} onChange={(e) => setStart(e.target.value)} /></label>
        <label>Proposed end<input type="datetime-local" value={end} onChange={(e) => setEnd(e.target.value)} /></label>
        <label>Proposed venue<input value={venue} onChange={(e) => setVenue(e.target.value)} /></label>
        <label>Venue details<input value={venueDetails} onChange={(e) => setVenueDetails(e.target.value)} /></label>
      </div>
    </>}
    {type === 'cancel' && <p>Cancellation keeps this event and all existing registrations in the system.</p>}
    <label>Reason<textarea required rows={2} value={reason} onChange={(e) => setReason(e.target.value)} /></label>
    {error && <p className="form-error" role="alert">{error}</p>}
    <div className="event-change-actions"><button className="button button--quiet" type="button" onClick={onClose}>Close</button><button className="button button--primary" disabled={saving} type="submit">{requestId ? 'Revise and resubmit' : 'Send request'}</button></div>
  </form>
}

function ReviewRequest({ request, onReview }: { request: EventChangeRequest; onReview: Props['onReview'] }) {
  const [choice, setChoice] = useState<'denied' | 'needs_changes'>('needs_changes')
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [working, setWorking] = useState(false)
  async function decide(decision: 'approved' | 'denied' | 'needs_changes') {
    if (decision !== 'approved' && !reason.trim()) { setError('A review reason is required for this decision.'); return }
    setWorking(true); setError('')
    try { await onReview(request.id, decision, reason.trim()) } catch (reviewError) { setError(reviewError instanceof Error ? reviewError.message : 'Could not save the decision.') } finally { setWorking(false) }
  }
  const changes = request.proposed_changes ?? {}
  return <div className="event-request-review">
    <div className="event-request-diff">{request.request_type === 'cancel' ? <p>Proposed action: Cancel this event</p> : Object.entries(changes).map(([key, value]) => <div className="event-request-diff__row" key={key}><strong>{labels[key] ?? key}</strong><span>{displayValue(key, request.event?.[key as keyof PublishedEvent])}</span><span aria-hidden="true">→</span><span>{displayValue(key, value)}</span></div>)}</div>
    <p><strong>Organizer reason:</strong> {request.reason}</p>
    {request.status !== 'pending' && request.review_reason && <p className="review-note"><strong>Review reason:</strong> {request.review_reason}</p>}
    {request.status === 'pending' && <div className="event-change-review-actions">
      <button className="button button--approve" disabled={working} type="button" onClick={() => void decide('approved')}>Approve</button>
      <button className="button button--revision" disabled={working} type="button" onClick={() => { setChoice('needs_changes'); setError('') }}>Needs changes</button>
      <button className="button button--deny" disabled={working} type="button" onClick={() => { setChoice('denied'); setError('') }}>Deny</button>
      <textarea aria-label="Review reason" placeholder="Required for deny or needs changes" value={reason} onChange={(e) => setReason(e.target.value)} rows={2} />
      {(choice === 'denied' || choice === 'needs_changes') && <button className="button button--secondary" type="button" onClick={() => void decide(choice)}>Submit {statusLabel(choice)} decision</button>}
      {error && <p className="form-error" role="alert">{error}</p>}
    </div>}
  </div>
}

export function EventChangeRequests({ isAdmin, events, requests, onSubmit, onReview }: Props) {
  const [formEventId, setFormEventId] = useState('')
  const [formType, setFormType] = useState<EventChangeRequest['request_type']>('edit')
  const [revisionId, setRevisionId] = useState('')
  const eventById = new Map(events.map((event) => [event.id, event]))
  const visibleRequests = requests.filter((request) => isAdmin || events.some((event) => event.id === request.event_id))
  return <section className="submissions-section" id="event-changes">
    <div className="submissions-section__heading"><div><h2>{isAdmin ? 'Event change review queue' : 'My event requests'}</h2><p>{isAdmin ? 'Compare the published event with proposed changes before deciding.' : 'Request a published event edit, reschedule, or cancellation and follow its review.'}</p></div><span className="result-count">{visibleRequests.length} {visibleRequests.length === 1 ? 'request' : 'requests'}</span></div>
    {!isAdmin && <div className="event-published-list">{events.filter((event) => ['active', 'published'].includes(event.status)).map((event) => <article className="event-published-card" key={event.id}><div><strong>{event.title}</strong><span>{prettyDate(event.start_datetime)} · {event.venue_name || 'Venue TBD'}</span></div><div className="event-change-actions">{(['edit', 'reschedule', 'cancel'] as const).map((type) => <button key={type} className="button button--secondary" type="button" onClick={() => { setFormEventId(event.id); setFormType(type) }}>{type[0].toUpperCase() + type.slice(1)}</button>)}</div>{formEventId === event.id && <RequestForm key={formType} event={event} defaultType={formType} onSubmit={onSubmit} onClose={() => setFormEventId('')} />}</article>)}</div>}
    <div className="event-request-list">{visibleRequests.length ? visibleRequests.map((request) => {
      const event = eventById.get(request.event_id) ?? request.event
      if (!event) return null
      const requestWithEvent = { ...request, event }
      return <article className="change-request-card" key={request.id}><div className="change-request-card__heading"><div><p className="submission-card__kind">{request.request_type.toUpperCase()} REQUEST</p><h3>{event.title}</h3></div><span className={`status-pill status-pill--${request.status === 'needs_changes' ? 'needs-changes' : request.status}`}>{statusLabel(request.status)}</span></div><p className="change-request-card__meta">{isAdmin ? `Requested by ${request.requested_by}` : new Date(request.created_at).toLocaleString()}</p><ReviewRequest request={requestWithEvent} onReview={onReview} />{!isAdmin && request.status === 'needs_changes' && <><button className="button button--secondary" type="button" onClick={() => setRevisionId(revisionId === request.id ? '' : request.id)}>Revise request</button>{revisionId === request.id && <RequestForm key={request.id} event={event} initial={request} requestId={request.id} onSubmit={onSubmit} onClose={() => setRevisionId('')} />}</>}</article>
    }) : <div className="empty-state"><strong>No event change requests</strong><p>{isAdmin ? 'Pending requests will appear here.' : 'Requests for your published events will appear here.'}</p></div>}</div>
  </section>
}
