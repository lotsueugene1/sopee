/*
 * All the page's movement, in one place, and kept quiet on purpose:
 *  - Lenis: smooth scrolling, driven by GSAP's clock so ScrollTrigger stays in sync.
 *  - GSAP (ScrollTrigger, SplitText, Flip): headlines rising line by line, the hero film growing
 *    to the full width of the screen and gliding into its player, the "how it works" story held
 *    in place (on a phone, each of its pictures plays as it comes into view), light running down
 *    the lines from each source into Sopee, pieces of the app drifting in their panels, the
 *    statement filling in word by word.
 *  - Motion: things appearing as they come into view, the nav, presses and hovers.
 * With reduced motion, none of it runs: everything is simply shown.
 */
import Lenis from 'lenis'
import { gsap } from 'gsap'
import { Flip } from 'gsap/Flip'
import { ScrollTrigger } from 'gsap/ScrollTrigger'
import { SplitText } from 'gsap/SplitText'
import { animate, hover, inView, press, scroll } from 'motion'

const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches
const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)').matches
const $ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => root.querySelector<T>(s)
const $$ = <T extends Element = HTMLElement>(s: string, root: ParentNode = document) => Array.from(root.querySelectorAll<T>(s))
/** The curve everything settles on. */
const SOFT = [0.22, 1, 0.36, 1] as const
/** A spring's settle (mass 1) as a GSAP ease over `seconds`: quick off the mark, then it comes to rest. */
function spring(stiffness: number, damping: number, seconds: number) {
  const decay = damping / 2
  const swing = Math.sqrt(stiffness - decay * decay)
  return (p: number) => {
    const t = p * seconds
    return p >= 1 ? 1 : 1 - Math.exp(-decay * t) * (Math.cos(swing * t) + (decay / swing) * Math.sin(swing * t))
  }
}
/** The flipping word: each letter lands with a slight overshoot, the block's width without one. */
const LETTER = spring(300, 25, 0.6)
const WIDTH = spring(320, 34, 0.5)
const STEP = 0.025

gsap.registerPlugin(ScrollTrigger, SplitText, Flip)
let lenis: Lenis | null = null

setupNav()
if (reduced) {
  // Nothing starts hidden, nothing moves
  document.documentElement.classList.remove('js')
} else {
  smoothScroll()
  lines()
  flips()
  intro()
  reveals()
  film()
  story()
  parallax()
  statement()
  touches()
  // Fonts change line breaks: measure again once they're in
  document.fonts?.ready.then(() => ScrollTrigger.refresh())
}
// These two also do work that isn't movement: the lines into Sopee are drawn, the film opens
feed()
reel()

// ── smooth scroll ─────────────────────────────────────────────────────────────────────────────
function smoothScroll() {
  // In-page links stop where each target's own scroll margin says
  lenis = new Lenis({ lerp: 0.1, anchors: true, autoRaf: false })
  lenis.on('scroll', ScrollTrigger.update)
  gsap.ticker.add((time) => lenis?.raf(time * 1000))
  gsap.ticker.lagSmoothing(0)
  ;(window as unknown as { lenis: Lenis }).lenis = lenis
}

function lockScroll(lock: boolean) {
  if (lock) lenis?.stop()
  else lenis?.start()
  document.documentElement.style.overflow = lock ? 'hidden' : ''
}

// ── nav: a paper background once the page moves ──────────────────────────────────────────────
function setupNav() {
  const nav = $('[data-nav]')
  if (!nav) return
  scroll((_: number, info: { y: { current: number } }) => {
    nav.toggleAttribute('data-scrolled', info.y.current > 24)
  })
}

