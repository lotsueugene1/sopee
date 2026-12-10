import { defineConfig } from 'astro/config'
import tailwindcss from '@tailwindcss/vite'

// The Sopee landing page: one static page. The demo button opens the app (PUBLIC_APP_URL).
export default defineConfig({
  site: process.env.PUBLIC_SITE_URL || undefined,
  vite: { plugins: [tailwindcss()] },
  devToolbar: { enabled: false },
})
