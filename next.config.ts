import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  experimental: {
    optimizePackageImports: ['motion', 'lucide-react'],
  },
  // The chatbot reads its knowledge base from disk at runtime; make sure the
  // markdown ships with the serverless function.
  outputFileTracingIncludes: {
    '/api/chat': ['./content/chatbot/**/*.md'],
  },
  images: {
    formats: ['image/avif', 'image/webp'],
  },
}

export default nextConfig
