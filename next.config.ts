import type {NextConfig} from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['pdf-parse', 'pg'],
  experimental: { cpus: 3 },
  async headers() {
    return ['/sw.js', '/manifest.json'].map(source => ({
      source, headers: [{ key: 'Cache-Control', value: 'no-cache, must-revalidate' }],
    }));
  },
  images: {
    remotePatterns: [
      {
        protocol: 'https',
        hostname: 'placehold.co',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'images.unsplash.com',
        port: '',
        pathname: '/**',
      },
      {
        protocol: 'https',
        hostname: 'picsum.photos',
        port: '',
        pathname: '/**',
      },
    ],
  },
};

export default nextConfig;
