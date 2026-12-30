"use client";

import { useSearchParams } from "next/navigation";
import { type ReactNode, useEffect, useState } from "react";
import { Notice } from "../ui/layout";

/**
 * A positive notice that a redirect asked for with `?{param}=1`. It shows once and takes only that
 * param out of the address, so reload, Back and a shared link do not show it again. It uses
 * history.replaceState, not router.replace, so the server is not asked again and the status stays
 * long enough to be announced.
 */
export function FlashNotice({ param, children }: { param: string; children: ReactNode }) {
  const searchParams = useSearchParams();
  const [shown] = useState(() => searchParams.get(param) === "1");

  useEffect(() => {
    const url = new URL(window.location.href);
    if (!url.searchParams.has(param)) return;
    url.searchParams.delete(param);
    window.history.replaceState(window.history.state, "", url);
  }, [param]);

  if (!shown) return null;
  return (
    <div className="mb-5">
      <Notice tone="positive" role="status">
        {children}
      </Notice>
    </div>
  );
}
