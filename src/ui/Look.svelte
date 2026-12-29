<script lang="ts">
  import { FLAGS, MINES } from '../render/marks'
  import { contrast, hex, THEMES } from '../render/themes'
  import type { Settings } from '../state/store'
  import Glyph from './Glyph.svelte'
  let { settings = $bindable(), dark }: { settings: Settings; dark: boolean } = $props()
  const tone = $derived(dark ? 'dark' : 'light')
  const weak = $derived(contrast(hex(settings.own.bg), hex(settings.own.fg)) < 4.5 || contrast(hex(settings.own.bg), hex(settings.own.tile)) < 1.8)
  const parts = [['bg', 'Background'], ['tile', 'Tiles'], ['fg', 'Numbers']] as const
  const corners = [[0, 'Square'], [0.1, 'Slight'], [0.22, 'Round'], [0.36, 'Extra']] as const
  // The swatches use the chosen corners too, so they show what the board will look like.
  const shape = $derived.by(() => {
    const r = 22 * settings.corners
    const a = (sweep: number, x: number, y: number) => `a${r} ${r} 0 0 ${sweep} ${x * r} ${y * r}`
    return `M${10 + r} 10H${54 - r}${a(1, 1, 1)}V${54 - r}${a(1, -1, 1)}H${32 + r}${a(1, -1, -1)}V${32 + r}${a(0, -1, -1)}H${10 + r}${a(1, -1, -1)}V${10 + r}${a(1, 1, -1)}z`
  })
</script>

{#snippet chip()}
  <!-- A tiny board: tiles with a carved corner and one number. -->
  <svg class="chip" viewBox="0 0 64 64" aria-hidden="true">
    <rect class="b" width="64" height="64" rx="12" />
    <path class="t" d={shape} />
    <text class="n" x="20" y="49" text-anchor="middle">2</text>
  </svg>
{/snippet}

<div class="seg" role="radiogroup" aria-label="Light or dark" style:--n="3" style:--at={['auto', 'light', 'dark'].indexOf(settings.appearance)}>
  {#each [['auto', 'Auto'], ['light', 'Light'], ['dark', 'Dark']] as const as [id, name]}
    <button role="radio" aria-checked={settings.appearance === id} onclick={() => (settings.appearance = id)}>{name}</button>
  {/each}
</div>

<h3>Colours</h3>
<div class="themes">
  {#each THEMES as t (t.id)}
    <button class="swatch" aria-pressed={settings.theme === t.id} onclick={() => (settings.theme = t.id)} style:--b={t[tone].bg} style:--t={t[tone].tile} style:--f={t[tone].fg}>
      {@render chip()}{t.name}
    </button>
  {/each}
  <button class="swatch" aria-pressed={settings.theme === 'own'} onclick={() => (settings.theme = 'own')} style:--b={settings.own.bg} style:--t={settings.own.tile} style:--f={settings.own.fg}>
    {@render chip()}Yours
  </button>
</div>
{#if settings.theme === 'own'}
  <div class="own">
    {#each parts as [k, name]}<label><input type="color" value={settings.own[k]} oninput={(e) => (settings.own = { ...settings.own, [k]: e.currentTarget.value })} />{name}</label>{/each}
  </div>
  <p class="soft">{weak ? 'These colours are close together, so the board may be hard to read.' : 'Your colours stay the same in light and dark.'}</p>
{/if}

<h3>Corners</h3>
<div class="seg" role="radiogroup" aria-label="Board corners" style:--n="4" style:--at={corners.findIndex(([v]) => v === settings.corners)}>
  {#each corners as [v, name]}
    <button role="radio" aria-checked={settings.corners === v} onclick={() => (settings.corners = v)}>{name}</button>
  {/each}
</div>

{#each [['mine', 'Mine', MINES], ['flag', 'Flag', FLAGS]] as const as [kind, title, list]}
  <h3>{title}</h3>
  <div class="marks" role="radiogroup" aria-label="{title} shape">
    {#each list as m (m.id)}
      <button role="radio" aria-checked={settings[kind] === m.id} aria-label={m.name} title={m.name} onclick={() => (settings[kind] = m.id)}><Glyph {kind} id={m.id} size={26} /></button>
    {/each}
  </div>
{/each}

<label class="row"><span><b>Grid lines</b><small>Short lines between cleared cells. Off shows small dots.</small></span><input type="checkbox" role="switch" bind:checked={settings.gridLines} /></label>
<label class="row"><span><b>Coloured numbers</b><small>Give each number its own colour.</small></span><input type="checkbox" role="switch" bind:checked={settings.colourNumbers} /></label>

<style>
  .themes { display: grid; grid-template-columns: repeat(6, minmax(0, 48px)); justify-content: space-between; gap: 14px 6px; }
  .swatch { border: 0; padding: 0; justify-items: center; background: none; font-size: 12px; line-height: 1.2; display: grid; gap: 6px; }
  .chip { width: 100%; height: auto; aspect-ratio: 1; border-radius: var(--r-m); transition: box-shadow 200ms; }
  .b, .t { transition: fill 400ms cubic-bezier(0.3, 0.6, 0.6, 1); }
  /* Like all text, the number swaps quickly halfway, so it never fades into its tile. */
  .n { transition: fill 40ms 100ms; }
  .b { fill: var(--b); }
  .t { fill: var(--t); }
  .n { fill: var(--f); font-size: 18px; font-weight: 700; }
  .swatch[aria-pressed='true'] { font-weight: 600; }
  .swatch[aria-pressed='true'] .chip { box-shadow: 0 0 0 2px var(--raise), 0 0 0 4px var(--fg); }
  .own { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; margin: 20px 0 12px; }
  .own label { display: grid; gap: 6px; font-size: 14px; text-align: center; cursor: pointer; }
  .own input { width: 100%; height: var(--h); padding: 0; border: 0; background: none; cursor: pointer; }
  .own input::-webkit-color-swatch-wrapper { padding: 0; }
  .own input::-webkit-color-swatch { border: 1.5px solid var(--line); border-radius: var(--r-m); }
  .marks + :global(.row) { margin-top: 14px; }
  .marks { display: grid; grid-template-columns: repeat(6, 1fr); gap: 8px; }
  .marks button { height: var(--h); width: 100%; padding: 0; border: 0; background: var(--raise-2); border-radius: var(--r-m); display: grid; place-items: center; transition: background 200ms, color 200ms, transform var(--spring); }
  .marks button:active { transform: scale(0.88); }
  .marks button[aria-checked='true'] { background: var(--tile); color: var(--on-tile); }
</style>
