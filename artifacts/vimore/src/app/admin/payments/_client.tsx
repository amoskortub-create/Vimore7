"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";
import { usePosts } from "@/context/PostContext";
import { authFetch } from "@/lib/auth-fetch";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Clock,
  CreditCard,
  Eye,
  Gem,
  Loader2,
  Phone,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  X,
  XCircle,
} from "lucide-react";
import { formatManualCurrencyAmount } from "@/lib/vimore-pricing";

interface ManualPaymentRow {
  $id: string;
  userId: string;
  userName: string;
  username: string;
  userAvatar: string;
  userVerified: boolean;
  packageId: string;
  packageName: string;
  credits: number;
  amount: number;
  currency: "USD" | "LD";
  network: "MTN MoMo";
  refCode: string;
  phone: string;
  screenshotId: string;
  screenshotUrl: string;
  status: "PENDING" | "APPROVED" | "REJECTED";
  rejectionReason: string;
  reviewedBy: string | null;
  reviewedByName: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

type StatusTab = "PENDING" | "APPROVED" | "REJECTED" | "ALL";

export default function AdminPaymentsClient({ winEnabled = false }: { winEnabled?: boolean }) {
  const { currentUser, isLoading: isAuthLoading } = usePosts();
  const { toast } = useToast();

  const isSuper = currentUser?.role === "SUPER";

  const [payments, setPayments] = useState<ManualPaymentRow[]>([]);
  const [counts, setCounts] = useState({ pending: 0, approved: 0, rejected: 0, total: 0 });
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);

