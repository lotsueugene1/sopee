<script setup lang="ts">
import sky from '~/assets/media/auth-sky.webp'

/*
 * Signed-out pages (sign in, password reset, invitations, first workspace): the name over one
 * card, on the website's photograph. The picture is not a plain rectangle: its sky breaks up
 * into printed dots and thins out into the page, the way a picture is screened onto paper. Pages
 * render their own heading (AuthHeading) and form inside the card; this layout owns the backdrop,
 * the name, the card (frosted glass, so the picture shows through it) and the footer.
 */
const year = new Date().getFullYear()

// Someone on these pages can't reach the Light/Dark setting, so they follow the computer's
// setting; the person's own choice comes back when they move on into the app.
const { followSystem } = useTheme()
followSystem(true)
onBeforeUnmount(() => followSystem(false))
</script>

<template>
  <div class="sp-auth relative isolate flex min-h-dvh flex-col items-center px-4 text-ink-1 antialiased">
    <!-- The picture stays put if a short window has to scroll -->
    <img :src="sky" alt="" class="fixed inset-0 -z-10 size-full object-cover object-top" fetchpriority="high">

    <div class="flex w-full max-w-[420px] flex-1 flex-col justify-center gap-5 py-6">
      <NuxtLink to="/" class="sp-auth-on-sky self-center rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring" aria-label="Sopee home">
        <BrandWordmark :size="34" />
      </NuxtLink>

      <main class="sp-auth-card px-6 py-8 sm:px-9">
        <slot />
      </main>
    </div>

    <footer class="sp-auth-on-ridge pb-6 text-[12px]/[14px]">© {{ year }} Sopee</footer>
  </div>
</template>

<style>
/* The photograph is a daylight scene in every theme, so the paper it dissolves into and the
   words that sit on it keep one colour each: ink on the paper at the top, white on the dark
   ridges at the bottom. Only the card follows the theme. */
.sp-auth {
  background: #f7f7f7;
}
.sp-auth-on-sky {
  color: #151515;
}
.sp-auth-on-ridge {
  color: rgb(255 255 255 / 0.8);
}
.sp-auth-card {
  border: 0.5px solid var(--line-card);
  border-radius: 16px;
  background: var(--surface-card);
  box-shadow:
    0 28px 56px -16px rgb(14 34 84 / 0.42),
    0 2px 6px rgb(14 34 84 / 0.14);
}
/* Frosted glass: the mountains show through the card, blurred. Where the browser can't blur what
   is behind an element, or the person has asked for less transparency, the card stays solid. */
@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .sp-auth-card {
    border-color: rgb(255 255 255 / 0.55);
    background: color-mix(in oklab, var(--surface-card) 72%, transparent);
    -webkit-backdrop-filter: blur(22px) saturate(1.5);
    backdrop-filter: blur(22px) saturate(1.5);
  }
  /* A dark card over a bright picture needs to be less see-through, or its grey text goes faint */
  .dark .sp-auth-card {
    border-color: rgb(255 255 255 / 0.14);
    background: color-mix(in oklab, var(--surface-card) 88%, transparent);
  }
  @media (prefers-reduced-transparency: reduce) {
    .sp-auth-card {
      border-color: var(--line-card);
      background: var(--surface-card);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }
}

/* Roomier controls than inside the app, where space is tight */
.sp-auth .sp-field {
  height: 40px;
  border-radius: 8px;
  font-size: 14px;
  padding-inline: 12px;
}
.sp-auth .sp-auth-label {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  line-height: 16px;
  font-weight: 600;
  color: var(--ink-1);
}
.sp-auth .sp-field[aria-invalid='true'] {
  border-color: var(--bad);
  box-shadow: 0 0 0 3px var(--bad-soft);
}
.sp-auth .sp-btn:not(.sp-btn-sm) {
  height: 40px;
  border-radius: 8px;
  font-size: 14px;
}
/* The one button that matters on the page: the app's blue, with an edge you can press */
.sp-auth .sp-btn-primary:not(.sp-btn-sm) {
  height: 44px;
  font-size: 15px;
  font-weight: 600;
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 0.2),
    0 3px 0 color-mix(in oklab, var(--accent-to) 70%, black);
  transition: translate 80ms ease, box-shadow 80ms ease, background 150ms ease;
}
.sp-auth .sp-btn-primary:not(.sp-btn-sm):active:not(:disabled) {
  translate: 0 2px;
  box-shadow:
    inset 0 1px 0 rgb(255 255 255 / 0.2),
    0 1px 0 color-mix(in oklab, var(--accent-to) 70%, black);
}
/* The line under the form: where to go if this isn't the page you need */
.sp-auth-foot {
  margin-top: 28px;
  padding-top: 20px;
  border-top: 1px dashed var(--line-strong);
  text-align: center;
  font-size: 13px;
  color: var(--ink-3);
}
.sp-auth-foot a,
.sp-auth-foot button {
  font-weight: 600;
  color: var(--ink-1);
}
.sp-auth-foot a:hover,
.sp-auth-foot button:hover {
  text-decoration: underline;
  text-underline-offset: 3px;
}
.sp-shake {
  animation: sp-shake 0.32s ease-in-out;
}
@keyframes sp-shake {
  20% { transform: translateX(-5px); }
  40% { transform: translateX(5px); }
  60% { transform: translateX(-3px); }
  80% { transform: translateX(2px); }
}
@media (prefers-reduced-motion: reduce) {
  .sp-shake { animation: none; }
}
</style>