// ── headlines: lines rise out of a mask, one after another ──────────────────────────────────
function lines() {
  for (const el of $$('[data-lines]')) {
    const onLoad = el.closest('#top') !== null
    SplitText.create(el, {
      type: 'lines',
      mask: 'lines',
      autoSplit: true,
      // The heading's own text is what screen readers get
      aria: 'none',
      onSplit(self) {
        el.setAttribute('data-revealed', '')
        // Room for descenders, which a tight line height would otherwise clip
        gsap.set(self.masks, { paddingBottom: '0.14em', marginBottom: '-0.14em' })
        return gsap.from(self.lines, {
          yPercent: 112,
          duration: 1.1,
          ease: 'expo.out',
          stagger: 0.09,
          delay: Number(el.dataset.linesDelay ?? 0),
          scrollTrigger: onLoad ? undefined : { trigger: el, start: 'top 88%', once: true },
        })
      },
    })
  }
}

// ── hero: the word on the block changes, letter by letter ───────────────────────────────────
function flips() {
  for (const root of $$('[data-flip]')) {
    const block = $('[data-flip-block]', root)
    const words = block ? $$('[data-flip-word]', block) : []
    root.setAttribute('data-revealed', '')
    if (!block || words.length < 2) continue
    // Without motion only the first word is laid out, so the block hugs it. Here they all stack.
    for (const word of words) word.classList.remove('hidden')
    const letters = words.map((word) => SplitText.create(word, { type: 'chars', aria: 'none' }).chars)
    for (const chars of letters.slice(1)) gsap.set(chars, { yPercent: 100, opacity: 0 })

    let index = 0
    const widthOf = (word: HTMLElement) => word.getBoundingClientRect().width
    const fit = () => gsap.set(block, { width: widthOf(words[index]!) })
    fit()
    document.fonts?.ready.then(fit)
    window.addEventListener('resize', fit)
    // It rises with the line it belongs to
    gsap.from(root.children, { yPercent: 112, duration: 1.1, ease: 'expo.out', delay: 0.12 })

    const swap = () => {
      if (document.hidden) return
      const leaving = letters[index]!
      index = (index + 1) % words.length
      const arriving = letters[index]!
      // From the last letter back: out through the top, a beat while the block resizes, in from below
      const out = 0.16 + (leaving.length - 1) * STEP
      gsap.to(leaving, { yPercent: -120, opacity: 0, duration: 0.6, ease: LETTER, stagger: { each: STEP, from: 'end' }, overwrite: true })
      gsap.to(block, { width: widthOf(words[index]!), duration: 0.5, ease: WIDTH, delay: out - 0.06, overwrite: true })
      gsap.fromTo(arriving, { yPercent: 100, opacity: 0 }, { yPercent: 0, opacity: 1, duration: 0.6, ease: LETTER, stagger: { each: STEP, from: 'end' }, delay: out + 0.1, overwrite: true })
    }
    // Each word stays long enough to read, and only while the headline is on screen
    let timer: number | undefined
    ScrollTrigger.create({
      trigger: root,
      start: 'top bottom',
      end: 'bottom top',
      onToggle: (self) => {
        window.clearInterval(timer)
        if (self.isActive) timer = window.setInterval(swap, 3400)
      },
    })
  }
}

// ── hero: the rest of the opening arrives after the headline ────────────────────────────────
function intro() {
  for (const el of $$('[data-intro]')) {
    animate(el, { opacity: [0, 1], y: [18, 0] }, { duration: 0.9, delay: Number(el.dataset.introDelay ?? 0), ease: SOFT })
  }
}

// ── things appearing as they come into view ─────────────────────────────────────────────────
function reveals() {
  inView('[data-reveal]', (el) => {
    const node = el as HTMLElement
    // Items in a group arrive one after another
    const group = node.closest('[data-stagger]')
    const order = group ? $$('[data-reveal]', group).indexOf(node) : 0
    const scale = node.hasAttribute('data-reveal-scale')
    animate(
      node,
      scale ? { opacity: [0, 1], y: [28, 0], scale: [0.975, 1] } : { opacity: [0, 1], y: [16, 0] },
      { duration: scale ? 0.9 : 0.6, delay: order * 0.07, ease: SOFT },
    )
  }, { margin: '0px 0px -10% 0px' })
}

