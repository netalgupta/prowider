/** @type {import('next').NextConfig} */
const nextConfig = {
  // Tell Next.js to bundle @prisma/client on the server side
  // (moved from experimental.serverComponentsExternalPackages in Next 14.2)
  serverExternalPackages: ['@prisma/client', 'prisma'],
};

export default nextConfig;
