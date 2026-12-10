<script setup lang="ts">
/*
 * Signed-out pages (sign in, password reset, invitations, first workspace): a framed page with
 * the form on the left and a picture of what Sopee does on the right. Pages render their own
 * heading (AuthHeading) and form; this layout owns the frame, logo and footer.
 */
const year = new Date().getFullYear()
</script>

<template>
  <div class="sp-auth flex min-h-dvh bg-surface-rail p-1.5 text-ink-1 antialiased">
    <div class="flex min-w-0 flex-1 flex-col items-center justify-between gap-10 py-10 lg:py-14">
      <NuxtLink to="/" class="flex items-center gap-2 rounded-md text-ink-1 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-ring" aria-label="Sopee home">
        <BrandWordmark :size="26" />
      </NuxtLink>

      <main class="w-full max-w-[392px] px-6">
        <slot />
      </main>

      <footer class="text-[12px]/[14px] text-ink-4">© {{ year }} Sopee</footer>
    </div>

    <AuthShowcase class="hidden lg:flex lg:w-[50%] xl:w-[54%]" />
  </div>
</template>

<style>
/* Compact, quiet controls on signed-out pages: 36px fields and an ink primary button */
.sp-auth .sp-field {
  height: 36px;
  border-radius: 8px;
  font-size: 14px;
  padding-inline: 12px;
}
.sp-auth .sp-auth-label {
  display: block;
  margin-bottom: 6px;
  font-size: 13px;
  line-height: 16px;
  font-weight: 500;
  color: var(--ink-2);
}
.sp-auth .sp-field[aria-invalid='true'] {
  border-color: var(--bad);
  box-shadow: 0 0 0 3px var(--bad-soft);
}
.sp-auth .sp-btn:not(.sp-btn-sm) {
  height: 36px;
  border-radius: 8px;
  font-size: 14px;
}
.sp-auth .sp-btn-primary {
  color: var(--surface-app);
  background: var(--ink-1);
  box-shadow: none;
  font-weight: 500;
}
.sp-auth .sp-btn-primary:hover:not(:disabled) {
  background: color-mix(in oklab, var(--ink-1) 86%, var(--surface-app));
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
