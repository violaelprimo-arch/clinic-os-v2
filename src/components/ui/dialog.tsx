"use client"

/**
 * shadcn-style Dialog API kept for existing screens, rendered with the Yalla
 * overlay system (src/styles/overlays.css). New code should prefer
 * <Modal> from "@/components/ui/modal" for header/body/footer anatomy,
 * drawers, and the unsaved-changes guard.
 */

import * as React from "react"
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog"
import { cn } from "cn"
import { XIcon } from "lucide-react"
import type { ModalMobile, ModalSize, ModalTone } from "@/components/ui/modal"

function Dialog({ ...props }: DialogPrimitive.Root.Props) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({ ...props }: DialogPrimitive.Trigger.Props) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({ ...props }: DialogPrimitive.Portal.Props) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({ ...props }: DialogPrimitive.Close.Props) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({ className, ...props }: DialogPrimitive.Backdrop.Props) {
  return (
    <DialogPrimitive.Backdrop
      data-slot="dialog-overlay"
      className={cn("yc-backdrop print:hidden", className)}
      {...props}
    />
  )
}

function DialogViewport({ className, ...props }: DialogPrimitive.Viewport.Props) {
  return (
    <DialogPrimitive.Viewport
      data-slot="dialog-viewport"
      className={cn("yc-viewport", className)}
      {...props}
    />
  )
}

function DialogContent({
  className,
  children,
  showCloseButton = true,
  size = "md",
  tone = "brand",
  mobile = "sheet",
  ...props
}: DialogPrimitive.Popup.Props & {
  showCloseButton?: boolean
  size?: ModalSize
  tone?: ModalTone
  mobile?: ModalMobile
}) {
  return (
    <DialogPortal>
      <DialogOverlay />
      <DialogPrimitive.Viewport
        data-slot="dialog-viewport"
        className="yc-viewport"
        data-presentation="center"
        data-mobile={mobile}
      >
        <DialogPrimitive.Popup
          data-slot="dialog-content"
          data-presentation="center"
          data-mobile={mobile}
          data-size={size}
          data-tone={tone}
          className={cn(
            "yc-surface grid content-start gap-4 overflow-y-auto overscroll-contain p-6 max-sm:px-5 max-sm:pb-[calc(1.25rem+env(safe-area-inset-bottom))]",
            className
          )}
          {...props}
        >
          {mobile === "sheet" && (
            <div className="yc-handle -mt-4 -mb-2" aria-hidden="true">
              <span />
            </div>
          )}
          {children}
          {showCloseButton && (
            <DialogPrimitive.Close data-slot="dialog-close" className="yc-close print:hidden">
              <XIcon aria-hidden="true" />
              <span className="sr-only">Close</span>
            </DialogPrimitive.Close>
          )}
        </DialogPrimitive.Popup>
      </DialogPrimitive.Viewport>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      className={cn("flex flex-col gap-1.5 pe-10", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "sticky bottom-0 z-[4] -mx-6 -mb-6 mt-1 flex flex-col-reverse gap-2 border-t border-border bg-card/95 px-6 py-4 backdrop-blur max-sm:-mx-5 max-sm:px-5 sm:flex-row sm:justify-end [&>button]:min-h-10",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close className="h-10 rounded-xl border border-border bg-card px-4 text-sm font-bold hover:bg-muted">
          Close
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("yc-title", className)}
      {...props}
    />
  )
}

function DialogDescription({ className, ...props }: DialogPrimitive.Description.Props) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn(
        "yc-description *:[a]:underline *:[a]:underline-offset-3 *:[a]:hover:text-foreground",
        className
      )}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
  DialogViewport,
}