// ── hero film: grows as it rises, until it runs the full width with square corners ────────
function film() {
  const frame = $('[data-reel]')
  const video = $('[data-reel-video]')
  if (frame && video) {
    const radius = parseFloat(getComputedStyle(frame).borderTopLeftRadius) || 0
    gsap.fromTo(frame, { scale: 0.9, borderRadius: radius }, {
      scale: () => document.documentElement.clientWidth / frame.offsetWidth,
      borderRadius: 0,
      ease: 'none',
      scrollTrigger: { trigger: frame, start: 'top 96%', end: 'top 10%', scrub: true, invalidateOnRefresh: true },
    })
    // Inside its frame the picture sits a little large and settles, so the two movements read as depth
    gsap.fromTo(video, { scale: 1.04, yPercent: -1 }, {
      scale: 1, yPercent: 1, ease: 'none',
      scrollTrigger: { trigger: frame, start: 'top bottom', end: 'bottom top', scrub: true },
    })
  }
  // The words above lift and fade as the film takes over the screen
  const copy = $('[data-hero-copy]')
  if (copy) {
    gsap.to(copy, { yPercent: -14, opacity: 0, ease: 'none', scrollTrigger: { trigger: copy, start: 'top 12%', end: 'bottom top', scrub: true } })
  }
}

// ── film: a "Play" pill follows the pointer, a click opens it large ────────────────────────
function reel() {
  const frame = $('[data-reel]')
  if (!frame) return
  const video = $<HTMLVideoElement>('video', frame)
  const cursor = $('[data-reel-cursor]')
  const overlay = $('[data-reel-overlay]')
  const stage = $('[data-reel-stage]')
  // The pill and the player cover the whole page, so they live on the body, above the nav
  if (cursor) document.body.append(cursor)
  if (overlay) document.body.append(overlay)

  // The muted loop plays only while it is on screen
  if (video && !reduced) {
    inView(frame, () => {
      video.play().catch(() => {})
      return () => { if (!isOpen) video.pause() }
    }, { amount: 0.15 })
  }

  if (cursor && finePointer && !reduced) {
    frame.style.cursor = 'none'
    gsap.set(cursor, { xPercent: -50, yPercent: -50, scale: 0 })
    // The pill trails the pointer by a breath, which reads as weight
    const toX = gsap.quickTo(cursor, 'x', { duration: 0.35, ease: 'power3.out' })
    const toY = gsap.quickTo(cursor, 'y', { duration: 0.35, ease: 'power3.out' })
    frame.addEventListener('pointermove', (e) => { toX(e.clientX); toY(e.clientY) })
    frame.addEventListener('pointerenter', (e) => {
      gsap.set(cursor, { x: e.clientX, y: e.clientY })
      gsap.to(cursor, { scale: 1, opacity: 1, duration: 0.25, ease: 'power2.out' })
    })
    frame.addEventListener('pointerleave', () => gsap.to(cursor, { scale: 0, opacity: 0, duration: 0.2, ease: 'power2.in' }))
  } else {
    frame.style.cursor = 'pointer'
  }

  let isOpen = false
  if (!overlay || !stage || !video) return
  const closeBtn = $<HTMLButtonElement>('[data-reel-close]', overlay)
  const tap = $('[data-reel-tap]', frame)
  const inlineClass = video.className
  // The player's box: most of the screen, never wider than the film's own pixels
  const stageClass = 'block aspect-video h-auto w-[min(92vw,151.11vh,1920px)] cursor-default rounded-xl bg-black object-cover'
  let release: (() => void) | null = null

  // While the player is open, the rest of the page is out of reach of the keyboard and screen readers
  const isolate = (...keep: (Element | null)[]) => {
    const frozen = Array.from(document.body.children).filter((el): el is HTMLElement => el instanceof HTMLElement && !keep.includes(el) && !el.inert)
    for (const el of frozen) el.inert = true
    return () => { for (const el of frozen) el.inert = false }
  }
  const onScreen = () => { const r = frame.getBoundingClientRect(); return r.bottom > 0 && r.top < window.innerHeight }

  // One video element moves between the page and the player, so it never restarts.
  // Flip records where it was and glides it to where it is now.
  const setOpen = (open: boolean) => {
    if (open === isOpen) return
    isOpen = open
    // The scroll drift is the page's business; the player shows the film square on
    gsap.set(video, { clearProps: 'transform' })
    const state = reduced || !onScreen() ? null : Flip.getState(video)
    video.controls = false
    video.className = open ? stageClass : inlineClass
    if (open) stage.append(video)
    else frame.insertBefore(video, tap)
    overlay.inert = !open
    overlay.style.opacity = open ? '1' : ''
    overlay.style.pointerEvents = open ? 'auto' : ''
    release?.()
    release = open ? isolate(overlay, cursor) : null
    lockScroll(open)
    const settled = () => {
      if (open) video.controls = true
      else ScrollTrigger.refresh()
    }
    if (state) Flip.from(state, { duration: 0.6, ease: 'power3.inOut', scale: true, onComplete: settled })
    else settled()
    if (open || !reduced) video.play().catch(() => {})
    else video.pause()
    if (open && cursor) gsap.to(cursor, { scale: 0, opacity: 0, duration: 0.2 })
    ;(open ? closeBtn : frame)?.focus({ preventScroll: true })
  }

  frame.addEventListener('click', () => setOpen(true))
  frame.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setOpen(true) }
  })
  $$('[data-open-tour]').forEach((b) => b.addEventListener('click', () => setOpen(true)))
  closeBtn?.addEventListener('click', () => setOpen(false))
  overlay.addEventListener('click', (e) => { if (e.target === overlay || e.target === stage) setOpen(false) })
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && isOpen) setOpen(false) })
}

