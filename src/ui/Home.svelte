<script lang="ts">
  import { cubicOut } from 'svelte/easing'
  import { scale } from 'svelte/transition'
  import { amount, hints, reward } from '../state/economy'
  import { LEVELS, maxMines, UNUSUAL, type Level, type LevelId } from '../state/levels'
  import type { Daily, Sessions, Settings } from '../state/store'
  import { artOf } from './art'
  import Glyph from './Glyph.svelte'
  import Icon from './Icon.svelte'

  export type SheetName = 'look' | 'stats' | 'settings' | 'help'
  let { settings = $bindable(), level, sessions, daily, dailyDone, shuffle, wallet, score, away, clock, play, share, open }: {
    settings: Settings
    level: Level
    sessions: Sessions
    daily: Daily | null
    dailyDone: boolean
    /** Pick another shape for the next irregular board. */
    shuffle: () => void
    wallet: number
    /** Practice puzzles solved, of how many. */
    score: { done: number; total: number }
    away: boolean
    clock: (s: number) => string
    play: (fresh: boolean) => void
    share: () => void
    open: (s: SheetName) => void
  } = $props()

  let sure = $state(false)
  /** One line on the menu. All unusual boards share one. */
  type Row = LevelId | 'unusual' | 'practice'
  const rowOf = (id: Settings['level']): Row => (UNUSUAL.includes(id as LevelId) ? 'unusual' : id)
  const row = $derived(rowOf(settings.level))
  const plain = LEVELS.filter((l) => !UNUSUAL.includes(l.id))
  const rows = $derived<{ id: Row; name: string; mines: number }[]>([
    ...(sessions.shared ? [{ id: 'shared' as const, name: 'Shared board', mines: sessions.shared.board.mines }] : []),
    ...plain.slice(0, 4), { id: 'unusual', name: 'Unusual', mines: 0 }, ...plain.slice(4), { id: 'practice', name: 'Practice', mines: 0 },
  ])
  /** The paused game of a line. The line of unusual boards shows the kind that was looked at last. */
  const saved = (id: Row) => (id === 'practice' ? undefined : sessions[id === 'unusual' ? settings.unusual : id])
  const session = $derived(settings.level === 'practice' ? undefined : sessions[settings.level])
  const pay = $derived(reward(level.id, level))
  $effect(() => {
    void settings.level
    void away
    sure = false
  })

  const side = (l: { id: Row; mines: number }) =>
    l.id === 'custom' ? '' : l.id === 'unusual' ? 'Four kinds' : l.id === 'practice' ? `${score.done} of ${score.total}` : l.id === 'daily' ? (dailyDone ? 'Cleared today' : 'One a day') : `${l.mines} mines`
  const kinds: [LevelId, string][] = [['irregular', 'Shapes'], ['hex', 'Hexagons'], ['torus', 'Endless'], ['mobius', 'Möbius']]
  const titles: Partial<Record<LevelId, string>> = { hex: 'Every cell touches six', torus: 'Opposite edges touch', mobius: 'The sides touch with a twist' }
  const about = $derived.by(() => {
    if (level.id === 'daily' && dailyDone && !session) return `Cleared in ${clock(daily!.seconds)}. ${daily!.streak > 1 ? `${daily!.streak} days in a row` : 'New board tomorrow'}`
    if (session && level.id !== 'shared') return `Saved at ${clock(session.seconds)}`
    if (level.id === 'daily') return `Clear it to earn ${hints(pay)}`
    return pay ? `Win to earn ${hints(pay)}` : level.id === 'shared' ? 'Someone sent you this one' : 'Too small or too open to earn hints'
  })

  /** What the open card says. A closing card keeps its last words until it has faded. */
  const now = $derived(settings.level === 'practice'
    ? { title: 'Find the cell that has to be safe', about: score.done < score.total ? `${score.done} of ${score.total} puzzles solved` : 'All solved. New ones never run out', art: null }
    : { title: `${titles[level.id] ?? level.shape ?? `${level.w} by ${level.h}`}, ${level.mines} mines`, about, art: artOf(level) })
  const seen: Record<string, typeof now> = $state({})
  $effect(() => {
    seen[row] = now
  })

  const says = (id: Row) => (row === id ? now : seen[id])

  function select(id: Row) {
    settings.level = id === 'unusual' ? settings.unusual : id
  }
  function choose(id: LevelId) {
    settings.level = settings.unusual = id
  }
  // A card that opens low on a small screen would hide its own Play button, so the page moves along as it grows.
  let main: HTMLElement
  let first = true
  $effect(() => {
    void row
    if (first) return void (first = false)
    const end = performance.now() + 500
    let raf = requestAnimationFrame(function follow() {
      const b = main.querySelector('.on')!.getBoundingClientRect()
      const over = Math.min(b.bottom + 16 - main.clientHeight, b.top - 16)
      if (over > 0) main.scrollTop += over
      if (performance.now() < end) raf = requestAnimationFrame(follow)
    })
    return () => cancelAnimationFrame(raf)
  })
  function custom(field: 'w' | 'h' | 'mines', v: number) {
    const c = { ...settings.custom, [field]: v }
    c.mines = Math.min(c.mines, maxMines(c.w, c.h))
    settings.custom = c
  }
  function fresh() {
    if (session && !sure) sure = true
    else play(true)
  }
  /** A button that comes or goes next to Play, which grows into the room. */
  const widen = (_: Element) => ({ duration: document.documentElement.classList.contains('calm') ? 0 : 220, easing: cubicOut, css: (t: number) => `width: calc(var(--h) * ${t}); margin-left: ${-8 * (1 - t)}px; opacity: ${t}; overflow: hidden` })
  const links: [SheetName, string][] = [['look', 'Look'], ['stats', 'Stats'], ['settings', 'Settings'], ['help', 'Help']]
