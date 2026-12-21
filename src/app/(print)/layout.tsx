import { type ReactNode } from "react";

export default function PrintLayout({ children }: { children: ReactNode }) {
  return (
    <main className="mx-auto max-w-[840px] bg-white px-5 py-8 sm:my-6 sm:px-12 sm:py-12 print:my-0 print:max-w-none print:p-0">
      {children}
    </main>
  );
}