// ── how it works: held in place, one moment at a time ───────────────────────────────────────
function story() {
  const section = $('[data-story]')
  const pin = $('[data-story-pin]')
  const stage = $('[data-story-stage]')
  if (!section || !pin || !stage) return
  const mm = gsap.matchMedia()
  mm.add('(min-width: 1024px) and (min-height: 640px)', () => {
    section.setAttribute('data-pinned', '')
    const steps = $$('[data-step]', section)
    const dots = $$('[data-story-dot]', stage)
    const scenes = [0, 1, 2, 3].map((n) => $(`[data-scene="${n}"]`, stage)!)
    let active = -1
    const setActive = (n: number) => {
      if (n === active) return
      active = n
      steps.forEach((s, i) => s.toggleAttribute('data-active', i === n))
      dots.forEach((d, i) => d.toggleAttribute('data-active', i === n))
    }
    setActive(0)

    // Where each moment starts
    gsap.set(scenes.slice(1), { autoAlpha: 0, y: 30 })
    const moments = scenes.map((scene, n) => moment(scene, n))
    moments.forEach((m) => m.ready())

    const marks = [0]
    // The lit step follows the timeline's own playhead, which trails the scroll by a breath
    const tl = gsap.timeline({
      defaults: { ease: 'power2.out', duration: 0.6 },
      onUpdate: () => setActive(Math.max(0, marks.filter((m) => tl.time() >= m).length - 1)),
      scrollTrigger: { trigger: pin, start: 'top top', end: '+=2800', pin: true, scrub: 0.7 },
    })
    const next = (from: number) => {
      tl.to(scenes[from], { autoAlpha: 0, y: -30, duration: 0.45, ease: 'power2.in' })
      marks.push(tl.duration())
      tl.to(scenes[from + 1], { autoAlpha: 1, y: 0 })
    }

    // Each moment plays, holds for a little of the scroll, and gives way to the next:
    // 1. the conversation, 2. Sopee notices, 3. the drafted change, 4. the sign-off
    const first = [0.25, '<0.15', undefined, '+=0.05']
    const hold = [0.5, 0.6, 0.6, 0.7]
    moments.forEach((m, n) => {
      if (n) next(n - 1)
      m.play(tl, first[n])
      tl.to({}, { duration: hold[n] })
    })

    return () => {
      section.removeAttribute('data-pinned')
      steps.forEach((s) => s.removeAttribute('data-active'))
      dots.forEach((d) => d.removeAttribute('data-active'))
      moments.forEach((m) => m.rest())
    }
  })

  // Everywhere else (phones, short windows) each step carries its own picture, and the picture
  // plays its moment once, when it has come far enough into view to be watched
  mm.add('not all and (min-width: 1024px) and (min-height: 640px)', () => {
    const moments = $$('[data-step]', section).map((step, n) => {
      const words = step.firstElementChild
      const picture = $('[data-step-picture]', step)
      if (words) gsap.from(words, { opacity: 0, y: 16, duration: 0.6, ease: 'power2.out', scrollTrigger: { trigger: step, start: 'top 88%', once: true } })
      if (!picture) return null
      gsap.from(picture, { opacity: 0, y: 28, scale: 0.975, duration: 0.9, ease: 'power3.out', scrollTrigger: { trigger: picture, start: 'top 90%', once: true } })
      const m = moment(picture, n)
      m.ready()
      m.play(gsap.timeline({ defaults: { ease: 'power2.out', duration: 0.6 }, scrollTrigger: { trigger: picture, start: 'center 78%', once: true } }), 0.15)
      return m
    })
    return () => moments.forEach((m) => m?.rest())
  })
}

