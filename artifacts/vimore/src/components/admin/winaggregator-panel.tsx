"use client";

import { useState, useEffect, useCallback } from "react";
import { authFetch } from "@/lib/auth-fetch";
import { cn } from "@/lib/utils";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Wallet,
  RefreshCw,
  ArrowUpRight,
  Search,
  CheckCircle2,
  XCircle,
  Clock,
  ShieldCheck,
  Loader2,
  Smartphone,
  DollarSign,
} from "lucide-react";
import {
  formatCurrencyAmount,
  validateLiberiaMsisdn,
  normalizeMsisdnInput,
  type PaymentCurrency,
} from "@/lib/vimore-pricing";

interface GatewayTransaction {
  $id: string;
  userId: string;
  username: string;
  packageName: string;
  credits: number;
  amountPaid: number;
  netReceived: number;
  currency: PaymentCurrency;
  exchangeRate: number;
  externalID: string;
  referenceId: string;
  maskedMsisdn: string;
  status: "PENDING" | "SUCCESS" | "FAILED";
  failureReason?: string;
  createdAt: string;
}

interface GatewaySummary {
  collectedUsd: number;
  collectedLrd: number;
  lrdAsUsd: number;
  totalUsdEquivalent: number;
  netUsdEquivalent: number;
  limitUsd: number;
  remainingUsd: number;
  withdrawAllowanceUsd: number;
  isVerified: boolean;
  exchangeRate: number;
  successCount: number;
}

