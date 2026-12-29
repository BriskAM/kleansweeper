<script lang="ts">
  import { amount, hints, reward } from '../state/economy'
  import { LEVELS, maxMines, type Level, type LevelId } from '../state/levels'
  import type { Daily, Sessions, Settings } from '../state/store'
  import Glyph from './Glyph.svelte'
  import Icon from './Icon.svelte'

  export type SheetName = 'look' | 'stats' | 'settings' | 'help'
  let { settings = $bindable(), card = $bindable(), level, sessions, daily, dailyDone, shuffle, wallet, away, lifted, clock, play, share, open }: {
    settings: Settings
    card: HTMLElement | undefined
    level: Level
    sessions: Sessions
    daily: Daily | null
    dailyDone: boolean
    /** Pick another shape for the next irregular board. */
    shuffle: () => void
    wallet: number
    away: boolean
    /** The card has turned into the board, so the menu must not draw it. */
    lifted: boolean
    clock: (s: number) => string
    play: (fresh: boolean) => void
    share: () => void
    open: (s: SheetName) => void
  } = $props()

  let sure = $state(false)
  const rows = $derived<{ id: LevelId; name: string; mines: number }[]>(
    sessions.shared ? [{ id: 'shared', name: 'Shared board', mines: sessions.shared.board.mines }, ...LEVELS] : LEVELS,
  )
  const session = $derived(sessions[settings.level])
  const pay = $derived(reward(level.id, level))
  $effect(() => {
    void settings.level
    void away
    sure = false
  })

  /** The shape as small tiles, in one path. */
  const tiles = $derived.by(() => {
    const { hole, w } = level
    if (!hole) return ''
    let d = ''
    hole.forEach((v, i) => { if (!v) d += `M${(i % w) + 0.28} ${Math.floor(i / w) + 0.08}h.44a.2.2 0 0 1 .2.2v.44a.2.2 0 0 1-.2.2h-.44a.2.2 0 0 1-.2-.2v-.44a.2.2 0 0 1 .2-.2z` })
    return d
  })
  const side = (l: { id: LevelId; mines: number }) =>
    l.id === 'custom' ? '' : l.id === 'irregular' ? 'New shapes' : l.id === 'daily' ? (dailyDone ? 'Cleared today' : 'One a day') : `${l.mines} mines`
  const about = $derived.by(() => {
    if (level.id === 'daily' && dailyDone && !session) return `Cleared in ${clock(daily!.seconds)}. ${daily!.streak > 1 ? `${daily!.streak} days in a row` : 'New board tomorrow'}`
    if (session && level.id !== 'shared') return `Saved at ${clock(session.seconds)}`
    if (level.id === 'daily') return `Clear it to earn ${hints(pay)}`
    return pay ? `Win to earn ${hints(pay)}` : level.id === 'shared' ? 'Someone sent you this one' : 'Too small or too open to earn hints'
  })

  function select(id: LevelId) {
    settings.level = id
  }
  // A card that opens low on a small screen would hide its own Play button.
  let first = true
  $effect(() => {
    void settings.level
    if (first) return void (first = false)
    const t = setTimeout(() => card?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }), 390)
    return () => clearTimeout(t)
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
  const links: [SheetName, string][] = [['look', 'Look'], ['stats', 'Stats'], ['settings', 'Settings'], ['help', 'Help']]
</script>

