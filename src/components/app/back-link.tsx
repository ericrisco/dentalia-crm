import { ChevronLeft } from "lucide-react";
import Link from "next/link";

export function BackLink({ href, label }: { href: string; label: string }) {
  return (
    <Link href={href} className="-ml-1 inline-flex min-h-8 items-center gap-1 text-muted hover:text-text">
      <ChevronLeft className="size-4" aria-hidden /> {label}
    </Link>
  );
}
