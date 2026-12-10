<script setup lang="ts">
import { Check, Sparkles } from 'lucide-vue-next'

/*
 * The signed-out art: Sopee's loop in four beats, drawn with the app's own tokens so it follows
 * every theme and mode. A decision in chat → Sopee detects it → drafts the SOP change → the
 * right people approve and it publishes. Decorative; the caption says the same thing in words.
 */
</script>

<template>
  <aside class="sp-showcase relative flex-col justify-between overflow-hidden rounded-[14px] bg-surface-canvas px-10 py-10 ring-[0.5px] ring-line-card xl:px-14" aria-label="How Sopee works">
    <div class="sp-showcase-glow pointer-events-none absolute inset-0" aria-hidden="true" />
    <div class="sp-showcase-dots pointer-events-none absolute inset-0" aria-hidden="true" />

    <p class="relative flex items-center gap-1.5 text-[12px] font-medium text-ink-3"><Sparkles class="size-3.5 text-accent" aria-hidden="true" /> From conversation to procedure</p>

    <div class="relative mx-auto flex w-full max-w-[440px] flex-col items-stretch" aria-hidden="true">
      <!-- 1. the conversation -->
      <div class="sp-beat rounded-[12px] bg-surface-card p-3.5 shadow-card ring-[0.5px] ring-line-card" style="--d: 0ms">
        <div class="flex items-center gap-2 text-[11px] text-ink-4">
          <BrandLogo name="slack" :size="13" /> <span class="font-medium text-ink-3">#finance</span> <span>· 10:42</span>
        </div>
        <div class="mt-2 flex gap-2.5">
          <UiAvatar initials="PS" :size="26" />
          <div class="min-w-0">
            <p class="text-[12px] font-semibold text-ink-1">Priya Shah</p>
            <p class="mt-0.5 text-[13px]/5 text-ink-2">Agreed with Linda: annual plans get <span class="rounded bg-accent-soft px-1 text-ink-1">45 days</span> to request a refund, starting today.</p>
          </div>
        </div>
      </div>

      <div class="sp-link" style="--d: 260ms" />

      <!-- 2. detection -->
      <div class="sp-beat flex items-center gap-2 self-center rounded-full bg-surface-card py-1.5 pr-3 pl-1.5 text-[12px] shadow-chip ring-[0.5px] ring-line-card" style="--d: 380ms">
        <span class="grid size-5 place-items-center rounded-full bg-accent-soft"><BrandMark :size="14" /></span>
        <span class="font-medium text-ink-1">Decision detected</span>
        <span class="text-ink-4">· 94% sure · Customer Refund Policy</span>
      </div>

      <div class="sp-link" style="--d: 620ms" />

      <!-- 3. the proposed change -->
      <div class="sp-beat overflow-hidden rounded-[12px] bg-surface-card shadow-card ring-[0.5px] ring-line-card" style="--d: 740ms">
        <div class="flex items-center justify-between border-b-[0.5px] border-line px-3.5 py-2">
          <span class="text-[12px] font-semibold text-ink-1">§3.2 Refund window</span>
          <span class="text-[11px] text-ink-4">Proposed change</span>
        </div>
        <div class="px-3.5 py-2.5 font-mono text-[12px]/[20px]">
          <p class="rounded-[4px] bg-diff-del px-1.5 text-ink-2"><span class="text-bad select-none">− </span>Refunds are available within <span class="bg-diff-del-mark line-through decoration-bad/60">30 days</span> of purchase.</p>
          <p class="mt-1 rounded-[4px] bg-diff-add px-1.5 text-ink-2"><span class="text-ok select-none">+ </span>Refunds are available within <span class="bg-diff-add-mark">30 days</span> of purchase, or <span class="bg-diff-add-mark">45 days for annual plans</span>.</p>
        </div>
      </div>

      <div class="sp-link" style="--d: 980ms" />

      <!-- 4. approval and publish -->
      <div class="sp-beat flex items-center gap-3 self-center rounded-full bg-surface-card py-1.5 pr-3.5 pl-1.5 shadow-chip ring-[0.5px] ring-line-card" style="--d: 1100ms">
        <span class="flex -space-x-1">
          <span class="rounded-full bg-surface-card p-[2px]"><UiAvatar initials="LP" :size="22" /></span>
          <span class="relative -z-0 rounded-full bg-surface-card p-[2px]"><UiAvatar initials="AM" :size="22" /></span>
        </span>
        <span class="text-[12px] text-ink-2"><span class="font-medium text-ink-1">Approved</span> by Linda and Eugene</span>
        <span class="flex items-center gap-1 rounded-full bg-ok-soft px-2 py-0.5 text-[11px] font-medium text-ok"><Check class="size-3" aria-hidden="true" /> Published v8</span>
      </div>
    </div>

    <div class="relative max-w-[440px]">
      <h2 class="text-[20px]/7 font-semibold tracking-[-0.015em] text-balance text-ink-1">Decisions made in chat become approved procedures.</h2>
      <p class="mt-2 text-[14px]/[21px] text-pretty text-ink-3">Sopee spots the decision, drafts the SOP change with the conversation attached, and routes it to the people who sign off.</p>
    </div>
  </aside>
</template>

<style>
.sp-showcase-glow {
  background:
    radial-gradient(55% 45% at 78% 22%, color-mix(in oklab, var(--accent-from) 20%, transparent), transparent 70%),
    radial-gradient(50% 45% at 12% 88%, color-mix(in oklab, var(--accent-to) 16%, transparent), transparent 70%);
}
.sp-showcase-dots {
  background-image: radial-gradient(var(--line-strong) 1px, transparent 1px);
  background-size: 18px 18px;
  opacity: 0.55;
  mask-image: radial-gradient(ellipse 70% 60% at 50% 50%, black 10%, transparent 75%);
}
.sp-link {
  position: relative;
  align-self: center;
  width: 1px;
  height: 22px;
  background-image: linear-gradient(var(--accent-line) 50%, transparent 0);
  background-size: 1px 6px;
  animation: sp-rise 420ms cubic-bezier(0.2, 0.7, 0.2, 1) both, sp-flow 1.2s linear infinite;
  animation-delay: var(--d), 0s;
}
.sp-beat {
  animation: sp-rise 520ms cubic-bezier(0.2, 0.7, 0.2, 1) both;
  animation-delay: var(--d);
}
@keyframes sp-rise {
  from { opacity: 0; transform: translateY(8px); }
  to { opacity: 1; transform: none; }
}
@keyframes sp-flow {
  to { background-position: 0 12px; }
}
@media (prefers-reduced-motion: reduce) {
  .sp-beat, .sp-link { animation: none; }
}
</style>