/** One moment of the story, in one picture of it: where its pieces start, and how they then play. */
function moment(root: Element, n: number) {
  const q = (sel: string) => $$(sel, root)
  const approved = q('[data-approved-count]')[0]
  return {
    /** Before it plays */
    ready() {
      if (n === 0) {
        gsap.set(q('[data-msg]').slice(1), { autoAlpha: 0, y: 14 })
        gsap.set(q('[data-cited]'), { autoAlpha: 0 })
      } else if (n === 1) {
        gsap.set(q('[data-meter]'), { scaleX: 0 })
      } else if (n === 2) {
        gsap.set(q('[data-strike-line]'), { scaleX: 0 })
        gsap.set(q('[data-proposed]'), { autoAlpha: 0, y: 14 })
        gsap.set(q('[data-mark]'), { backgroundColor: 'rgba(62, 196, 109, 0)' })
      } else {
        gsap.set(q('[data-pending]'), { opacity: 1 })
        gsap.set(q('[data-signed]'), { opacity: 0, scale: 0.8 })
        gsap.set(q('[data-published]'), { autoAlpha: 0, y: 10 })
        if (approved) approved.textContent = '0'
      }
    },
    /** Its pieces, added to a timeline. `at` is where the first of them goes. */
    play(tl: gsap.core.Timeline, at?: gsap.Position) {
      if (n === 0) {
        // The reply arrives, then both messages are marked as the evidence
        tl.to(q('[data-msg]').slice(1), { autoAlpha: 1, y: 0 }, at)
          .to(q('[data-cited]'), { autoAlpha: 1, duration: 0.35, stagger: 0.2 })
      } else if (n === 1) {
        // How sure Sopee is: the meter fills as the number counts up
        tl.to(q('[data-meter]'), { scaleX: 1, duration: 0.9, ease: 'power1.inOut' }, at)
          .fromTo(q('[data-count]'), { textContent: 0 }, { textContent: 91, snap: { textContent: 1 }, duration: 0.9, ease: 'power1.inOut' }, '<')
      } else if (n === 2) {
        // The old wording is struck, the new one appears, and what changed is marked
        tl.to(q('[data-strike-line]'), { scaleX: 1, duration: 0.4 }, at)
          .to(q('[data-proposed]'), { autoAlpha: 1, y: 0 })
          .to(q('[data-mark]'), { backgroundColor: 'rgba(62, 196, 109, 0.28)', duration: 0.45, stagger: 0.25 })
      } else {
        // Each approver signs in turn, then it is published
        q('[data-signed]').forEach((signed, i) => {
          tl.to(q('[data-pending]')[i]!, { opacity: 0, duration: 0.2 }, i ? '+=0.15' : at)
            .to(signed, { opacity: 1, scale: 1, duration: 0.45, ease: 'back.out(2.2)' }, '<')
          if (approved) tl.to(approved, { textContent: i + 1, snap: { textContent: 1 }, duration: 0.05 }, '<')
        })
        tl.to(q('[data-published]'), { autoAlpha: 1, y: 0 }, '+=0.1')
      }
    },
    /** As it was drawn */
    rest() {
      if (approved) approved.textContent = '2'
    },
  }
}

