import type { Metadata } from 'next'
import { SciFiLink } from '@/components/ui/SciFiButton'

export const metadata: Metadata = {
  title: 'Coming soon',
  robots: { index: false },
}

export default function ComingSoon() {
  return (
    <section className="flex min-h-dvh items-center justify-center px-6 text-center">
      <div className="max-w-md">
        <p className="text-accent mb-3 font-mono text-xs tracking-[0.4em] uppercase">
          IN PROGRESS // STANDBY
        </p>
        <h1 className="font-display text-ink text-3xl font-bold">Coming soon</h1>
        <p className="text-muted mt-3 text-sm">
          This part of the site is still being built. Check back closer to the reunion.
        </p>
        <div className="mt-8 flex justify-center">
          <SciFiLink href="/">Return home</SciFiLink>
        </div>
      </div>
    </section>
  )
}