<main class={{ away, lifted }} inert={away}>
  <div class="page">
    <header>
      <h1>Klean<br />Sweeper</h1>
      <button class="wallet" onclick={() => open('help')} aria-label={settings.freeHints ? 'Unlimited hints' : `You have ${hints(wallet)}. How hints work`}>
        <Icon name="bulb" size={20} /><b>{settings.freeHints ? '∞' : amount(wallet)}</b>
      </button>
    </header>

    <div class="levels">
      {#each rows as l (l.id)}
        <section class={['level', { on: settings.level === l.id }]}>
          {#if settings.level === l.id}<div class="face" bind:this={card}></div>{/if}
          <button class="head" onclick={() => select(l.id)} aria-expanded={settings.level === l.id}>
            <span class="name">{l.name}</span>
            <span class="side">{#if sessions[l.id]}<Icon name="pause" size={18} />{clock(sessions[l.id]!.seconds)}{:else}{side(l)}{/if}</span>
          </button>
          <span class="art">{#if settings.level === l.id && tiles}<svg width="100%" height="100%" viewBox="0 0 {level.w} {level.h}" aria-hidden="true"><path d={tiles} fill="currentColor" /></svg>{:else}<Glyph kind="mine" id={settings.mine} size="100%" />{/if}</span>
          <div class="fold" inert={settings.level !== l.id}>
            <div class="inner">
              <p>{#if settings.level === l.id}{level.shape ?? `${level.w} by ${level.h}`}, {level.mines} mines<br />{about}{/if}</p>
              {#if l.id === 'custom'}
                <div class="sliders">
                  {#each [['w', 'Width', 6, 40], ['h', 'Height', 6, 40], ['mines', 'Mines', 4, maxMines(settings.custom.w, settings.custom.h)]] as const as [f, name, min, max]}
                    <label><span>{name}</span><input type="range" {min} {max} value={settings.custom[f]} style:--fill="{((settings.custom[f] - min) / (max - min)) * 100}%" oninput={(e) => custom(f, +e.currentTarget.value)} /><b>{settings.custom[f]}</b></label>
                  {/each}
                </div>
              {/if}
              <div class="go">
                {#if sessions[l.id]}
                  <button class="main" onclick={() => play(false)}>{l.id === 'shared' && !sessions[l.id]!.seconds ? 'Play' : 'Continue'}</button>
                  {#if l.id !== 'shared' && l.id !== 'daily'}<button class="second" onclick={fresh}>{sure ? 'Discard and start' : 'New'}</button>{/if}
                  {#if !sure}<button class="second icon" onclick={share} aria-label="Share this board"><Icon name="share" size={20} /></button>{/if}
                {:else}
                  <button class="main" onclick={fresh}>{l.id === 'daily' && dailyDone ? 'Play again' : 'Play'}</button>
                  {#if l.id === 'irregular'}<button class="second icon" onclick={shuffle} aria-label="Another shape"><Icon name="shuffle" size={20} /></button>{/if}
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

  /* Everything but the chosen card fades. The card itself becomes the board. */
  header, footer, .level:not(.on), .on > .head { transition: opacity 240ms 150ms, transform 360ms 150ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  .away header, .away footer, .away .level { transition: opacity 130ms, transform 200ms; }
  .away .level > .head, .away .level > .fold, .away .level > .art { transition: opacity 110ms; }
  .away header, .away footer, .away .level:not(.on) { transform: scale(0.97); }
  .away header, .away footer, .away .level:not(.on), .away .on > .head, .away .on > .fold, .away .on > .art { opacity: 0; }
  .lifted .face { visibility: hidden; }

  .levels { display: flex; flex-direction: column; gap: 2px; }
  /* A plain list. Only the chosen level is a card, so only one thing asks for attention. */
  .level { position: relative; border-radius: var(--r-l); transition: margin var(--ease); }
  .level.on { color: var(--on-tile); margin: 6px 0; }
  .level.on:first-child { margin-top: 0; }
  .face { scroll-margin: 16px; position: absolute; inset: 0; border-radius: var(--r-l); background: var(--tile); }
  .head { position: relative; width: 100%; height: 46px; border: 0; background: none; padding: 0 var(--pad); display: flex; justify-content: space-between; align-items: center; text-align: left; border-radius: var(--r-l); transition: height var(--ease); }
  .on .head { height: 56px; }
  .name { font-size: 16px; font-weight: 600; line-height: 1; transition: font-size var(--ease); }
  .on .name { font-size: 24px; font-weight: 700; letter-spacing: -0.02em; margin-left: -0.04em; }
  .side { display: flex; align-items: center; gap: 6px; font-size: 14px; color: var(--soft); }
  .on .side { visibility: hidden; }
  .fold { position: relative; display: grid; grid-template-rows: 0fr; transition: grid-template-rows var(--ease), opacity 240ms 150ms; }
  .on .fold { grid-template-rows: 1fr; }
  .inner { overflow: hidden; min-height: 0; padding: 0 var(--pad); visibility: hidden; transition: visibility 0s 300ms; }
  .on .inner { visibility: visible; transition: none; }
  .inner p { margin: 0 0 var(--pad); line-height: 1.45; }
  .art { position: absolute; top: 12px; right: 12px; width: 84px; height: 84px; opacity: 0; transform: rotate(-60deg) scale(0.4); transition: transform var(--spring), opacity 240ms 150ms; pointer-events: none; }
  .on .art { opacity: 0.22; transform: none; }
  /* A card that closes drops its parts at once, so nothing hangs over the next one. */
  .level:not(.on) .go, .level:not(.on) .art { opacity: 0; transition: opacity 90ms; }
  .go { transition: opacity 200ms 80ms; display: flex; gap: 8px; padding-bottom: var(--pad); }
  .go button { height: var(--h); border: 0; border-radius: var(--r-m); font-weight: 600; padding: 0 16px; transition: transform var(--spring); }
  .go button:active { transform: scale(0.96); }
  .main { flex: 1; background: var(--on-tile); color: var(--tile); }
  .second { background: color-mix(in srgb, var(--on-tile) 15%, transparent); }
  .go .icon { padding: 0; width: var(--h); display: grid; place-items: center; }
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
