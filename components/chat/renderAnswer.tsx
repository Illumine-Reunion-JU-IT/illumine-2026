import Link from 'next/link'
import type { ReactNode } from 'react'

/**
 * Renders a model answer as React nodes: **bold**, [text](url) links and bare
 * https:// URLs. Never uses innerHTML, so model output cannot inject markup.
 *
 * Only http(s) URLs and site-relative paths ("/events") become links. Links
 * to this site navigate client-side (next/link), so the chat stays open while
 * the page changes behind it; anything else opens in a new tab.
 */
/** Top-level site sections; a bare "/events/dj-night" in an answer becomes a link. */
const SITE_PATH =
  '\\/(?:events|about|magazine|alumni|update-record|contact-us|organising-committee)(?:\\/[a-z0-9-]+)*'

const TOKEN = new RegExp(
  [
    /\*\*([^*]+)\*\*/.source, // **bold**
    /\[([^\]]+)\]\(((?:https?:\/\/|\/)[^\s)]*)\)/.source, // [text](url)
    /(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"*])/.source, // bare URL
    `(?<![\\w/.])(${SITE_PATH})(?![\\w/-])`, // bare site path
  ].join('|'),
  'g',
)

const SITE_HOSTS = new Set(['illumine-ju-it.in', 'www.illumine-ju-it.in'])

function isInternal(href: string): boolean {
  if (href.startsWith('/')) return true
  try {
    const { host } = new URL(href)
    return SITE_HOSTS.has(host) || (typeof window !== 'undefined' && host === window.location.host)
  } catch {
    return false
  }
}

/** Same-site links become paths, so they also work on previews and localhost. */
function toPath(href: string): string {
  if (href.startsWith('/')) return href
  const url = new URL(href)
  return `${url.pathname}${url.search}${url.hash}`
}

export function renderAnswer(text: string): ReactNode[] {
  const out: ReactNode[] = []
  let last = 0
  let key = 0
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0
    if (index > last) out.push(text.slice(last, index))
    const [, bold, linkText, linkHref, bareUrl, barePath] = match
    if (bold) {
      out.push(<strong key={key++}>{bold}</strong>)
    } else {
      const href = linkHref ?? bareUrl ?? barePath
      const label = linkText ?? bareUrl ?? barePath
      const className = 'text-[#BEF3DF] underline underline-offset-2 hover:text-white'
      out.push(
        isInternal(href) ? (
          <Link key={key++} href={toPath(href)} className={className}>
            {label}
          </Link>
        ) : (
          <a key={key++} href={href} target="_blank" rel="noopener noreferrer" className={className}>
            {label}
          </a>
        ),
      )
    }
    last = index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
