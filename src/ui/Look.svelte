<script lang="ts">
  import { FLAGS, MINES } from '../render/marks'
  import { contrast, hex, THEMES } from '../render/themes'
  import type { Settings } from '../state/store'
  import Glyph from './Glyph.svelte'
  let { settings = $bindable(), dark }: { settings: Settings; dark: boolean } = $props()
  const tone = $derived(dark ? 'dark' : 'light')
  const weak = $derived(contrast(hex(settings.own.bg), hex(settings.own.fg)) < 4.5 || contrast(hex(settings.own.bg), hex(settings.own.tile)) < 1.8)
  const parts = [['bg', 'Background'], ['tile', 'Tiles'], ['fg', 'Numbers']] as const
</script>

<div class="seg" role="radiogroup" aria-label="Light or dark" style:--n="3" style:--at={['auto', 'light', 'dark'].indexOf(settings.appearance)}>
  {#each [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as const as [id, name]}
    <button role="radio" aria-checked={settings.appearance === id} onclick={() => (settings.appearance = id)}>{name}</button>
  {/each}
</div>

<h3>Colours</h3>
<div class="themes">
  {#each THEMES as t (t.id)}
    <button class="swatch" aria-pressed={settings.theme === t.id} onclick={() => (settings.theme = t.id)} style:--b={t[tone].bg} style:--t={t[tone].tile} style:--f={t[tone].fg}>
      <span class="chip"><i></i><i></i><i>2</i><i></i></span>{t.name}
    </button>
  {/each}
  <button class="swatch" aria-pressed={settings.theme === 'own'} onclick={() => (settings.theme = 'own')} style:--b={settings.own.bg} style:--t={settings.own.tile} style:--f={settings.own.fg}>
    <span class="chip"><i></i><i></i><i>2</i><i></i></span>Yours
  </button>
</div>
{#if settings.theme === 'own'}
  <div class="own">
    {#each parts as [k, name]}<label><input type="color" value={settings.own[k]} oninput={(e) => (settings.own = { ...settings.own, [k]: e.currentTarget.value })} />{name}</label>{/each}
  </div>
  <p class="soft">{weak ? 'These colours are close together, so the board may be hard to read.' : 'Your colours stay the same in light and dark.'}</p>
{/if}

{#each [['mine', 'Mine', MINES], ['flag', 'Flag', FLAGS]] as const as [kind, title, list]}
  <h3>{title}</h3>
  <div class="marks" role="radiogroup" aria-label="{title} shape">
    {#each list as m (m.id)}
      <button role="radio" aria-checked={settings[kind] === m.id} aria-label={m.name} title={m.name} onclick={() => (settings[kind] = m.id)}><Glyph {kind} id={m.id} size={34} /></button>
    {/each}
  </div>
{/each}

<label class="row"><span><b>Coloured numbers</b><small>Give each number its own colour.</small></span><input type="checkbox" role="switch" bind:checked={settings.colourNumbers} /></label>

<style>
  .themes { display: grid; grid-template-columns: repeat(auto-fill, minmax(72px, 1fr)); gap: 12px 8px; }
  .swatch { border: 0; padding: 0; background: none; font-size: 14px; display: grid; justify-items: center; gap: 6px; }
  .chip { width: 62px; height: 62px; box-sizing: border-box; padding: 9px; display: grid; grid-template-columns: 1fr 1fr; gap: 0; background: var(--b); border-radius: var(--r-m); box-shadow: inset 0 0 0 1.5px var(--line); transition: transform var(--spring), box-shadow 200ms; }
  .chip i { background: var(--t); font-style: normal; font-size: 16px; font-weight: 650; display: grid; place-items: center; }
  .chip i:nth-child(1) { border-radius: 6px 0 0 6px; }
  .chip i:nth-child(1), .chip i:nth-child(2) { margin: 0 -0.5px 0 0; }
  .chip i:nth-child(1) { border-radius: 6px 0 0 6px; }
  .chip i:nth-child(2) { border-radius: 0 6px 0 0; }
  .chip i:nth-child(3) { background: none; color: var(--f); }
  .chip i:nth-child(4) { border-radius: 0 0 6px 6px; }
  .swatch[aria-pressed='true'] { font-weight: 650; }
  .swatch[aria-pressed='true'] .chip { box-shadow: 0 0 0 3px var(--fg); transform: scale(0.92); }
  .own { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 16px; }
  .own label { display: grid; gap: 6px; font-size: 14px; text-align: center; cursor: pointer; }
  .own input { width: 100%; height: 48px; padding: 0; border: 0; background: none; cursor: pointer; }
  .own input::-webkit-color-swatch-wrapper { padding: 0; }
  .own input::-webkit-color-swatch { border: 1.5px solid var(--line); border-radius: var(--r-m); }
  .marks { display: grid; grid-template-columns: repeat(6, 1fr); gap: 6px; }
  .marks button { aspect-ratio: 1; max-height: 64px; width: 100%; padding: 0; border: 0; background: var(--raise-2); border-radius: var(--r-m); display: grid; place-items: center; transition: background 200ms, color 200ms, transform var(--spring); }
  .marks button:active { transform: scale(0.88); }
  .marks button[aria-checked='true'] { background: var(--tile); color: var(--on-tile); }
</style>