  const [statusTab, setStatusTab] = useState<StatusTab>("PENDING");
  const [search, setSearch] = useState("");
  const [processingId, setProcessingId] = useState<string | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);

  const [rejectTarget, setRejectTarget] = useState<ManualPaymentRow | null>(null);
  const [rejectReason, setRejectReason] = useState(
    "Screenshot unclear / payment not found. Try again."
  );

  const loadPayments = useCallback(
    async (silent = false) => {
      if (!silent) setIsLoading(true);
      else setIsRefreshing(true);
      try {
        const res = await authFetch(`/api/payment/list?ts=${Date.now()}`, {
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || "Failed to load manual payments.");
        }
        setPayments(Array.isArray(data.payments) ? data.payments : []);
        if (data.counts) {
          setCounts(data.counts);
        }
      } catch (err: any) {
        toast({
          variant: "destructive",
          title: "Load Failed",
          description: err?.message || "Could not load payment requests.",
        });
      } finally {
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [toast]
  );

  useEffect(() => {
    if (!isSuper) {
      setIsLoading(false);
      return;
    }
    void loadPayments();
  }, [isSuper, loadPayments]);

  const handleApprove = async (payment: ManualPaymentRow) => {
    if (processingId) return;
    setProcessingId(payment.$id);
    try {
      const res = await authFetch("/api/payment/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: payment.$id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Could not approve payment.");
      }

      if (data.alreadyProcessed) {
        toast({
          title: "Already Processed",
          description: `Payment ${payment.refCode} was already ${data.status}.`,
        });
      } else {
        toast({
          title: "Payment Approved",
          description: `+${payment.credits.toLocaleString()} Credits added to @${payment.username}.`,
        });
      }

      await loadPayments(true);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Approval Failed",
        description: err?.message || "Could not approve payment.",
      });
    } finally {
      setProcessingId(null);
    }
  };

  const handleRejectConfirm = async () => {
    if (!rejectTarget || processingId) return;
    setProcessingId(rejectTarget.$id);
    try {
      const res = await authFetch("/api/payment/reject", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: rejectTarget.$id,
          reason:
            rejectReason.trim() || "Screenshot unclear / payment not found. Try again.",
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Could not reject payment.");
      }
      toast({
        title: "Payment Rejected",
        description: `@${rejectTarget.username} was notified.`,
      });
      setRejectTarget(null);
      await loadPayments(true);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Rejection Failed",
        description: err?.message || "Could not reject payment.",
      });
    } finally {
      setProcessingId(null);
    }
  };

  if (isAuthLoading) {
    return (
      <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center p-6 space-y-4">
        <Loader2 className="h-9 w-9 text-primary animate-spin" />
        <p className="text-[10px] font-black uppercase tracking-[0.3em] text-white/40">
          Checking Authorization...
        </p>
      </div>
    );
  }

  if (!isSuper) {
    return (
      <div className="min-h-screen bg-[#050505] flex flex-col items-center justify-center p-6 text-center space-y-6">
        <div className="h-20 w-20 bg-destructive/10 rounded-3xl flex items-center justify-center text-destructive border border-destructive/20 shadow-2xl">
          <ShieldAlert className="h-10 w-10" />
        </div>
        <div className="space-y-2">
          <h1 className="text-3xl font-black italic uppercase tracking-tighter text-white">
            Access Denied
          </h1>
          <p className="text-muted-foreground text-sm max-w-xs">
            Manual payment approval is restricted to Super Admin only.
          </p>
        </div>
        <Link href="/admin">
          <Button
            variant="outline"
            className="rounded-2xl border-white/10 text-white font-black uppercase text-[10px] tracking-widest"
          >
            Return to Admin Core
          </Button>
        </Link>
      </div>
    );
  }

  const filtered = payments.filter((p) => {
    const matchesTab = statusTab === "ALL" || p.status === statusTab;
    if (!matchesTab) return false;
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      p.username.toLowerCase().includes(q) ||
      p.userName.toLowerCase().includes(q) ||
      p.refCode.toLowerCase().includes(q) ||
      p.phone.toLowerCase().includes(q) ||
      p.network.toLowerCase().includes(q) ||
      p.packageName.toLowerCase().includes(q)
    );
  });

  return (
    <div className="min-h-screen bg-[#050505] text-white pb-24">
      {/* Header */}
      <header className="sticky top-0 z-40 bg-[#0a0a0f]/95 backdrop-blur-xl border-b border-white/5 px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <Link href="/admin">
            <button
              type="button"
              className="h-9 w-9 rounded-xl bg-white/5 flex items-center justify-center hover:bg-white/10 transition-all"
              aria-label="Back to Admin"
            >
              <ArrowLeft className="h-4 w-4" />
            </button>
          </Link>
          <div className="min-w-0">
            <h1 className="text-base sm:text-lg font-black italic uppercase tracking-tighter truncate">
              Manual Payments Review
            </h1>
            <p className="text-[10px] font-bold text-white/40 uppercase tracking-widest">
              Super Admin · {winEnabled ? "WIN Active + Manual Backup" : "Manual Live Mode"}
            </p>
          </div>
        </div>

        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isRefreshing}
          onClick={() => void loadPayments(true)}
          className="h-9 rounded-xl border-white/10 bg-white/5 hover:bg-white/10 text-white font-black uppercase text-[10px] tracking-wider gap-1.5"
        >
          <RefreshCw className={cn("h-3.5 w-3.5", isRefreshing && "animate-spin")} />
          Refresh
        </Button>
      </header>

      <main className="max-w-5xl mx-auto px-4 sm:px-8 pt-6 space-y-6">
        {/* Summary Stats */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div className="bg-amber-500/10 border border-amber-500/20 rounded-2xl p-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-amber-400/80">
              Pending
            </p>
            <p className="text-2xl font-black text-amber-400 tabular-nums mt-1">
              {counts.pending}
            </p>
          </div>
          <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-emerald-400/80">
              Approved
            </p>
            <p className="text-2xl font-black text-emerald-400 tabular-nums mt-1">
              {counts.approved}
            </p>
          </div>
          <div className="bg-red-500/10 border border-red-500/20 rounded-2xl p-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-red-400/80">
              Rejected
            </p>
            <p className="text-2xl font-black text-red-400 tabular-nums mt-1">
              {counts.rejected}
            </p>
          </div>
          <div className="bg-white/5 border border-white/10 rounded-2xl p-4">
            <p className="text-[10px] font-black uppercase tracking-widest text-white/50">
              Total Requests
            </p>
            <p className="text-2xl font-black text-white tabular-nums mt-1">
              {counts.total}
            </p>
          </div>
        </div>

        {/* Tabs + Search */}
        <div className="flex flex-col sm:flex-row gap-3">
          <div className="flex gap-1 bg-white/5 p-1.5 rounded-2xl overflow-x-auto scrollbar-hide shrink-0">
            {(
              [
                { id: "PENDING", label: "Pending", count: counts.pending },
                { id: "APPROVED", label: "Approved", count: counts.approved },
                { id: "REJECTED", label: "Rejected", count: counts.rejected },
                { id: "ALL", label: "All", count: counts.total },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setStatusTab(tab.id)}
                className={cn(
                  "px-3.5 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider flex items-center gap-1.5 transition-all shrink-0",
                  statusTab === tab.id
                    ? "bg-primary text-white shadow-md"
                    : "text-white/50 hover:text-white"
                )}
              >
                {tab.label}
                <span className="px-1.5 py-0.5 rounded-full bg-black/25 text-[9px] tabular-nums">
                  {tab.count}
                </span>
              </button>
            ))}
          </div>

          <div className="relative flex-1">
            <Search className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-white/40" />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search @user, VBC- ref code, phone, or network..."
              className="pl-10 h-11 bg-white/5 border-white/10 rounded-2xl text-xs font-bold text-white placeholder:text-white/30"
            />
          </div>
        </div>

        {/* Payments List */}
        {isLoading ? (
          <div className="py-20 flex flex-col items-center gap-3">
            <Loader2 className="h-8 w-8 animate-spin text-primary" />
            <p className="text-[10px] font-black uppercase tracking-widest text-white/40">
              Loading Manual Payments...
            </p>
          </div>
        ) : filtered.length === 0 ? (
          <div className="py-20 flex flex-col items-center gap-3 bg-white/[0.03] border border-dashed border-white/10 rounded-3xl">
            <CreditCard className="h-10 w-10 text-white/20" />
            <p className="text-xs font-black uppercase tracking-widest text-white/40">
              No {statusTab === "ALL" ? "" : statusTab.toLowerCase()} manual payments found
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            {filtered.map((p) => {
              const isBusy = processingId === p.$id;

              return (
                <div
                  key={p.$id}
                  className={cn(
                    "bg-[#0d0d12] border rounded-[2rem] overflow-hidden shadow-xl transition-all",
                    p.status === "PENDING"
                      ? "border-amber-500/30"
                      : p.status === "APPROVED"
                      ? "border-emerald-500/20"
                      : "border-red-500/20"
                  )}
                >
                  {/* Top Strip */}
                  <div className="px-5 py-2.5 flex items-center justify-between gap-2 flex-wrap border-b bg-yellow-500/10 border-yellow-500/20">
                    <div className="flex items-center gap-2">
                      <Badge className="text-[9px] font-black uppercase border-none px-2.5 bg-yellow-500 text-black">
                        {p.network}
                      </Badge>
                      <span className="font-mono text-xs font-black text-white/90">
                        {p.refCode}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <span className="text-[10px] font-bold text-white/40">
                        {new Date(p.createdAt).toLocaleString()}
                      </span>
                      <Badge
                        className={cn(
                          "text-[9px] font-black uppercase border flex items-center gap-1",
                          p.status === "PENDING"
                            ? "bg-amber-500/15 text-amber-400 border-amber-500/30"
                            : p.status === "APPROVED"
                            ? "bg-emerald-500/15 text-emerald-400 border-emerald-500/30"
                            : "bg-red-500/15 text-red-400 border-red-500/30"
                        )}
                      >
                        {p.status === "PENDING" && <Clock className="h-3 w-3" />}
                        {p.status === "APPROVED" && <CheckCircle2 className="h-3 w-3" />}
                        {p.status === "REJECTED" && <XCircle className="h-3 w-3" />}
                        {p.status}
                      </Badge>
                    </div>
                  </div>

                  {/* Body */}
                  <div className="p-5 space-y-4">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                      {/* User Info */}
                      <div className="flex items-center gap-3 min-w-0">
                        <Avatar className="h-12 w-12 border-2 border-white/10 shrink-0">
                          <AvatarImage src={p.userAvatar} />
                          <AvatarFallback className="bg-primary/20 text-primary font-black">
                            {(p.userName || p.username || "V")[0].toUpperCase()}
                          </AvatarFallback>
                        </Avatar>
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <p className="font-black text-sm truncate">{p.userName}</p>
                            {p.userVerified && (
                              <ShieldCheck className="h-3.5 w-3.5 text-primary shrink-0" />
                            )}
                          </div>
                          <p className="text-xs font-bold text-white/50 truncate">
                            @{p.username}
                          </p>
                          {p.phone && (
                            <p className="text-[11px] font-mono text-white/60 flex items-center gap-1 mt-0.5">
                              <Phone className="h-3 w-3" /> {p.phone}
                            </p>
                          )}
                        </div>
                      </div>

                      {/* Screenshot Thumbnail */}
                      {p.screenshotUrl && (
                        <button
                          type="button"
                          onClick={() => setLightboxUrl(p.screenshotUrl)}
                          className="group relative h-24 w-36 rounded-2xl overflow-hidden border border-white/15 bg-black shrink-0 flex items-center justify-center hover:border-primary transition-all"
                        >
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={p.screenshotUrl}
                            alt={`Receipt ${p.refCode}`}
                            className="h-full w-full object-cover group-hover:scale-105 transition-transform"
                          />
                          <div className="absolute inset-0 bg-black/50 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center gap-1 text-[10px] font-black uppercase">
                            <Eye className="h-3.5 w-3.5" /> View Receipt
                          </div>
                        </button>
                      )}
                    </div>

                    {/* Details Grid */}
                    <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                      <div className="bg-white/5 rounded-xl p-3">
                        <p className="text-[9px] font-black uppercase tracking-widest text-white/40">
                          Package
                        </p>
                        <p className="text-xs font-black mt-0.5 truncate">{p.packageName}</p>
                      </div>
                      <div className="bg-white/5 rounded-xl p-3">
                        <p className="text-[9px] font-black uppercase tracking-widest text-white/40">
                          Amount ({p.currency})
                        </p>
                        <p className="text-sm font-black text-emerald-400 tabular-nums mt-0.5">
                          {formatManualCurrencyAmount(p.amount, p.currency)}
                        </p>
                      </div>
                      <div className="bg-white/5 rounded-xl p-3">
                        <p className="text-[9px] font-black uppercase tracking-widest text-white/40">
                          Credits
                        </p>
                        <p className="text-sm font-black text-cyan-400 flex items-center gap-1 tabular-nums mt-0.5">
                          <Gem className="h-3.5 w-3.5" /> +{p.credits.toLocaleString()} C
                        </p>
                      </div>
                      <div className="bg-white/5 rounded-xl p-3">
                        <p className="text-[9px] font-black uppercase tracking-widest text-white/40">
                          Ref Code
                        </p>
                        <p className="text-xs font-mono font-black text-amber-400 mt-0.5">
                          {p.refCode}
                        </p>
                      </div>
                    </div>

                    {/* Review Metadata */}
                    {p.status !== "PENDING" && (
                      <div className="bg-white/[0.03] rounded-xl px-3.5 py-2.5 text-[11px] flex flex-wrap items-center justify-between gap-2">
                        <span className="text-white/60 font-bold">
                          {p.status === "APPROVED" ? "Approved" : "Rejected"} by{" "}
                          <span className="text-white font-black">
                            {p.reviewedByName || p.reviewedBy || "Super Admin"}
                          </span>
                          {p.reviewedAt ? ` · ${new Date(p.reviewedAt).toLocaleString()}` : ""}
                        </span>
                        {p.status === "REJECTED" && p.rejectionReason && (
                          <span className="text-red-400 font-bold">{p.rejectionReason}</span>
                        )}
                      </div>
                    )}

                    {/* Action Buttons for Pending */}
                    {p.status === "PENDING" && (
                      <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
                        {p.screenshotUrl && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setLightboxUrl(p.screenshotUrl)}
                            className="h-11 rounded-xl border-white/15 bg-white/5 hover:bg-white/10 text-white font-black uppercase text-[10px] tracking-wider gap-1.5"
                          >
                            <Eye className="h-3.5 w-3.5" /> View Screenshot
                          </Button>
                        )}
                        <Button
                          type="button"
                          disabled={Boolean(processingId)}
                          onClick={() => void handleApprove(p)}
                          className="flex-1 h-11 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black uppercase text-xs tracking-wider gap-1.5"
                        >
                          {isBusy ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Check className="h-4 w-4" />
                          )}
                          APPROVE (+{p.credits.toLocaleString()} C)
                        </Button>
                        <Button
                          type="button"
                          disabled={Boolean(processingId)}
                          onClick={() => {
                            setRejectTarget(p);
                            setRejectReason("Screenshot unclear / payment not found. Try again.");
                          }}
                          className="flex-1 h-11 rounded-xl bg-destructive/20 hover:bg-destructive text-destructive hover:text-white border border-destructive/30 font-black uppercase text-xs tracking-wider gap-1.5"
                        >
                          <X className="h-4 w-4" /> REJECT
                        </Button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </main>

      {/* Receipt Lightbox Modal */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-[200] bg-black/95 backdrop-blur-xl flex flex-col items-center justify-center p-4 sm:p-8"
          onClick={() => setLightboxUrl(null)}
        >
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => setLightboxUrl(null)}
            className="absolute top-5 right-5 h-10 w-10 rounded-full bg-white/10 text-white hover:bg-white/20"
          >
            <X className="h-5 w-5" />
          </Button>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={lightboxUrl}
            alt="Full receipt screenshot"
            onClick={(e) => e.stopPropagation()}
            className="max-h-[85vh] max-w-full rounded-2xl object-contain border border-white/15 shadow-2xl"
          />
        </div>
      )}

      {/* Reject Reason Modal */}
      <Dialog
        open={Boolean(rejectTarget)}
        onOpenChange={(open) => {
          if (!open && !processingId) setRejectTarget(null);
        }}
      >
        <DialogContent className="bg-[#0d0d12] border-white/10 text-white rounded-[2rem] max-w-md">
          <DialogHeader>
            <DialogTitle className="text-lg font-black italic uppercase tracking-tight">
              Reject Payment
            </DialogTitle>
            <DialogDescription className="text-xs text-white/50">
              @{rejectTarget?.username} · {rejectTarget?.refCode} ·{" "}
              {rejectTarget
                ? formatManualCurrencyAmount(rejectTarget.amount, rejectTarget.currency)
                : ""}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label className="text-[10px] font-black uppercase tracking-widest text-white/50">
              Rejection Reason
            </Label>
            <Input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              className="h-11 bg-white/5 border-white/10 rounded-xl text-xs font-bold text-white"
            />
          </div>
          <DialogFooter className="flex gap-2">
            <Button
              type="button"
              variant="ghost"
              disabled={Boolean(processingId)}
              onClick={() => setRejectTarget(null)}
              className="flex-1 h-11 rounded-xl font-black uppercase text-[10px]"
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={Boolean(processingId)}
              onClick={() => void handleRejectConfirm()}
              className="flex-1 h-11 rounded-xl bg-destructive text-white font-black uppercase text-[10px]"
            >
              {processingId ? <Loader2 className="h-4 w-4 animate-spin" /> : "Confirm Reject"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