export function WinAggregatorAdminPanel() {
  const { toast } = useToast();

  const [transactions, setTransactions] = useState<GatewayTransaction[]>([]);
  const [summary, setSummary] = useState<GatewaySummary | null>(null);
  const [companyName, setCompanyName] = useState("Media Tech Liberia");
  const [isConfigured, setIsConfigured] = useState(true);
  const [isLoading, setIsLoading] = useState(true);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"ALL" | "SUCCESS" | "PENDING" | "FAILED">("ALL");

  const [isCheckingBalance, setIsCheckingBalance] = useState(false);
  const [liveBalance, setLiveBalance] = useState<Record<string, any> | null>(null);

  const [isWithdrawOpen, setIsWithdrawOpen] = useState(false);
  const [wdCurrency, setWdCurrency] = useState<PaymentCurrency>("USD");
  const [wdAmount, setWdAmount] = useState("");
  const [wdMsisdn, setWdMsisdn] = useState("");
  const [isWithdrawing, setIsWithdrawing] = useState(false);

  const loadLogs = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoading(true);
      try {
        const res = await authFetch(`/api/vimore/admin/logs?ts=${Date.now()}`, {
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data) {
          throw new Error(data?.error || "Failed to load WinAggregator logs.");
        }
        setTransactions(Array.isArray(data.transactions) ? data.transactions : []);
        setSummary(data.summary || null);
        if (data.companyName) setCompanyName(data.companyName);
        if (typeof data.isConfigured === "boolean") setIsConfigured(data.isConfigured);
      } catch (err: any) {
        if (!silent) {
          toast({
            variant: "destructive",
            title: "Gateway Load Failed",
            description: err?.message || "Could not load payment logs.",
          });
        }
      } finally {
        setIsLoading(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const handleCheckBalance = async () => {
    setIsCheckingBalance(true);
    try {
      const res = await authFetch(`/api/vimore/admin/balance?ts=${Date.now()}`, {
        cache: "no-store",
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data) {
        throw new Error(data?.error || "Could not fetch account balance.");
      }
      setLiveBalance(data.balance || {});
      toast({
        title: "Account Balance Synced",
        description: `Retrieved live WinAggregator balance for ${companyName}.`,
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Balance Check Failed",
        description: err?.message || "Gateway balance lookup failed.",
      });
    } finally {
      setIsCheckingBalance(false);
    }
  };

  const handleWithdraw = async () => {
    const phoneCheck = validateLiberiaMsisdn(wdMsisdn);
    if (!phoneCheck.valid) {
      toast({
        variant: "destructive",
        title: "Invalid MoMo Number",
        description: phoneCheck.error,
      });
      return;
    }
    const amt = Number(wdAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      toast({
        variant: "destructive",
        title: "Invalid Amount",
        description: "Enter an amount greater than 0.",
      });
      return;
    }

    setIsWithdrawing(true);
    try {
      const res = await authFetch("/api/vimore/admin/withdraw", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: amt,
          currency: wdCurrency,
          msisdn: phoneCheck.normalized,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data?.error || "Withdrawal request failed.");
      }
      toast({
        title: "Withdrawal Initiated",
        description: `Sent ${data.amount} ${data.currency} to ${data.maskedMsisdn} (${data.externalID}).`,
      });
      setIsWithdrawOpen(false);
      setWdAmount("");
      setWdMsisdn("");
      void loadLogs(true);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Withdrawal Failed",
        description: err?.message || "Could not process withdrawal.",
      });
    } finally {
      setIsWithdrawing(false);
    }
  };

  const filtered = transactions.filter((tx) => {
    const matchesStatus = statusFilter === "ALL" || tx.status === statusFilter;
    if (!matchesStatus) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      (tx.username || "").toLowerCase().includes(q) ||
      (tx.externalID || "").toLowerCase().includes(q) ||
      (tx.referenceId || "").toLowerCase().includes(q) ||
      (tx.maskedMsisdn || "").toLowerCase().includes(q) ||
      (tx.packageName || "").toLowerCase().includes(q)
    );
  });

  const capPercent =
    summary && !summary.isVerified && summary.limitUsd > 0
      ? Math.min(100, Math.round((summary.totalUsdEquivalent / summary.limitUsd) * 100))
      : 0;

  return (
    <div className="space-y-5">
      {/* Header & Account Status Card */}
      <div className="bg-card border border-border rounded-[2rem] p-5 sm:p-6 space-y-5 shadow-md">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-black italic uppercase tracking-tighter">
                WinAggregator MTN MoMo Gateway
              </h3>
              <Badge
                className={cn(
                  "text-[9px] font-black uppercase border",
                  summary?.isVerified
                    ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/30"
                    : "bg-amber-500/15 text-amber-500 border-amber-500/30"
                )}
              >
                {summary?.isVerified ? "VERIFIED · UNLIMITED" : "UNVERIFIED · $300 CAP"}
              </Badge>
              {!isConfigured && (
                <Badge className="bg-destructive/15 text-destructive border-destructive/30 text-[9px] font-black uppercase">
                  Env Secret Not Set
                </Badge>
              )}
            </div>
            <p className="text-[11px] font-bold text-muted-foreground mt-1">
              {companyName} · Polling Only (5s) · Provider fee 4% (ViMore receives 96% net) · Rate $1 = L$
              {(summary?.exchangeRate || 200).toLocaleString()}
            </p>
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isCheckingBalance}
              onClick={handleCheckBalance}
              className="rounded-xl font-black uppercase text-[10px] tracking-wider gap-1.5"
            >
              {isCheckingBalance ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Wallet className="h-3.5 w-3.5 text-cyan-500" />
              )}
              Check Balance
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={() => setIsWithdrawOpen(true)}
              className="rounded-xl font-black uppercase text-[10px] tracking-wider gap-1.5 bg-primary text-white"
            >
              <ArrowUpRight className="h-3.5 w-3.5" />
              Withdraw
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              disabled={isLoading}
              onClick={() => void loadLogs(true)}
              className="h-8 w-8 rounded-xl"
            >
              <RefreshCw className={cn("h-3.5 w-3.5", isLoading && "animate-spin")} />
            </Button>
          </div>
        </div>

        {/* Summary Metrics & Unverified Cap Line */}
        {summary && (
          <div className="space-y-3">
            <div className="bg-secondary/40 rounded-2xl p-4 space-y-2.5">
              <p className="text-xs font-bold leading-relaxed text-foreground">
                ${summary.collectedUsd.toFixed(2)} USD + L$
                {summary.collectedLrd.toLocaleString("en-US", {
                  minimumFractionDigits: 0,
                  maximumFractionDigits: 2,
                })}{" "}
                LRD (~${summary.lrdAsUsd.toFixed(2)}) ={" "}
                <span className="text-primary font-black">
                  ${summary.totalUsdEquivalent.toFixed(2)}
                </span>{" "}
                {summary.isVerified ? (
                  <span className="text-emerald-500 font-black">
                    / Unlimited (VERIFIED)
                  </span>
                ) : (
                  <>
                    / ${summary.limitUsd} UNVERIFIED limit.{" "}
                    <span className="text-emerald-500 font-black">
                      Remaining: ${summary.remainingUsd.toFixed(2)}.
                    </span>{" "}
                    Withdraw allowance: ${summary.withdrawAllowanceUsd} for registration.
                  </>
                )}
              </p>

              {!summary.isVerified && (
                <div className="h-2.5 w-full bg-black/10 dark:bg-white/10 rounded-full overflow-hidden">
                  <div
                    className={cn(
                      "h-full rounded-full transition-all duration-500",
                      capPercent >= 85
                        ? "bg-destructive"
                        : capPercent >= 60
                        ? "bg-amber-500"
                        : "bg-emerald-500"
                    )}
                    style={{ width: `${capPercent}%` }}
                  />
                </div>
              )}
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="bg-secondary/30 rounded-2xl p-3">
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                  Gross Collected
                </p>
                <p className="text-lg font-black mt-0.5 tabular-nums">
                  ${summary.totalUsdEquivalent.toFixed(2)}
                </p>
              </div>
              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-3">
                <p className="text-[9px] font-black uppercase tracking-widest text-emerald-500/80">
                  Net 96% Revenue
                </p>
                <p className="text-lg font-black text-emerald-500 mt-0.5 tabular-nums">
                  ${summary.netUsdEquivalent.toFixed(2)}
                </p>
              </div>
              <div className="bg-secondary/30 rounded-2xl p-3">
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                  Successful Tx
                </p>
                <p className="text-lg font-black mt-0.5 tabular-nums">
                  {summary.successCount}
                </p>
              </div>
              <div className="bg-secondary/30 rounded-2xl p-3">
                <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                  Total Logs
                </p>
                <p className="text-lg font-black mt-0.5 tabular-nums">
                  {transactions.length}
                </p>
              </div>
            </div>
          </div>
        )}

        {/* Live Gateway Account Balance Output */}
        {liveBalance && (
          <div className="bg-cyan-500/10 border border-cyan-500/20 rounded-2xl p-4 space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-[10px] font-black uppercase tracking-widest text-cyan-500 flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5" /> Live WinAggregator Account Balance
              </span>
              <button
                type="button"
                onClick={() => setLiveBalance(null)}
                className="text-[10px] font-bold text-muted-foreground hover:text-foreground"
              >
                Hide
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
              {Object.entries(liveBalance).map(([k, v]) => (
                <div key={k} className="bg-black/10 dark:bg-black/30 rounded-xl px-3 py-2">
                  <p className="text-[9px] font-black uppercase tracking-wider text-muted-foreground">
                    {k}
                  </p>
                  <p className="font-mono font-bold truncate">
                    {typeof v === "object" ? JSON.stringify(v) : String(v)}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

      {/* Filters */}
      <div className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search @user, VIMORE- externalID, reference_id, or masked phone..."
            className="pl-10 h-11 bg-card border-border rounded-2xl font-bold text-xs"
          />
        </div>
        <div className="flex gap-1 bg-secondary/40 p-1.5 rounded-2xl shrink-0">
          {(["ALL", "SUCCESS", "PENDING", "FAILED"] as const).map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={cn(
                "px-3 py-1.5 rounded-xl text-[10px] font-black uppercase tracking-wide transition-all",
                statusFilter === st
                  ? "bg-card text-primary shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              )}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Transaction Log List */}
      {isLoading ? (
        <div className="py-16 flex flex-col items-center gap-3">
          <Loader2 className="h-7 w-7 animate-spin text-primary" />
          <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
            Loading Gateway Logs...
          </p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="py-16 flex flex-col items-center gap-3 bg-card/40 rounded-3xl border border-dashed border-border">
          <DollarSign className="h-9 w-9 text-muted-foreground/30" />
          <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
            No WinAggregator transactions found
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((tx) => {
            const statusClass =
              tx.status === "SUCCESS"
                ? "bg-emerald-500/15 text-emerald-500 border-emerald-500/25"
                : tx.status === "FAILED"
                ? "bg-destructive/15 text-destructive border-destructive/25"
                : "bg-amber-500/15 text-amber-500 border-amber-500/25";
            const StatusIcon =
              tx.status === "SUCCESS"
                ? CheckCircle2
                : tx.status === "FAILED"
                ? XCircle
                : Clock;

            return (
              <div
                key={tx.$id}
                className="bg-card border border-border rounded-3xl p-4 sm:p-5 space-y-3 shadow-sm"
              >
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-black text-sm">
                        @{tx.username || "user"}
                      </span>
                      <span className="text-xs font-mono font-bold text-muted-foreground">
                        {tx.maskedMsisdn}
                      </span>
                    </div>
                    <p className="text-[11px] font-bold text-muted-foreground mt-0.5">
                      {tx.packageName} ·{" "}
                      {new Date(tx.createdAt).toLocaleString()}
                    </p>
                  </div>
                  <Badge
                    className={cn(
                      "text-[9px] font-black uppercase border flex items-center gap-1 px-2.5 py-1",
                      statusClass
                    )}
                  >
                    <StatusIcon className="h-3 w-3" />
                    {tx.status}
                  </Badge>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  <div className="bg-secondary/30 rounded-xl p-2.5">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Paid ({tx.currency})
                    </p>
                    <p className="font-black text-sm tabular-nums mt-0.5">
                      {formatCurrencyAmount(tx.amountPaid, tx.currency)}
                    </p>
                  </div>
                  <div className="bg-emerald-500/10 rounded-xl p-2.5">
                    <p className="text-[9px] font-black uppercase tracking-widest text-emerald-500/80">
                      Net 96%
                    </p>
                    <p className="font-black text-sm text-emerald-500 tabular-nums mt-0.5">
                      {formatCurrencyAmount(tx.netReceived, tx.currency)}
                    </p>
                  </div>
                  <div className="bg-secondary/30 rounded-xl p-2.5">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Credits
                    </p>
                    <p className="font-black text-sm text-cyan-500 tabular-nums mt-0.5">
                      +{tx.credits.toLocaleString()} C
                    </p>
                  </div>
                  <div className="bg-secondary/30 rounded-xl p-2.5">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      External ID
                    </p>
                    <p className="font-mono font-bold text-[11px] truncate mt-0.5">
                      {tx.externalID}
                    </p>
                  </div>
                </div>

                {(tx.referenceId || tx.failureReason) && (
                  <div className="flex items-center justify-between gap-2 flex-wrap text-[10px] pt-1 border-t border-border/50">
                    {tx.referenceId && (
                      <span className="font-mono text-muted-foreground">
                        ref_id: {tx.referenceId}
                      </span>
                    )}
                    {tx.failureReason && (
                      <span className="font-bold text-destructive">
                        {tx.failureReason}
                      </span>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Super Admin Withdraw Modal */}
      <Dialog open={isWithdrawOpen} onOpenChange={(o) => { if (!o && !isWithdrawing) setIsWithdrawOpen(false); }}>
        <DialogContent className="bg-card border-border rounded-[2rem] max-w-md">
          <DialogHeader>
            <DialogTitle className="text-xl font-black italic uppercase tracking-tighter">
              Withdraw Company Funds
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Withdraw collected MTN MoMo balance to {companyName}&apos;s registered wallet.
              {!summary?.isVerified && " Unverified account limit: $200 USD equivalent."}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Currency
              </Label>
              <div className="flex gap-2">
                {(["USD", "LRD"] as const).map((cur) => (
                  <button
                    key={cur}
                    type="button"
                    onClick={() => setWdCurrency(cur)}
                    className={cn(
                      "flex-1 py-2.5 rounded-xl text-xs font-black uppercase tracking-widest border transition-all",
                      wdCurrency === cur
                        ? "bg-primary text-white border-primary"
                        : "bg-secondary/30 text-muted-foreground border-transparent"
                    )}
                  >
                    {cur}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                Amount ({wdCurrency})
              </Label>
              <Input
                type="number"
                min="1"
                step="0.01"
                value={wdAmount}
                onChange={(e) => setWdAmount(e.target.value)}
                placeholder={wdCurrency === "USD" ? "100.00" : "20000"}
                className="h-11 rounded-xl font-black"
              />
            </div>

            <div className="space-y-1.5">
              <Label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground flex items-center gap-1.5">
                <Smartphone className="h-3.5 w-3.5" /> Company MTN MoMo Number
              </Label>
              <Input
                type="tel"
                inputMode="numeric"
                value={wdMsisdn}
                onChange={(e) =>
                  setWdMsisdn(normalizeMsisdnInput(e.target.value).replace(/[^\d]/g, "").slice(0, 12))
                }
                placeholder="231889322188"
                className="h-11 rounded-xl font-mono font-bold"
              />
              <p className="text-[10px] text-muted-foreground">
                Must start with 231 and be 12 digits total.
              </p>
            </div>
          </div>

          <DialogFooter className="flex gap-3">
            <Button
              type="button"
              variant="ghost"
              disabled={isWithdrawing}
              onClick={() => setIsWithdrawOpen(false)}
              className="flex-1 h-11 rounded-xl font-black uppercase text-[10px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isWithdrawing || !wdAmount || !wdMsisdn}
              onClick={handleWithdraw}
              className="flex-1 h-11 rounded-xl font-black uppercase text-[10px] bg-primary text-white"
            >
              {isWithdrawing ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                "Confirm Withdraw"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
