import { Suspense } from "react";
import ClientPage from "./_client";
import { isWinEnabled } from "@/lib/vimore-pay";

export const dynamic = "force-dynamic";

export default function Page() {
  const winEnabled = isWinEnabled();

  return (
    <Suspense fallback={null}>
      <ClientPage winEnabled={winEnabled} />
    </Suspense>
  );
}
