'use client'

import React from 'react'
import { motion, MotionConfig } from 'framer-motion'

export function MotionShell({
  children,
  motionKey,
  className = '',
}: {
  children: React.ReactNode
  motionKey?: string
  className?: string
}) {
  return (
    <MotionConfig reducedMotion="user">
      <motion.div
        key={motionKey}
        initial={{ opacity: 0, y: 8 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
        className={className}
      >
        {children}
      </motion.div>
    </MotionConfig>
  )
}
