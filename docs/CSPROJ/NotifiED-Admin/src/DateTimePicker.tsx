import { useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react'
import './DateTimePicker.css'

const dateFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'full', timeZone: 'UTC' })
const summaryFormat = new Intl.DateTimeFormat('en-PH', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'UTC' })
const monthFormat = new Intl.DateTimeFormat('en-PH', { month: 'long', year: 'numeric', timeZone: 'UTC' })
const manilaDate = new Intl.DateTimeFormat('en-CA', {
  year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Manila',
})
const weekdays = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
const dayOffsets = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }
const hours = Array.from({ length: 12 }, (_, index) => index + 1)
const pad = (value: number) => String(value).padStart(2, '0')
const dateKey = (date: Date) => date.toISOString().slice(0, 10)
const asDate = (value: string) => new Date(`${value.includes('T') ? value : `${value}T00:00:00`}Z`)

function todayInManila() {
  const parts = manilaDate.formatToParts(new Date())
  return ['year', 'month', 'day'].map(type => parts.find(part => part.type === type)?.value).join('-')
}

function moveDays(date: Date, days: number) {
  const next = new Date(date)
  next.setUTCDate(next.getUTCDate() + days)
  return next
}

function firstOfMonth(date: Date, offset = 0) {
  const next = new Date(date)
  next.setUTCDate(1)
  next.setUTCMonth(next.getUTCMonth() + offset)
  return next
}

