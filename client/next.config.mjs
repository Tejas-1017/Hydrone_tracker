import path from 'node:path';

// The /api rewrite keeps the auth cookie same-origin.
const apiUrl = process.env.API_URL || 'http://127.0.0.1:4000';

export default {
  // The dev badge would cover the signed-in name in the sidebar.
  devIndicators: false,
  turbopack: { root: path.join(import.meta.dirname, '..') },
  async rewrites() {
    return [{ source: '/api/:path*', destination: `${apiUrl}/api/:path*` }];
  },
};
