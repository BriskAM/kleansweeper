<script lang="ts">
  import type { Snippet } from 'svelte'
  import { fade } from 'svelte/transition'
  import { quartOut } from 'svelte/easing'
  import Icon from './Icon.svelte'
  let { title, calm, clear = false, close, children }: { title: string; clear?: boolean; calm: boolean; close: () => void; children: Snippet } = $props()
  let dialog: HTMLElement
  // Bottom sheet on phones. On wide screens a side panel, so the board stays in view.
  const wide = matchMedia('(min-width: 860px)').matches
  $effect(() => {
    const before = document.activeElement as HTMLElement | null
    // The panel starts off screen, and focus alone would scroll to it.
    dialog.focus({ preventScroll: true })
    return () => before?.focus?.()
  })
  /**
   * Slides in and out. It travels its own size plus the reach of its shadow, so nothing is
   * left on screen when it is removed. It leaves at speed: slowing down at the edge would
   * draw the eye to the last strip.
   */
  function slide(_: Element) {
    return ({ direction }: { direction: 'in' | 'out' } = { direction: 'in' }) => ({
      duration: calm ? 0 : direction === 'in' ? 460 : 270,
      easing: direction === 'in' ? quartOut : (n: number) => n * (1.4 - 0.4 * n),
      css: (_t: number, u: number) => `transform: translate${wide ? 'X' : 'Y'}(calc(var(--drag, 0px) * ${1 - u} + (100% + 64px) * ${u}))`,
    })
  }

  // Swipe down on the top of a bottom sheet to close it.
  let drag = $state(0)
  let grip: { id: number; y: number; at: number; speed: number } | null = null
  let held = $state(false)
  function down(e: PointerEvent) {
    if (wide || grip || (e.target as Element).closest('button')) return
    grip = { id: e.pointerId, y: e.clientY - drag, at: e.timeStamp, speed: 0 }
    held = true
    ;(e.currentTarget as Element).setPointerCapture(e.pointerId)
  }
  function move(e: PointerEvent) {
    if (grip?.id !== e.pointerId) return
    const to = e.clientY - grip.y
    const next = to > 0 ? to : to / 6
    const dt = e.timeStamp - grip.at
    if (dt > 0) grip.speed = grip.speed * 0.6 + ((next - drag) / dt) * 0.4
    grip.at = e.timeStamp
    drag = next
  }
  function up(e: PointerEvent) {
    if (grip?.id !== e.pointerId) return
    // A finger that rested before letting go is not a flick.
    const flick = e.timeStamp - grip.at < 80 && grip.speed > 0.5
    grip = null
    held = false
    if (e.type === 'pointerup' && drag > 8 && (flick || drag > dialog.offsetHeight * 0.3)) close()
    else drag = 0
  }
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
  <button class="scrim" tabindex="-1" aria-label="Close" onclick={close} transition:fade={{ duration: calm ? 0 : 260 }}></button>
  <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
  <div class={['sheet', { held }]} role="dialog" aria-modal="true" aria-label={title} tabindex="-1" bind:this={dialog} onkeydown={trap}
    style:--drag="{drag}px" transition:slide>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <header onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up}><h2>{title}</h2><button class="tool" onclick={close} aria-label="Close"><Icon name="close" size={20} /></button></header>
    <div class="body">{@render children()}</div>
  </div>
</div>

<style>
  .wrap { position: fixed; inset: 0; z-index: 10; display: grid; align-items: end; justify-items: center; overflow: hidden; overflow: clip; }
  .scrim { position: absolute; inset: 0; border: 0; border-radius: 0; background: rgb(0 0 0 / 0.42); }
  /* Colour choices show on the real board behind the sheet. */
  .clear .scrim { background: none; }
  .sheet { position: relative; width: min(520px, 100%); box-sizing: border-box; max-height: 84dvh; display: flex; flex-direction: column; background: var(--raise); border-radius: var(--r-l) var(--r-l) 0 0; outline: 0; padding-bottom: env(safe-area-inset-bottom); box-shadow: 0 0 32px rgb(0 0 0 / 0.16); }
  .clear .sheet { max-height: 62dvh; }
  .sheet { transform: translateY(var(--drag)); transition: transform 280ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  .sheet.held { transition: none; }
  header { position: relative; touch-action: none; user-select: none; -webkit-user-select: none; }
  header::before { content: ''; position: absolute; top: 6px; left: 50%; width: 36px; height: 4px; margin-left: -18px; border-radius: 2px; background: var(--line); }
  header { display: flex; align-items: center; justify-content: space-between; padding: 12px calc(var(--pad) - 11px) 0 var(--pad); }
  h2 { margin: 0; font-size: 19px; line-height: 1; font-weight: 700; letter-spacing: -0.02em; }
  .body { overflow-y: auto; padding: 4px var(--pad) var(--pad); overscroll-behavior: contain; }
  @media (min-width: 860px) {
    header::before { display: none; }
    header { touch-action: auto; }
    .wrap { grid-template-rows: minmax(0, 1fr); justify-items: end; align-items: stretch; padding: var(--g); }
    .sheet, .clear .sheet { width: 380px; max-height: 100%; border-radius: var(--r-l); }
  }
</style>