export function DateTimePicker({ id, label, value, onChange, required, disabled, referenceDate }: {
  id: string
  label: string
  value: string
  onChange: (value: string) => void
  required?: boolean
  disabled?: boolean
  referenceDate?: string
}) {
  const [open, setOpen] = useState(false)
  const [date, setDate] = useState('')
  const [hour, setHour] = useState('')
  const [minute, setMinute] = useState('00')
  const [period, setPeriod] = useState('AM')
  const [cursor, setCursor] = useState('')
  const trigger = useRef<HTMLButtonElement>(null)
  const calendar = useRef<HTMLDivElement>(null)
  const moveFocus = useRef(false)
  const active = open && !disabled
  const today = todayInManila()
  const visibleDate = asDate(cursor || today)
  const monthStart = firstOfMonth(visibleDate)
  const weekStart = moveDays(monthStart, -monthStart.getUTCDay())
  const days = active ? Array.from({ length: 42 }, (_, index) => moveDays(weekStart, index)) : []
  const validMinute = /^\d{1,2}$/.test(minute) && Number(minute) < 60
  const ready = Boolean(date && hour && validMinute)

  useLayoutEffect(() => {
    if (!active || !moveFocus.current) return
    moveFocus.current = false
    calendar.current?.querySelector<HTMLButtonElement>('[tabindex="0"]')?.focus()
  }, [active, cursor])

  function show() {
    const [day = '', time = ''] = value.split('T')
    const [savedHour, savedMinute] = time.split(':')
    setDate(day)
    setCursor(day || referenceDate?.slice(0, 10) || today)
    setHour(time ? String(Number(savedHour) % 12 || 12) : '')
    setMinute(savedMinute ?? '00')
    setPeriod(time && Number(savedHour) >= 12 ? 'PM' : 'AM')
    setOpen(true)
  }

  function close() {
    setOpen(false)
    trigger.current?.focus({ preventScroll: true })
  }

  function apply() {
    if (!ready) return
    const hour24 = Number(hour) % 12 + (period === 'PM' ? 12 : 0)
    const savedValue = `${date}T${pad(hour24)}:${pad(Number(minute))}`
    if (savedValue !== value) onChange(savedValue)
    close()
  }

  function handleDateKey(event: KeyboardEvent<HTMLButtonElement>, day: Date) {
    let next: Date
    if (event.key in dayOffsets) next = moveDays(day, dayOffsets[event.key as keyof typeof dayOffsets])
    else if (event.key === 'Home') next = moveDays(day, -day.getUTCDay())
    else if (event.key === 'End') next = moveDays(day, 6 - day.getUTCDay())
    else return
    event.preventDefault()
    if (dateKey(next) === cursor) return
    moveFocus.current = true
    setCursor(dateKey(next))
  }

  return (
    <div className="date-time-picker"
      onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false)
      }}
      onKeyDown={event => {
        if (!active) return
        if (event.key === 'Escape') {
          event.preventDefault()
          close()
        } else if (event.key === 'Enter' && event.target instanceof HTMLInputElement) {
          event.preventDefault()
          apply()
        }
      }}>
      <label id={`${id}-label`} htmlFor={id}>{label} {!required && <span className="optional-label">Optional</span>}</label>
      <button id={id} ref={trigger} type="button" className="date-time-trigger" disabled={disabled}
        aria-labelledby={`${id}-label ${id}-value`} aria-expanded={active} aria-controls={active ? `${id}-picker` : undefined}
        onClick={active ? close : show}>
        <svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
          <rect x="3.5" y="5.5" width="17" height="15" rx="2.5" />
          <path d="M7.5 3v5m9-5v5M3.5 10h17" />
        </svg>
        <span id={`${id}-value`}>{value ? summaryFormat.format(asDate(value)) : 'Choose date and time'}</span>
      </button>

      {active && <div className="date-time-panel" id={`${id}-picker`} role="group" aria-labelledby={`${id}-label`}>
        <div className="date-time-month">
          <button type="button" className="date-time-arrow" aria-label="Previous month"
            onClick={() => setCursor(dateKey(firstOfMonth(visibleDate, -1)))}>‹</button>
          <strong aria-live="polite">{monthFormat.format(visibleDate)}</strong>
          <button type="button" className="date-time-arrow" aria-label="Next month"
            onClick={() => setCursor(dateKey(firstOfMonth(visibleDate, 1)))}>›</button>
        </div>
        <div ref={calendar} className="date-time-calendar" role="group" aria-label="Calendar days">
          {weekdays.map(day => <span className="date-time-weekday" aria-hidden="true" key={day}>{day}</span>)}
          {days.map(day => {
            const key = dateKey(day)
            return <button type="button" className="date-time-day" key={key} tabIndex={key === cursor ? 0 : -1}
              aria-label={dateFormat.format(day)} aria-pressed={key === date} aria-current={key === today ? 'date' : undefined}
              data-adjacent={day.getUTCMonth() !== visibleDate.getUTCMonth()}
              onClick={() => { setDate(key); setCursor(key) }} onKeyDown={event => handleDateKey(event, day)}>
              {day.getUTCDate()}
            </button>
          })}
        </div>
        <div className="date-time-tools">
          <button type="button" className="date-time-link" onClick={() => { setDate(today); setCursor(today) }}>Today</button>
          {value && <button type="button" className="date-time-link" onClick={() => { onChange(''); close() }}>Clear</button>}
        </div>
        <div className="date-time-fields">
          <div>
            <label htmlFor={`${id}-hour`}>Hour</label>
            <select id={`${id}-hour`} value={hour} onChange={event => setHour(event.target.value)}>
              <option value="">—</option>
              {hours.map(number => <option key={number}>{number}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor={`${id}-minute`}>Minute</label>
            <input id={`${id}-minute`} type="text" inputMode="numeric" maxLength={2} value={minute}
              aria-invalid={!validMinute} aria-describedby={!validMinute ? `${id}-minute-hint` : undefined}
              onChange={event => setMinute(event.target.value.replace(/\D/g, ''))} />
          </div>
          <div>
            <label htmlFor={`${id}-period`}>AM / PM</label>
            <select id={`${id}-period`} value={period} onChange={event => setPeriod(event.target.value)}><option>AM</option><option>PM</option></select>
          </div>
        </div>
        {!validMinute && <p id={`${id}-minute-hint`} className="date-time-hint">Enter minutes from 00 to 59.</p>}
        <div className="date-time-actions">
          <button type="button" className="button button--quiet" onClick={close}>Cancel</button>
          <button type="button" className="button button--primary" disabled={!ready} onClick={apply}>Set date and time</button>
        </div>
      </div>}
    </div>
  )
}
