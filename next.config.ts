import { resolve } from 'node:path';
import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';
import messages from './messages/uk.json';

const development = process.env.NODE_ENV === 'development';

const OFFER_FONT_FILES = ['./server/integrations/pdf/fonts/**/*'];

const OFFER_LETTER_FILES = [
  ...OFFER_FONT_FILES,
  './node_modules/.pnpm/@react-pdf+textkit*/node_modules/@react-pdf/hyphenate/{package.json,lib/index.js,lib/en-us.js}',
  './node_modules/.pnpm/node_modules/hyphen/{package.json,patterns/en-us.js}',
  './node_modules/.pnpm/pdfkit@*/node_modules/pdfkit/js/standard-fonts/{Helvetica*,chunks/*}.cjs',
];

const posix = (path: string) => path.replaceAll('\\', '/');

const INTL_MODULES =
  /node_modules\/(?:use-intl|next-intl|@formatjs|icu-minify)\//;

const APP_CORE_PACKAGES =
  /node_modules\/@tanstack\/(?:query-core\/build\/modern\/hydration|react-query\/build\/modern\/HydrationBoundary)\.js$/;

const APP_CORE_MODULES = new Set(
  [
    'components/ui/button.tsx',
    'lib/api-client.ts',
    'lib/utils.ts',
    'lib/class-merge.ts',
    'lib/query-keys.ts',
    'lib/denial-log.ts',
    'components/ui/avatar.tsx',
    'components/ui/skeleton.tsx',
    'components/ui/load-boundary.tsx',
  ].map((file) => posix(resolve(process.cwd(), file))),
);

const config: NextConfig = {
  poweredByHeader: false,
  pageExtensions: development
    ? ['dev.tsx', 'dev.ts', 'tsx', 'ts']
    : ['tsx', 'ts'],
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  env: {
    PERF_BUILD: process.env.PERF_BUILD === '1' ? '1' : '',
    APP_ERROR_TITLE: messages.errors.appErrorTitle,
    APP_ERROR_DESCRIPTION: messages.errors.appErrorDescription,
    APP_ERROR_RELOAD: messages.errors.appErrorReload,
  },
  reactStrictMode: true,
  experimental: {
    optimizePackageImports: ['radix-ui', '@tanstack/react-query'],
  },
  webpack(webpackConfig, { isServer, dev }) {
    if (!isServer && !dev) webpackConfig.output.hashDigestLength = 8;
    const splitChunks = webpackConfig.optimization.splitChunks;
    if (!isServer && !dev && typeof splitChunks === 'object')
      splitChunks.cacheGroups.intl = {
        name: 'intl',
        chunks: 'all',
        priority: 35,
        enforce: true,
        test: (module: { nameForCondition?: () => string | null }) =>
          INTL_MODULES.test(posix(module.nameForCondition?.() ?? '')),
      };
    if (!isServer && !dev && typeof splitChunks === 'object')
      splitChunks.cacheGroups.appCore = {
        name: 'app-core',
        chunks: 'all',
        priority: 30,
        enforce: true,
        test: (module: { nameForCondition?: () => string | null }) =>
          APP_CORE_MODULES.has(posix(module.nameForCondition?.() ?? '')) ||
          APP_CORE_PACKAGES.test(posix(module.nameForCondition?.() ?? '')),
      };
    return webpackConfig;
  },
  serverExternalPackages: ['pino', 'postgres', '@react-pdf/renderer'],
  outputFileTracingIncludes: {
    '/api/v1/applications/*/offer/versions': OFFER_FONT_FILES,
    '/api/v1/applications/*/offer/draft': OFFER_FONT_FILES,
    '/api/v1/applications/*/offer/letter': OFFER_LETTER_FILES,
    '/api/v1/applications/*/offer/letter-preview': OFFER_LETTER_FILES,
    '/api/v1/settings/offer-template': OFFER_LETTER_FILES,
    '/api/v1/settings/offer-template/preview': OFFER_LETTER_FILES,
  },
  async headers() {
    return [
      {
        source: '/:path*',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'Referrer-Policy', value: 'no-referrer' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
          {
            key: 'Strict-Transport-Security',
            value: 'max-age=31536000; includeSubDomains; preload',
          },
          {
            key: 'Permissions-Policy',
            value: 'camera=(), microphone=(), geolocation=()',
          },
        ],
      },
    ];
  },
};

export default createNextIntlPlugin({
  requestConfig: './lib/i18n/request.ts',
  experimental: development
    ? {}
    : {
        messages: {
          path: './messages',
          format: 'json',
          locales: 'infer',
          precompile: true,
        },
      },
})(config);
