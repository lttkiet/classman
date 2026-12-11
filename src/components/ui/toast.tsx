"use client";

import * as React from "react";
import * as ToastPrimitive from "@radix-ui/react-toast";
import { AlertCircle, CheckCircle2, Info, X } from "lucide-react";
import { cn } from "@/lib/utils";

type ToastVariant = "default" | "destructive" | "success";

type ToastProps = React.ComponentPropsWithoutRef<typeof ToastPrimitive.Root> & {
  variant?: ToastVariant;
  onDismiss?: () => void;
};

const Toast = React.forwardRef<
  React.ElementRef<typeof ToastPrimitive.Root>,
  ToastProps
>(({ className, variant = "default", onDismiss, children, ...props }, ref) => {
  const Icon = variant === "destructive" ? AlertCircle : variant === "success" ? CheckCircle2 : Info;
  const tone: Record<ToastVariant, string> = {
    default: "border-border bg-card text-card-foreground",
    destructive: "border-destructive/50 bg-[#fff3f2] text-destructive dark:bg-[#2b1717]",
    success: "border-emerald-600/35 bg-[#eef7f2] text-emerald-900 dark:bg-[#16271f] dark:text-emerald-200",
  };

  return (
    <ToastPrimitive.Root
      ref={ref}
      type={variant === "destructive" ? "foreground" : "background"}
      className={cn(
        "toast-item pointer-events-auto flex w-full items-start gap-3 rounded-xl border p-4 text-sm shadow-lg outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[swipe=end]:animate-out",
        tone[variant],
        className,
      )}
      {...props}
    >
      <Icon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
      <ToastPrimitive.Title className="min-w-0 flex-1 leading-relaxed">
        {children}
      </ToastPrimitive.Title>
      {onDismiss && (
        <ToastPrimitive.Close
          onClick={onDismiss}
          className="-m-1 rounded-md p-1 text-current/60 transition hover:bg-black/5 hover:text-current dark:hover:bg-white/10"
          aria-label="Dismiss notification"
        >
          <X className="h-3.5 w-3.5" aria-hidden="true" />
        </ToastPrimitive.Close>
      )}
    </ToastPrimitive.Root>
  );
});
Toast.displayName = "Toast";

export { Toast };
export type { ToastVariant };
