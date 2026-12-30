<script lang="ts">
  import { onMount, tick } from 'svelte'
  import { fade, fly, scale } from 'svelte/transition'
  import { cubicIn, cubicOut } from 'svelte/easing'
  import { FLAG, Game, HIDDEN, OPEN, type Change } from './core/game'
  import { findHint, type Hint } from './core/hint'
  import type { View } from './render/camera'
  import { attachInput } from './render/input'
  import { centre } from './core/shape'
  import { Renderer } from './render/renderer'
  import { css, THEMES, type Palette } from './render/themes'
  import { makeBoard, warmUp } from './state/generator'
  import { earnAt, hints, price, reward, STARTING_HINTS } from './state/economy'
  import { setFavicon } from './state/favicon'
  import { dayBefore, daySeed, LEVELS, shaped, today, type Level } from './state/levels'
  import {
    dropGame, emptyRecord, exportProgress, loadDaily, loadRecords, loadSessions, loadSettings, loadWallet, parseProgress,
    replaceGames, saveDaily, saveGame, saveRecords, saveSettings, saveWallet, type Daily, type Mode, type Records, type Sessions,
  } from './state/store'
  import { decodeBoard, encodeBoard, shareUrl } from './state/share'
  import Glyph from './ui/Glyph.svelte'
  import Home, { type SheetName } from './ui/Home.svelte'
  import Icon from './ui/Icon.svelte'
  import Look from './ui/Look.svelte'
  import Sheet from './ui/Sheet.svelte'

  const settings = $state(loadSettings())
  let records = $state<Records>({})
  let sessions = $state.raw<Sessions>({})
  let wallet = $state(STARTING_HINTS)

  let screen = $state<'home' | 'game'>('home')
  let sheet = $state<SheetName | null>(null)

  let game: Game | null = null
  let meta = { level: 'easy' as Level['id'], mode: 'fair' as Mode, hints: 0, replay: false, first: -1 } as { level: Level['id']; mode: Mode; hints: number; replay: boolean; first: number; day?: string }
  let status = $state<Game['status']>('ready')
  let minesLeft = $state(0)
  let seconds = $state(0)
  let tool = $state<'dig' | 'flag'>('dig')
  let making = $state(false)
  let hint = $state.raw<Hint | null>(null)
  let hintStage = $state(0)
  /** The next hint step costs more than the player has. */
  let broke = $state(false)
  let earned = $state(0)
  /** A hint that was paid for stays available until the board changes. */
  let bought: { hint: Hint; stage: number } | null = null
  let newBest = $state(false)
  let toast = $state('')
  let spoken = $state('')
  let ended = $state(false)
  /** The mines or flags have appeared, so the result may show. */
  let result = $state(false)
  let onDaily = $state(false)
  const roll = () => crypto.getRandomValues(new Uint32Array(1))[0]
  /** Decides the shape of the next irregular board, so the menu can show it. */
  let shapeSeed = $state(roll())
  let day = $state(today())
  let daily = $state<Daily | null>(loadDaily())
  const dailyDone = $derived(daily?.day === day)
  let hintCard = $state<HTMLElement>()
  /** The board is larger than the screen shows. `lastView` is where to go back to. */
  let zoomed = $state(false)
  let roomy = $state(false)
  let lastView: View | null = null

  let canvas: HTMLCanvasElement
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
  let rail = $state(false)
  const level = $derived.by((): Level => {
    const s = settings.level === 'shared' && sessions.shared
    if (s) return { id: 'shared', name: 'Shared board', w: s.board.w, h: s.board.h, mines: s.board.mines, challenge: 'any' }
    const l = LEVELS.find((l) => l.id === settings.level) ?? LEVELS[0]
    if (l.id === 'custom') return { ...l, ...settings.custom }
    if (l.id === 'daily') return shaped(l, daySeed(day))
    if (l.id === 'irregular') {
      const saved = sessions.irregular?.board
      return saved ? { ...l, w: saved.w, h: saved.h, mines: saved.mines, hole: saved.hole, shape: saved.shape } : shaped(l, shapeSeed)
    }
    return wide ? { ...l, w: l.h, h: l.w } : l
  })
  const systemDark = matchMedia('(prefers-color-scheme: dark)')
  let systemIsDark = $state(systemDark.matches)
  const dark = $derived(settings.appearance === 'auto' ? systemIsDark : settings.appearance === 'dark')
  const colours = $derived.by(() => {
    if (settings.theme === 'own') return settings.own
    const t = THEMES.find((t) => t.id === settings.theme) ?? THEMES[0]
    return dark ? t.dark : t.light
  })
  const canVibrate = 'vibrate' in navigator

  $effect(() => saveSettings($state.snapshot(settings)))
  $effect(() => {
    if (!ready) return
    r.calm = calm
    r.dimDone = settings.dimDone
    r.colourNumbers = settings.colourNumbers
    r.gridLines = settings.gridLines
    r.roundTo = settings.corners
    document.documentElement.classList.toggle('calm', calm)
    r.wake()
  })
  let shown: Palette | null = null
  $effect(() => {
    if (ready) r.setMarks(settings.mine, settings.flag)
    if (ready && shown) setFavicon(shown, settings.mine)
  })
  $effect(() => {
    if (ready) r.setTheme({ ...colours })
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
    rail = railQuery.matches
    r.camera.insets = {
      top: safe('top') + (rail ? 16 : 60), bottom: safe('bottom') + (ended ? (rail ? 124 : 192) : hint ? (hintCard?.offsetHeight ?? 130) + (rail ? 28 : 88) : rail ? 16 : 84),
      left: safe('left') + (rail ? 156 : 16), right: safe('right') + 16,
    }
    // A mouse can hit much smaller cells than a finger.
    r.camera.comfort = matchMedia('(pointer: coarse)').matches ? (Math.min(innerWidth, innerHeight) >= 700 ? 46 : 38) : 24
  }
  const railQuery = matchMedia('(min-width: 860px), (orientation: landscape) and (max-height: 500px)')
  /** Settings for a new board. An irregular one uses up the shape on the menu, and the next shape is chosen. */
  function nextBoard(): Level {
    if (level.id !== 'irregular') return level
    const l = LEVELS.find((l) => l.id === 'irregular')!
    const out = shaped(l, shapeSeed)
    // Not at once: the menu is still fading out and would show the next shape for a moment.
    setTimeout(() => (shapeSeed = roll()), 400)
    return out
  }

  function begin(g: Game, m: typeof meta, time: number) {
    game = g
    meta = m
    seconds = time
    tool = 'dig'
    hint = null
    hintStage = 0
    bought = null
    earned = 0
    newBest = false
    ended = result = g.status === 'won' || g.status === 'lost'
    focus = null
    insets()
    r.cursor = null
    onDaily = m.level === 'daily'
    r.load(g, !m.replay && m.first < 0)
    lastView = null
    roomy = r.camera.playSize() > r.camera.fitSize() * 1.15
    sync()
  }

  async function enter(g: Game, m: typeof meta, time = 0, view?: View, mines?: Uint8Array) {
    // A tap while the last board is still closing waits for it instead of being lost.
    await closing
    if (screen === 'game') return
    warmUp()
    const me = ++visit
    history.pushState({ view: 'game' }, '')
    screen = 'game'
    begin(g, m, time)
    // Resume where the player left off, so the card opens straight into that place.
    if (g.status === 'playing') {
      const first = { x: (m.first % g.w) + 0.5, y: Math.floor(m.first / g.w) + 0.5, s: r.camera.playSize() }
      if (view) r.camera.show(view)
      else if (m.first >= 0) r.camera.show(first)
    }
    const opened = r.show(true, calm ? 0 : 190)
    if (!mines) return
    // The first dig is part of the board, so the game makes it.
    await opened
    if (me !== visit || game !== g) return
    g.setMines(mines)
    done(g.dig(m.first))
    zoomToPlay(m.first)
  }

  function play(fresh: boolean) {
    const s = sessions[level.id]
    if (s && !fresh) enter(Game.restore(s.board), { level: s.level, mode: s.mode, hints: s.hints, replay: s.replay, first: s.first, day: s.day }, s.seconds, s.view)
    else if (level.id === 'daily') playDaily()
    else enter(new Game(nextBoard()), { level: level.id, mode: settings.mode, hints: 0, replay: false, first: -1 })
  }

  /** The same board and the same first dig for everyone on this date. */
  async function playDaily() {
    const l = level
    const first = centre({ hole: l.hole! }, l.w, l.h)
    const b = await makeBoard({ w: l.w, h: l.h, mines: l.mines, hole: l.hole, first, seed: daySeed(day), noGuess: true, challenge: 'any' })
    enter(new Game(l), { level: 'daily', mode: 'fair', hints: 0, replay: dailyDone, first, day }, 0, undefined, b.mineMap)
  }

  /** The date can change while the app stays open. Yesterday's board makes room for the new one. */
  function checkDay() {
    day = today()
    if (sessions.daily && sessions.daily.day !== day && !(screen === 'game' && meta.level === 'daily')) {
      sessions = { ...sessions, daily: undefined }
      dropGame('daily')
    }
  }

  /** A shared board is gone once it is finished, so its card must not stay selected. */
  function leaveShared() {
    if (settings.level === 'shared' && !sessions.shared) settings.level = 'easy'
  }

  /** Start again from the end screen. The old board leaves before the new one arrives. */
  async function again(replay: boolean) {
    const old = game
    if (!old || leaving) return
    if (!replay) leaveShared()
    const me = visit
    const fresh = new Game(replay ? old : nextBoard())
    ended = result = false
    await r.show(false)
    if (me !== visit) return
    begin(fresh, replay ? { ...meta, hints: 0, replay: meta.level !== 'daily' || meta.replay } : { level: level.id, mode: settings.mode, hints: 0, replay: false, first: -1 }, 0)
    const { first } = meta
    await r.show(true)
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
    leaveShared()
    screen = 'home'
    checkDay()
    await r.show(false)
    r.clear()
    game = null
    leaving = false
  }

  function openSheet(name: SheetName) {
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
    // A size that is easy to hit was chosen by the player, so it stays.
    if (cam.s >= cam.comfort || s <= cam.s * 1.15) return
    const at = { x: (cell % game.w) + 0.5, y: Math.floor(cell / game.w) + 0.5 }
    cam.glide(performance.now(), calm ? 0 : 900, s, at, { x: innerWidth / 2, y: innerHeight / 2 })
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
      const s = { board: game.snapshot(), ...meta, seconds, view: r.camera.view() }
      sessions = { ...sessions, [meta.level]: s }
      saveGame(s)
    }
  }

  async function firstDig(i: number) {
    const g = game
    if (!g || making) return
    making = true
    r.hold([i], 1.2)
    const { challenge } = LEVELS.find((l) => l.id === meta.level)!
    const seed = crypto.getRandomValues(new Uint32Array(1))[0]
    const board = await makeBoard({ w: g.w, h: g.h, mines: g.mines, hole: g.hole && $state.snapshot(g.hole), first: i, seed, noGuess: meta.mode === 'fair', challenge })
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
    bought = null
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
    sessions = { ...sessions, [meta.level]: undefined }
    dropGame(meta.level)
    ended = true
    if (calm) {
      insets()
      r.camera.fit()
    }
    minesLeft = won ? 0 : minesLeft
    spoken = won ? `Board cleared in ${clock(seconds)}` : 'You hit a mine'
    if (meta.replay) return
    if (won) {
      earned = reward(meta.level, game!)
      setWallet(wallet + earned)
    }
    if (won && meta.level === 'daily' && meta.day) {
      daily = { day: meta.day, seconds, streak: daily?.day === dayBefore(meta.day) ? daily.streak + 1 : 1 }
      saveDaily($state.snapshot(daily))
    }
    const key = `${meta.level}:${meta.mode}`
    const rec = { ...(records[key] ?? emptyRecord()) }
    rec.played++
    if (won) {
      rec.won++
      rec.streak++
      rec.bestStreak = Math.max(rec.bestStreak, rec.streak)
      rec.total += seconds
      // Custom boards differ in size, so a best time would mean nothing.
      if (!meta.hints && meta.level !== 'custom' && meta.level !== 'daily' && (rec.best === null || seconds < rec.best)) {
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
    if (g.status === 'ready') return void (meta.replay || meta.first >= 0 || g.hole?.[i] || firstDig(i))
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
  /** On very small tiles a tap goes closer first, so it never digs the wrong one. */
  const touch = (i: number, how: 'dig' | 'flag') => (r.camera.tiny && !ended ? zoomToPlay(i) : act(i, how))
  const other = () => (tool === 'dig' ? 'flag' : 'dig')

  function setWallet(v: number) {
    wallet = v
    saveWallet(v)
  }
  /** Pay for the steps between two hint stages. Returns false when there is not enough. */
  function pay(from: number, to: number) {
    const cost = settings.freeHints ? 0 : price(from, to)
    broke = cost > wallet
    if (broke) return false
    if (cost) setWallet(wallet - cost)
    return true
  }

  async function askHint() {
    if (!game || status !== 'playing') return
    if (hint) return void moreHint()
    const h = bought?.hint ?? findHint(game, focus)
    if (!h) return say(meta.mode === 'fair' ? 'No logical move found here.' : 'Nothing can be proved here, so you will have to guess. No charge.')
    const stage = bought?.stage ?? 1
    if (!bought) {
      if (!pay(0, 1)) return
      meta.hints++
      bought = { hint: h, stage }
    }
    hint = h
    hintStage = stage
    // The board makes room for the card, so the card has to exist first.
    await tick()
    if (hint !== h) return
    insets()
    r.showHint(h, stage)
    spoken = hintText
    keep()
  }
  // A wrong flag has no numbers to explain, so it goes straight to the answer.
  const nextStage = $derived(hintStage === 1 && !hint?.sources.length ? 3 : hintStage + 1)
  const hintText = $derived(!hint ? '' : hintStage === 1 ? 'There is a move in the marked area. Can you see it?' : hintStage === 2 ? hint.why : hint.result)
  async function moreHint() {
    if (!hint || !bought) return
    if (hintStage >= 3) return clearHint()
    if (!pay(hintStage, nextStage)) return clearHint(true)
    hintStage = nextStage
    bought.stage = hintStage
    const shownHint = hint
    await tick()
    if (hint !== shownHint) return
    insets()
    r.showHint(hint, hintStage)
    spoken = hintText
  }
  function clearHint(stayBroke = false) {
    if (!stayBroke) broke = false
    if (!hint) return
    hint = null
    insets()
    r.showHint(null)
  }
  const earnLevel = $derived.by(() => {
    void broke
    return LEVELS.find((l) => l.id === earnAt(meta.level))
  })
  /** Pause this game and go to an easier level to earn hints. */
  async function goEarn() {
    const to = earnLevel
    if (!to) return
    back()
    await new Promise((ok) => addEventListener('popstate', ok, { once: true }))
    await closing
    settings.level = to.id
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
      if (hint || broke) clearHint()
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
      if (r.cursor === null) {
        const mid = focus ?? Math.floor(g.h / 2) * g.w + Math.floor(g.w / 2)
        r.cursor = g.hole?.[mid] ? g.hole.indexOf(0) : mid
      } else {
        // Jump over holes. Stay put when there is no cell on that side.
        const [dx, dy] = step[e.key]
        let x = (r.cursor % g.w) + dx, y = Math.floor(r.cursor / g.w) + dy
        while (g.hole?.[y * g.w + x] && x >= 0 && y >= 0 && x < g.w && y < g.h) [x, y] = [x + dx, y + dy]
        if (x >= 0 && y >= 0 && x < g.w && y < g.h) r.cursor = y * g.w + x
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
    else if (k === 'n' && ended) again(onDaily)
    else if (k === 'x') tool = other()
    else if (k === '+' || k === '=' || k === '-') {
      r.camera.smoothZoom(innerWidth / 2, innerHeight / 2, k === '-' ? 1 / 1.3 : 1.3)
      r.wake()
    } else if (k === '0') {
      r.camera.glideFit(performance.now(), calm ? 0 : 400)
      r.wake()
    }
  }

  // ---------- sharing and save files ----------

  async function share(g: Game, first: number, mode: Mode, text: string) {
    const url = shareUrl(encodeBoard(g, first, mode))
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'KleanSweeper', text, url })
      await navigator.clipboard.writeText(`${text} ${url}`)
      say('Link copied. It opens this exact board.')
    } catch (e) {
      if ((e as Error).name !== 'AbortError') say('Could not share the link from this browser.')
    }
  }
  function shareSaved() {
    const s = sessions[settings.level]
    if (s) share(Game.restore(s.board), s.first, s.mode, 'Try this KleanSweeper board.')
  }
  function shareResult() {
    if (!game) return
    const text = status === 'won' ? `I cleared this board in ${clock(seconds)}. Can you beat it?` : 'This board got me. Can you clear it?'
    share(game, meta.first, meta.mode, text)
  }
  /** Boards from links wait on the menu, so opening one never disturbs a running game. */
  function openLink() {
    const code = location.hash.match(/^#b=([\w-]+)$/)?.[1]
    if (!code) return
    history.replaceState(history.state, '', location.pathname + location.search)
    const s = decodeBoard(code)
    if (!s) return say('This link is damaged, so the board could not be opened.')
    sessions = { ...sessions, shared: s }
    saveGame(s)
    if (screen === 'home') settings.level = 'shared'
    else say('The shared board waits on the menu.')
  }

  async function importFile(e: Event) {
    const input = e.currentTarget as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file) return
    try {
      const p = parseProgress(await file.text())
      records = p.records
      sessions = p.sessions
      await replaceGames(p.sessions)
      setWallet(p.wallet)
      await saveRecords($state.snapshot(records))
      say('Your save is loaded.')
    } catch {
      say('That file is not a KleanSweeper save file. Nothing was changed.')
    }
  }

  onMount(() => {
    r = new Renderer(canvas, colours)
    const root = document.documentElement.style
    const bar = document.querySelector('meta[name=theme-color]')
    r.onPalette = (p) => {
      root.setProperty('--bg', css(p.bg))
      root.setProperty('--tile', css(p.tile))
      root.setProperty('--fg', css(p.fg))
      root.setProperty('--on-tile', css(p.onTile))
    }
    r.onTheme = (p) => {
      shown = p
      setFavicon(p, settings.mine)
      root.colorScheme = p.dark ? 'dark' : 'light'
      bar?.setAttribute('content', `rgb(${p.bg.map(Math.round).join(',')})`)
    }
    r.onEnd = insets
    r.onResult = () => (result = true)
    r.onTint = (on) => document.documentElement.classList.toggle('tint', on)
    r.onZoom = (z) => (zoomed = z)
    r.announce()
    ready = true
    insets()
    r.resize()
    document.fonts.load('650 20px "Figtree Variable"', '12345678').then(() => r.fontReady())
    loadRecords().then((v) => (records = v))
    loadSessions().then((v) => {
      sessions = v
      openLink()
      leaveShared()
      checkDay()
    })
    addEventListener('hashchange', openLink)
    loadWallet().then((v) => (wallet = v))

    const detach = attachInput(canvas, r, {
      active: () => screen === 'game' && !leaving && !making && game !== null && !(r.unfolding && game.status === 'playing'),
      tap: (i) => touch(i, tool),
      alt: (i) => touch(i, other()),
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
      const fit = cam.fitSize()
      const fitted = Math.abs(cam.s - fit) < 0.5
      const smaller = cam.s < fit
      r.resize()
      if (game && (fitted || (!smaller && cam.s < cam.fitSize()) || ended || status === 'ready')) cam.fit()
      r.wake()
    }
    let last = performance.now()
    let ticks = 0
    const timer = setInterval(() => {
      const now = performance.now()
      if (status === 'playing' && screen === 'game' && !sheet && !document.hidden) seconds += Math.min(now - last, 1000) / 1000
      last = now
      // Moves save at once. This only keeps the clock fresh in case the app is killed.
      if (++ticks % 50 === 0 && screen === 'game' && !document.hidden) keep()
    }, 200)
    const hide = () => {
      if (!document.hidden) checkDay()
      else if (screen === 'game') keep()
    }
    const motion = () => (systemWantsCalm = systemCalm.matches)
    const light = () => (systemIsDark = systemDark.matches)
    systemDark.addEventListener('change', light)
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
      removeEventListener('hashchange', openLink)
      removeEventListener('pagehide', keep)
      document.removeEventListener('visibilitychange', hide)
      systemCalm.removeEventListener('change', motion)
      systemDark.removeEventListener('change', light)
    }
  })

  const statRows = $derived(
    LEVELS.flatMap((l) => (['fair', 'classic'] as Mode[]).map((m) => ({ l, m, r: records[`${l.id}:${m}`] }))).filter((x) => x.r?.played),
  )
  const verbs = matchMedia('(pointer: coarse)').matches ? ['Tap', 'Hold'] : ['Click', 'Right-click']
  /** Switch between the whole board and the place the player was at. */
  function whole() {
    const cam = r.camera
    const now = performance.now()
    if (zoomed) {
      lastView = cam.view()
      cam.glideFit(now, ms(620))
    } else if (lastView) cam.glide(now, ms(620), lastView.s, lastView, cam.middle)
    else zoomToPlay(focus ?? (Math.floor(game!.h / 2) * game!.w + Math.floor(game!.w / 2)))
    r.wake()
  }
  function zoom(by: number) {
    if (by) r.camera.smoothZoom(innerWidth / 2, innerHeight / 2, by)
    else r.camera.glideFit(performance.now(), calm ? 0 : 400)
    r.wake()
  }
  const ms = (n: number) => (calm ? 0 : n)
  /** Where the dock goes when it leaves: down on phones, to the side on wide screens. */
  const away = $derived(rail ? { x: ms(-24) } : { y: ms(14) })
</script>

<svelte:window onkeydown={key} />

<canvas bind:this={canvas} class={{ live: screen === 'game' }} aria-label="Minesweeper board. Use the arrow keys to move, Space to dig and F to flag."></canvas>
<div class="sr" aria-live="polite">{spoken}</div>

<Home bind:settings={() => settings, (v) => Object.assign(settings, v)} {level} {daily} {dailyDone} shuffle={() => (shapeSeed = roll())} {sessions} {wallet} {clock} {play} share={shareSaved} away={screen !== 'home'} open={openSheet} />

{#if screen === 'game'}
  <header class="bar" in:fade={{ duration: ms(260), delay: ms(160) }} out:fade={{ duration: ms(200) }}>
    <button class="tool" onclick={back} aria-label="Pause and go to menu"><Icon name="back" /></button>
    <div class="facts">
      <span class="left"><Glyph kind="flag" id={settings.flag} size={21} /><b>{minesLeft}</b></span>
      <span class="time"><Icon name="clock" size={19} /><b>{clock(seconds)}</b></span>
    </div>
    {#if roomy && !ended}<button transition:fade={{ duration: ms(200) }} class="tool whole" onclick={whole} aria-label={zoomed ? 'Show the whole board' : 'Zoom back in'}>{#key zoomed}<i transition:scale={{ start: 0.8, duration: ms(200) }}><Icon name={zoomed ? 'fit' : 'plus'} /></i>{/key}</button>{/if}
    <button class="tool look" onclick={() => openSheet('look')} aria-label="Look"><Icon name="look" /></button>
  </header>

  {#if !ended}
    <div class="dock" in:fly|global={{ ...away, duration: ms(460), delay: ms(280), easing: cubicOut }} out:fly|global={{ ...away, duration: ms(220), easing: cubicIn }}>
      <div class="seg modes" role="radiogroup" aria-label="What a tap does" style:--n="2" style:--at={tool === 'dig' ? 0 : 1}>
        <button role="radio" aria-checked={tool === 'dig'} onclick={() => (tool = tool === 'dig' ? 'flag' : 'dig')}><Icon name="dig" size={21} /><span>Dig<small>{tool === 'dig' ? verbs[0] : verbs[1]}</small></span></button>
        <button role="radio" aria-checked={tool === 'flag'} onclick={() => (tool = tool === 'flag' ? 'dig' : 'flag')}><Glyph kind="flag" id={settings.flag} size={22} /><span>Flag<small>{tool === 'flag' ? verbs[0] : verbs[1]}</small></span></button>
      </div>
      <button class="ask" onclick={askHint} disabled={status !== 'playing'} aria-label={settings.freeHints ? 'Hint' : `Hint. You have ${hints(wallet)}`}><Icon name="bulb" size={20} /><b>{settings.freeHints ? '∞' : wallet / 10}</b></button>
      <div class="zoom">
        <button class="tool" onclick={() => zoom(1.3)} aria-label="Zoom in"><Icon name="plus" /></button>
        <button class="tool" onclick={() => zoom(1 / 1.3)} aria-label="Zoom out"><Icon name="minus" /></button>
        <button class="tool" onclick={() => zoom(0)} aria-label="Fit board"><Icon name="fit" /></button>
      </div>
    </div>
  {/if}

  {#if (hint || broke) && !ended}
    <div class="card hint" bind:this={hintCard} in:fly|global={{ y: ms(28), duration: ms(280), easing: cubicOut }} out:fly|global={{ y: ms(28), duration: ms(150), easing: cubicIn }}>
      {#if broke}
        <p><b>Not enough hints.</b> {earnLevel ? `Win ${earnLevel.name} to earn ${hints(reward(earnLevel.id, earnLevel))}. This game stays paused and waits for you.` : 'Win games to earn more, or turn on unlimited hints in Settings.'}</p>
        <div><button class="btn" onclick={() => clearHint()}>Keep trying</button>{#if earnLevel}<button class="btn solid" onclick={goEarn}>Go to {earnLevel.name}</button>{/if}</div>
      {:else}
        <p>{hintText}</p>
        <div><button class="btn" onclick={() => clearHint()}>Got it</button>{#if hintStage < 3}<button class="btn solid" onclick={moreHint}>{nextStage === 2 ? 'Why?' : 'Show me'}{#if !settings.freeHints}<small>{price(hintStage, nextStage) / 10}</small>{/if}</button>{/if}</div>
      {/if}
    </div>
  {/if}

  {#if result}
    <section class="card end" in:fly|global={{ y: ms(12), duration: ms(440), easing: cubicOut }} out:fly|global={{ y: ms(16), duration: ms(180), easing: cubicIn }}>
      <h1>{status === 'won' ? `Cleared in ${clock(seconds)}` : 'You hit a mine'}</h1>
      {#if newBest || earned}<p>{#if onDaily && daily && daily.streak > 1}<b>{daily.streak} days in a row.</b> {/if}{#if newBest}<b>New best time.</b> {/if}{#if earned}<Icon name="bulb" size={21} /> You earned {hints(earned)}.{/if}</p>{/if}
      <div class="pair">
        {#if !onDaily}<button class="btn" onclick={() => again(true)}>Same board</button>{/if}
        <button class={['btn', { wide: onDaily }]} onclick={shareResult}><Icon name="share" size={21} />Share</button>
        {#if onDaily && status === 'won'}<button class="btn solid wide" onclick={back}>Back to menu</button>
        {:else}<button class="btn solid wide" onclick={() => again(onDaily)}>{onDaily ? 'Try again' : 'New game'}</button>{/if}
      </div>
    </section>
  {/if}
{/if}

{#if toast}<div class="toast" role="status" transition:fly={{ y: ms(-20), duration: ms(260) }}>{toast}</div>{/if}

{#if sheet === 'look'}
  <Sheet title="Look" clear {calm} close={back}><Look bind:settings={() => settings, (v) => Object.assign(settings, v)} {dark} /></Sheet>
{:else if sheet === 'settings'}
  <Sheet title="Settings" {calm} close={back}>
    {#each [
      ['freeHints', 'Unlimited hints', 'Hints cost nothing. Wins still add to your balance.'],
      ['autoFlag', 'Flag from numbers', 'Tapping a number flags its neighbours when they must all be mines.'],
      ['dimDone', 'Fade finished numbers', 'Numbers with all their mines flagged step back.'],
      ...(canVibrate ? [['haptics', 'Vibration', 'A light tap when you dig or flag.']] : []),
      ['calm', 'Reduce motion', 'Changes happen at once, without animation.'],
    ] as ['freeHints' | 'autoFlag' | 'dimDone' | 'haptics' | 'calm', string, string][] as [k, name, text]}
      <label class="row"><span><b>{name}</b><small>{text}</small></span><input type="checkbox" role="switch" bind:checked={settings[k]} /></label>
    {/each}
    <h3>Your save</h3>
    <p class="soft">Games save by themselves after every move, one per level, on this device only. Export a file with your games, stats and hints to keep it safe or move it. Importing replaces what is here.</p>
    <div class="pair">
      <button class="btn" onclick={() => exportProgress($state.snapshot(settings), $state.snapshot(records), wallet, sessions)}>Export</button>
      <button class="btn" onclick={() => filePicker?.click()}>Import</button>
    </div>
    <input bind:this={filePicker} type="file" accept="application/json,.json" hidden onchange={importFile} />
  </Sheet>
{:else if sheet === 'stats'}
  <Sheet title="Stats" {calm} close={back}>
    {#each statRows as { l, m, r: s } (l.id + m)}
      <section class="stat">
        <h3>{l.name}{m === 'classic' ? ', classic' : ''}</h3>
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
  <Sheet title="Help" {calm} close={back}>
    <p class="lead">A number tells you how many mines touch that cell, corners included. Open every cell that is not a mine.</p>
    <dl class="help">
      <div><dt>Dig mode</dt><dd>Tap digs, hold places a flag</dd></div>
      <div><dt>Flag mode</dt><dd>Tap places a flag, hold digs</dd></div>
      <div><dt>Tap a number</dt><dd>Opens the cells around it once its mines are flagged, or flags them when they must all be mines</dd></div>
      <div><dt>Move</dt><dd>Drag, pinch or use the mouse wheel</dd></div>
      <div><dt>Mouse</dt><dd>Right-click does what holding does</dd></div>
      <div><dt>Keyboard</dt><dd>Arrows move, Space digs, F flags, X swaps the mode, H gives a hint, + and - zoom, 0 fits the board</dd></div>
    </dl>
    <h3>Other boards</h3>
    <p class="soft">Irregular boards come in shapes such as hearts, rings and islands. There are no cells outside the shape, so numbers only count what is there. Daily is one board for everyone, new each day. Clear it to keep your streak.</p>
    <h3>Earning hints</h3>
    <p class="soft">Win to earn: Easy {reward('easy', LEVELS[0]) / 10}, Medium {reward('medium', LEVELS[1]) / 10}, Hard {reward('hard', LEVELS[2]) / 10}, Extreme {reward('extreme', LEVELS[3]) / 10}, Irregular {reward('irregular', LEVELS[4]) / 10}, Daily {reward('daily', LEVELS[5]) / 10}. A hint has three steps: where to look costs {price(0, 1) / 10}, why costs {price(1, 2) / 10} and the answer costs {price(2, 3) / 10}.</p>
    <p class="soft">Stuck? Leave your game paused and win an easier one. Each level keeps its own paused game.</p>
    <h3>Install it</h3>
    <p class="soft">On iPhone or iPad, open this page in Safari, tap Share, then Add to Home Screen. On Android or a computer, use the browser menu and choose Install. It works offline after that.</p>
    <p class="soft">KleanSweeper is free software under the GPL. <a href="https://github.com/BriskAM/kleansweeper" target="_blank" rel="noreferrer">Source code</a></p>
  </Sheet>
{/if}

<style>
  canvas { position: fixed; inset: 0; width: 100%; height: 100%; display: block; touch-action: none; outline: 0; }
  canvas:not(.live) { pointer-events: none; }
  .sr { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

  /* Buttons are 44 wide with a 22 icon, so pulling them out by 11 puts the icon on the gutter. */
  .bar { position: fixed; top: 0; left: 0; right: 0; display: grid; grid-template-columns: var(--h) var(--h) 1fr var(--h) var(--h); align-items: center; padding: calc(var(--safe-top) + 4px) calc(var(--safe-right) + var(--g) - 11px) 4px calc(var(--safe-left) + var(--g) - 11px); background: color-mix(in srgb, var(--bg) 80%, transparent); }
  .bar > * { grid-row: 1; }
  .whole { grid-column: 4; }
  .whole i { grid-area: 1 / 1; display: grid; }
  .look { grid-column: 5; }
  .facts { grid-column: 3; display: flex; justify-content: center; gap: 22px; font-size: 17px; line-height: 1; }
  .facts span { display: flex; align-items: center; gap: 6px; }

  .dock { position: fixed; left: 0; right: 0; margin: auto; bottom: calc(var(--safe-bottom) + var(--g)); width: min(360px, calc(100% - 2 * var(--g))); box-sizing: border-box; display: flex; gap: 4px; padding: 4px; background: var(--bg); border-radius: var(--r-l); box-shadow: var(--shade); }
  /* One box with one moving highlight. 16 outside, less 4 of padding, gives 12. */
  .modes { flex: 1; background: none; padding: 0; }
  .modes::before { inset: 0 auto 0 0; width: 50%; border-radius: 12px; }
  .modes button { height: var(--h); display: flex; align-items: center; justify-content: center; gap: 9px; text-align: left; font-weight: 600; line-height: 1.15; }
  .modes small { display: block; font-size: 12px; font-weight: 500; }
  .ask { flex: none; width: 72px; padding: 0; display: flex; align-items: center; justify-content: center; gap: 5px; border: 0; border-radius: var(--r-m); background: none; font-size: 15px; transition: transform var(--spring); }
  .ask:active:not(:disabled) { transform: scale(0.95); }
  .zoom { display: none; }

  .card { position: fixed; left: var(--rail, 0px); right: 0; margin: auto; bottom: calc(var(--safe-bottom) + var(--g) + 60px); width: min(360px, calc(100% - var(--rail, 0px) - 2 * var(--g))); box-sizing: border-box; background: var(--bg); border-radius: var(--r-l); padding: var(--pad); box-shadow: var(--shade); }
  .hint div { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
  .hint .btn small { font-size: 15px; font-weight: 500; }
  .end { bottom: calc(var(--safe-bottom) + var(--g)); padding: 0; background: none; border-radius: 0; box-shadow: none; text-align: center; }
  .end h1 { font-size: 22px; line-height: 1.2; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 14px; }
  .end p { margin: -8px 0 14px; display: flex; align-items: center; justify-content: center; gap: 6px; }
  .wide { grid-column: 1 / 3; }

  .toast { position: fixed; z-index: 20; top: calc(var(--safe-top) + 72px); left: 50%; translate: -50% 0; width: max-content; max-width: calc(100% - 2 * var(--g)); box-sizing: border-box; background: var(--fg); color: var(--bg); padding: 12px 16px; border-radius: var(--r-m); font-weight: 550; text-align: center; }

  /* PC, landscape tablets and phones on their side: one rail, with every icon on the same vertical line. */
  @media (min-width: 860px), (orientation: landscape) and (max-height: 500px) {
    .bar, .dock { --w: 124px; left: calc(var(--safe-left) + var(--g)); right: auto; margin: 0; width: var(--w); box-sizing: border-box; background: none; padding: 0; box-shadow: none; border-radius: 0; }
    .card { --rail: calc(var(--safe-left) + 140px); bottom: calc(var(--safe-bottom) + var(--g)); }
    .bar { top: calc(var(--safe-top) + var(--g)); grid-template-columns: var(--h) var(--h); justify-content: space-between; row-gap: 12px; }
    .bar > * { grid-row: auto; grid-column: auto; }
    /* A solid strip, so a zoomed board never runs under the icons. */
    .bar::before { content: ''; position: fixed; z-index: -1; inset: 0 auto 0 0; width: calc(var(--safe-left) + var(--g) + 124px + 8px); background: var(--bg); }
    .whole { order: 4; }
    .facts { order: 3; grid-column: 1 / 3; flex-direction: column; gap: 12px; padding-left: 11px; }
    .facts span { height: 22px; }
    .dock { flex-direction: column; bottom: calc(var(--safe-bottom) + var(--g)); }
    .modes { grid-template-columns: 1fr; flex: none; background: var(--raise); padding: 3px; --x: 0; --y: var(--at); }
    .modes::before { inset: 3px 3px auto; width: auto; border-radius: var(--r-s); height: calc((100% - 6px) / 2); }
    .modes button { justify-content: flex-start; padding: 0 0 0 8px; }
    .modes small { white-space: nowrap; }
    .ask { width: auto; height: var(--h); justify-content: flex-start; padding: 0 0 0 11px; gap: 10px; }
  }
  @media (min-width: 860px) and (min-height: 620px) {
    .zoom { display: grid; grid-template-columns: repeat(3, 1fr); background: var(--raise); border-radius: var(--r-m); }
    .zoom .tool { width: auto; }
    .whole { display: none; }
  }
  @media (min-width: 860px), (orientation: landscape) and (max-height: 500px) {
    .end { width: min(480px, calc(100% - var(--rail, 0px) - 2 * var(--g))); }
    .end .pair { grid-template-columns: repeat(3, 1fr); }
    .end .wide { grid-column: auto; }
  }
  @media (orientation: landscape) and (max-height: 500px) { .bar { row-gap: 4px; } .facts { gap: 4px; } }

  .stat { margin-bottom: 28px; }
  .stat h3 { margin-top: 8px; }
  .meter { height: 4px; border-radius: 2px; background: var(--line); overflow: hidden; margin-bottom: 14px; }
  .meter i { display: block; height: 100%; border-radius: 4px; background: var(--tile); }
  dl { margin: 0; }
  .stat dl { display: grid; grid-template-columns: 1fr 1fr; gap: 10px 24px; }
  .stat dl div { display: flex; justify-content: space-between; }
  dt { color: var(--soft); }
  dd { margin: 0; }
  .lead { font-size: 15px; margin: 0 0 12px; }
  .help div { display: grid; grid-template-columns: 112px 1fr; gap: 16px; padding: 8px 0; }
  a { color: inherit; }
</style>
