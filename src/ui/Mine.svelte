<script lang="ts">
  let { closed = false, turn = 0 }: { closed?: boolean; turn?: number } = $props()
</script>

<!-- When closed, the arms and the hole go in and only a plain disc is left. The board grows out of it. -->
<svg viewBox="0 0 100 100" class={{ closed }} style:--turn="{turn * 60}deg" aria-hidden="true">
  <g class="arms">
    {#each [30, 90, 150] as a}
      <line x1="8" y1="50" x2="92" y2="50" transform="rotate({a} 50 50)" />
    {/each}
  </g>
  <circle class="body" cx="50" cy="50" r="30" />
  <circle class="hole" cx="50" cy="50" r="9" />
</svg>

<style>
  svg { width: 100%; height: 100%; display: block; overflow: visible; transform: rotate(var(--turn)); transition: transform 620ms cubic-bezier(0.3, 1.5, 0.5, 1); }
  .arms { stroke: var(--tile); stroke-width: 17; stroke-linecap: round; transform-origin: 50px 50px; transition: transform 380ms cubic-bezier(0.3, 1.6, 0.5, 1); }
  .body { fill: var(--tile); }
  .hole { fill: var(--bg); transform-origin: 50px 50px; transition: transform 380ms cubic-bezier(0.3, 1.6, 0.5, 1); }
  .closed .arms { transform: rotate(60deg) scale(0.4); transition: transform 200ms cubic-bezier(0.5, 0, 0.8, 0.4); }
  .closed .hole { transform: scale(0); transition: transform 200ms cubic-bezier(0.5, 0, 0.8, 0.4); }
</style>
