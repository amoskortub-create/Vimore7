import { Suspense } from "react";
import ClientPage from "./_client";
import { isWinEnabled } from "@/lib/vimore-pay";

export const dynamic = "force-dynamic";

export default function Page() {
  const parsedRate = Number(process.env.USD_TO_LRD_RATE || 200);
  const usdToLrdRate = Number.isFinite(parsedRate) && parsedRate > 0 ? parsedRate : 200;
  const winEnabled = isWinEnabled();

  return (
    <Suspense fallback={null}>
      <ClientPage usdToLrdRate={usdToLrdRate} winEnabled={winEnabled} />
    </Suspense>
  );
}
