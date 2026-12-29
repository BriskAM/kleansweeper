<script lang="ts">
  import type { Snippet } from 'svelte'
  import { fade, fly } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import Icon from './Icon.svelte'
  let { title, calm, close, children }: { title: string; calm: boolean; close: () => void; children: Snippet } = $props()
  let dialog: HTMLElement
  $effect(() => {
    const before = document.activeElement as HTMLElement | null
    dialog.focus()
    return () => before?.focus?.()
  })
  function trap(e: KeyboardEvent) {
    if (e.key === 'Escape') close()
    if (e.key !== 'Tab') return
    const all = [...dialog.querySelectorAll<HTMLElement>('button, a, input:not([type=file])')]
    const edge = e.shiftKey ? all[0] : all[all.length - 1]
    if (document.activeElement === edge || document.activeElement === dialog) {
      e.preventDefault()
      ;(e.shiftKey ? all[all.length - 1] : all[0]).focus()
    }
  }
</script>

<div class="wrap">
  <button class="scrim" tabindex="-1" aria-label="Close" onclick={close} transition:fade={{ duration: calm ? 0 : 220 }}></button>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabindex="-1" bind:this={dialog} onkeydown={trap}
    transition:fly={{ y: calm ? 0 : 420, duration: calm ? 0 : 380, easing: cubicOut, opacity: 1 }}>
    <header><h2>{title}</h2><button class="round" onclick={close} aria-label="Close"><Icon name="close" size={20} /></button></header>
    <div class="body">{@render children()}</div>
  </div>
</div>

<style>
  .wrap { position: fixed; inset: 0; z-index: 10; display: grid; align-items: end; justify-items: center; overflow: hidden; }
  .scrim { position: absolute; inset: 0; border: 0; border-radius: 0; background: color-mix(in srgb, var(--bg) 45%, rgb(0 0 0 / 0.55)); }
  .sheet { position: relative; width: min(460px, 100%); max-height: 86dvh; display: flex; flex-direction: column; background: color-mix(in srgb, var(--bg) 93%, var(--fg)); border-radius: 28px 28px 0 0; outline: 0; padding-bottom: env(safe-area-inset-bottom); }
  .sheet::after { content: ''; position: absolute; top: 100%; left: 0; right: 0; height: 100px; background: inherit; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 18px 18px 8px 26px; }
  h2 { margin: 0; font-size: 22px; font-weight: 600; }
  .body { overflow-y: auto; padding: 4px 26px 28px; overscroll-behavior: contain; }
  @media (min-width: 700px) { .wrap { align-items: center; } .sheet { border-radius: 28px; } .sheet::after { display: none; } }
</style>
