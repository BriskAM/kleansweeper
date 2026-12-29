<script lang="ts" module>
  // Two layers on a 24 grid: a soft fill for the body and a firm line on top.
  const icons = {
    back: { line: 'M19.5 12H5.5M11.5 5.5 5 12l6.5 6.5' },
    close: { line: 'M6.5 6.5l11 11M17.5 6.5l-11 11' },
    plus: { line: 'M12 5v14M5 12h14' },
    minus: { line: 'M5 12h14' },
    fit: { fill: 'M8.5 8.5h7v7h-7z', line: 'M4 9V6a2 2 0 0 1 2-2h3M15 4h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M9 20H6a2 2 0 0 1-2-2v-3' },
    settings: { fill: 'M11.5 7.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6.5 16.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0', line: 'M3.5 7.5h8M17.5 7.5h3M3.5 16.5h3M12.5 16.5h8M11.5 7.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0M6.5 16.5a3 3 0 1 0 6 0a3 3 0 1 0-6 0' },
    stats: { fill: 'M3.5 13h5v7h-5zM9.5 4h5v16h-5zM15.5 9h5v11h-5z', line: 'M8.5 20v-5.5A1.5 1.5 0 0 0 7 13H5a1.5 1.5 0 0 0-1.5 1.5V20h17v-9.5A1.5 1.5 0 0 0 19 9h-3.5M8.5 20V5.5A1.5 1.5 0 0 1 10 4h4a1.5 1.5 0 0 1 1.5 1.5V20' },
    help: { fill: 'M12 3.5c5 0 8.5 3.3 8.5 7.7S17 19 12 19c-.9 0-1.7-.1-2.5-.3L5 20.5l.8-3.9c-1.5-1.4-2.3-3.3-2.3-5.4C3.5 6.8 7 3.5 12 3.5z', line: 'M12 3.5c5 0 8.5 3.3 8.5 7.7S17 19 12 19c-.9 0-1.7-.1-2.5-.3L5 20.5l.8-3.9c-1.5-1.4-2.3-3.3-2.3-5.4C3.5 6.8 7 3.5 12 3.5zM9.8 9.2a2.3 2.3 0 1 1 3.5 2c-.8.5-1.3.9-1.3 1.7M12 15.5v.1' },
    look: { fill: 'M12 3.2v17.6a6.8 6.8 0 0 1-6.8-6.8C5.2 10 8.8 7 12 3.2z', line: 'M12 3.2c3.2 3.8 6.8 6.8 6.8 10.8a6.8 6.8 0 0 1-13.6 0c0-4 3.6-7 6.8-10.8zM15.3 14.2a3.3 3.3 0 0 1-2.3 3' },
    bulb: { fill: 'M12 3a6.5 6.5 0 0 0-4 11.6c.8.7 1.2 1.4 1.2 2.4h5.6c0-1 .4-1.7 1.2-2.4A6.5 6.5 0 0 0 12 3z', line: 'M12 3a6.5 6.5 0 0 0-4 11.6c.8.7 1.2 1.4 1.2 2.4h5.6c0-1 .4-1.7 1.2-2.4A6.5 6.5 0 0 0 12 3zM10 20.7h4M12 17v-4.5l-1.7-1.7M12 12.5l1.7-1.7' },
    dig: { fill: 'M8.3 9.3l6.4 6.4c-1.6 3.4-5 5.2-10.5 4.8-.4-5.5 1-8.9 4.1-11.2z', line: 'M8.3 9.3l6.4 6.4c-1.6 3.4-5 5.2-10.5 4.8-.4-5.5 1-8.9 4.1-11.2zM10.5 13.5l8-8M16 3l5 5' },
    share: { fill: 'M3.6 12a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0-5.8 0M14.6 5.6a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0-5.8 0M14.6 18.4a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0-5.8 0', line: 'M3.6 12a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0-5.8 0M14.6 5.6a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0-5.8 0M14.6 18.4a2.9 2.9 0 1 0 5.8 0a2.9 2.9 0 1 0-5.8 0M9 10.6l6-3.5M9 13.4l6 3.5' },
    shuffle: { line: 'M3.5 7h3.2c1.6 0 3 .8 3.9 2.1l2.8 4.8c.9 1.3 2.3 2.1 3.9 2.1h3.2M3.5 17h3.2c1.6 0 3-.8 3.9-2.1l.4-.7M13.2 9.4l.2-.3C14.3 7.800 15.7 7 17.3 7h3.200M18 4.300 20.700 7 18 9.700M18 14.300 20.700 17 18 19.700' },
    pause: { line: 'M8.5 6v12M15.5 6v12' },
    clock: { fill: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0', line: 'M3.5 12a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0M12 7.5V12l3 2' },
  } satisfies Record<string, { line: string; fill?: string }>
  export type IconName = keyof typeof icons
</script>

<script lang="ts">
  let { name, size = 24 }: { name: IconName; size?: number } = $props()
  const icon: { line: string; fill?: string } = $derived(icons[name])
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  {#if icon.fill}<path d={icon.fill} fill="currentColor" stroke="none" opacity="0.28" />{/if}
  <path d={icon.line} />
</svg>
