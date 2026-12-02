/** @type {import('next').NextConfig} */
const nextConfig = {
  // LUMEN has no server code, so it builds to static files in out/ for any static host.
  // Security headers live in public/_headers (Cloudflare Pages format).
  output: 'export',
  devIndicators: false,
}

export default nextConfig
