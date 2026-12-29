<script lang="ts">
  import { FLAGS, MINES, pick } from '../render/marks'
  let { kind, id, size = 24 }: { kind: 'mine' | 'flag'; id: string; size?: number | string } = $props()
</script>

<svg width={size} height={size} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d={pick(kind === 'mine' ? MINES : FLAGS, id).path} /></svg>
