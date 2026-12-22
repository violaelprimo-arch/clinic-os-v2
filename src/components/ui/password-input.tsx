'use client'

import * as React from "react"
import { Input } from "@/components/ui/input"
import { Eye, EyeOff } from "lucide-react"
import { cn } from "@/lib/utils"
import { useOptionalLanguage } from "@/context/LanguageContext"

export interface PasswordInputProps
  extends React.InputHTMLAttributes<HTMLInputElement> {
  wrapperClassName?: string
}

const PasswordInput = React.forwardRef<HTMLInputElement, PasswordInputProps>(
  ({ className, wrapperClassName, disabled, style, ...props }, ref) => {
    const [showPassword, setShowPassword] = React.useState(false)
    const isRtl = useOptionalLanguage()?.isRtl ?? true
    const toggleLabel = showPassword ? (isRtl ? 'إخفاء كلمة المرور' : 'Hide password') : (isRtl ? 'إظهار كلمة المرور' : 'Show password')
    const innerRef = React.useRef<HTMLInputElement | null>(null)

    // Merge forwarded ref with local ref so we can preserve focus/cursor on toggle
    const setRefs = React.useCallback(
      (node: HTMLInputElement | null) => {
        innerRef.current = node
        if (typeof ref === 'function') {
          ref(node)
        } else if (ref) {
          ;(ref as React.MutableRefObject<HTMLInputElement | null>).current = node
        }
      },
      [ref]
    )

    const toggleVisibility = (e: React.MouseEvent<HTMLButtonElement>) => {
      e.preventDefault()
      e.stopPropagation()

      const inputEl = innerRef.current
      const cursorStart = inputEl ? inputEl.selectionStart : null
      const cursorEnd = inputEl ? inputEl.selectionEnd : null

      setShowPassword((prev) => !prev)

      // Restore focus and cursor position after re-render
      if (inputEl) {
        requestAnimationFrame(() => {
          inputEl.focus()
          if (cursorStart !== null && cursorEnd !== null) {
            try {
              inputEl.setSelectionRange(cursorStart, cursorEnd)
            } catch {}
          }
        })
      }
    }

    return (
      <div className={cn("relative w-full", wrapperClassName)}>
        <Input
          type={showPassword ? "text" : "password"}
          className={cn("pl-3.5 text-start", className, "!pr-11")}
          style={{ paddingRight: '2.75rem', ...style }}
          ref={setRefs}
          disabled={disabled}
          {...props}
        />
        <button
          type="button"
          onClick={toggleVisibility}
          disabled={disabled}
          aria-label={toggleLabel}
          title={toggleLabel}
          className="absolute inset-y-0 right-0 z-10 flex w-11 items-center justify-center text-muted-foreground hover:text-foreground cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/50 rounded-r-xl disabled:opacity-50 select-none"
        >
          {showPassword ? (
            <EyeOff className="h-4 w-4 shrink-0" aria-hidden="true" />
          ) : (
            <Eye className="h-4 w-4 shrink-0" aria-hidden="true" />
          )}
        </button>
      </div>
    )
  }
)
PasswordInput.displayName = "PasswordInput"

export { PasswordInput }