// ── sources: a line from each runs down into Sopee and one runs on into the SOP; light
//    travels down them in turn ────────────────────────────────────────────────────────────
function feed() {
  const root = $('[data-feed]')
  const hub = root && $('[data-feed-hub]', root)
  const sop = root && $('[data-feed-out]', root)
  if (!root || !hub || !sop) return
  const tiles = $$('[data-feed-tile]', root)
  const wires = $$<SVGPathElement>('[data-wire]', root)
  const lights = $$<SVGPathElement>('[data-light]', root)
  const pulses = $$<SVGLinearGradientElement>('[data-pulse]', root)
  const wireOut = $<SVGPathElement>('[data-wire-out]', root)
  const lightsOut = $$<SVGPathElement>('[data-light-out]', root)
  const pulseOut = $<SVGLinearGradientElement>('[data-pulse-out]', root)
  const written = $<SVGPathElement>('[data-feed-written]', root)
  let flow: gsap.core.Timeline | null = null
  // The light runs once the lines are drawn, and only while the picture is on screen
  let drawn = false
  let watching = false
  const sync = () => (drawn && watching ? flow?.play() : flow?.pause())

  // Where something sits in the picture, from the layout itself: a piece that is still
  // sliding into view is measured where it will rest
  const place = (el: HTMLElement) => {
    let x = 0
    let y = 0
    for (let n: HTMLElement | null = el; n && n !== root; n = n.offsetParent as HTMLElement | null) {
      x += n.offsetLeft
      y += n.offsetTop
    }
    return { x, y }
  }
  const px = (n: number) => Math.round(n * 10) / 10

  // Each line leaves from under its tile, bends in, and arrives beside the others at Sopee
  const draw = () => {
    const sopee = place(hub)
    const middle = sopee.x + hub.offsetWidth / 2
    const apart = hub.offsetWidth / 12
    let top = 0
    tiles.forEach((tile, i) => {
      const at = place(tile)
      const x = px(at.x + tile.offsetWidth / 2)
      const end = px(middle + (i - (tiles.length - 1) / 2) * apart)
      top = at.y + tile.offsetHeight
      const fall = sopee.y - top
      const d = `M${x} ${px(top - 10)}V${px(top + fall * 0.14)}C${x} ${px(top + fall * 0.56)} ${end} ${px(top + fall * 0.5)} ${end} ${px(top + fall * 0.92)}V${px(sopee.y + 10)}`
      wires[i]?.setAttribute('d', d)
      lights[i]?.setAttribute('d', d)
    })
    // And one line straight on, from under Sopee into the SOP
    const leave = sopee.y + hub.offsetHeight
    const arrive = place(sop).y
    const out = `M${px(middle)} ${px(leave - 10)}V${px(arrive + 10)}`
    wireOut?.setAttribute('d', out)
    for (const light of lightsOut) light.setAttribute('d', out)
    if (reduced) return
    // The sources speak in turn, never two neighbours in a row. Rebuilt when the picture
    // changes size, picking up where it was.
    const tail = (sopee.y - top) * 0.4
    const played = flow?.time() ?? 0
    flow?.kill()
    const next = gsap.timeline({ repeat: -1, repeatDelay: 0.4, paused: true })
    pulses.forEach((_, i) => {
      const pulse = pulses[(i * 3) % pulses.length]!
      next.fromTo(pulse, { attr: { y1: top, y2: top - tail } }, { attr: { y1: sopee.y + tail, y2: sopee.y }, duration: 1.5, ease: 'power1.inOut' }, i * 0.7)
    })
    // Only once the last of them has arrived does Sopee pass it on: one longer, fuller run of
    // light into the SOP, a line written on the page, a moment to see it, and the round starts again
    if (pulseOut && written) {
      const tailOut = (arrive - leave) * 0.75
      next.fromTo(pulseOut, { attr: { y1: leave, y2: leave - tailOut } }, { attr: { y1: arrive + tailOut, y2: arrive }, duration: 1.3, ease: 'power1.inOut' }, '>0.15')
        .fromTo(written, { strokeDashoffset: 1, opacity: 1 }, { strokeDashoffset: 0, duration: 0.4, ease: 'power2.out' }, '<0.8')
        .to(written, { opacity: 0, duration: 0.4 }, '>1.1')
    }
    next.time(played)
    flow = next
    sync()
  }
  draw()
  new ResizeObserver(draw).observe(root)
  if (reduced) return

  // The lines draw themselves down, into Sopee and on into the SOP, as the picture arrives
  gsap.from(wires, {
    strokeDashoffset: 1, duration: 1.2, ease: 'power2.inOut', stagger: 0.07,
    scrollTrigger: { trigger: root, start: 'top 80%', once: true },
    onComplete: () => { drawn = true; sync() },
  })
  ScrollTrigger.create({
    trigger: root,
    start: 'top bottom',
    end: 'bottom top',
    onToggle: (self) => { watching = self.isActive; sync() },
  })
}

