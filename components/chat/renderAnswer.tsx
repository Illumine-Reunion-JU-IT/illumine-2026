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
const TOKEN =
  /\*\*([^*]+)\*\*|\[([^\]]+)\]\(((?:https?:\/\/|\/)[^\s)]*)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"*])/g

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
    const [, bold, linkText, linkHref, bareUrl] = match
    if (bold) {
      out.push(<strong key={key++}>{bold}</strong>)
    } else {
      const href = linkHref ?? bareUrl
      const label = linkText ?? bareUrl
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
