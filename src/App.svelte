<script lang="ts">
  import { onMount } from 'svelte'
  import { fade, fly } from 'svelte/transition'
  import { cubicOut } from 'svelte/easing'
  import { FLAG, Game, HIDDEN, OPEN, type Change } from './core/game'
  import { findHint, type Hint } from './core/hint'
  import { attachInput } from './render/input'
  import { Renderer, type Circle } from './render/renderer'
  import { css, THEMES } from './render/themes'
  import { makeBoard, warmUp } from './state/generator'
  import { LEVELS, maxMines, type Level } from './state/levels'
  import {
    dropGame, emptyRecord, exportProgress, loadGame, loadRecords, loadSettings, parseProgress,
    saveGame, saveRecords, saveSettings, type Mode, type Records, type SavedGame,
  } from './state/store'
  import Icon from './ui/Icon.svelte'
  import Mine from './ui/Mine.svelte'
  import Sheet from './ui/Sheet.svelte'

  const settings = $state(loadSettings())
  let records = $state<Records>({})
  let saved = $state.raw<SavedGame | null>(null)

  let screen = $state<'home' | 'game'>('home')
  let mineClosed = $state(false)
  let mineHidden = $state(false)
  let turn = $state(0)
  let slide = $state(1)
  let sheet = $state<'settings' | 'stats' | 'help' | null>(null)
  let themesOpen = $state(false)

  let game: Game | null = null
  let meta = { level: 'easy' as Level['id'], mode: 'fair' as Mode, hints: 0, replay: false, first: -1 }
  let status = $state<Game['status']>('ready')
  let minesLeft = $state(0)
  let seconds = $state(0)
  let tool = $state<'dig' | 'flag'>('dig')
  let making = $state(false)
  let hint = $state.raw<Hint | null>(null)
  let hintStage = $state(0)
  let newBest = $state(false)
  let toast = $state('')
  let spoken = $state('')
  let ended = $state(false)

  let canvas: HTMLCanvasElement
  let mineBox: HTMLElement
  let filePicker = $state<HTMLInputElement>()
  let r: Renderer
  let ready = $state(false)
  let focus: number | null = null
  let leaving = false
  let closing: Promise<void> = Promise.resolve()
  let visit = 0

  const systemCalm = matchMedia('(prefers-reduced-motion: reduce)')
  let systemWantsCalm = $state(systemCalm.matches)
  const calm = $derived(settings.calm || systemWantsCalm)
  let wide = $state(innerWidth > innerHeight)
  const level = $derived.by((): Level => {
    const l = LEVELS.find((l) => l.id === settings.level) ?? LEVELS[0]
    if (l.id === 'custom') return { ...l, ...settings.custom }
    return wide ? { ...l, w: l.h, h: l.w } : l
  })
  const canVibrate = 'vibrate' in navigator

  $effect(() => saveSettings($state.snapshot(settings)))
  $effect(() => {
    if (!ready) return
    r.calm = calm
    r.dimDone = settings.dimDone
    r.wake()
  })

  const clock = (s: number) => {
    const t = Math.floor(s)
    return t < 60 ? `${t}s` : `${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`
  }
  const buzz = (p: number | number[]) => settings.haptics && canVibrate && navigator.vibrate(p)
  let toastTimer = 0
  function say(text: string) {
    toast = text
    clearTimeout(toastTimer)
    toastTimer = window.setTimeout(() => (toast = ''), 3600)
  }

  // ---------- moving between screens ----------

  function insets() {
    const css = getComputedStyle(document.documentElement)
    const safe = (side: string) => parseFloat(css.getPropertyValue(`--safe-${side}`)) || 0
    r.camera.insets = {
      top: safe('top') + 72, bottom: safe('bottom') + (ended ? 172 : hint ? 250 : 100),
      left: safe('left') + 12, right: safe('right') + 12,
    }
  }
  const mineCircle = (): Circle => {
    const b = mineBox.getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2, r: b.width * 0.3 }
  }
  const wait = (ms: number) => new Promise((ok) => setTimeout(ok, calm ? 0 : ms))

  function begin(g: Game, m: typeof meta, time: number) {
    game = g
    meta = m
    seconds = time
    tool = 'dig'
    hint = null
    hintStage = 0
    newBest = false
    ended = g.status === 'won' || g.status === 'lost'
    themesOpen = false
    focus = null
    insets()
    r.cursor = null
    r.load(g)
    sync()
  }

  async function enter(g: Game, m: typeof meta, time = 0) {
    // A tap while the last board is still closing waits for it instead of being lost.
    await closing
    if (screen === 'game') return
    warmUp()
    const me = ++visit
    const at = mineCircle()
    history.pushState({ view: 'game' }, '')
    screen = 'game'
    mineClosed = true
    await wait(190)
    if (me !== visit) return
    begin(g, m, time)
    mineHidden = true
    const resumed = g.status === 'playing'
    const opened = r.setIris(at, true)
    if (!resumed) return
    await opened
    if (me === visit) zoomToPlay(m.first)
  }

  const newGame = () => enter(new Game(level), { level: level.id, mode: settings.mode, hints: 0, replay: false, first: -1 })
  function resume() {
    if (saved) enter(Game.restore(saved.board), { level: saved.level, mode: saved.mode, hints: saved.hints, replay: saved.replay, first: saved.first }, saved.seconds)
  }

  /** Start again from the end screen. The board closes into its centre and opens as a new one. */
  async function again(replay: boolean) {
    const old = game
    if (!old || leaving) return
    const me = visit
    const fresh = new Game(replay ? old : level)
    const at = { x: innerWidth / 2, y: innerHeight / 2, r: 26 }
    ended = false
    await r.setIris(at, false)
    if (me !== visit) return
    begin(fresh, replay ? { ...meta, hints: 0, replay: true } : { level: level.id, mode: settings.mode, hints: 0, replay: false, first: -1 }, 0)
    const { first } = meta
    await r.setIris(at, true)
    if (!replay || me !== visit || game !== fresh) return
    // A board is only proven fair from its first dig, so a replay starts from the same cell.
    fresh.setMines(old.mineMap!)
    done(fresh.dig(first))
    zoomToPlay(first)
  }

  function leave() {
    if (screen === 'game' && !leaving) closing = close()
  }
  async function close() {
    leaving = true
    visit++
    keep()
    clearHint()
    themesOpen = false
    screen = 'home'
    await r.setIris(mineCircle(), false)
    r.clear()
    game = null
    mineHidden = false
    leaving = false
    requestAnimationFrame(() => (mineClosed = false))
  }

  function openSheet(name: NonNullable<typeof sheet>) {
    history.pushState({ view: 'sheet' }, '')
    sheet = name
  }
  // Every close goes through history, so the Android back gesture does the same thing.
  const back = () => history.back()
  function onBack() {
    if (sheet) sheet = null
    else if (screen === 'game') leave()
  }

  function zoomToPlay(cell: number) {
    if (!game || cell < 0) return
    const cam = r.camera
    const s = cam.playSize()
    if (s <= cam.s * 1.05) return
    const at = { x: (cell % game.w) + 0.5, y: Math.floor(cell / game.w) + 0.5 }
    cam.glide(performance.now(), calm ? 0 : 700, s, at, { x: innerWidth / 2, y: innerHeight / 2 })
    r.wake()
  }

  // ---------- playing ----------

  function sync() {
    if (!game) return
    status = game.status
    minesLeft = game.mines - game.flags
  }

  function keep() {
    if (!game) return
    if (game.status === 'playing') {
      saved = { board: game.snapshot(), ...meta, seconds }
      saveGame(saved)
    }
  }

  async function firstDig(i: number) {
    const g = game
    if (!g || making) return
    making = true
    r.hold([i], 1.2)
    const { challenge } = LEVELS.find((l) => l.id === meta.level)!
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]
    const board = await makeBoard({ w: g.w, h: g.h, mines: g.mines, first: i, seed, noGuess: meta.mode === 'fair', challenge })
    making = false
    if (game !== g) return
    r.hold([])
    meta.first = i
    g.setMines(board.mineMap)
    if (meta.mode === 'fair' && !board.fair) say('This board is too dense to guarantee, so you may have to guess.')
    const c = g.dig(i)
    done(c)
    if (g.status === 'playing') zoomToPlay(i)
  }

  function done(c: Change) {
    const g = game!
    const changed = c.opened.length + c.flagged.length + c.unflagged.length > 0 || c.exploded !== null
    if (!changed) return
    clearHint()
    focus = c.origin
    r.apply(c)
    if (c.exploded !== null) buzz([60, 40, 120])
    else if (g.status === 'won') buzz([20, 60, 20, 60, 40])
    else buzz(c.flagged.length ? 18 : 8)
    sync()
    if (g.status === 'won' || g.status === 'lost') finish(g.status === 'won')
    else keep()
  }

  function finish(won: boolean) {
    saved = null
    dropGame()
    ended = true
    insets()
    minesLeft = won ? 0 : minesLeft
    spoken = won ? `Board cleared in ${clock(seconds)}` : 'You hit a mine'
    if (meta.replay) return
    const key = `${meta.level}:${meta.mode}`
    const rec = { ...(records[key] ?? emptyRecord()) }
    rec.played++
    if (won) {
      rec.won++
      rec.streak++
      rec.bestStreak = Math.max(rec.bestStreak, rec.streak)
      rec.total += seconds
      // Custom boards differ in size, so a best time would mean nothing.
      if (!meta.hints && meta.level !== 'custom' && (rec.best === null || seconds < rec.best)) {
        newBest = rec.best !== null
        rec.best = seconds
      }
    } else rec.streak = 0
    records = { ...records, [key]: rec }
    saveRecords($state.snapshot(records))
  }

  function act(i: number, how: 'dig' | 'flag') {
    const g = game
    if (!g) return
    if (g.status === 'ready') return void (meta.replay || firstDig(i))
    if (g.status !== 'playing') return
    if (g.state[i] === OPEN) {
      const c = g.chord(i, settings.autoFlag)
      done(c)
      return
    }
    if (how === 'flag') return done(g.toggleFlag(i))
    if (g.state[i] === FLAG) return r.nudge(i)
    done(g.dig(i))
  }
  const other = () => (tool === 'dig' ? 'flag' : 'dig')

  function askHint() {
    if (!game || status !== 'playing') return
    if (hint) return void moreHint()
    const h = findHint(game, focus)
    if (!h) return say(meta.mode === 'fair' ? 'No logical move found here.' : 'Nothing can be proved here. You will have to guess.')
    meta.hints++
    hint = h
    hintStage = 1
    insets()
    r.showHint(h, 1)
    spoken = 'Hint: look at the marked area'
    keep()
  }
  function moreHint() {
    if (!hint) return
    if (hintStage >= 3) return clearHint()
    hintStage = hintStage === 1 && !hint.sources.length ? 3 : hintStage + 1
    r.showHint(hint, hintStage)
    spoken = hintStage === 2 ? hint.why : hint.result
  }
  function clearHint() {
    if (!hint) return
    hint = null
    insets()
    r.showHint(null)
  }

  // ---------- keyboard ----------

  function describe(i: number) {
    const g = game!
    const what = g.state[i] === OPEN ? (g.adj[i] ? String(g.adj[i]) : 'empty') : g.state[i] === FLAG ? 'flag' : 'hidden'
    return `${what}, column ${(i % g.w) + 1}, row ${Math.floor(i / g.w) + 1}`
  }
  function key(e: KeyboardEvent) {
    if (sheet || e.metaKey || e.ctrlKey || e.altKey) return
    if (e.key === 'Escape') {
      if (themesOpen) themesOpen = false
      else if (hint) clearHint()
      else if (screen === 'game') back()
      return
    }
    if (screen !== 'game' || !game) return
    const onButton = (e.target as HTMLElement).closest?.('button, input')
    const step: Record<string, [number, number]> = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
    const k = e.key.toLowerCase()
    if (step[e.key]) {
      e.preventDefault()
      const g = game
      if (r.cursor === null) r.cursor = focus ?? Math.floor(g.h / 2) * g.w + Math.floor(g.w / 2)
      else {
        const x = Math.min(g.w - 1, Math.max(0, (r.cursor % g.w) + step[e.key][0]))
        const y = Math.min(g.h - 1, Math.max(0, Math.floor(r.cursor / g.w) + step[e.key][1]))
        r.cursor = y * g.w + x
      }
      r.camera.reveal(performance.now(), calm ? 0 : 200, r.cursor % g.w, Math.floor(r.cursor / g.w))
      spoken = describe(r.cursor)
      r.wake()
    } else if ((k === ' ' || k === 'enter' || k === 'f') && r.cursor !== null && !(onButton && k !== 'f')) {
      e.preventDefault()
      const i = r.cursor
      act(i, k === 'f' ? 'flag' : 'dig')
      if (game.status === 'playing') spoken = describe(i)
    } else if (k === 'h') askHint()
    else if (k === 'n' && ended) again(false)
    else if (k === 'x') tool = other()
    else if (k === '+' || k === '=' || k === '-') {
      r.camera.smoothZoom(innerWidth / 2, innerHeight / 2, k === '-' ? 1 / 1.3 : 1.3)
      r.wake()
    } else if (k === '0') {
      r.camera.glideFit(performance.now(), calm ? 0 : 400)
      r.wake()
    }
  }

  // ---------- home ----------

  function step(d: number) {
    const at = LEVELS.findIndex((l) => l.id === settings.level)
    settings.level = LEVELS[(at + d + LEVELS.length) % LEVELS.length].id
    slide = d
    turn += d
  }
  function custom(field: 'w' | 'h' | 'mines', v: number) {
    const c = { ...settings.custom, [field]: v }
    c.mines = Math.min(c.mines, maxMines(c.w, c.h))
    settings.custom = c
  }
  function pickTheme(id: string) {
    settings.theme = id
    r.setTheme(THEMES.find((t) => t.id === id)!)
  }
  async function importFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      records = parseProgress(await file.text())
      await saveRecords($state.snapshot(records))
      say('Progress restored.')
    } catch {
      say('That file is not a KleanSweeper progress file. Nothing was changed.')
    }
  }

  onMount(() => {
    const theme = THEMES.find((t) => t.id === settings.theme) ?? THEMES[0]
    r = new Renderer(canvas, theme)
    ready = true
    const root = document.documentElement.style
    const bar = document.querySelector('meta[name=theme-color]')
    r.onPalette = (p) => {
      root.setProperty('--bg', css(p.bg))
      root.setProperty('--tile', css(p.tile))
      root.setProperty('--fg', css(p.fg))
      root.setProperty('--on-tile', css(p.onTile))
      bar?.setAttribute('content', `rgb(${p.bg.map(Math.round).join(',')})`)
    }
    r.setTheme(theme)
    r.calm = calm
    insets()
    r.resize()
    document.fonts.load('600 20px "Outfit Variable"', '12345678').then(() => r.wake())
    loadRecords().then((v) => (records = v))
    loadGame().then((v) => (saved = v?.board ? v : null))

    const detach = attachInput(canvas, r, {
      active: () => screen === 'game' && !leaving && !making && game !== null,
      tap: (i) => act(i, tool),
      alt: (i) => act(i, other()),
      sinks: (i) => {
        const g = game!
        if (g.status !== 'playing' && g.status !== 'ready') return []
        return g.state[i] === OPEN ? (g.adj[i] ? g.near[i].filter((j) => g.state[j] === HIDDEN) : []) : [i]
      },
    })
    const onResize = () => {
      wide = innerWidth > innerHeight
      insets()
      const cam = r.camera
      const fitted = Math.abs(cam.s - cam.fitSize()) < 0.5
      r.resize()
      if (game && (fitted || ended || status === 'ready')) cam.fit()
      r.wake()
    }
    let last = performance.now()
    const timer = setInterval(() => {
      const now = performance.now()
      if (status === 'playing' && screen === 'game' && !document.hidden) seconds += Math.min(now - last, 1000) / 1000
      last = now
    }, 200)
    const hide = () => document.hidden && screen === 'game' && keep()
    const motion = () => (systemWantsCalm = systemCalm.matches)
    addEventListener('resize', onResize)
    addEventListener('popstate', onBack)
    addEventListener('pagehide', keep)
    document.addEventListener('visibilitychange', hide)
    systemCalm.addEventListener('change', motion)
    const idle = setTimeout(warmUp, 600)
    if (import.meta.env.DEV) Object.assign(window, { ks: { r, game: () => game } })
    return () => {
      detach()
      clearInterval(timer)
      clearTimeout(idle)
      removeEventListener('resize', onResize)
      removeEventListener('popstate', onBack)
      removeEventListener('pagehide', keep)
      document.removeEventListener('visibilitychange', hide)
      systemCalm.removeEventListener('change', motion)
    }
  })

  const statRows = $derived(
    LEVELS.flatMap((l) => (['fair', 'classic'] as Mode[]).map((m) => ({ l, m, r: records[`${l.id}:${m}`] }))).filter((x) => x.r?.played),
  )
  const ms = (n: number) => (calm ? 0 : n)
