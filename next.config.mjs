/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  reactStrictMode: true,
  images: { unoptimized: true },
  trailingSlash: true,
  poweredByHeader: false,
  // The whole app is client-side. Nothing here talks to a server.
  experimental: {},
};

export default nextConfig;
