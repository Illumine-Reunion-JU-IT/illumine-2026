import 'server-only'
import { timelineData } from '@/data/aboutTimeline'
import { events } from '@/data/events'
import { professors } from '@/data/goodwillData'
import { magazineIssues } from '@/data/magazineData'
import { committeeMembers } from '@/data/organisingCommittee'
import { siteConfig } from '@/data/siteConfig'

/**
 * The website's own data, rendered as knowledge for the chatbot.
 *
 * This makes the site the single source of truth: when someone edits
 * data/events.ts or data/organisingCommittee.ts, the bot's answers change
 * with the next deploy, and it can never contradict what the pages show.
 *
 * Keep it compact: this text goes out with every question, and Groq's free
 * plan counts every prompt token against 8,000 tokens/minute per model
 * (measured: no discount for the repeated prefix). Every ~250 characters
 * saved is roughly 60 tokens on every request. Site pages are written as
 * paths ("/events/dj-night"); the widget turns them into in-app links.
 */

const PAGES: Array<[path: string, what: string]> = [
  ['/', 'home, with the countdown'],
  ['/about', 'about Illumine and the department'],
  ['/events', 'all events'],
  ['/organising-committee', 'organising committee'],
  ['/magazine', 'magazines to read or download'],
  ['/alumni', 'alumni directory'],
  ['/update-record', 'request a correction to your alumni record'],
  ['/contact-us', 'contact the organisers'],
]

const list = (lines: Array<string | false | undefined | null>) => lines.filter(Boolean).join('\n')

function venueSection(): string {
  const { contact, socialLinks } = siteConfig
  return list([
    '## Venue and contact',
    `- ${siteConfig.name}, ${siteConfig.edition}`,
    `- Venue: ${contact.address} (map: ${contact.mapLink})`,
    `- Email: ${contact.email}`,
    contact.phoneNumbers.length > 0 && `- Phone: ${contact.phoneNumbers.join(', ')}`,
    socialLinks.instagram && `- Instagram: ${socialLinks.instagram}`,
    socialLinks.facebook && `- Facebook: ${socialLinks.facebook}`,
    socialLinks.linkedin && `- LinkedIn: ${socialLinks.linkedin}`,
  ])
}

/** "December 22, 2026 - 10:00 AM" → ["December 22, 2026", "10:00 AM"]. */
function splitDate(eventDate?: string): [day: string, time: string] {
  if (!eventDate) return ['Date to be announced', '']
  const [day, time = ''] = eventDate.split(/\s+-\s+/)
  return [day.trim(), time.trim()]
}

function eventsSection(): string {
  // Group by day so a shared date is stated once, not on every event.
  const days = new Map<string, string[]>()
  for (const e of events) {
    const [day, time] = splitDate(e.eventDate)
    const contacts = e.coordinators
      .filter((c) => c.name !== 'Organising Committee' || c.phone || c.email)
      .map((c) => [c.name, c.phone, c.email].filter(Boolean).join(', '))
      .join('; ')
    const line = list([
      `- ${time ? `${time}: ` : ''}${e.title} (${e.category}). ${e.shortDescription} Page: /events/${e.slug}`,
      !!e.rules?.length && `  Rules: ${e.rules.join(' ')}`,
      contacts && `  Coordinator: ${contacts}`,
      e.registrationLink && `  Registration form: ${e.registrationLink}`,
    ])
    days.set(day, [...(days.get(day) ?? []), line])
  }
  const blocks = [...days].map(([day, lines]) => `### ${day}\n${lines.join('\n')}`)
  return `## Event schedule (times in IST)\n${blocks.join('\n')}`
}

function committeeSection(): string {
  const groups = new Map<string, string[]>()
  for (const m of committeeMembers) {
    groups.set(m.group, [
      ...(groups.get(m.group) ?? []),
      `${m.name} (${m.role}${m.batch ? `, ${m.batch}` : ''})`,
    ])
  }
  const lines = [...groups].map(([group, people]) => `- ${group}: ${people.join('; ')}`)
  return `## Organising committee (/organising-committee)\n${lines.join('\n')}`
}

function historySection(): string {
  return `## History\n${timelineData.map((t) => `- ${t.year}: ${t.description}`).join('\n')}`
}

function goodwillSection(): string {
  const senders = professors.map((p) => `${p.name} (${p.designation.join(', ')})`)
  return `## Goodwill messages (on the home page) from\n- ${senders.join('\n- ')}`
}

function magazineSection(): string {
  const issues = magazineIssues.map((m) => `- ${m.title} (${m.publishDate})`)
  return `## Magazines (/magazine)\n${issues.join('\n')}`
}

function pagesSection(): string {
  return `## Website pages\n${PAGES.map(([path, what]) => `- ${path}: ${what}`).join('\n')}`
}

export function buildSiteKnowledge(): string {
  return [
    venueSection(),
    eventsSection(),
    committeeSection(),
    historySection(),
    goodwillSection(),
    magazineSection(),
    pagesSection(),
  ].join('\n\n')
}
