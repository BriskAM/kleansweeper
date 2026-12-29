<script lang="ts">
  import type { Snippet } from 'svelte'
  import { fade, fly } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import Icon from './Icon.svelte'
  let { title, calm, clear = false, close, children }: { title: string; clear?: boolean; calm: boolean; close: () => void; children: Snippet } = $props()
  let dialog: HTMLElement
  // Bottom sheet on phones. On wide screens a side panel, so the board stays in view.
  const wide = matchMedia('(min-width: 860px)').matches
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

<div class={['wrap', { clear }]}>
  <button class="scrim" tabindex="-1" aria-label="Close" onclick={close} transition:fade={{ duration: calm ? 0 : 220 }}></button>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class="sheet" role="dialog" aria-modal="true" aria-label={title} tabindex="-1" bind:this={dialog} onkeydown={trap}
    transition:fly={{ x: wide && !calm ? '110%' : 0, y: wide || calm ? 0 : '100%', duration: calm ? 0 : 340, easing: cubicOut, opacity: 1 }}>
    <header><h2>{title}</h2><button class="tool" onclick={close} aria-label="Close"><Icon name="close" size={22} /></button></header>
    <div class="body">{@render children()}</div>
  </div>
</div>

<style>
  .wrap { position: fixed; inset: 0; z-index: 10; display: grid; align-items: end; justify-items: center; overflow: hidden; }
  .scrim { position: absolute; inset: 0; border: 0; border-radius: 0; background: rgb(0 0 0 / 0.42); }
  /* Colour choices show on the real board behind the sheet. */
  .clear .scrim { background: none; }
  .sheet { position: relative; width: min(520px, 100%); box-sizing: border-box; max-height: 84dvh; display: flex; flex-direction: column; background: var(--raise); border-radius: var(--r-l) var(--r-l) 0 0; outline: 0; padding-bottom: env(safe-area-inset-bottom); box-shadow: 0 0 44px rgb(0 0 0 / 0.24); }
  .clear .sheet { max-height: 62dvh; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 12px calc(var(--pad) - 12px) 4px var(--pad); }
  h2 { margin: 0; font-size: 24px; line-height: 1; font-weight: 800; letter-spacing: -0.02em; }
  .body { overflow-y: auto; padding: 4px var(--pad) var(--pad); overscroll-behavior: contain; }
  @media (min-width: 860px) {
    .wrap { justify-items: end; align-items: stretch; padding: var(--g); }
    .sheet, .clear .sheet { width: 420px; max-height: none; border-radius: var(--r-l); }
  }
</style>