</script>

<main class={{ away }} bind:this={main} inert={away}>
  <div class="page">
    <header>
      <h1>Klean<br />Sweeper</h1>
      <button class="wallet" onclick={() => open('help')} aria-label={settings.freeHints ? 'Unlimited hints' : `You have ${hints(wallet)}. How hints work`}>
        <Icon name="bulb" size={20} /><b>{settings.freeHints ? '∞' : amount(wallet)}</b>
      </button>
    </header>

    <div class="levels">
      {#each rows as l (l.id)}
        <section class={['level', { on: row === l.id }]}>
          <div class="face"></div>
          <button class="head" onclick={() => select(l.id)} aria-expanded={row === l.id}>
            <span class="name">{l.name}</span>
            <span class="side">{#if saved(l.id)}<Icon name="pause" size={18} />{clock(saved(l.id)!.seconds)}{:else}{side(l)}{/if}</span>
          </button>
          <span class="art">{#if says(l.id)?.art}{#key says(l.id)!.art!.d}<svg in:scale={{ start: 0.9, duration: 220 }} width="100%" height="100%" viewBox="0 0 {says(l.id)!.art!.w} {says(l.id)!.art!.h}" aria-hidden="true"><path d={says(l.id)!.art!.d} fill="currentColor" /></svg>{/key}{:else}<Glyph kind={l.id === 'practice' ? 'flag' : 'mine'} id={l.id === 'practice' ? settings.flag : settings.mine} size="100%" />{/if}</span>
          <div class="fold" inert={row !== l.id}>
            <div class="inner">
              <p>{says(l.id)?.title}<br />{says(l.id)?.about}</p>
              {#if l.id === 'unusual'}
                <div class="seg kinds" role="radiogroup" aria-label="Kind of board" style:--n="4" style:--at={kinds.findIndex(([k]) => k === settings.unusual)}>
                  {#each kinds as [k, name]}<button role="radio" aria-checked={settings.unusual === k} onclick={() => choose(k)}>{name}</button>{/each}
                  <div class="ink" aria-hidden="true">{#each kinds as [k, name] (k)}<span>{name}</span>{/each}</div>
                </div>
              {/if}
              {#if l.id === 'custom'}
                <div class="sliders">
                  {#each [['w', 'Width', 6, 40], ['h', 'Height', 6, 40], ['mines', 'Mines', 4, maxMines(settings.custom.w, settings.custom.h)]] as const as [f, name, min, max]}
                    <label><span>{name}</span><input type="range" {min} {max} value={settings.custom[f]} style:--fill="{((settings.custom[f] - min) / (max - min)) * 100}%" oninput={(e) => custom(f, +e.currentTarget.value)} /><b>{settings.custom[f]}</b></label>
                  {/each}
                </div>
              {/if}
              <div class="go">
                {#if saved(l.id)}
                  <button class="main" onclick={() => play(false)}>{l.id === 'shared' && !saved(l.id)!.seconds ? 'Play' : 'Continue'}</button>
                  {#if l.id !== 'shared' && l.id !== 'daily'}<button class="second" onclick={fresh}>{sure ? 'Discard and start' : 'New'}</button>{/if}
                  {#if !sure}<button class="second icon" onclick={share} aria-label="Share this board"><Icon name="share" size={20} /></button>{/if}
                {:else}
                  <button class="main" onclick={fresh}>{l.id === 'daily' && dailyDone ? 'Play again' : 'Play'}</button>
                  {#if l.id === 'unusual' && settings.unusual === 'irregular'}<button class="second icon" transition:widen onclick={shuffle} aria-label="Another shape"><Icon name="shuffle" size={20} /></button>{/if}
                {/if}
              </div>
            </div>
          </div>
        </section>
      {/each}
    </div>

    <footer>
      <label class="row"><span><b>No guessing</b><small>{settings.mode === 'fair' ? 'Logic alone solves every board.' : 'Fully random. Luck can decide it.'}</small></span>
        <input type="checkbox" role="switch" checked={settings.mode === 'fair'} onchange={(e) => (settings.mode = e.currentTarget.checked ? 'fair' : 'classic')} /></label>
      <nav>{#each links as [id, name]}<button onclick={() => open(id)}><Icon name={id} size={22} />{name}</button>{/each}</nav>
    </footer>
  </div>
</main>

<style>
  main { position: fixed; inset: 0; overflow-y: auto; overscroll-behavior: contain; }
  main.away { pointer-events: none; }
  .page { min-height: 100%; box-sizing: border-box; max-width: calc(440px + 2 * var(--g)); margin: auto; display: flex; flex-direction: column; justify-content: center; gap: 14px; padding: calc(var(--safe-top) + 16px) calc(var(--safe-right) + var(--g)) calc(var(--safe-bottom) + var(--g)) calc(var(--safe-left) + var(--g)); }
  header { display: flex; justify-content: space-between; align-items: center; }
  h1 br { display: none; }
  h1 { margin: 0; font-size: 28px; line-height: 0.98; font-weight: 750; letter-spacing: -0.03em; text-box: trim-both cap alphabetic; }
  .wallet { display: flex; align-items: center; gap: 6px; height: var(--h); padding: 0 var(--pad); margin-right: 0; border: 0; background: none; border-radius: var(--r-m); font-size: 16px; }

  /* The menu is gone before the board arrives, and comes back once the board has all but left. */
  .page { transition: opacity 300ms 160ms cubic-bezier(0.2, 0.6, 0.3, 1), transform 420ms 160ms cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s; }
  .away .page { opacity: 0; transform: scale(0.98); visibility: hidden; transition: opacity 180ms, transform 200ms ease-in, visibility 0s 200ms; }

  .levels { display: flex; flex-direction: column; gap: 2px; }
  /* A plain list. Only the chosen level is a card, so only one thing asks for attention. */
  /* The card fades in 200 ms. Its text swaps colour in one step at the halfway point: a fade
     there would pass through the colour of the card and the name would vanish. */
  .level { position: relative; border-radius: var(--r-l); transition: margin var(--ease) 50ms, color 0s 100ms; }
  .level.on { color: var(--on-tile); margin: 6px 0; }
  .level.on:first-child { margin-top: 0; }
  .face { position: absolute; inset: 0; border-radius: var(--r-l); background: var(--tile); opacity: 0; transition: opacity 200ms linear; }
  .on > .face { opacity: 1; }
  .head { position: relative; width: 100%; height: 46px; border: 0; background: none; padding: 0 var(--pad); display: flex; justify-content: space-between; align-items: center; text-align: left; border-radius: var(--r-l); transition: height var(--ease) 50ms; }
  .on .head { height: 56px; }
  .name { font-size: 16px; font-weight: 600; line-height: 1; transition: font-size var(--ease) 50ms; }
  .on .name { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; margin-left: -0.04em; }
  .side { display: flex; align-items: center; gap: 6px; font-size: 14px; color: var(--soft); transition: opacity 180ms 140ms; }
  .on .side { opacity: 0; transition: none; }
  /* Sizes wait until the text of the closing card has gone, or its edge would cut the button. */
  .fold { position: relative; display: grid; grid-template-rows: 0fr; transition: grid-template-rows var(--ease) 50ms; }
  .on .fold { grid-template-rows: 1fr; }
  .inner { overflow: hidden; min-height: 0; padding: 0 var(--pad); visibility: hidden; opacity: 0; transform: translateY(5px); transition: opacity 50ms, transform 0s 60ms, visibility 0s 60ms; }
  /* The text arrives once there is room for it, so no line is cut in half. */
  .on .inner { overflow: visible; visibility: visible; opacity: 1; transform: none; transition: opacity 220ms var(--late, 140ms), transform 320ms var(--late, 140ms) cubic-bezier(0.2, 0.8, 0.2, 1), visibility 0s; }
  .inner p { margin: 0 0 var(--pad); line-height: 1.45; }
  .art { position: absolute; top: 12px; right: 12px; width: 84px; height: 84px; opacity: 0; transform: rotate(-60deg) scale(0.4); transition: transform 300ms, opacity 50ms; pointer-events: none; }
  .on .art { opacity: 0.22; transform: none; transition: transform var(--spring), opacity 240ms 110ms; }
  .go { display: flex; gap: 8px; padding-bottom: var(--pad); }
  .go button { height: var(--h); border: 0; border-radius: var(--r-m); font-weight: 600; padding: 0 16px; transition: transform var(--spring); }
  .go button:active { transform: scale(0.96); }
  .main { flex: 1; background: var(--on-tile); color: var(--tile); }
  .second { background: color-mix(in srgb, var(--on-tile) 15%, transparent); }
  .go .icon { padding: 0; width: var(--h); display: grid; place-items: center; }
  .inner:has(.sliders) { --late: 220ms; }
  .kinds { margin: 0 calc(-0.25 * var(--pad)) 12px; background: color-mix(in srgb, var(--on-tile) 15%, transparent); }
  /* The highlight is a window onto a second row of the same words in the other colours. It cuts
     through a letter as it passes, so every part of every word can be read at any moment. */
  .kinds::before { display: none; }
  .ink { position: absolute; inset: 3px; display: grid; grid-template-columns: repeat(var(--n), 1fr); place-items: center; pointer-events: none; font-size: 14px; font-weight: 600; background: var(--on-tile); color: var(--tile); clip-path: inset(0 calc((var(--n) - 1 - var(--at)) * 100% / var(--n)) 0 calc(var(--at) * 100% / var(--n)) round var(--r-s)); transition: clip-path 300ms cubic-bezier(0.3, 0.7, 0.2, 1); }
  .kinds button { height: 38px; padding: 0; font-size: 14px; }
  .kinds button[aria-checked='true'] { color: inherit; }
  .sliders { margin: -4px 0 var(--pad); }
  .sliders label { display: grid; grid-template-columns: 52px 1fr 32px; gap: 12px; align-items: center; height: 44px; }
  .sliders b { text-align: right; }

  footer { display: flex; flex-direction: column; gap: 12px; }
  footer .row { padding: 8px var(--pad); }
  nav { display: grid; grid-template-columns: repeat(4, 1fr); border-top: 1px solid var(--line); padding-top: 8px; }
  nav button { border: 0; padding: 0; background: none; height: 52px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 12px; line-height: 1.2; font-weight: 500; border-radius: var(--r-m); transition: transform var(--spring), background 160ms; }
  nav button:active { transform: scale(0.94); }
  @media (hover: hover) { nav button:hover, .wallet:hover, .level:not(.on):hover { background: var(--raise); } }

  /* Tablets and PC: two columns that start and end on the same lines. */
  @media (min-width: 860px), (orientation: landscape) and (max-height: 500px) {
    .page { max-width: 880px; display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); grid-template-rows: auto auto; align-content: center; gap: 24px clamp(24px, 6vw, 80px); }
    header { align-self: start; flex-direction: column; align-items: flex-start; gap: 20px; }
    .wallet { margin-left: calc(-1 * var(--pad)); }
    h1 br { display: inline; }
    h1 { font-size: clamp(40px, 6vw, 68px); }
    footer { align-self: end; }
    .levels { grid-column: 2; grid-row: 1 / 3; }
  }
</style>
