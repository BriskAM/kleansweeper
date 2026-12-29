<script lang="ts" module>
  const paths = {
    back: 'M15 5l-7 7 7 7',
    left: 'M14 6l-6 6 6 6',
    right: 'M10 6l6 6-6 6',
    close: 'M6 6l12 12M18 6L6 18',
    stats: 'M5 20v-7M12 20V4M19 20v-11',
    help: 'M9 9a3 3 0 1 1 4.2 2.7c-.8.4-1.2 1-1.2 2.1M12 17.6v.1M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0',
    settings: 'M4 7h9M19 7h1M4 17h1M11 17h9M16 4.5v5M8 14.5v5',
    bulb: 'M9.5 18h5M10.5 21h3M8.5 14.5a6 6 0 1 1 7 0c-.6.5-1 1-1 1.8H9.5c0-.8-.4-1.3-1-1.8',
    palette: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2-.700-1.5.200-3 2-3H18a3 3 0 0 0 3-3c0-5.5-4-10-9-10M7.5 11.5v.1M10 7.5v.1M15 7.5v.1',
  }
  export type IconName = keyof typeof paths
</script>

<script lang="ts">
  let { name, size = 24 }: { name: IconName; size?: number } = $props()
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
  <path d={paths[name]} />
</svg>
