"use client"

import * as React from "react"
import { Toaster, toast } from "sonner"

import { setNotifier } from "@/lib/workspace/notify"

/**
 * The one toaster for the whole app (Sonner, by Emil Kowalski). It also plugs Sonner into `notify`, so downloads and
 * file reading can show toasts without importing it. Short and quiet: three at most, gone after a few seconds.
 */
export function AppToaster() {
  React.useEffect(() => {
    setNotifier({
      success: (title, options) => toast.success(title, options),
      error: (title, options) => toast.error(title, { duration: 6000, ...options }),
      info: (title, options) => toast.info(title, options),
      loading: (title, options) => toast.loading(title, options),
      dismiss: (id) => { toast.dismiss(id) },
    })
    return () => setNotifier(null)
  }, [])

  return (
    <Toaster
      position="bottom-center"
      visibleToasts={3}
      duration={3500}
      gap={8}
      toastOptions={{
        classNames: {
          toast: "app-toast",
          title: "app-toast-title",
          description: "app-toast-description",
          icon: "app-toast-icon",
        },
      }}
    />
  )
}
