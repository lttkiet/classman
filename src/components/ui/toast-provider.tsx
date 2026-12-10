"use client";

import * as React from "react";
import { Toast } from "./toast";
import type { ToastVariant } from "./toast";

type ToastAction = {
  id: string;
  title: string;
  variant: ToastVariant;
};

type ToastContextType = {
  showToast: (title: string, variant?: ToastVariant, duration?: number) => void;
  hideToast: (id: string) => void;
  toasts: ToastAction[];
};

const ToastContext = React.createContext<ToastContextType | null>(null);

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = React.useState<ToastAction[]>([]);
  const timers = React.useRef<number[]>([]);

  React.useEffect(() => {
    const pending = timers.current;
    return () => {
      for (const timer of pending) window.clearTimeout(timer);
    };
  }, []);

  const hideToast = React.useCallback((id: string) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
  }, []);

  const showToast = React.useCallback((title: string, variant: ToastVariant = "default", duration = 4000) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setToasts((prev) => [...prev.slice(-2), { id, title, variant }]);
    const timer = window.setTimeout(() => hideToast(id), duration);
    timers.current.push(timer);
  }, [hideToast]);

  return (
    <ToastContext.Provider value={{ showToast, hideToast, toasts }}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6">
        {toasts.map((toast) => (
          <Toast
            key={toast.id}
            variant={toast.variant}
            onDismiss={() => hideToast(toast.id)}
            className="max-w-sm"
          >
            {toast.title}
          </Toast>
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = React.useContext(ToastContext);
  if (!ctx) throw new Error("useToast must be used within a ToastProvider");
  return ctx;
}
