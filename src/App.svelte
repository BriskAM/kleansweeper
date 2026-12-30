<script lang="ts">
  import { onMount, tick, untrack } from 'svelte'
  import { fade, fly, scale } from 'svelte/transition'
  import { cubicIn, cubicOut } from 'svelte/easing'
  import { FLAG, Game, HIDDEN, OPEN, type Change } from './core/game'
  import { findHint, type Hint } from './core/hint'
  import type { GridKind } from './core/grid'
  import { learn, Proofs, visible, type Lesson } from './core/lesson'
  import { TOPICS } from './core/puzzle'
  import { CHORD, CHORD_FLAG, DIG, MARK, pace, perform, type Beat, type Move } from './core/replay'
  import { HELLO, HINT, NO, RIGHT, tune } from './core/tune'
  import type { View } from './render/camera'
  import { attachInput } from './render/input'
  import { centre } from './core/shape'
  import { Renderer } from './render/renderer'
  import { css, THEMES, type Palette } from './render/themes'
  import { makeBoard, warmUp } from './state/generator'
  import { earnAt, hints, price, reward, STARTING_HINTS } from './state/economy'
  import { setFavicon } from './state/favicon'
  import { listen, play as sing, setSound } from './state/sound'
  import { dayBefore, daySeed, LEVELS, shaped, today, type Level } from './state/levels'
  import * as practice from './state/practice'
  import {
    dropGame, emptyRecord, exportProgress, loadDaily, loadPractice, loadRecords, loadSessions, loadSettings, loadWallet, parseProgress,
    replaceGames, saveDaily, saveGame, savePractice, saveRecords, saveSettings, saveWallet, type Daily, type Mode, type Records, type Sessions,
  } from './state/store'
  import { decodeBoard, decodeFilm, encodeBoard, encodeFilm, shareUrl, type Film } from './state/share'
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
  let meta = { level: 'easy' as Level['id'], mode: 'fair' as Mode, hints: 0, replay: false, first: -1 } as { level: Level['id']; mode: Mode; hints: number; replay: boolean; first: number; day?: string; moves?: Move[] }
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
  /** How long the next card or dock waits, so the one before it has left the same place. */
  let lag = $state(280)
  let onDaily = $state(false)
  /** What the board is used for. Everything but `play` looks at a board without playing it. */
  let scene = $state<'play' | 'learn' | 'watch' | 'puzzle'>('play')
  /** The cell of the last move, to explain a loss. */
  let lastCell = -1
  let lesson = $state.raw<Lesson | null>(null)
  let lessonAt = $state(0)
  const lessonStep = $derived(lesson?.steps[lessonAt])
  /** The losing dig is one of several mines in this step, so the board marks it. */
  const ringed = $derived(!!lessonStep && lessonStep.mines.length > 1 && lessonStep.mines.includes(game!.exploded ?? -1))
  /** The game that is being watched. `guest` means it came from a link. */
  let film = $state.raw<{ film: Film; beats: Beat[]; guest: boolean } | null>(null)
  let filmAt = $state(0)
  /** How far the wait before the next move is, from 0 to 1. */
  let filmPart = $state(0)
  let paused = $state(false)
  let watchable = $state(false)
  let solved = $state.raw(loadPractice())
  let puzzle = $state.raw<practice.Step | null>(null)
  let puzzleText = $state('')
  let puzzleDone = $state(false)
  let proofs: Proofs | null = null
  let helped = false
  /** Puzzles whose answer was shown, so leaving and coming back does not earn anything. */
  const shownPuzzles = new Set<string>()
  /** Playing a board from a film would replace another shared game that is paused. */
  let replacing = $state(false)
  let stepsLeft = $state(1)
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
    if (s) return { id: 'shared', name: 'Shared board', w: s.board.w, h: s.board.h, mines: s.board.mines, challenge: 'any', grid: s.board.grid }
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
  let sounded = settings.sound
  $effect(() => {
    setSound(settings.sound)
    // Switching it on plays a few notes, so you know what you get. The sound system may need a moment to start.
    if (settings.sound && !sounded) sing(HELLO, 2000)
    sounded = settings.sound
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
  const hear = (c: Change, g: Game) => sing(tune(c, g.adj, g.status === 'won', calm ? 150 : 420))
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
    // A phone on its side has no room under the board, so the card stands next to it.
    const flat = flatQuery.matches
    r.camera.insets = {
      top: safe('top') + (rail ? 16 : 60), bottom: safe('bottom') + (scene !== 'play' && !result ? (flat ? 16 : (hintCard?.offsetHeight ?? 150) + 28) : ended ? (rail ? 146 : 192) : hint ? (hintCard?.offsetHeight ?? 130) + (rail ? 28 : 88) : rail ? 16 : 84),
      left: safe('left') + (rail ? 156 : 16), right: safe('right') + (flat && scene !== 'play' && !result ? 296 : 16),
    }
    // A mouse can hit much smaller cells than a finger.
    r.camera.comfort = matchMedia('(pointer: coarse)').matches ? (Math.min(innerWidth, innerHeight) >= 700 ? 46 : 38) : 24
  }
  const flatQuery = matchMedia('(orientation: landscape) and (max-height: 500px)')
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
    scene = 'play'
    lesson = null
    film = null
    puzzle = null
    lastCell = m.first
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
    lag = 280
    screen = 'game'
    begin(g, m, time)
    // Resume where the player left off, so the card opens straight into that place.
    if (g.status === 'playing') {
      if (view) r.camera.show(view)
      else if (m.first >= 0) r.camera.show({ ...r.find(m.first), s: r.camera.playSize() })
    }
    const opened = r.show(true, calm ? 0 : 150)
    await opened
    if (me !== visit || game !== g) return
    introduce(g.grid.kind)
    if (!mines) return
    // The first dig is part of the board, so the game makes it.
    g.setMines(mines)
    done(g.dig(m.first))
    zoomToPlay(m.first)
  }

  function play(fresh: boolean) {
    if (settings.level === 'practice') return void practise(practice.next(solved, null))
    const s = sessions[level.id]
    if (s && !fresh) enter(Game.restore(s.board), { level: s.level, mode: s.mode, hints: s.hints, replay: s.replay, first: s.first, day: s.day, moves: s.moves }, s.seconds, s.view)
    else if (level.id === 'daily') playDaily()
    else enter(new Game(nextBoard()), { level: level.id, mode: settings.mode, hints: 0, replay: false, first: -1, moves: [] })
  }

  /** One line about a new kind of board, the first time only. */
  function introduce(kind: GridKind) {
    if (kind === 'square' || settings.met.includes(kind)) return
    settings.met = [...settings.met, kind]
    if (kind === 'hex') say('Each cell touches six others here, so the highest number is 6.')
    else if (kind === 'torus') say('Opposite edges touch here. Drag in any direction and the board comes round again.')
    else say('The left and right edges touch here, with a twist. Go once round and everything is upside down.')
  }

  /** The same board and the same first dig for everyone on this date. */
  async function playDaily() {
    const l = level
    const first = centre({ hole: l.hole! }, l.w, l.h)
    const b = await makeBoard({ w: l.w, h: l.h, mines: l.mines, hole: l.hole, first, seed: daySeed(day), noGuess: true, challenge: 'any' })
    enter(new Game(l), { level: 'daily', mode: 'fair', hints: 0, replay: dailyDone, first, day, moves: [[DIG, first, 0]] }, 0, undefined, b.mineMap)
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

  /** Start again from the end screen. The old board turns into the new one. */
  async function again(replay: boolean) {
    const old = game
    if (!old || leaving) return
    if (!replay) leaveShared()
    const me = visit
    const fresh = new Game(replay ? old.config() : nextBoard())
    lag = 150
    r.turn(() => begin(fresh, replay ? { ...meta, hints: 0, replay: meta.level !== 'daily' || daily?.day === meta.day, moves: [[DIG, meta.first, 0]] } : { level: level.id, mode: settings.mode, hints: 0, replay: false, first: -1, moves: [] }, 0))
    const { first } = meta
    await pause(ms(300))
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
    else if (screen !== 'game') return
    else if (forward) forward = false
    else if ((scene === 'learn' || scene === 'watch') && !film?.guest) {
      // Going back from a look at the board leads to its result, not to the menu.
      forward = true
      history.forward()
      toResult()
    } else leave()
  }
  let forward = false

  function zoomToPlay(cell: number) {
    if (!game || cell < 0) return
    const cam = r.camera
    const s = cam.playSize()
    // A size that is easy to hit was chosen by the player, so it stays.
    if (cam.s >= cam.comfort || s <= cam.s * 1.15) return
    cam.glide(performance.now(), calm ? 0 : 900, s, r.find(cell), { x: innerWidth / 2, y: innerHeight / 2 })
    r.wake()
  }

  // ---------- playing ----------

  function sync() {
    if (!game) return
    status = game.status
    minesLeft = game.mines - game.flags
  }

  function keep() {
    if (!game || scene !== 'play') return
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
    const board = await makeBoard({ ...g.config(), hole: g.hole && $state.snapshot(g.hole), first: i, seed, noGuess: meta.mode === 'fair', challenge })
    making = false
    if (game !== g) return
    r.hold([])
    meta.first = lastCell = i
    if (meta.moves) meta.moves = [[DIG, i, 0]]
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
    hear(c, g)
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
    watchable = won && (meta.moves?.length ?? 0) > 1
    minesLeft = won ? 0 : minesLeft
    spoken = won ? `Board cleared in ${clock(seconds)}` : 'You hit a mine'
    if (meta.replay) return
    if (won) {
      earned = reward(meta.level, game!.config())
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
      return move(settings.autoFlag ? CHORD_FLAG : CHORD, i)
    }
    if (how === 'flag') return move(MARK, i)
    if (g.state[i] === FLAG) {
      sing(NO)
      return r.nudge(i)
    }
    move(DIG, i)
  }
  /** Every move goes through here, so the game can be watched again later. */
  function move(what: number, i: number) {
    const m: Move = [what, i, Math.round(seconds * 10)]
    const c = perform(game!, m)
    if (!c.opened.length && !c.flagged.length && !c.unflagged.length && c.exploded === null) return
    lastCell = i
    if (meta.moves) meta.moves = [...meta.moves, m]
    done(c)
  }
  /** On very small tiles a tap goes closer first, so it never digs the wrong one. */
  const touch = (i: number, how: 'dig' | 'flag') => (scene === 'puzzle' ? answer(i) : scene !== 'play' ? undefined : r.camera.tiny && !ended ? zoomToPlay(i) : act(i, how))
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
    if (!game || status !== 'playing' || scene !== 'play') return
    if (hint) return void moreHint()
    const h = bought?.hint ?? findHint(game, focus)
    if (!h) return say(meta.mode === 'fair' ? 'No logical move found here.' : 'Nothing can be proved here, so you will have to guess. No charge.')
    const stage = bought?.stage ?? 1
    if (!bought) {
      if (!pay(0, 1)) return
      meta.hints++
      bought = { hint: h, stage }
    }
    sing(HINT)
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

  // ---------- looking at a lost game ----------

  /** The card has to exist before the board can make room for it. */
  async function point(h: Hint, k: number) {
    await tick()
    if (scene !== 'learn' && scene !== 'puzzle') return
    insets()
    r.showHint(h, k, r.camera.playSize())
    // When the whole board is easy to read, nothing has to be cut off.
    if (r.camera.fitSize() > r.camera.comfort * 0.85) r.camera.glideFit(performance.now(), ms(420))
  }
  function seeWhy() {
    if (!lesson?.steps.length || scene !== 'play') return
    lag = 150
    scene = 'learn'
    result = false
    lessonAt = 0
    r.rewind()
    showStep()
  }
  function showStep() {
    const h = lesson!.steps[lessonAt]
    spoken = `${h.why} ${h.result}`
    point(h, 3)
  }
  function toResult() {
    lag = 150
    if (scene === 'learn') {
      r.showHint(null)
      r.relive()
    }
    // A film that is stopped early jumps to its end.
    if (scene === 'watch' && film && filmAt < film.beats.length) {
      const g = game!
      for (; filmAt < film.film.moves.length; filmAt++) perform(g, film.film.moves[filmAt])
      seconds = film.film.seconds
      r.turn(() => r.load(g, false))
    }
    scene = 'play'
    ended = result = true
    sync()
    if (status === 'won') minesLeft = 0
    insets()
    r.camera.glideFit(performance.now(), ms(420))
    r.wake()
  }
  /** Carry on from just before the losing move. The loss still counts, so this earns nothing. */
  function playOn() {
    const g = game!
    r.showHint(null)
    g.status = 'playing'
    g.exploded = null
    meta = { ...meta, replay: true, hints: meta.hints, moves: undefined }
    scene = 'play'
    lesson = null
    lag = 150
    ended = false
    sync()
    insets()
    keep()
    // With the dock, once the card of the lesson has gone.
    const me = visit
    setTimeout(() => me === visit && say('Carry on. This game no longer counts for your stats.'), ms(lag))
  }

  // ---------- watching a game ----------

  const pause = (n: number) => new Promise((ok) => setTimeout(ok, n))
  /** Plays a finished game again, move by move, at a speed that fits its length. */
  async function run(f: Film, guest: boolean, opening: Promise<unknown>) {
    const me = visit
    const g = game!
    film = { film: f, beats: pace(f.moves), guest }
    filmAt = filmPart = 0
    paused = false
    scene = 'watch'
    ended = result = false
    replacing = false
    seconds = 0
    sync()
    await tick()
    insets()
    if (r.unfolding) r.camera.fit()
    else r.camera.glideFit(performance.now(), ms(420))
    await opening
    const live = () => me === visit && game === g && scene === 'watch'
    for (const [k, beat] of film.beats.entries()) {
      const wait = calm ? Math.min(beat.wait, 400) : beat.wait
      const from = seconds, to = f.moves[k][2] / 10
      for (let left = wait; left > 0 || paused; left -= paused ? 0 : 40) {
        await pause(Math.min(40, Math.max(0, left)) || 40)
        if (!live()) return
        // The clock runs through the wait, so a long thought never looks like a hang.
        if (!wait || paused) continue
        filmPart = 1 - Math.max(0, (left - 40) / wait)
        seconds = Math.max(from, from + (to - from) * filmPart)
      }
      if (!live()) return
      const c = perform(g, f.moves[k])
      seconds = to
      filmAt = k + 1
      filmPart = 0
      if (g.status !== 'playing') ended = true
      r.tapped(f.moves[k][1])
      r.apply(c)
      hear(c, g)
      sync()
      if (g.status === 'won') minesLeft = 0
    }
    // The last move is stored in tenths, and the result must not show another second than before.
    seconds = f.seconds
  }
  async function watch() {
    const old = game
    if (!old || leaving || scene !== 'play') return
    const f: Film = film?.film ?? { cfg: old.config(), mineMap: old.mineMap!, moves: meta.moves!, mode: meta.mode, first: meta.first, seconds, won: true }
    const guest = film?.guest ?? false
    const g = new Game(f.cfg)
    g.setMines(f.mineMap)
    // The result leaves first, or its time would stand under a clock that is back at zero.
    const me = visit
    result = false
    await pause(ms(140))
    if (me !== visit) return
    game = g
    lag = 0
    r.turn(() => r.load(g, false))
    run(f, guest, pause(ms(480)))
  }
  /** A game that someone sent starts at once. */
  async function openFilm(f: Film) {
    await closing
    if (screen === 'game') return
    visit++
    history.pushState({ view: 'game' }, '')
    lag = 280
    screen = 'game'
    const g = new Game(f.cfg)
    g.setMines(f.mineMap)
    begin(g, { level: 'shared', mode: f.mode, hints: 0, replay: true, first: f.first, moves: f.moves }, 0)
    run(f, true, r.show(true, ms(150)))
  }
  type Layout = { w: number; h: number; grid?: string; mineMap?: Uint8Array | null }
  const sameBoard = (a: Layout, b: Layout) =>
    a.w === b.w && a.h === b.h && a.grid === b.grid && !!a.mineMap && !!b.mineMap && a.mineMap.every((v, i) => v === b.mineMap![i])
  function playFilm() {
    const old = sessions.shared
    if (!replacing && old && (old.seconds > 0 || !sameBoard(old.board, { ...film!.film.cfg, mineMap: film!.film.mineMap }))) replacing = true
    else again(true)
  }
  const thought = $derived(film && filmAt < film.beats.length ? film.beats[filmAt].thought : undefined)
  function shareFilm() {
    if (!film) return
    const { cfg, mineMap, first, mode, moves, seconds: s, won } = film.film
    const g = new Game(cfg)
    g.setMines(mineMap)
    send(shareUrl(encodeFilm(g, first, mode, moves, s), 'r'), won ? `Watch this board being cleared in ${clock(s)}.` : 'Watch how this board ended.', 'Link copied. It plays this whole game.')
  }

  // ---------- practice ----------

  async function practise(step: practice.Step) {
    await closing
    const inside = screen === 'game'
    if (!inside) {
      visit++
      history.pushState({ view: 'game' }, '')
      lag = 260
      screen = 'game'
    }
    const g = practice.open(step)
    r.turn(() => begin(g, { level: 'shared', mode: 'fair', hints: 0, replay: true, first: -1 }, 0), true)
    scene = 'puzzle'
    puzzle = step
    puzzleDone = false
    lessonAt = 0
    stepsLeft = 1
    puzzleText = TOPICS[step.topic].tip
    spoken = `${TOPICS[step.topic].name}. ${puzzleText}`
    helped = shownPuzzles.has(`${step.topic}:${step.n}`)
    proofs = new Proofs(g.grid, visible(g, true), g.mines)
    await tick()
    insets()
    r.camera.fit()
    if (!inside) r.show(true, ms(150))
  }
  function answer(i: number) {
    const g = game!
    if (!proofs || !puzzle || puzzleDone || g.state[i] === OPEN) return
    if (!proofs.safe.includes(i)) {
      r.refuse(i)
      buzz([20, 40, 20])
      sing(NO)
      puzzleText = g.state[i] === FLAG ? 'That mine is already marked.' : proofs.mines.includes(i) ? 'That one has to be a mine. Look for a cell that cannot be.' : 'Nothing proves that cell yet. Look for one you can be sure of.'
      spoken = puzzleText
      return
    }
    const steps = proofs.explain(i)
    r.showHint(null)
    const c = g.dig(i)
    // The last safe cell would end the board, but here it only ends the question.
    g.status = 'playing'
    r.apply(c)
    buzz(12)
    hear(c, g)
    sing(RIGHT)
    puzzleDone = true
    puzzleText = steps[steps.length - 1].why
    const fresh = puzzle.n !== null && !practice.isSolved(solved, puzzle) && !helped
    solved = practice.solve(solved, puzzle)
    savePractice(solved)
    earned = fresh ? 1 : 0
    if (fresh) setWallet(wallet + 1)
    spoken = `Right. ${puzzleText}`
  }
  /** Shows the shortest way to a safe cell, one step per press. */
  function showAnswer() {
    if (!proofs) return
    const steps = proofs.safe.map((i) => proofs!.explain(i)).sort((a, b) => a.length - b.length)[0]
    const h = steps[Math.min(lessonAt, steps.length - 1)]
    lessonAt++
    stepsLeft = steps.length - lessonAt
    helped = true
    shownPuzzles.add(`${puzzle!.topic}:${puzzle!.n}`)
    puzzleText = `${h.why} ${h.result}`
    spoken = puzzleText
    point(h, 3)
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
        r.cursor = r.spot(g.hole?.[mid] ? g.hole.indexOf(0) : mid)
      } else {
        // Jump over holes. Stay put when there is no cell on that side.
        const [dx, dy] = step[e.key]
        let u = r.cursor.u + dx, v = r.cursor.v + dy
        while (g.hole?.[g.grid.at(u, v)]) [u, v] = [u + dx, v + dy]
        if (g.grid.at(u, v) >= 0) r.cursor = { u, v }
      }
      const { x, y } = r.centre(r.cursor)
      r.camera.reveal(performance.now(), calm ? 0 : 200, x, y)
      spoken = describe(g.grid.at(r.cursor.u, r.cursor.v))
      r.wake()
    } else if ((k === ' ' || k === 'enter' || k === 'f') && r.cursor !== null && !(onButton && k !== 'f')) {
      e.preventDefault()
      const i = game.grid.at(r.cursor.u, r.cursor.v)
      if (scene === 'puzzle') return answer(i)
      if (scene !== 'play') return
      act(i, k === 'f' ? 'flag' : 'dig')
      if (game.status === 'playing') spoken = describe(i)
    } else if (k === 'h') askHint()
    else if (k === 'n' && result && !film?.guest) again(onDaily)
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

  const share = (g: Game, first: number, mode: Mode, text: string) => send(shareUrl(encodeBoard(g, first, mode)), text, 'Link copied. It opens this exact board.')
  async function send(url: string, text: string, copied: string) {
    try {
      if (navigator.share && matchMedia('(pointer: coarse)').matches) return await navigator.share({ title: 'KleanSweeper', text, url })
      await navigator.clipboard.writeText(`${text} ${url}`)
      say(copied)
    } catch (e) {
      if ((e as Error).name !== 'AbortError') say('Could not share the link from this browser.')
    }
  }
  function shareSaved() {
    const s = sessions[level.id]
    if (s) share(Game.restore(s.board), s.first, s.mode, 'Try this KleanSweeper board.')
  }
  function shareResult() {
    if (!game) return
    const text = status === 'won' ? `I cleared this board in ${clock(seconds)}. Can you beat it?` : 'This board got me. Can you clear it?'
    share(game, meta.first, meta.mode, text)
  }
  /** Boards from links wait on the menu, so opening one never disturbs a running game. */
  function openLink() {
    const [, what, code] = location.hash.match(/^#([br])=([\w-]+)$/) ?? []
    if (!code) return
    history.replaceState(history.state, '', location.pathname + location.search)
    if (what === 'r') {
      const f = decodeFilm(code)
      if (!f) return say('This link is damaged, so the game could not be shown.')
      return screen === 'home' ? void openFilm(f) : say('Go back to the menu first, then open the link again.')
    }
    const s = decodeBoard(code)
    if (!s) return say('This link is damaged, so the board could not be opened.')
    // Opening the same link again keeps the game that was started from it.
    if (!sessions.shared || !sameBoard(sessions.shared.board, s.board)) {
      sessions = { ...sessions, shared: s }
      saveGame(s)
    }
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
      solved = p.practice
      savePractice(solved)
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
    r.onResult = () => {
      lag = scene === 'watch' ? 150 : 0
      const watched = scene === 'watch'
      if (watched) scene = 'play'
      // Not `status`: without animation this runs before the screen knows that the game has ended.
      if (game!.status === 'lost' && !film) lesson = learn(game!, lastCell)
      result = true
      if (!watched) return
      // The card of the film may have stood next to the board, and the result stands under it.
      insets()
      r.camera.glideFit(performance.now(), ms(420))
    }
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
        if ((g.status !== 'playing' && g.status !== 'ready') || scene === 'learn' || scene === 'watch' || puzzleDone) return []
        if (scene === 'puzzle') return g.state[i] === HIDDEN ? [i] : []
        return g.state[i] === OPEN ? (g.adj[i] ? g.near[i].filter((j) => g.state[j] === HIDDEN) : []) : [i]
      },
    })
    const quiet = listen()
    const onResize = () => {
      wide = innerWidth > innerHeight
      insets()
      const cam = r.camera
      const fit = cam.fitSize()
      const fitted = Math.abs(cam.s - fit) < 0.5
      const smaller = cam.s < fit
      r.resize()
      if (game && (fitted || (!smaller && cam.s < cam.fitSize()) || ended || status === 'ready' || scene !== 'play')) cam.fit()
      r.wake()
    }
    let last = performance.now()
    let ticks = 0
    const timer = setInterval(() => {
      const now = performance.now()
      if (status === 'playing' && scene === 'play' && screen === 'game' && !sheet && !document.hidden) seconds += Math.min(now - last, 1000) / 1000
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
      quiet()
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
  /** The button that opened a card leaves with the last one, so the keyboard moves on to the new card. */
  const takeFocus = (card: HTMLElement) => {
    // Behind an open panel nothing may take the focus away from it.
    if (!untrack(() => sheet)) card.focus({ preventScroll: true })
  }
  /** Buttons that take the place of others wait a moment, so a double tap never presses the new one unread. */
  const swapped = (el: HTMLElement) => {
    takeFocus(el.closest<HTMLElement>('.card')!)
    el.style.pointerEvents = 'none'
    const t = setTimeout(() => (el.style.pointerEvents = ''), 280)
    return () => clearTimeout(t)
  }
  const ms = (n: number) => (calm ? 0 : n)
  /** Where the dock goes when it leaves: down on phones, to the side on wide screens. */
  const away = $derived(rail ? { x: ms(-24) } : { y: ms(14) })
</script>

<svelte:window onkeydown={key} />

<canvas bind:this={canvas} class={{ live: screen === 'game' }} aria-label="Minesweeper board. Use the arrow keys to move, Space to dig and F to flag."></canvas>
<div class="sr" aria-live="polite">{spoken}</div>

<Home bind:settings={() => settings, (v) => Object.assign(settings, v)} {level} {daily} {dailyDone} shuffle={() => (shapeSeed = roll())} {sessions} {wallet} {clock} score={practice.score(solved)} {play} share={shareSaved} away={screen !== 'home'} open={openSheet} />

{#if screen === 'game'}
  <header class="bar" in:fade={{ duration: ms(260), delay: ms(160) }} out:fade={{ duration: ms(140) }}>
    <button class="tool" onclick={back} aria-label={scene === 'play' ? 'Pause and go to menu' : (scene === 'learn' || scene === 'watch') && !film?.guest ? 'Back to the result' : 'Go to menu'}><Icon name="back" /></button>
    <div class="facts">
      <span class="left"><Glyph kind="flag" id={settings.flag} size={21} /><b>{minesLeft}</b></span>
      {#if scene !== 'puzzle'}<span class="time"><Icon name="clock" size={19} /><b>{clock(seconds)}</b></span>{/if}
    </div>
    {#if roomy && !ended && scene === 'play'}<button transition:fade={{ duration: ms(200) }} class="tool whole" onclick={whole} aria-label={zoomed ? 'Show the whole board' : 'Zoom back in'}>{#key zoomed}<i transition:scale={{ start: 0.8, duration: ms(200) }}><Icon name={zoomed ? 'fit' : 'plus'} /></i>{/key}</button>{/if}
    <button class="tool look" onclick={() => openSheet('look')} aria-label="Look"><Icon name="look" /></button>
  </header>

  {#if !ended && scene === 'play'}
    <div class="dock" in:fly|global={{ ...away, duration: ms(460), delay: ms(lag), easing: cubicOut }} out:fly|global={{ ...away, duration: ms(140), easing: cubicIn }}>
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

  {#if (hint || broke) && !ended && scene === 'play'}
    <div class="card hint" bind:this={hintCard} in:fly|global={{ y: ms(28), duration: ms(280), easing: cubicOut }} out:fly|global={{ y: ms(28), duration: ms(140), easing: cubicIn }}>
      {#if broke}
        <p><b>Not enough hints.</b> {earnLevel ? `Win ${earnLevel.name} to earn ${hints(reward(earnLevel.id, earnLevel))}. This game stays paused and waits for you.` : 'Win games to earn more, or turn on unlimited hints in Settings.'}</p>
        <div><button class="btn" onclick={() => clearHint()}>Keep trying</button>{#if earnLevel}<button class="btn solid" onclick={goEarn}>Go to {earnLevel.name}</button>{/if}</div>
      {:else}
        <p>{hintText}</p>
        <div><button class="btn" onclick={() => clearHint()}>Got it</button>{#if hintStage < 3}<button class="btn solid" onclick={moreHint}>{nextStage === 2 ? 'Why?' : 'Show me'}{#if !settings.freeHints}<small>{price(hintStage, nextStage) / 10}</small>{/if}</button>{/if}</div>
      {/if}
    </div>
  {/if}

  {#if scene === 'learn' && lesson && lessonStep}
    <div class="card hint low" bind:this={hintCard} tabindex="-1" {@attach takeFocus} in:fly|global={{ y: ms(28), duration: ms(280), delay: ms(lag), easing: cubicOut }} out:fly|global={{ y: ms(28), duration: ms(140), easing: cubicIn }}>
      <h2>{lessonAt ? 'Then' : 'Just before the mine'}{#if lesson.steps.length > 1}<small>{lessonAt + 1} of {lesson.steps.length}</small>{/if}</h2>
      <p>{lessonStep.why} {lessonStep.result}{ringed ? ' You dug the outlined one.' : ''}</p>
      <div>
        <button class="btn" onclick={toResult}>Done</button>
        {#if lessonAt < lesson.steps.length - 1}<button class="btn solid" onclick={() => { lessonAt++; showStep() }}>Next</button>
        {:else}<button class="btn solid" onclick={playOn}>Play on from here</button>{/if}
      </div>
    </div>
  {:else if scene === 'watch' && film}
    <div class="card hint low" bind:this={hintCard} tabindex="-1" {@attach takeFocus} in:fly|global={{ y: ms(28), duration: ms(280), delay: ms(lag), easing: cubicOut }} out:fly|global={{ y: ms(28), duration: ms(140), easing: cubicIn }}>
      <h2>{thought ? `Thinking for ${thought} seconds` : 'Watching'}<small>{filmAt} of {film.beats.length}</small></h2>
      <div class="film"><i style:transform="scaleX({Math.min(1, (filmAt + filmPart) / film.beats.length)})"></i>{#each film.beats as b, k}{#if b.thought}<b class={{ now: k === filmAt }} style:left="{(k / film.beats.length) * 100}%"></b>{/if}{/each}</div>
      <div>
        <button class="btn" onclick={() => (paused = !paused)}>{paused ? 'Play' : 'Pause'}</button>
        <button class="btn" onclick={shareFilm}><Icon name="share" size={20} />Send</button>
        <button class="btn" onclick={film.guest ? back : toResult}>Done</button>
      </div>
    </div>
  {:else if scene === 'puzzle' && puzzle}
    <div class="card hint low" bind:this={hintCard} tabindex="-1" {@attach takeFocus} in:fly|global={{ y: ms(28), duration: ms(280), delay: ms(lag), easing: cubicOut }} out:fly|global={{ y: ms(28), duration: ms(140), easing: cubicIn }}>
      <h2>{puzzleDone ? 'Right' : TOPICS[puzzle.topic].name}<small>{#if puzzleDone && earned}<Icon name="bulb" size={17} /> +{earned / 10}{:else}{puzzle.n === null ? 'Extra' : `${puzzle.n + 1} of ${TOPICS[puzzle.topic].seeds.length}`}{/if}</small></h2>
      <div class="stack fixed">{#key puzzleText}<p in:fade={{ duration: ms(160), delay: ms(70) }} out:fade={{ duration: ms(90) }}>{puzzleText}</p>{/key}</div>
      <div class="stack">{#key `${puzzleDone} ${stepsLeft < 1}`}<div {@attach swapped} in:fade={{ duration: ms(160), delay: ms(70) }} out:fade={{ duration: ms(90) }}>
        {#if puzzleDone}<button class="btn solid" onclick={() => practise(practice.next(solved, puzzle))}>Next puzzle</button>
        {:else}
          <button class="btn" onclick={() => practise(practice.next(solved, puzzle))}>Skip</button>
          {#if stepsLeft > 0}<button class="btn" onclick={showAnswer}>{lessonAt ? 'Show more' : 'Show me'}</button>{/if}
        {/if}
      </div>{/key}</div>
    </div>
  {/if}

  {#if result && film?.guest}
    <section class="card end" tabindex="-1" {@attach takeFocus} in:fly|global={{ y: ms(12), duration: ms(440), delay: ms(lag), easing: cubicOut }} out:fly|global={{ y: ms(16), duration: ms(140), easing: cubicIn }}>
      <h1>{status === 'won' ? `Cleared in ${clock(film.film.seconds)}` : 'They hit a mine'}</h1>
      {#if replacing}<p>Another shared game is paused. This one would replace it.</p>{/if}
      <div class="pair">
        <button class="btn" onclick={watch}>Watch again</button>
        {#key replacing}<button class="btn solid" {@attach swapped} onclick={playFilm}>{replacing ? 'Replace it' : 'Play this board'}</button>{/key}
      </div>
    </section>
  {:else if result}
    <section class="card end" tabindex="-1" {@attach takeFocus} in:fly|global={{ y: ms(12), duration: ms(440), delay: ms(lag), easing: cubicOut }} out:fly|global={{ y: ms(16), duration: ms(140), easing: cubicIn }}>
      <h1>{status === 'won' ? `Cleared in ${clock(seconds)}` : 'You hit a mine'}</h1>
      {#if newBest || earned}<p>{#if onDaily && daily && daily.streak > 1}<b>{daily.streak} days in a row.</b> {/if}{#if newBest}<b>New best time.</b> {/if}{#if earned}<Icon name="bulb" size={21} /> You earned {hints(earned)}.{/if}</p>{:else if lesson}<p>{lesson.verdict}</p>{/if}
      <div class={['pair', { odd: (Number(!!lesson?.steps.length || watchable) + Number(!onDaily)) % 2 === 1 }]}>
        {#if lesson?.steps.length}<button class="btn" onclick={seeWhy}>See why</button>
        {:else if watchable}<button class="btn" onclick={watch}>Watch</button>{/if}
        {#if !onDaily}<button class="btn" onclick={() => again(true)}>Same board</button>{/if}
        <button class="btn" onclick={shareResult}><Icon name="share" size={21} />Share</button>
        {#if onDaily && status === 'won'}<button class="btn solid" onclick={back}>Back to menu</button>
        {:else}<button class="btn solid" onclick={() => again(onDaily)}>{onDaily ? 'Try again' : 'New game'}</button>{/if}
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
      ['sound', 'Sound', 'Soft notes when you dig, flag and win.'],
      ...(canVibrate ? [['haptics', 'Vibration', 'A light tap when you dig or flag.']] : []),
      ['calm', 'Reduce motion', 'Changes happen at once, without animation.'],
    ] as ['freeHints' | 'autoFlag' | 'dimDone' | 'haptics' | 'sound' | 'calm', string, string][] as [k, name, text]}
      <label class="row"><span><b>{name}</b><small>{text}</small></span><input type="checkbox" role="switch" bind:checked={settings[k]} /></label>
    {/each}
    <h3>Your save</h3>
    <p class="soft">Games save by themselves after every move, one per level, on this device only. Export a file with your games, stats and hints to keep it safe or move it. Importing replaces what is here.</p>
    <div class="pair">
      <button class="btn" onclick={() => exportProgress($state.snapshot(settings), $state.snapshot(records), wallet, sessions, solved)}>Export</button>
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
    <h3>Unusual boards</h3>
    <dl class="help">
      <div><dt>Shapes</dt><dd>Hearts, rings, islands and more. There is nothing outside the shape, so numbers only count what is there</dd></div>
      <div><dt>Hexagons</dt><dd>Each cell touches six others</dd></div>
      <div><dt>Endless</dt><dd>Opposite edges touch, like the surface of a ring. Drag and the board comes round again. The bright part shows each cell once, and the faded cells around it are the same cells seen from the other side</dd></div>
      <div><dt>Möbius</dt><dd>The left and right edges touch after a twist, so the top of one side meets the bottom of the other. The dashes mark the join</dd></div>
    </dl>
    <h3>Practice</h3>
    <p class="soft">Short puzzles that each need one idea. Every puzzle you solve without help earns {1 / 10} hints.</p>
    <h3>Daily</h3>
    <p class="soft">Daily is one board for everyone, new each day. Clear it to keep your streak.</p>
    <h3>Earning hints</h3>
    <p class="soft">Win to earn: Easy {reward('easy', LEVELS[0]) / 10}, Medium {reward('medium', LEVELS[1]) / 10}, Hard {reward('hard', LEVELS[2]) / 10}, Extreme {reward('extreme', LEVELS[3]) / 10}, Shapes and Hexagons {reward('irregular', LEVELS[4]) / 10}, Endless {reward('torus', LEVELS[4]) / 10}, Möbius {reward('mobius', LEVELS[4]) / 10}, Daily {reward('daily', LEVELS[4]) / 10}. A hint has three steps: where to look costs {price(0, 1) / 10}, why costs {price(1, 2) / 10} and the answer costs {price(2, 3) / 10}.</p>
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
  .card:focus { outline: none; }
  .hint div { display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; gap: 8px; }
  /* What leaves and what arrives share one place, so one can fade into the other. */
  .hint .stack { grid-auto-flow: row; }
  .stack > * { grid-area: 1 / 1; }
  .hint .btn small { font-size: 15px; font-weight: 500; }
  .end { bottom: calc(var(--safe-bottom) + var(--g)); padding: 0; background: none; border-radius: 0; box-shadow: none; text-align: center; }
  .end h1 { font-size: 22px; line-height: 1.2; font-weight: 700; letter-spacing: -0.02em; margin: 0 0 14px; }
  .end p { margin: -8px 0 14px; display: flex; align-items: center; justify-content: center; gap: 6px; }
  /* An odd number of buttons: the last one takes a whole row. */
  .odd > :last-child { grid-column: 1 / 3; }
  .low { bottom: calc(var(--safe-bottom) + var(--g)); }
  .low h2 { margin: 0 0 6px; font-size: 16px; line-height: 1.25; font-weight: 700; display: flex; justify-content: space-between; align-items: center; gap: 12px; }
  .low h2 small { display: flex; align-items: center; gap: 4px; font-size: 14px; font-weight: 500; color: var(--soft); }
  .low p { line-height: 1.45; }
  /* Room for the longest text, so the board does not move when the words change. */
  .hint .fixed { min-height: 5.8em; }
  .hint .film { position: relative; display: block; height: 4px; border-radius: 2px; background: var(--line); margin: 14px 0 18px; }
  .film i { position: absolute; inset: 0; border-radius: 2px; background: var(--tile); transform-origin: 0 50%; transition: transform 100ms linear; }
  .film b { position: absolute; top: -4px; width: 3px; height: 12px; margin-left: -1px; border-radius: 2px; background: var(--fg); }
  .film .now { animation: think 900ms ease-in-out infinite alternate; }
  :global(.calm) .film .now { animation: none; }
  @keyframes think { to { transform: scaleY(1.5); } }

  .toast { position: fixed; pointer-events: none; text-wrap: balance; z-index: 20; top: calc(var(--safe-top) + 72px); left: 50%; translate: -50% 0; width: max-content; max-width: calc(100% - 2 * var(--g)); box-sizing: border-box; background: var(--fg); color: var(--bg); padding: 12px 16px; border-radius: var(--r-m); font-weight: 550; text-align: center; }

  /* PC, landscape tablets and phones on their side: one rail, with every icon on the same vertical line. */
  @media (min-width: 860px), (orientation: landscape) and (max-height: 500px) {
    .bar, .dock { --w: 124px; left: calc(var(--safe-left) + var(--g)); right: auto; margin: 0; width: var(--w); box-sizing: border-box; background: none; padding: 0; box-shadow: none; border-radius: 0; }
    .card, .low { --rail: calc(var(--safe-left) + 140px); bottom: calc(var(--safe-bottom) + var(--g)); }
    .bar { top: calc(var(--safe-top) + var(--g)); grid-template-columns: var(--h) var(--h); justify-content: space-between; row-gap: 12px; }
    .bar > * { grid-row: auto; grid-column: auto; }
    /* A solid strip, so a zoomed board never runs under the icons. */
    .bar::before { content: ''; position: fixed; z-index: -1; inset: 0 auto 0 0; width: calc(var(--safe-left) + var(--g) + 124px + 8px); background: var(--bg); }
    .whole { order: 4; }
    .facts { order: 3; grid-column: 1 / 3; flex-direction: column; gap: 12px; padding-left: 11px; }
    .facts span { height: 22px; }
    .toast { left: calc(50% + 70px); max-width: calc(100% - 140px - 3 * var(--g)); }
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
    .end { width: min(560px, calc(100% - var(--rail, 0px) - 2 * var(--g))); }
    .end .pair { grid-template-columns: none; grid-auto-flow: column; grid-auto-columns: 1fr; }
    .odd > :last-child { grid-column: auto; }
  }
  @media (orientation: landscape) and (max-height: 500px) {
    .bar { row-gap: 4px; }
    .facts { gap: 4px; }
    .low { left: auto; right: calc(var(--safe-right) + var(--g)); margin: 0; width: 264px; }
    .low .btn { padding: 0 8px; }
  }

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
