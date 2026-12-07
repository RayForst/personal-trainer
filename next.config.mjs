import { withPayload } from '@payloadcms/next/withPayload'

/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'standalone',
  // Деплой собирает проект локально в отдельный каталог (deploy/push.sh ставит
  // NEXT_DIST_DIR=.next-deploy), чтобы не затирать .next работающего dev-сервера.
  // На сервере переменная не задана — там сборка лежит в обычной .next.
  distDir: process.env.NEXT_DIST_DIR || '.next',
  // Линт гоняем локально (pnpm lint); на VPS-сборке он только ест время и память
  eslint: {
    ignoreDuringBuilds: true,
  },
  // Отключаем «потоковые» метаданные: на динамических страницах Next иначе
  // дописывает <link rel="manifest"> в <body>, а Chrome ищет манифест только
  // в <head> — и не предлагает установить приложение. Метаданные у нас
  // статичные, так что блокирующая вставка в <head> ничего не стоит.
  htmlLimitedBots: /.*/,
  // Базовые заголовки безопасности. HSTS браузер учитывает только по HTTPS,
  // локально по http он безвреден. Микрофон нужен ассистенту — разрешаем себе.
  async headers() {
    return [
      {
        source: '/(.*)',
        headers: [
          { key: 'X-Content-Type-Options', value: 'nosniff' },
          { key: 'X-Frame-Options', value: 'DENY' },
          { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
          { key: 'Permissions-Policy', value: 'camera=(), geolocation=(), microphone=(self), payment=()' },
          { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
        ],
      },
    ]
  },
  // Your Next.js config here
  webpack: (webpackConfig) => {
    webpackConfig.resolve.extensionAlias = {
      '.cjs': ['.cts', '.cjs'],
      '.js': ['.ts', '.tsx', '.js', '.jsx'],
      '.mjs': ['.mts', '.mjs'],
    }

    return webpackConfig
  },
}

export default withPayload(nextConfig, { devBundleServerPackages: false })