// ── pieces of the app drift a little inside their panels ──────────────────────────────────
function parallax() {
  for (const el of $$('[data-parallax]')) {
    gsap.fromTo(el, { yPercent: 0 }, {
      yPercent: Number(el.dataset.parallax ?? 0),
      ease: 'none',
      scrollTrigger: { trigger: el.parentElement, start: 'top bottom', end: 'bottom top', scrub: true },
    })
  }
}

// ── the statement darkens word by word as the page scrolls past it ────────────────────────
function statement() {
  for (const el of $$('[data-statement]')) {
    SplitText.create(el, {
      type: 'words',
      aria: 'none',
      onSplit: (self) => gsap.fromTo(self.words, { opacity: 0.14 }, {
        opacity: 1, ease: 'none', stagger: 0.6,
        scrollTrigger: { trigger: el, start: 'top 82%', end: 'bottom 48%', scrub: true },
      }),
    })
  }
}

// ── presses and hovers ─────────────────────────────────────────────────────────────────────
function touches() {
  press('[data-press]', (el) => {
    animate(el, { scale: 0.97 }, { type: 'spring', stiffness: 500, damping: 30 })
    return () => animate(el, { scale: 1 }, { type: 'spring', stiffness: 500, damping: 24 })
  })
  if (!finePointer) return
  // A source tile lifts a little under the pointer
  hover('[data-tile]', (el) => {
    const icon = $('[data-feed-tile]', el)
    if (!icon) return
    animate(icon, { y: -5 }, { type: 'spring', stiffness: 320, damping: 20 })
    return () => animate(icon, { y: 0 }, { type: 'spring', stiffness: 320, damping: 22 })
  })
}
