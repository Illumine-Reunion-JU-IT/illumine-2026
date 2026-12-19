import type { ReactNode } from 'react'

/**
 * Renders a model answer as React nodes: **bold**, [text](https://...) links
 * and bare https:// URLs. Never uses innerHTML, so model output cannot inject
 * markup. Only http(s) links become anchors.
 */
const TOKEN =
  /\*\*([^*]+)\*\*|\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)|(https?:\/\/[^\s<>()]+[^\s<>().,;:!?'"])/g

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
      out.push(
        <a
          key={key++}
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          className="text-[#BEF3DF] hover:text-white underline underline-offset-2"
        >
          {linkText ?? bareUrl}
        </a>,
      )
    }
    last = index + match[0].length
  }
  if (last < text.length) out.push(text.slice(last))
  return out
}
