import 'server-only'
import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { buildSiteKnowledge } from './siteKnowledge'

/**
 * The chatbot's knowledge, from two sources:
 *  - WEBSITE DATA: built from data/*.ts (siteKnowledge.ts). Authoritative,
 *    and always in step with what the pages show.
 *  - NOTES: `content/chatbot/*.md`, for anything the site doesn't cover
 *    (FAQs, registration details, policies).
 *
 * The whole corpus goes into the system prompt on every request. Groq has no
 * embeddings endpoint, and the corpus is a few thousand tokens, so retrieval
 * would add moving parts without improving answers. Revisit once it grows past
 * roughly 15–20 documents (see content/chatbot/README.md).
 *
 * Frontmatter: `title` is used as the section heading. `type: index` or
 * `retrieval: false` excludes a file (a table of contents that name-drops every
 * topic only crowds out the documents with answers).
 */

export const KNOWLEDGE_DIR = path.join(process.cwd(), 'content', 'chatbot')

type Doc = { file: string; title: string; body: string }

function parseFrontmatter(raw: string): { meta: Record<string, string>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw)
  if (!match) return { meta: {}, body: raw }
  const meta: Record<string, string> = {}
  for (const line of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z_][\w-]*)\s*:\s*(.*)$/.exec(line)
    if (kv) meta[kv[1].toLowerCase()] = kv[2].trim().replace(/^['"]|['"]$/g, '')
  }
  return { meta, body: raw.slice(match[0].length) }
}

/**
 * Relative links (`[Schedule](./schedule.md)`) point at files on the server.
 * The model copies links into answers, so keep only the link text. Absolute
 * http(s) links are real and are preserved.
 */
function stripRelativeLinks(body: string): string {
  return body.replace(/\[([^\]]+)\]\((?!https?:\/\/|mailto:)[^)]*\)/g, '$1')
}

async function loadDocs(): Promise<Doc[]> {
  const files = (await readdir(KNOWLEDGE_DIR))
    .filter((f) => f.endsWith('.md') && f.toLowerCase() !== 'readme.md')
    .sort()

  const docs: Doc[] = []
  for (const file of files) {
    const raw = await readFile(path.join(KNOWLEDGE_DIR, file), 'utf8')
    const { meta, body } = parseFrontmatter(raw)
    if (meta.type === 'index' || meta.retrieval === 'false') continue
    docs.push({
      file,
      title: meta.title || file.replace(/\.md$/, ''),
      body: stripRelativeLinks(body).trim(),
    })
  }
  return docs
}

export type Knowledge = { site: string; notes: string }

let cached: Promise<Knowledge> | null = null

/** Both knowledge sources as prompt blocks. Built once per server instance. */
export function getKnowledge(): Promise<Knowledge> {
  // In development, rebuild on every request so edits show up without a restart.
  if (!cached || process.env.NODE_ENV === 'development') {
    cached = loadDocs()
      .then((docs) => ({
        site: buildSiteKnowledge(),
        notes: docs.map((d) => `## ${d.title}\n\n${d.body}`).join('\n\n---\n\n'),
      }))
      .catch((err) => {
        cached = null
        throw err
      })
  }
  return cached
}
