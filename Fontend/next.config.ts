import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  reactStrictMode: true,
  output: 'standalone',
  allowedDevOrigins: ['localhost', '*.localhost', '127.0.0.1'],
  experimental: {
    turbopackPluginRuntimeStrategy: 'forceWorkerThreads',
  },
};

export default nextConfig;
