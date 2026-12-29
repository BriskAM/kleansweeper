<script lang="ts">
  import { amount, hints, reward } from '../state/economy'
  import { LEVELS, maxMines, type Level, type LevelId } from '../state/levels'
  import type { Sessions, Settings } from '../state/store'
  import Glyph from './Glyph.svelte'
  import Icon from './Icon.svelte'

  export type SheetName = 'look' | 'stats' | 'settings' | 'help'
  let { settings = $bindable(), card = $bindable(), level, sessions, wallet, away, lifted, clock, play, share, open }: {
    settings: Settings
    card: HTMLElement | undefined
    level: Level
    sessions: Sessions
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

  function select(id: LevelId) {
    settings.level = id
  }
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
        <Icon name="bulb" size={22} /><b>{settings.freeHints ? '∞' : amount(wallet)}</b>
      </button>
    </header>

    <div class="levels">
      {#each rows as l (l.id)}
        <section class={['level', { on: settings.level === l.id }]}>
          {#if settings.level === l.id}<div class="face" bind:this={card}></div>{/if}
          <button class="head" onclick={() => select(l.id)} aria-expanded={settings.level === l.id}>
            <span class="name">{l.name}</span>
            <span class="side">{#if sessions[l.id]}<Icon name="pause" size={18} />{clock(sessions[l.id]!.seconds)}{:else if l.id !== 'custom'}{l.mines} mines{/if}</span>
          </button>
          <div class="fold" inert={settings.level !== l.id}>
            <div class="inner">
              <span class="art"><Glyph kind="mine" id={settings.mine} size="100%" /></span>
              {#if l.id === 'custom'}
                <div class="sliders">
                  {#each [['w', 'Width', 6, 40], ['h', 'Height', 6, 40], ['mines', 'Mines', 4, maxMines(settings.custom.w, settings.custom.h)]] as const as [f, name, min, max]}
                    <label><span>{name}</span><input type="range" {min} {max} value={settings.custom[f]} style:--fill="{((settings.custom[f] - min) / (max - min)) * 100}%" oninput={(e) => custom(f, +e.currentTarget.value)} /><b>{settings.custom[f]}</b></label>
                  {/each}
                </div>
              {/if}
              <p>{#if settings.level === l.id}{level.w} by {level.h}, {level.mines} mines<br />{session && l.id !== 'shared' ? `Saved at ${clock(session.seconds)}` : pay ? `Win to earn ${hints(pay)}` : l.id === 'shared' ? 'Someone sent you this one' : 'Too small or too open to earn hints'}{/if}</p>
              <div class="go">
                {#if sessions[l.id]}
                  <button class="main" onclick={() => play(false)}>{l.id === 'shared' && !sessions[l.id]!.seconds ? 'Play' : 'Continue'}</button>
                  {#if l.id !== 'shared'}<button class="second" onclick={fresh}>{sure ? 'Drop saved game?' : 'New'}</button>{/if}
                  {#if !sure}<button class="second icon" onclick={share} aria-label="Share this board"><Icon name="share" size={22} /></button>{/if}
                {:else}
                  <button class="main" onclick={fresh}>Play</button>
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
      <nav>{#each links as [id, name]}<button onclick={() => open(id)}><Icon name={id} size={25} />{name}</button>{/each}</nav>
    </footer>
  </div>
</main>

<style>
  main { position: fixed; inset: 0; overflow-y: auto; overscroll-behavior: contain; }
  main.away { pointer-events: none; }
  .page { min-height: 100%; box-sizing: border-box; max-width: 480px; margin: auto; display: flex; flex-direction: column; justify-content: center; gap: 20px; padding: calc(var(--safe-top) + 18px) calc(var(--safe-right) + 18px) calc(var(--safe-bottom) + 14px) calc(var(--safe-left) + 18px); }
  header { display: flex; justify-content: space-between; align-items: flex-start; }
  h1 { margin: 0; font-size: 40px; line-height: 0.9; font-weight: 750; letter-spacing: -0.03em; }
  .wallet { display: flex; align-items: center; gap: 7px; height: 46px; padding: 0 15px 0 11px; border: 0; background: var(--raise); border-radius: var(--r-m); font-size: 19px; }

  /* Everything but the chosen card fades. The card itself becomes the board. */
  header, footer, .level:not(.on), .on > .head, .on > .fold { transition: opacity 200ms; }
  .away header, .away footer, .away .level:not(.on), .away .on > .head, .away .on > .fold { opacity: 0; }
  .lifted .face { visibility: hidden; }

  .levels { display: flex; flex-direction: column; gap: 8px; }
  .level { position: relative; border-radius: var(--r-l); background: var(--raise); }
  .level.on { background: none; color: var(--on-tile); }
  .face { position: absolute; inset: 0; border-radius: var(--r-l); background: var(--tile); }
  .head { position: relative; width: 100%; height: 56px; border: 0; background: none; padding: 0 20px; display: flex; justify-content: space-between; align-items: center; text-align: left; border-radius: var(--r-l); }
  .name { font-size: 20px; font-weight: 650; transform-origin: 0 50%; transition: transform var(--spring); }
  .on .name { transform: translateY(8px) scale(1.6); letter-spacing: -0.02em; }
  .side { display: flex; align-items: center; gap: 5px; font-size: 16px; opacity: 0.8; }
  .on .side { opacity: 0; }
  .fold { position: relative; display: grid; grid-template-rows: 0fr; transition: grid-template-rows var(--ease), opacity 200ms; }
  .on .fold { grid-template-rows: 1fr; }
  .inner { position: relative; overflow: hidden; min-height: 0; padding: 0 20px; visibility: hidden; transition: visibility 0s 300ms; border-radius: 0 0 var(--r-l) var(--r-l); }
  .on .inner { visibility: visible; transition: none; }
  .inner p { margin: 10px 0 18px; font-size: 16px; line-height: 1.4; }
  .art { position: absolute; right: -22px; bottom: -30px; width: 168px; height: 168px; opacity: 0.17; transform: rotate(-50deg) scale(0.5); transition: transform var(--spring); pointer-events: none; }
  .on .art { transform: rotate(-12deg); }
  .go { position: relative; display: flex; gap: 8px; padding-bottom: 20px; }
  .go button { height: 52px; border: 0; border-radius: var(--r-m); font-size: 18px; font-weight: 650; padding: 0 22px; transition: transform var(--spring); }
  .go button:active { transform: scale(0.95); }
  .main { min-width: 136px; background: var(--on-tile); color: var(--tile); }
  .second { background: color-mix(in srgb, var(--on-tile) 14%, transparent); }
  .icon { padding: 0 !important; width: 52px; display: grid; place-items: center; }
  .sliders { position: relative; padding-top: 14px; }
  .sliders label { display: grid; grid-template-columns: 56px 1fr 34px; gap: 12px; align-items: center; height: 42px; }
  .sliders b { text-align: right; }

  footer { display: flex; flex-direction: column; gap: 12px; }
  nav { display: grid; grid-template-columns: repeat(4, 1fr); gap: 4px; }
  nav button { border: 0; background: none; height: 62px; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 14px; border-radius: var(--r-m); transition: transform var(--spring), background 160ms; }
  nav button:active { transform: scale(0.92); }
  @media (hover: hover) { nav button:hover, .level:not(.on):hover { background: var(--raise-2); } .go button:hover { transform: scale(1.03); } }

  /* Tablets and PC: brand and settings on the left, levels on the right. */
  @media (min-width: 860px), (orientation: landscape) and (max-height: 500px) {
    .page { max-width: 1000px; display: grid; grid-template-columns: minmax(230px, 1fr) minmax(300px, 1.15fr); grid-template-rows: 1fr auto; align-content: center; column-gap: clamp(28px, 7vw, 96px); padding-inline: calc(var(--safe-left) + 28px) calc(var(--safe-right) + 28px); }
    header { flex-direction: column; justify-content: flex-end; gap: 22px; }
    h1 { font-size: clamp(44px, 7.4vw, 92px); }
    .levels { grid-column: 2; grid-row: 1 / 3; align-self: center; }
  }
  @media (min-width: 860px) and (min-height: 700px) { .page { grid-template-rows: auto auto; } }
</style>
