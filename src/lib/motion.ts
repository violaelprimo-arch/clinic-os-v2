/**
 * Shared Framer Motion presets so animated components use the same timing
 * as the CSS motion system in globals.css (--motion-* / --ease-out-soft).
 * Only opacity and transform are animated.
 */
import type { Transition, Variants } from 'framer-motion'

export const MOTION_DURATION = { fast: 0.15, base: 0.22, slow: 0.35 } as const
export const EASE_OUT_SOFT: [number, number, number, number] = [0.16, 1, 0.3, 1]

export const motionTransition: Transition = {
  duration: MOTION_DURATION.base,
  ease: EASE_OUT_SOFT,
}

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: 8 },
  visible: { opacity: 1, y: 0, transition: motionTransition },
  exit: { opacity: 0, y: 4, transition: { duration: MOTION_DURATION.fast } },
}

export const popIn: Variants = {
  hidden: { opacity: 0, scale: 0.96 },
  visible: { opacity: 1, scale: 1, transition: motionTransition },
  exit: { opacity: 0, scale: 0.98, transition: { duration: MOTION_DURATION.fast } },
}

export const staggerChildren = (step = 0.03): Variants => ({
  hidden: {},
  visible: { transition: { staggerChildren: step } },
})
