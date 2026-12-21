"use client";

import { CheckCircle2, CircleAlert } from "lucide-react";
import { createContext, type ReactNode, useCallback, useContext, useRef, useState } from "react";

interface Toast {
  id: number;
  text: string;
  tone: "positive" | "negative";
}
const ToastContext = createContext<(text: string, tone?: Toast["tone"]) => void>(() => {});
export const useToast = () => useContext(ToastContext);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const next = useRef(0);
  const show = useCallback((text: string, tone: Toast["tone"] = "positive") => {
    const id = next.current++;
    setToasts((all) => [...all.slice(-2), { id, text, tone }]);
    setTimeout(() => setToasts((all) => all.filter((toast) => toast.id !== id)), 6000);
  }, []);
  return (
    <ToastContext value={show}>
      {children}
      <div
        role="status"
        aria-live="polite"
        className="pointer-events-none fixed inset-x-4 bottom-4 z-60 flex flex-col items-center gap-2 sm:inset-x-auto sm:right-6 sm:items-end"
      >
        {toasts.map(({ id, text, tone }) => (
          <div
            key={id}
            className="pointer-events-auto flex max-w-md items-center gap-3 rounded-card bg-text px-4 py-3 text-white shadow-lg"
          >
            {tone === "positive" ? (
              <CheckCircle2 className="size-5 shrink-0 text-chart-2" aria-hidden />
            ) : (
              <CircleAlert className="size-5 shrink-0 text-[#ffb4a9]" aria-hidden />
            )}
            {text}
          </div>
        ))}
      </div>
    </ToastContext>
  );
}