</script>

<svelte:window onkeydown={key} />

<canvas bind:this={canvas} class={{ live: screen === 'game' }} aria-label="Minesweeper board. Use the arrow keys to move, Space to dig and F to flag."></canvas>
<div class="sr" aria-live="polite">{spoken}</div>

<main class={['home', { off: screen !== 'home' }]} inert={screen !== 'home'}>
  <div class="mine" bind:this={mineBox} style:visibility={mineHidden ? 'hidden' : 'visible'}><Mine closed={mineClosed} {turn} /></div>
  <div class="menu">
    <div class="picker">
      <button class="round" onclick={() => step(-1)} aria-label="Previous difficulty"><Icon name="left" /></button>
      <div class="names" aria-live="polite">
        {#key settings.level}
          <div class="name" in:fly={{ x: slide * ms(70), duration: ms(320), easing: cubicOut }} out:fly={{ x: slide * ms(-70), duration: ms(240), easing: cubicOut }}>
            <strong>{level.name}</strong>
            <span>{level.w} × {level.h}, {level.mines} mines</span>
          </div>
        {/key}
      </div>
      <button class="round" onclick={() => step(1)} aria-label="Next difficulty"><Icon name="right" /></button>
    </div>

    <div class={['custom', { shown: settings.level === 'custom' }]} inert={settings.level !== 'custom'}>
      <div>
        {#each [['w', 'Width', 6, 40], ['h', 'Height', 6, 40], ['mines', 'Mines', 4, maxMines(settings.custom.w, settings.custom.h)]] as const as [f, name, min, max]}
          <label><span>{name}</span><input type="range" {min} {max} value={settings.custom[f]} oninput={(e) => custom(f, +e.currentTarget.value)} /><b>{settings.custom[f]}</b></label>
        {/each}
      </div>
    </div>

    <div class="modes" role="radiogroup" aria-label="Board type" style:--at={settings.mode === 'fair' ? 0 : 1}>
      <button role="radio" aria-checked={settings.mode === 'fair'} onclick={() => (settings.mode = 'fair')}>No guessing</button>
      <button role="radio" aria-checked={settings.mode === 'classic'} onclick={() => (settings.mode = 'classic')}>Classic</button>
    </div>
    <p class="note">{settings.mode === 'fair' ? 'Every board can be solved with logic.' : 'Fully random. Sometimes you have to take a risk.'}</p>

    {#if saved}
      <button class="big solid" onclick={resume}>Continue<small>{clock(saved.seconds)}</small></button>
    {/if}
    <button class={['big', { solid: !saved }]} onclick={newGame}>New game</button>
  </div>
  <nav>
    <button class="round" onclick={() => openSheet('settings')} aria-label="Settings"><Icon name="settings" /></button>
    <button class="round" onclick={() => openSheet('stats')} aria-label="Statistics"><Icon name="stats" /></button>
    <button class="round" onclick={() => openSheet('help')} aria-label="How to play"><Icon name="help" /></button>
  </nav>
</main>

{#if screen === 'game'}
  <header class="bar" transition:fade={{ duration: ms(260) }}>
    <button class="round" onclick={back} aria-label="Back to menu"><Icon name="back" /></button>
    <div class="count"><strong><span class="dot"><Mine /></span>{minesLeft}</strong><span>{clock(seconds)}</span></div>
    <span class="gap"></span>
  </header>
{/if}

<div class={['themes', { open: themesOpen }]}>
  <div class="strip" inert={!themesOpen}>
    {#each THEMES as t, k (t.id)}
      <button aria-label="{t.name} theme" aria-pressed={settings.theme === t.id} style:--b={t.bg} style:--t={t.tile} style:--k={k} onclick={() => pickTheme(t.id)}></button>
    {/each}
  </div>
  <button class="round" onclick={() => (themesOpen = !themesOpen)} aria-label="Themes" aria-expanded={themesOpen}><Icon name="palette" /></button>
</div>

{#if screen === 'game' && !ended}
  <div class="tools" transition:fly={{ y: ms(90), duration: ms(360), easing: cubicOut }}>
    {#if hint}
      <div class="hint" transition:fly={{ y: ms(24), duration: ms(260), easing: cubicOut }}>
        <p>{hintStage === 1 ? 'There is a move in the marked area. Can you see it?' : hintStage === 2 ? hint.why : hint.result}</p>
        <div><button onclick={clearHint}>Got it</button>{#if hintStage < 3}<button class="solid" onclick={moreHint}>{hintStage === 1 && hint.sources.length ? 'Tell me why' : 'Show me'}</button>{/if}</div>
      </div>
    {/if}
    <span class="gap"></span>
    <div class="switch" role="radiogroup" aria-label="What a tap does" style:--at={tool === 'dig' ? 0 : 1}>
      <button role="radio" aria-checked={tool === 'dig'} aria-label="Tap to dig" onclick={() => (tool = tool === 'dig' ? 'flag' : 'dig')}>
        <svg viewBox="0 0 24 24" width="25" height="25" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M16.5 3.5l4 4M18.5 5.5l-8 8M7.5 10.5l6 6c-2 3.5-5.5 4.5-9.5 4 -.5-4 .5-8 3.5-10z" /></svg>
      </button>
      <button role="radio" aria-checked={tool === 'flag'} aria-label="Tap to flag" onclick={() => (tool = tool === 'flag' ? 'dig' : 'flag')}>
        <svg viewBox="0 0 24 24" width="25" height="25" fill="currentColor" aria-hidden="true"><path d="M6 3.3a1.2 1.2 0 0 1 2.4 0v17.4a1.2 1.2 0 0 1-2.4 0zM9.5 4l9.3 3.7c1 .4 1 1.7 0 2.1L9.5 13.5z" /></svg>
      </button>
    </div>
    <button class="round bulb" onclick={askHint} disabled={status !== 'playing'} aria-label="Hint"><Icon name="bulb" /></button>
  </div>
{/if}

{#if screen === 'game' && ended}
  <section class="end" in:fly={{ y: ms(120), duration: ms(520), delay: ms(1000), easing: cubicOut }} out:fly={{ y: ms(120), duration: ms(240), easing: cubicOut }}>
    <h1>{status === 'won' ? `Cleared in ${clock(seconds)}` : 'You hit a mine'}{#if newBest}<em>New best</em>{/if}</h1>
    <div>
      <button class="big" onclick={() => again(true)}>Same board</button>
      <button class="big solid" onclick={() => again(false)}>New game</button>
    </div>
  </section>
{/if}

{#if toast}<div class="toast" role="status" transition:fly={{ y: ms(-20), duration: ms(260) }}>{toast}</div>{/if}

{#if sheet === 'settings'}
  <Sheet title="Settings" {calm} close={back}>
    {#each [
      ['autoFlag', 'Flag from numbers', 'Tapping a number flags its neighbours when they must all be mines.'],
      ['dimDone', 'Fade finished numbers', 'Numbers with all their mines flagged step back.'],
      ...(canVibrate ? [['haptics', 'Vibration', 'A light tap when you dig or flag.']] : []),
      ['calm', 'Reduce motion', 'Changes happen at once, without animation.'],
    ] as ['autoFlag' | 'dimDone' | 'haptics' | 'calm', string, string][] as [k, name, text]}
      <label class="row"><span><b>{name}</b><small>{text}</small></span><input type="checkbox" role="switch" bind:checked={settings[k]} /></label>
    {/each}
    <h3>Your progress</h3>
    <p class="soft">Progress stays on this device. Save a copy if you want to move it or keep it safe.</p>
    <div class="pair">
      <button class="big" onclick={() => exportProgress($state.snapshot(settings), $state.snapshot(records))}>Export</button>
      <button class="big" onclick={() => filePicker?.click()}>Import</button>
    </div>
    <input bind:this={filePicker} type="file" accept="application/json,.json" hidden onchange={importFile} />
  </Sheet>
{:else if sheet === 'stats'}
  <Sheet title="Statistics" {calm} close={back}>
    {#each statRows as { l, m, r: s } (l.id + m)}
      <section class="stat">
        <h3>{l.name}<small>{m === 'fair' ? 'No guessing' : 'Classic'}</small></h3>
        <div class="meter"><i style:width="{(s.won / s.played) * 100}%"></i></div>
        <dl>
          <div><dt>Won</dt><dd>{s.won} of {s.played}</dd></div>
          <div><dt>Best</dt><dd>{s.best === null ? 'None' : clock(s.best)}</dd></div>
          <div><dt>Average</dt><dd>{s.won ? clock(s.total / s.won) : 'None'}</dd></div>
          <div><dt>Streak</dt><dd>{s.streak} (top {s.bestStreak})</dd></div>
        </dl>
      </section>
    {:else}
      <p class="soft">Finish a game and your times, wins and streaks will show up here.</p>
    {/each}
    {#if statRows.length}<p class="soft">Games where you used a hint do not set a best time.</p>{/if}
  </Sheet>
{:else if sheet === 'help'}
  <Sheet title="How to play" {calm} close={back}>
    <p>A number tells you how many mines touch that cell, corners included. Open every cell that is not a mine.</p>
    <dl class="help">
      <div><dt>Tap</dt><dd>Dig a cell</dd></div>
      <div><dt>Hold or right-click</dt><dd>Place or remove a flag</dd></div>
      <div><dt>Tap a number</dt><dd>Open the cells around it once its mines are flagged</dd></div>
      <div><dt>Bottom switch</dt><dd>Swap what tap and hold do</dd></div>
      <div><dt>Drag and pinch</dt><dd>Move and zoom</dd></div>
      <div><dt>Keyboard</dt><dd>Arrows move, Space digs, F flags, H gives a hint, + and - zoom, 0 fits the board</dd></div>
    </dl>
    <h3>Install it</h3>
    <p class="soft">On iPhone, open this page in Safari, tap Share, then Add to Home Screen. On Android, use the browser menu and choose Install or Add to Home screen. It works offline after that.</p>
    <p class="soft">KleanSweeper is free software under the GPL. <a href="https://github.com/BriskAM/kleansweeper" target="_blank" rel="noreferrer">Source code</a></p>
  </Sheet>
{/if}

<style>
  canvas { position: fixed; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: 0; }
  canvas:not(.live) { pointer-events: none; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

  .home { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: safe center; gap: clamp(18px, 4.5dvh, 44px); overflow-y: auto; padding: calc(var(--safe-top) + 64px) 24px calc(var(--safe-bottom) + 20px); }
  .home.off { pointer-events: none; }
  .mine { width: clamp(110px, 23dvh, 190px); aspect-ratio: 1; flex: none; }
  .menu { width: min(360px, 100%); display: flex; flex-direction: column; gap: 12px; }
  .menu, nav { transition: opacity 260ms, transform 420ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  .off .menu, .off nav { opacity: 0; transform: translateY(14px); }
  .picker { display: flex; align-items: center; justify-content: space-between; }
  .names { display: grid; flex: 1; overflow: hidden; mask-image: linear-gradient(90deg, transparent, #000 18%, #000 82%, transparent); }
  .name { grid-area: 1 / 1; text-align: center; }
  .name strong { display: block; font-size: 24px; font-weight: 600; }
  .name span, .note { font-size: 14px; color: var(--soft); }
  .note { text-align: center; margin: -2px 0 8px; }
  .custom { display: grid; grid-template-rows: 0fr; opacity: 0; margin-top: -12px; transition: grid-template-rows 360ms cubic-bezier(0.2, 0.8, 0.2, 1), opacity 240ms, margin 360ms; }
  .custom.shown { grid-template-rows: 1fr; opacity: 1; margin-top: 0; }
  .custom > div { overflow: hidden; }
  .custom label { display: grid; grid-template-columns: 58px 1fr 36px; gap: 12px; align-items: center; height: 40px; font-size: 15px; }
  .custom b { text-align: right; font-variant-numeric: tabular-nums; }
  input[type='range'] { width: 100%; accent-color: var(--tile); }

  .modes, .switch { position: relative; display: grid; grid-template-columns: 1fr 1fr; background: var(--raise); border-radius: 99px; padding: 4px; }
  .modes::before, .switch::before { content: ''; position: absolute; top: 4px; bottom: 4px; left: 4px; width: calc(50% - 4px); border-radius: 99px; background: var(--tile); transform: translateX(calc(var(--at) * 100%)); transition: transform 380ms cubic-bezier(0.3, 1.35, 0.5, 1); }
  .modes::before { background: color-mix(in srgb, var(--bg) 78%, var(--fg)); }
  .modes button, .switch button { position: relative; background: none; border: 0; }
  .modes button { height: 40px; font-size: 15px; font-weight: 500; opacity: 0.65; transition: opacity 200ms; }
  .modes button[aria-checked='true'] { opacity: 1; }
  .switch button { width: 66px; height: 54px; display: grid; place-items: center; border-radius: 99px; color: var(--fg); transition: color 200ms; }
  .switch button[aria-checked='true'] { color: var(--on-tile); }
  nav { display: flex; gap: 20px; }

  .bar { position: fixed; top: 0; left: 0; right: 0; display: flex; justify-content: space-between; align-items: center; height: calc(var(--safe-top) + 60px); padding: var(--safe-top) calc(var(--safe-right) + 10px) 0 calc(var(--safe-left) + 10px); background: color-mix(in srgb, var(--bg) 86%, transparent); }
  .gap { width: 46px; flex: none; }
  .count { display: flex; align-items: baseline; gap: 16px; font-variant-numeric: tabular-nums; }
  .count strong { display: flex; align-items: center; gap: 7px; font-size: 20px; font-weight: 600; }
  .count > span { min-width: 44px; font-size: 17px; color: var(--soft); }
  .dot { width: 19px; height: 19px; display: block; }

  .themes { position: fixed; top: calc(var(--safe-top) + 7px); right: calc(var(--safe-right) + 10px); left: calc(var(--safe-left) + 10px); display: flex; justify-content: flex-end; pointer-events: none; z-index: 3; }
  .themes > .round { pointer-events: auto; flex: none; }
  .strip { display: flex; align-items: center; overflow-x: auto; scrollbar-width: none; background: color-mix(in srgb, var(--bg) 88%, var(--fg)); border-radius: 99px; padding: 0 4px; margin-right: 6px; clip-path: inset(0 0 0 100% round 99px); transition: clip-path 420ms cubic-bezier(0.2, 0.8, 0.2, 1); }
  .open .strip { clip-path: inset(0 round 99px); pointer-events: auto; }
  .strip button { flex: none; width: 40px; height: 46px; padding: 0; border: 0; background: none; display: grid; place-items: center; transform: scale(0.4); opacity: 0; transition: transform 380ms cubic-bezier(0.3, 1.5, 0.5, 1), opacity 200ms; }
  .open .strip button { transform: none; opacity: 1; transition-delay: calc((9 - var(--k)) * 22ms); }
  .strip button::before { content: ''; width: 28px; height: 28px; border-radius: 50%; box-sizing: border-box; background: var(--t); border: 8px solid var(--b); transition: border-width 260ms, box-shadow 260ms; }
  .strip button[aria-pressed='true']::before { border-width: 4px; box-shadow: 0 0 0 2px var(--fg); }

  .tools { position: fixed; bottom: calc(var(--safe-bottom) + 18px); left: 0; right: 0; display: flex; justify-content: center; align-items: center; gap: 14px; pointer-events: none; }
  .tools > :not(.gap) { pointer-events: auto; }
  .switch { background: var(--bg); box-shadow: 0 0 0 1px var(--line), 0 6px 24px rgb(0 0 0 / 0.22); }
  .bulb { background: var(--bg); box-shadow: 0 0 0 1px var(--line), 0 6px 24px rgb(0 0 0 / 0.22); }
  .hint { position: absolute; bottom: calc(100% + 14px); width: min(400px, calc(100% - 28px)); box-sizing: border-box; background: var(--bg); border-radius: 24px; padding: 18px 18px 14px 22px; box-shadow: 0 0 0 1px var(--line), 0 10px 36px rgb(0 0 0 / 0.3); }
  .hint p { margin: 0 0 12px; line-height: 1.45; }
  .hint div { display: flex; justify-content: flex-end; gap: 8px; }
  .hint button:not(.solid) { background: none; }
  .hint button { height: 42px; padding: 0 18px; border-radius: 99px; border: 0; font-weight: 600; }

  .end { position: fixed; left: 0; right: 0; bottom: calc(var(--safe-bottom) + 20px); margin: auto; width: min(420px, calc(100% - 32px)); text-align: center; }
  .end h1 { font-size: 26px; font-weight: 600; margin: 0 0 16px; }
  .end em { font-style: normal; font-size: 14px; background: var(--tile); color: var(--on-tile); border-radius: 99px; padding: 5px 12px; margin-left: 12px; vertical-align: 4px; }
  .end div, .pair { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }

  .toast { position: fixed; z-index: 20; top: calc(var(--safe-top) + 74px); left: 50%; translate: -50% 0; width: max-content; max-width: calc(100% - 48px); box-sizing: border-box; background: var(--fg); color: var(--bg); padding: 12px 20px; border-radius: 20px; font-weight: 500; text-align: center; }

  .row { display: flex; align-items: center; gap: 18px; padding: 13px 0; cursor: pointer; }
  .row span { flex: 1; }
  .row b { font-weight: 500; }
  .row small { display: block; margin-top: 2px; font-size: 14px; color: var(--soft); }
  .row input { appearance: none; flex: none; width: 52px; height: 32px; margin: 0; border-radius: 99px; background: color-mix(in srgb, var(--bg) 72%, var(--fg)); position: relative; transition: background 240ms; cursor: pointer; }
  .row input::before { content: ''; position: absolute; inset: 4px auto 4px 4px; width: 24px; border-radius: 50%; background: var(--bg); transition: transform 340ms cubic-bezier(0.3, 1.4, 0.5, 1); }
  .row input:checked { background: var(--tile); }
  .row input:checked::before { transform: translateX(20px); }
  h3 { margin: 20px 0 6px; font-size: 17px; font-weight: 600; }
  h3 small { margin-left: 10px; font-size: 14px; font-weight: 400; color: var(--soft); }
  .soft { color: var(--soft); line-height: 1.5; font-size: 15px; }
  .stat { margin-bottom: 26px; }
  .meter { height: 8px; border-radius: 9px; background: var(--raise); overflow: hidden; margin: 10px 0 14px; }
  .meter i { display: block; height: 100%; min-width: 8px; border-radius: 9px; background: var(--tile); }
  dl { margin: 0; }
  .stat dl { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; }
  .stat dl div { display: flex; justify-content: space-between; font-size: 15px; }
  dt { color: var(--soft); }
  dd { margin: 0; font-variant-numeric: tabular-nums; }
  .help div { display: grid; grid-template-columns: 128px 1fr; gap: 14px; padding: 9px 0; line-height: 1.4; }
  a { color: inherit; }
</style>
