"use client";

import * as React from "react";
import * as ToastPrimitive from "@radix-ui/react-toast";
import { Toast } from "./toast";
import type { ToastVariant } from "./toast";

type ToastAction = {
  id: string;
  title: string;
  variant: ToastVariant;
  duration: number;
};

type ToastContextType = {
  showToast: (title: string, variant?: ToastVariant, duration?: number) => void;
  hideToast: (id: string) => void;
  toasts: ToastAction[];
};

const ToastContext = React.createContext<ToastContextType | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastAction[]>([]);

  const hideToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const showToast = React.useCallback((title: string, variant: ToastVariant = "default", duration = 4000) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev.slice(-2), { id, title, variant, duration }]);
  }, []);

  return (
    <ToastContext.Provider value={{ showToast, hideToast, toasts }}>
      <ToastPrimitive.Provider swipeDirection="right">
        {children}
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            open
            duration={toast.duration}
            variant={toast.variant}
            onOpenChange={(open) => { if (!open) hideToast(toast.id); }}
            onDismiss={() => hideToast(toast.id)}
            className="max-w-sm"
          >
            {toast.title}
          </Toast>
        ))}
        <ToastPrimitive.Viewport className="fixed inset-x-0 bottom-4 z-[60] flex max-h-screen w-full flex-col items-center gap-2 px-4 outline-none sm:bottom-6" />
      </ToastPrimitive.Provider>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}
