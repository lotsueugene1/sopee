<script setup lang="ts">
import { Pause, Play, SkipBack, SkipForward, X } from 'lucide-vue-next'
import { LISTEN_RATES, type useListen } from '~/composables/useListen'

const { listen } = defineProps<{ listen: ReturnType<typeof useListen> }>()
const rates = LISTEN_RATES.map((r) => ({ value: String(r), label: `${r}×` }))
</script>

<template>
  <div class="pointer-events-none fixed inset-x-0 bottom-5 z-40 flex justify-center px-3 max-sm:bottom-3">
    <section aria-label="Listen" class="pointer-events-auto flex w-full max-w-[560px] flex-col gap-2.5 rounded-card bg-surface-card p-3 shadow-pop ring-[0.5px] ring-line-card" data-testid="listen-player">
      <UiMeter :value="listen.total.value ? (listen.index.value + 1) / listen.total.value : 0" label="Read so far" :text="`Sentence ${listen.index.value + 1} of ${listen.total.value}`" />
      <div class="flex min-w-0 items-center gap-1.5">
        <UiButton size="sm" variant="ghost" icon aria-label="Previous sentence" title="Previous sentence" :disabled="listen.index.value === 0" @click="listen.step(-1)"><SkipBack aria-hidden="true" /></UiButton>
        <UiButton size="sm" variant="primary" class="w-[84px] justify-center" :disabled="!listen.total.value" @click="listen.toggle()">
          <Pause v-if="listen.playing.value" aria-hidden="true" /><Play v-else aria-hidden="true" /> {{ listen.playing.value ? 'Pause' : 'Play' }}
        </UiButton>
        <UiButton size="sm" variant="ghost" icon aria-label="Next sentence" title="Next sentence" :disabled="listen.index.value >= listen.total.value - 1" @click="listen.step(1)"><SkipForward aria-hidden="true" /></UiButton>
        <UiPicker
          :model-value="[String(listen.rate.value)]" :options="rates" single variant="field" label="Speed" class="ml-1 w-[72px]! shrink-0"
          @update:model-value="(v) => v[0] && listen.setRate(Number(v[0]))"
        />
        <UiPicker
          v-if="listen.voiceOptions.value.length" :model-value="listen.voice.value ? [listen.voice.value.voiceURI] : []" :options="listen.voiceOptions.value" single variant="field" label="Voice"
          placeholder="Search voices" class="min-w-0 flex-1"
          @update:model-value="(v) => v[0] && listen.setVoice(v[0])"
        />
        <UiButton size="sm" variant="ghost" icon aria-label="Close Listen" title="Close" class="ml-auto shrink-0" @click="listen.close()"><X aria-hidden="true" /></UiButton>
      </div>
      <p v-if="listen.error.value" role="alert" class="text-[12.5px]/5 text-bad">{{ listen.error.value }}</p>
    </section>
  </div>
</template>
