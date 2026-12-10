"use client";

import * as React from "react";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastVariant = "default" | "destructive" | "success";

const Toast = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & {
    variant?: ToastVariant;
    onDismiss?: () => void;
  }
>(({ className, variant = "default", onDismiss, children, ...props }, ref) => {
  const Icon = variant === "destructive" ? AlertCircle : variant === "success" ? CheckCircle2 : Info;
  const tone: Record<ToastVariant, string> = {
    default: "border-border bg-card text-card-foreground",
    destructive: "border-destructive/40 bg-destructive/10 text-destructive",
    success: "border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:text-emerald-300",
  };

  return (
    <div
      ref={ref}
      role={variant === "destructive" ? "alert" : "status"}
      aria-live={variant === "destructive" ? "assertive" : "polite"}
      className={cn(
        "toast-item pointer-events-auto flex w-full items-start gap-3 rounded-xl border p-4 text-sm shadow-lg",
        tone[variant],
        className,
      )}
      {...props}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <div className="min-w-0 flex-1 leading-relaxed">{children}</div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="-m-1 rounded-md p-1 text-current/60 transition hover:bg-black/5 hover:text-current dark:hover:bg-white/10"
          aria-label="Dismiss notification"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
});
Toast.displayName = "Toast";

export { Toast };
export type { ToastVariant };
