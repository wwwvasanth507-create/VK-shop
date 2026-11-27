import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  transpilePackages: ['@vkshop/shared', '@vkshop/types', '@vkshop/config'],
};

export default nextConfig;
