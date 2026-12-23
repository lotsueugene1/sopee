import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import { THEME_BOOT_SCRIPT } from './app/config/theme'

export default defineNuxtConfig({
  compatibilityDate: '2026-12-01',
  devtools: { enabled: false },
  // A signed-in workspace: data loads in the browser under the user's session (row level
  // security), so pages render on the client. API routes still run on the server.
  ssr: false,
  modules: ['@nuxt/fonts'],
  css: ['~/assets/css/main.css'],

  fonts: {
    families: [
      { name: 'Geist', provider: 'google', weights: [400, 500, 600, 700] },
      { name: 'Geist Mono', provider: 'google', weights: [400, 500] },
    ],
  },

  vite: {
    plugins: [tailwindcss()],
    build: {
      // Two chunks are just over Vite's 500 kB default: ECharts (~538 kB) and Tiptap (~525 kB).
      // Both load only on demand (the edit dialog; a rendered chart), never on first paint,
      // so the default warning flags nothing actionable. Any new chunk past 560 kB still warns.
      chunkSizeWarningLimit: 560,
    },
  },

  // Amplify Gen 3 sets these for the build and the dev server; the browser
  // only gets them through runtimeConfig.public. Both are safe client-side.
  runtimeConfig: {
    slackSigningSecret: '',
    slackBotToken: '',
    workerFunctionName: '',
    approvalStateMachineArn: '',
    // The demo entrance (server/api/demo/enter.post.ts): visitors use this account without signing in.
    // NUXT_DEMO_PASSWORD is a secret; locally it's read from .secrets/demo-login.txt instead.
    demoEmail: 'lotsueugene@gmail.com',
    demoPassword: '',
    demoOrg: 'VECINTI',
    // Each visitor gets a private copy of the demo workspace (server/utils/demo-copies.ts), deleted
    // after demoCopyDays. NUXT_DEMO_COPIES=false makes visitors share the demo workspace again.
    demoCopies: true,
    demoCopyDays: 14,
    // Parts of the shared demo nobody can change (server/utils/demo.ts)
    demoLockedDecisions: '',
    demoLockIntegrations: false,
    public: {
      amplifyBackendUrl: process.env.AMPLIFY_BACKEND_URL ?? '',
      amplifyBackendPublishableKey: process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY ?? '',
      // NUXT_PUBLIC_DEMO=false turns the demo entrance off, so every visitor signs in again
      demo: true,
    },
  },

  nitro: {
    preset: '@aws-amplifygen3/adapter-nuxt/nitro.config',
  },
  // Stand-ins for Google and Notion, so connecting and importing run locally without their credentials. Never in a build.
  $development: {
    nitro: {
      handlers: [{ route: '/_standin/**', handler: fileURLToPath(new URL('./server/standin/index.ts', import.meta.url)) }],
    },
  },

  app: {
    head: {
      title: 'Sopee',
      htmlAttrs: { lang: 'en' },
      meta: [{ name: 'description', content: 'Turn workplace conversations into living business procedures.' }],
      // The Sopee mark. The .ico and the touch icon are for browsers and phones that don't use an
      // SVG icon (without them they show a plain letter instead).
      link: [
        { rel: 'icon', href: '/favicon.ico', sizes: '32x32' },
        { rel: 'icon', type: 'image/svg+xml', href: '/favicon.svg' },
        { rel: 'apple-touch-icon', href: '/apple-touch-icon.png' },
      ],
      // Applies the saved theme before first paint, so there is no flash
      script: [{ innerHTML: THEME_BOOT_SCRIPT, tagPosition: 'head' }],
    },
  },
})
