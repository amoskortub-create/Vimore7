"use client";

import { useState, useRef, useEffect, useCallback } from "react";
import {
  ArrowLeft,
  Coins,
  Gem,
  CheckCircle2,
  AlertTriangle,
  ShieldCheck,
  Zap,
  X,
  Loader2,
  Sparkles,
  ChevronRight,
  Send,
  HelpCircle,
  Smartphone,
  RefreshCw,
  XCircle,
  Clock,
  PhoneCall,
  Upload,
  Copy,
  ImageIcon,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback, AvatarImage } from "@/components/ui/avatar";
import { usePosts } from "@/context/PostContext";
import { useToast } from "@/hooks/use-toast";
import { authFetch } from "@/lib/auth-fetch";
import { uploadViaClient } from "@/lib/upload";
import { BUCKET, getFileUrl } from "@/lib/appwrite";
import { cn } from "@/lib/utils";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BiometricGate } from "@/components/layout/biometric-gate";
import {
  VIMORE_MANUAL_PACKAGES,
  VIMORE_CREDIT_PACKAGES,
  MANUAL_PAYMENT_RECIPIENT,
  computePackagePrice,
  formatCurrencyAmount,
  formatManualCurrencyAmount,
  generateManualRefCode,
  buildMtnMomoUssdDisplay,
  buildMtnMomoUssdHref,
  validateLiberiaMsisdn,
  normalizeMsisdnInput,
  type CreditPackage,
  type PaymentCurrency,
  type ManualNetwork,
} from "@/lib/vimore-pricing";

type CheckoutStage =
  | "SELECT"
  | "CONFIRM"
  | "MANUAL_PAYMENT"
  | "MANUAL_SUBMITTED"
  | "PAYMENT_INPUT"
  | "WAITING_PIN"
  | "SUCCESS"
  | "FAILED"
  | "STILL_PENDING";

const POLL_INTERVAL_MS = 5000;
const MAX_ACTIVE_WAIT_MS = 90000;

export default function CurrencyHub({
  usdToLrdRate = 200,
  winEnabled = false,
}: {
  usdToLrdRate?: number;
  winEnabled?: boolean;
}) {
  const { currentUser, triggerHaptic, applyCreditBalanceUpdate, submitTicket, isLoading } = usePosts();
  const { toast } = useToast();
  const router = useRouter();

  const [currencyMode, setCurrencyMode] = useState<"USD" | "LD">("USD");
  const [selectedPackage, setSelectedPackage] = useState<CreditPackage | null>(null);
  const [stage, setStage] = useState<CheckoutStage>("SELECT");

  const [msisdnInput, setMsisdnInput] = useState("");
  const [msisdnTouched, setMsisdnTouched] = useState(false);

  const [activeExternalId, setActiveExternalId] = useState<string>("");
  const [activeReferenceId, setActiveReferenceId] = useState<string>("");
  const [retryAttempt, setRetryAttempt] = useState<number>(1);
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [isCheckingStatus, setIsCheckingStatus] = useState<boolean>(false);

  const [successDetails, setSuccessDetails] = useState<{
    creditsAdded: number;
    newBalance: number;
    amountPaid: number;
    currency: PaymentCurrency;
    externalID: string;
  } | null>(null);
  const [failureMessage, setFailureMessage] = useState<string>(
    "Payment failed / timed out. No money was taken. Try again."
  );

  // Manual Payment state (Active when WIN_ENABLED=false)
  const [manualRefCode, setManualRefCode] = useState<string>("");
  const [manualNetwork, setManualNetwork] = useState<ManualNetwork>("MTN MoMo");
  const [manualPhone, setManualPhone] = useState<string>("");
  const [manualScreenshotId, setManualScreenshotId] = useState<string>("");
  const [manualScreenshotPreview, setManualScreenshotPreview] = useState<string>("");
  const [isUploadingReceipt, setIsUploadingReceipt] = useState<boolean>(false);
  const [isSubmittingManual, setIsSubmittingManual] = useState<boolean>(false);
  const receiptInputRef = useRef<HTMLInputElement | null>(null);

  // Support ticket state
  const [isTicketOpen, setIsTicketOpen] = useState(false);
  const [ticketSubject, setTicketSubject] = useState("");
  const [ticketCategory, setTicketCategory] = useState("Finance");
  const [ticketMessage, setTicketMessage] = useState("");
  const [isSubmittingTicket, setIsSubmittingTicket] = useState(false);

  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const clockTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const waitStartedAtRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (clockTimerRef.current) {
      clearInterval(clockTimerRef.current);
      clockTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      stopPolling();
    };
  }, [stopPolling]);

  useEffect(() => {
    if (currentUser?.phone && !manualPhone) {
      setManualPhone(String(currentUser.phone));
    }
  }, [currentUser?.phone, manualPhone]);

  const apiCurrency: PaymentCurrency = currencyMode === "USD" ? "USD" : "LRD";
  const msisdnValidation = validateLiberiaMsisdn(msisdnInput);

  const currentBalance = Number(currentUser?.creditBalance ?? currentUser?.diamondBalance ?? 0);

  const handleCurrencyToggle = (mode: "USD" | "LD") => {
    triggerHaptic(5);
    setCurrencyMode(mode);
  };

  const handlePackageSelect = (pkg: CreditPackage) => {
    triggerHaptic(15);
    setSelectedPackage(pkg);
    setRetryAttempt(1);
    setActiveExternalId("");
    setSuccessDetails(null);
    if (!winEnabled) {
      setManualRefCode(generateManualRefCode());
      setManualNetwork("MTN MoMo");
      setManualScreenshotId("");
      setManualScreenshotPreview("");
    }
    setStage("CONFIRM");
  };

  const handleProceedToPaymentInput = () => {
    if (!selectedPackage) return;
    triggerHaptic(15);
    // WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
    setStage(winEnabled ? "PAYMENT_INPUT" : "MANUAL_PAYMENT");
  };

  const handleReceiptFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      toast({
        variant: "destructive",
        title: "Invalid File",
        description: "Please upload a screenshot image (PNG, JPG, or WebP).",
      });
      return;
    }

    setIsUploadingReceipt(true);
    try {
      const fileId = await uploadViaClient(file, BUCKET.PAYMENT_SCREENSHOTS);
      if (!isMountedRef.current) return;
      setManualScreenshotId(fileId);
      setManualScreenshotPreview(getFileUrl(BUCKET.PAYMENT_SCREENSHOTS, fileId));
      triggerHaptic(20);
      toast({
        title: "Receipt Attached",
        description: "Screenshot uploaded. Tap SUBMIT FOR REVIEW to complete.",
      });
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Upload Failed",
        description: err?.message || "Could not upload screenshot. Please try again.",
      });
    } finally {
      if (isMountedRef.current) setIsUploadingReceipt(false);
    }
  };

  const submitManualPayment = async () => {
    if (!selectedPackage || isSubmittingManual) return;
    if (!manualScreenshotId) {
      toast({
        variant: "destructive",
        title: "Screenshot Required",
        description: "Please attach your MTN MoMo confirmation screenshot first.",
      });
      return;
    }

    setIsSubmittingManual(true);
    triggerHaptic(25);
    try {
      const res = await authFetch("/api/payment/create", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageId: selectedPackage.id,
          currency: currencyMode,
          network: manualNetwork,
          refCode: manualRefCode,
          screenshotId: manualScreenshotId,
          phone: manualPhone.trim(),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || "Could not submit payment for review.");
      }
      if (!isMountedRef.current) return;
      setStage("MANUAL_SUBMITTED");
      triggerHaptic(35);
    } catch (err: any) {
      toast({
        variant: "destructive",
        title: "Submission Failed",
        description: err?.message || "Please try again.",
      });
    } finally {
      if (isMountedRef.current) setIsSubmittingManual(false);
    }
  };

  const checkStatusOnce = useCallback(
    async (externalID: string, referenceID?: string, manualCheck = false) => {
      if ((!externalID && !referenceID) || !isMountedRef.current) return;
      if (manualCheck) setIsCheckingStatus(true);
      try {
        const params = new URLSearchParams();
        if (externalID) params.set("externalID", externalID);
        if (referenceID) params.set("referenceId", referenceID);
        params.set("ts", String(Date.now()));

        const res = await authFetch(`/api/vimore/pay/status?${params.toString()}`, {
          cache: "no-store",
        });
        const data = await res.json().catch(() => null);
        if (!data || !isMountedRef.current) return;

        if (data.status === "SUCCESS") {
          stopPolling();
          const newBal = Number(data.newBalance ?? currentBalance + (data.creditsAdded || selectedPackage?.credits || 0));
          applyCreditBalanceUpdate(newBal);
          setSuccessDetails({
            creditsAdded: Number(data.creditsAdded || data.credits || selectedPackage?.credits || 0),
            newBalance: newBal,
            amountPaid: Number(data.amountPaid || 0),
            currency: (data.currency === "LRD" ? "LRD" : "USD") as PaymentCurrency,
            externalID: data.externalID || externalID,
          });
          setStage("SUCCESS");
          triggerHaptic(40);
          return;
        }

        if (data.status === "FAILED") {
          stopPolling();
          setFailureMessage(
            data.error || "Payment failed / timed out. No money was taken. Try again."
          );
          setStage("FAILED");
          triggerHaptic(80);
          return;
        }

        if (manualCheck) {
          toast({
            title: "Still Waiting For PIN",
            description: "Confirm the MTN MoMo prompt on your phone, then tap Check Status again.",
          });
        }
      } catch {
        if (manualCheck) {
          toast({
            variant: "destructive",
            title: "Status Check Delayed",
            description: "Could not reach payment server. Please tap Check Status again.",
          });
        }
      } finally {
        if (manualCheck && isMountedRef.current) {
          setIsCheckingStatus(false);
        }
      }
    },
    [applyCreditBalanceUpdate, currentBalance, selectedPackage?.credits, stopPolling, toast, triggerHaptic]
  );

  const startPolling = useCallback(
    (externalID: string, referenceID?: string) => {
      stopPolling();
      waitStartedAtRef.current = Date.now();
      setElapsedSeconds(0);

      clockTimerRef.current = setInterval(() => {
        if (!isMountedRef.current) return;
        const elapsed = Date.now() - waitStartedAtRef.current;
        setElapsedSeconds(Math.min(90, Math.floor(elapsed / 1000)));
        if (elapsed >= MAX_ACTIVE_WAIT_MS) {
          stopPolling();
          void checkStatusOnce(externalID, referenceID);
          setStage((prev) => (prev === "WAITING_PIN" ? "STILL_PENDING" : prev));
        }
      }, 1000);

      pollTimerRef.current = setInterval(() => {
        void checkStatusOnce(externalID, referenceID);
      }, POLL_INTERVAL_MS);
    },
    [checkStatusOnce, stopPolling]
  );

  const submitMomoPayment = async (opts?: { isRetry?: boolean }) => {
    if (!selectedPackage) return;
    setMsisdnTouched(true);
    if (!msisdnValidation.valid) {
      toast({
        variant: "destructive",
        title: "Invalid MTN MoMo Number",
        description: msisdnValidation.error,
      });
      return;
    }

    const isRetry = Boolean(opts?.isRetry);
    const nextAttempt = isRetry ? retryAttempt + 1 : 1;
    if (isRetry) {
      setRetryAttempt(nextAttempt);
    }

    triggerHaptic(25);
    setStage("WAITING_PIN");
    setElapsedSeconds(0);
    waitStartedAtRef.current = Date.now();

    try {
      const res = await authFetch("/api/vimore/pay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          packageId: selectedPackage.id,
          currency: apiCurrency,
          msisdn: msisdnValidation.normalized,
          ...(isRetry && activeExternalId
            ? { previousExternalId: activeExternalId, retryAttempt: nextAttempt }
            : {}),
        }),
      });

      const data = await res.json().catch(() => ({}));
      if (!isMountedRef.current) return;

      if (data.externalID) {
        setActiveExternalId(data.externalID);
      }
      if (data.referenceId) {
        setActiveReferenceId(data.referenceId);
      }

      if (res.ok && data.status === "SUCCESS") {
        stopPolling();
        const newBal = Number(data.newBalance ?? currentBalance + selectedPackage.credits);
        applyCreditBalanceUpdate(newBal);
        setSuccessDetails({
          creditsAdded: Number(data.creditsAdded || selectedPackage.credits),
          newBalance: newBal,
          amountPaid: Number(data.amountPaid || computePackagePrice(selectedPackage, apiCurrency, usdToLrdRate)),
          currency: apiCurrency,
          externalID: data.externalID || "",
        });
        setStage("SUCCESS");
        triggerHaptic(40);
        return;
      }

      if (data.status === "PENDING" && data.externalID) {
        startPolling(data.externalID, data.referenceId || "");
        return;
      }

      stopPolling();
      setFailureMessage(
        data.error || "Payment failed / timed out. No money was taken. Try again."
      );
      setStage("FAILED");
      triggerHaptic(80);
    } catch {
      if (!isMountedRef.current) return;
      stopPolling();
      setFailureMessage("Payment failed / timed out. No money was taken. Try again.");
      setStage("FAILED");
    }
  };

  const resetCheckout = () => {
    stopPolling();
    setSelectedPackage(null);
    setStage("SELECT");
    setActiveExternalId("");
    setActiveReferenceId("");
    setRetryAttempt(1);
    setSuccessDetails(null);
    setElapsedSeconds(0);
    setIsCheckingStatus(false);
    setManualRefCode("");
    setManualScreenshotId("");
    setManualScreenshotPreview("");
  };

  const handleSubmitTicket = async () => {
    if (!ticketSubject.trim() || !ticketMessage.trim()) return;
    setIsSubmittingTicket(true);
    try {
      await submitTicket({
        subject: ticketSubject,
        message: ticketMessage,
        category: ticketCategory,
        priority: "HIGH",
      });
      toast({ title: "Ticket Submitted", description: "Our team will review your issue shortly." });
      setIsTicketOpen(false);
      setTicketSubject("");
      setTicketMessage("");
      setTicketCategory("Finance");
    } catch (e: any) {
      toast({ variant: "destructive", title: "Failed to Submit Ticket", description: e.message });
    } finally {
      setIsSubmittingTicket(false);
    }
  };

  if (isLoading || !currentUser) {
    return (
      <div className="min-h-screen bg-[#0A0A0F] flex flex-col items-center justify-center p-6 space-y-4">
        <div className="relative">
          <div className="absolute inset-0 bg-amber-500/30 blur-2xl rounded-full" />
          <Coins className="relative h-12 w-12 text-amber-400 animate-pulse" />
        </div>
        <p className="text-[10px] font-black uppercase tracking-[0.4em] text-white/40 animate-pulse">
          Syncing Wallet...
        </p>
      </div>
    );
  }

  // WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable
  const activePackages = winEnabled ? VIMORE_CREDIT_PACKAGES : VIMORE_MANUAL_PACKAGES;
  const activePrice = selectedPackage
    ? computePackagePrice(selectedPackage, winEnabled ? apiCurrency : currencyMode, usdToLrdRate)
    : 0;
  const activePriceFormatted = selectedPackage
    ? winEnabled
      ? formatCurrencyAmount(activePrice, apiCurrency)
      : formatManualCurrencyAmount(activePrice, currencyMode)
    : "$0";

  const mtnUssdHref = selectedPackage
    ? buildMtnMomoUssdHref({ currency: currencyMode, amount: activePrice, refCode: manualRefCode })
    : "tel:*156%23";
  const mtnUssdDisplay = selectedPackage
    ? buildMtnMomoUssdDisplay({ currency: currencyMode, amount: activePrice, refCode: manualRefCode })
    : "";

  return (
    <BiometricGate title="Credit Hub">
      <div className="min-h-screen bg-[#F0F2F5] dark:bg-[#060608] transition-colors duration-300">
        {/* Header */}
        <header className="sticky top-0 z-50 bg-white/90 dark:bg-[#0D0D12]/90 backdrop-blur-xl border-b border-black/5 dark:border-white/5 h-16 px-4 flex items-center justify-between transition-all">
          <div className="flex items-center gap-3">
            <Link href="/menu">
              <Button
                variant="ghost"
                size="icon"
                className="rounded-full h-10 w-10 hover:bg-black/5 dark:hover:bg-white/5"
              >
                <ArrowLeft className="h-5 w-5" />
              </Button>
            </Link>
            <div>
              <h1 className="text-base font-black italic uppercase tracking-tighter leading-none">
                Credit Hub
              </h1>
              <p className="text-[9px] font-bold text-amber-500 uppercase tracking-widest">
                Financial Vault
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <div className="flex items-center gap-2 bg-black/5 dark:bg-white/5 rounded-2xl px-4 py-2">
              <Gem className="h-3.5 w-3.5 text-cyan-500" />
              <span className="text-xs font-black tabular-nums">
                {currentBalance.toFixed(2)}
              </span>
              <span className="text-[9px] font-bold text-muted-foreground uppercase">C</span>
            </div>
            <Avatar className="h-9 w-9 border-2 border-primary/20 ring-2 ring-primary/10">
              <AvatarImage src={currentUser?.avatar} />
              <AvatarFallback className="text-xs font-black">
                {(currentUser?.name || "V")[0]}
              </AvatarFallback>
            </Avatar>
          </div>
        </header>

        <main className="max-w-2xl mx-auto px-4 pb-32 space-y-6 pt-6">
          {/* Wallet Hero Card */}
          <div className="relative overflow-hidden rounded-[2rem] bg-gradient-to-br from-[#1a0533] via-[#2d0a5c] to-[#0f1a3d] p-6 shadow-2xl">
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(168,85,247,0.3),_transparent_60%)]" />
            <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_bottom_left,_rgba(6,182,212,0.2),_transparent_60%)]" />
            <div className="absolute top-0 right-0 w-64 h-64 bg-primary/10 blur-3xl rounded-full -translate-y-1/2 translate-x-1/2" />
            <div className="relative z-10">
              <div className="flex items-center justify-between mb-6">
                <div>
                  <p className="text-[9px] font-black uppercase tracking-[0.3em] text-white/40 mb-1">
                    Your Vault
                  </p>
                  <h2 className="text-2xl font-black italic uppercase tracking-tighter text-white">
                    ViMore Wallet
                  </h2>
                </div>
                <div className="h-12 w-12 rounded-2xl bg-white/10 flex items-center justify-center border border-white/10">
                  <Sparkles className="h-6 w-6 text-white/80" />
                </div>
              </div>
              <div className="mt-2">
                <div className="bg-white/10 backdrop-blur-sm rounded-2xl p-5 border border-white/10">
                  <div className="flex items-center gap-2 mb-3">
                    <div className="h-8 w-8 rounded-xl bg-cyan-500/20 flex items-center justify-center">
                      <Gem className="h-4 w-4 text-cyan-400" />
                    </div>
                    <span className="text-[9px] font-black uppercase tracking-widest text-white/40">
                      Credit Balance
                    </span>
                  </div>
                  <p className="text-4xl font-black italic text-white tabular-nums">
                    {currentBalance.toFixed(2)}
                  </p>
                </div>
              </div>
            </div>
          </div>

          {/* Step 1: Package Selection */}
          {stage === "SELECT" && (
            <>
              {/* Currency Toggle — USD purple when active, LD white when unselected */}
              <div className="flex flex-col items-center gap-2">
                <div className="flex items-center gap-1 bg-white dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-full p-1 shadow-sm">
                  {(["USD", "LD"] as const).map((mode) => {
                    const isActive = currencyMode === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleCurrencyToggle(mode)}
                        className={cn(
                          "px-6 py-2 rounded-full text-[10px] font-black uppercase tracking-widest transition-all",
                          isActive
                            ? "bg-primary text-white shadow-md"
                            : "bg-white dark:bg-transparent text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {mode === "USD" ? "USD ($)" : "LD (L$)"}
                      </button>
                    );
                  })}
                </div>
                <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                  {winEnabled
                    ? `Instant MTN MoMo Checkout · $1 USD = L$${usdToLrdRate.toLocaleString()}`
                    : `MTN MoMo · $1 USD = L$${usdToLrdRate.toLocaleString()}`}
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                {activePackages.map((pkg) => {
                  const price = computePackagePrice(
                    pkg,
                    winEnabled ? apiCurrency : currencyMode,
                    usdToLrdRate
                  );
                  const priceText = winEnabled
                    ? formatCurrencyAmount(price, apiCurrency)
                    : formatManualCurrencyAmount(price, currencyMode);
                  return (
                    <button
                      key={pkg.id}
                      type="button"
                      onClick={() => handlePackageSelect(pkg)}
                      className={cn(
                        "group relative text-left p-5 rounded-[1.75rem] border-2 transition-all duration-300 overflow-hidden active:scale-[0.97]",
                        pkg.isVIP
                          ? "bg-gradient-to-br from-cyan-400 via-blue-500 to-indigo-600 border-cyan-300 shadow-2xl shadow-cyan-500/30 sm:col-span-2"
                          : "bg-white dark:bg-white/5 border-black/5 dark:border-white/10 hover:border-cyan-300 dark:hover:border-cyan-700 shadow-sm hover:shadow-lg"
                      )}
                    >
                      {pkg.isVIP && (
                        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_rgba(255,255,255,0.15),_transparent_60%)]" />
                      )}
                      <div className="relative z-10 space-y-4">
                        <div className="flex items-start justify-between">
                          <div
                            className={cn(
                              "h-12 w-12 rounded-2xl flex items-center justify-center",
                              pkg.isVIP ? "bg-white/20" : "bg-cyan-500/10"
                            )}
                          >
                            <Gem
                              className={cn(
                                "h-6 w-6",
                                pkg.isVIP ? "text-white" : "text-cyan-500"
                              )}
                            />
                          </div>
                          {pkg.isVIP && (
                            <Badge className="bg-white/25 text-white text-[8px] font-black uppercase border-none px-2.5">
                              VIP
                            </Badge>
                          )}
                        </div>
                        <div>
                          <p
                            className={cn(
                              "text-3xl font-black italic tracking-tight leading-none",
                              pkg.isVIP ? "text-white" : "text-foreground"
                            )}
                          >
                            {pkg.credits.toLocaleString()}{" "}
                            <span className="text-base">C</span>
                          </p>
                          <p
                            className={cn(
                              "text-[10px] font-bold uppercase tracking-widest mt-1",
                              pkg.isVIP ? "text-white/75" : "text-muted-foreground"
                            )}
                          >
                            {pkg.label}
                          </p>
                        </div>
                        <div
                          className={cn(
                            "flex items-center justify-between pt-3 border-t",
                            pkg.isVIP
                              ? "border-white/20"
                              : "border-black/5 dark:border-white/5"
                          )}
                        >
                          <span
                            className={cn(
                              "text-xl font-black",
                              pkg.isVIP ? "text-white" : ""
                            )}
                          >
                            {priceText}
                          </span>
                          <div
                            className={cn(
                              "h-8 w-8 rounded-full flex items-center justify-center transition-transform group-hover:translate-x-1",
                              pkg.isVIP ? "bg-white/20" : "bg-cyan-500/10"
                            )}
                          >
                            <ChevronRight
                              className={cn(
                                "h-4 w-4",
                                pkg.isVIP ? "text-white" : "text-cyan-500"
                              )}
                            />
                          </div>
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            </>
          )}

          {/* LIVE MANUAL PAYMENT SCREEN (Active when WIN_ENABLED=false) */}
          {!winEnabled && stage === "MANUAL_PAYMENT" && selectedPackage && (
            <div className="bg-white dark:bg-[#0D0D12] border border-black/5 dark:border-white/10 rounded-[2rem] p-6 space-y-6 shadow-xl animate-in fade-in duration-200">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStage("CONFIRM")}
                  className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-4 w-4" /> Back
                </button>
                <div className="flex items-center gap-1 bg-black/5 dark:bg-white/5 rounded-full p-1">
                  {(["USD", "LD"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => handleCurrencyToggle(mode)}
                      className={cn(
                        "px-3.5 py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all",
                        currencyMode === mode
                          ? "bg-primary text-white shadow-sm"
                          : "text-muted-foreground hover:text-foreground"
                      )}
                    >
                      {mode === "USD" ? "USD ($)" : "LD (L$)"}
                    </button>
                  ))}
                </div>
              </div>

              {/* Amount Due & Ref Code */}
              <div className="bg-gradient-to-br from-primary/15 via-cyan-500/10 to-amber-500/10 border border-primary/20 rounded-2xl p-5 space-y-4">
                <div className="flex items-start justify-between gap-3 flex-wrap">
                  <div>
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Amount Due
                    </p>
                    <p className="text-3xl font-black italic text-foreground tabular-nums">
                      {activePriceFormatted}
                    </p>
                    <p className="text-[11px] font-bold text-muted-foreground mt-0.5">
                      {selectedPackage.credits.toLocaleString()} C · {selectedPackage.label}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Ref Code
                    </p>
                    <div className="flex items-center justify-end gap-1.5 mt-1">
                      <span className="font-mono font-black text-sm px-2.5 py-1 rounded-lg bg-black/10 dark:bg-white/10 tracking-wider">
                        {manualRefCode}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          navigator.clipboard?.writeText(manualRefCode);
                          toast({ title: "Copied", description: `${manualRefCode} copied.` });
                        }}
                        className="h-7 w-7 rounded-lg bg-black/5 dark:bg-white/10 flex items-center justify-center hover:bg-primary/20"
                        aria-label="Copy Reference Code"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-black/10 dark:border-white/10 space-y-1">
                  <h3 className="text-sm font-black italic uppercase tracking-tight">
                    Complete Your Payment
                  </h3>
                  <p className="text-xs text-muted-foreground leading-relaxed">
                    Tap the MTN MoMo button below. Your phone dialer will open - just press Send/Call to transfer the money to{" "}
                    <span className="font-black text-foreground">{MANUAL_PAYMENT_RECIPIENT.name}</span> ({MANUAL_PAYMENT_RECIPIENT.displayNumbers}).
                  </p>
                </div>
              </div>

              {/* MTN MoMo USSD Tap-to-Dial Button */}
              <div className="space-y-3">
                <a
                  href={mtnUssdHref}
                  onClick={() => {
                    triggerHaptic(20);
                    setManualNetwork("MTN MoMo");
                  }}
                  className="flex items-center justify-between gap-3 w-full p-4 rounded-2xl border-2 transition-all active:scale-[0.98] shadow-md bg-yellow-500 border-yellow-300 text-black shadow-yellow-500/25 hover:bg-yellow-400"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-11 w-11 rounded-xl bg-black/15 flex items-center justify-center shrink-0">
                      <PhoneCall className="h-5 w-5 text-black" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-xs sm:text-sm font-black uppercase tracking-tight leading-snug">
                        MTN MOMO - {MANUAL_PAYMENT_RECIPIENT.name} - {currencyMode} TAP TO DIAL {activePriceFormatted}
                      </p>
                      <p className="text-[10px] font-mono font-bold text-black/75 truncate mt-0.5">
                        {mtnUssdDisplay}
                      </p>
                    </div>
                  </div>
                  <ChevronRight className="h-5 w-5 shrink-0" />
                </a>

                <p className="text-xs font-semibold text-muted-foreground leading-relaxed pt-1">
                  After sending, screenshot the MTN MoMo confirmation message and upload it below for verification.
                </p>
              </div>

              {/* Network Indicator & Sender Phone */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1.5">
                  <label className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    Payment Network
                  </label>
                  <div className="h-10 px-3.5 rounded-xl bg-yellow-500/20 text-yellow-600 dark:text-yellow-400 border border-yellow-500/40 flex items-center justify-center text-[11px] font-black uppercase tracking-wider">
                    MTN MoMo
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label
                    htmlFor="manual-sender-phone"
                    className="text-[10px] font-black uppercase tracking-widest text-muted-foreground"
                  >
                    Your Phone Number (Optional)
                  </label>
                  <input
                    id="manual-sender-phone"
                    type="tel"
                    inputMode="tel"
                    value={manualPhone}
                    onChange={(e) => setManualPhone(e.target.value.slice(0, 20))}
                    placeholder="0889322188 / +231..."
                    className="w-full h-10 px-3.5 rounded-xl bg-black/5 dark:bg-white/5 border border-black/10 dark:border-white/10 text-xs font-mono font-bold focus:outline-none focus:ring-2 focus:ring-primary/40"
                  />
                </div>
              </div>

              {/* Attach Receipt Screenshot */}
              <div className="space-y-3">
                <input
                  ref={receiptInputRef}
                  type="file"
                  accept="image/*"
                  onChange={handleReceiptFileChange}
                  className="hidden"
                />

                {!manualScreenshotPreview ? (
                  <button
                    type="button"
                    disabled={isUploadingReceipt}
                    onClick={() => receiptInputRef.current?.click()}
                    className="w-full py-8 px-4 rounded-2xl border-2 border-dashed border-primary/40 bg-primary/5 hover:bg-primary/10 transition-all flex flex-col items-center justify-center gap-2.5 text-center"
                  >
                    {isUploadingReceipt ? (
                      <>
                        <Loader2 className="h-8 w-8 text-primary animate-spin" />
                        <span className="text-xs font-black uppercase tracking-widest text-primary">
                          Uploading Screenshot...
                        </span>
                      </>
                    ) : (
                      <>
                        <div className="h-12 w-12 rounded-2xl bg-primary/15 flex items-center justify-center">
                          <Upload className="h-6 w-6 text-primary" />
                        </div>
                        <span className="text-xs font-black uppercase tracking-widest text-foreground">
                          ATTACH RECEIPT - TAP TO UPLOAD SCREENSHOT
                        </span>
                        <span className="text-[10px] text-muted-foreground font-semibold">
                          PNG, JPG or WebP confirmation SMS screenshot
                        </span>
                      </>
                    )}
                  </button>
                ) : (
                  <div className="relative rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-3 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5">
                        <ImageIcon className="h-3.5 w-3.5" /> Receipt Screenshot Attached
                      </span>
                      <button
                        type="button"
                        onClick={() => receiptInputRef.current?.click()}
                        className="text-[10px] font-black uppercase text-primary hover:underline"
                      >
                        Change Image
                      </button>
                    </div>
                    <div className="relative w-full max-h-64 overflow-hidden rounded-xl bg-black/20 flex items-center justify-center">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={manualScreenshotPreview}
                        alt="Payment confirmation receipt"
                        className="max-h-64 w-auto object-contain rounded-xl"
                      />
                    </div>
                  </div>
                )}
              </div>

              <Button
                type="button"
                disabled={!manualScreenshotId || isUploadingReceipt || isSubmittingManual}
                onClick={submitManualPayment}
                className="w-full h-14 rounded-2xl font-black italic uppercase tracking-wider text-sm sm:text-base bg-primary text-white shadow-xl shadow-primary/25 transition-all disabled:opacity-40"
              >
                {isSubmittingManual ? (
                  <span className="flex items-center gap-2">
                    <Loader2 className="h-5 w-5 animate-spin" /> SUBMITTING...
                  </span>
                ) : (
                  "SUBMIT FOR REVIEW"
                )}
              </Button>
            </div>
          )}

          {/* MANUAL PAYMENT SUBMITTED FOR REVIEW */}
          {!winEnabled && stage === "MANUAL_SUBMITTED" && selectedPackage && (
            <div className="bg-white dark:bg-[#0D0D12] border border-amber-500/30 rounded-[2rem] p-8 text-center space-y-6 shadow-xl animate-in zoom-in-95 duration-300">
              <div className="mx-auto h-20 w-20 rounded-3xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                <Clock className="h-10 w-10 text-amber-500" />
              </div>

              <div className="space-y-2">
                <Badge className="bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30 uppercase text-[10px] font-black tracking-widest">
                  Pending Verification
                </Badge>
                <h3 className="text-2xl font-black italic uppercase tracking-tight">
                  Submitted For Review
                </h3>
                <p className="text-sm font-medium text-muted-foreground max-w-sm mx-auto leading-relaxed">
                  Review may take some time. Go back to the home feed - you&apos;ll receive a notification when approved.
                </p>
              </div>

              <div className="bg-black/5 dark:bg-white/5 rounded-2xl p-4 max-w-sm mx-auto text-left space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-bold uppercase text-[10px]">Ref Code</span>
                  <span className="font-mono font-black">{manualRefCode}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-bold uppercase text-[10px]">Package</span>
                  <span className="font-black">{selectedPackage.credits.toLocaleString()} C</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-bold uppercase text-[10px]">Amount</span>
                  <span className="font-black">{activePriceFormatted}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-bold uppercase text-[10px]">Network</span>
                  <span className="font-black">{manualNetwork}</span>
                </div>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 max-w-sm mx-auto">
                <Button
                  type="button"
                  onClick={() => router.push("/")}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs bg-primary text-white"
                >
                  Back to Home Feed
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetCheckout}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs"
                >
                  Buy More
                </Button>
              </div>
            </div>
          )}

          {/* WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable */}
          {/* Step 3: MTN MoMo Phone Input Screen */}
          {winEnabled && stage === "PAYMENT_INPUT" && selectedPackage && (
            <div className="bg-white dark:bg-[#0D0D12] border border-black/5 dark:border-white/10 rounded-[2rem] p-6 space-y-6 shadow-xl animate-in fade-in duration-200">
              <div className="flex items-center justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStage("SELECT")}
                  className="inline-flex items-center gap-1.5 text-xs font-black uppercase tracking-widest text-muted-foreground hover:text-foreground"
                >
                  <ArrowLeft className="h-4 w-4" /> Change Package
                </button>
                <Badge
                  className={cn(
                    "px-3 py-1 text-[10px] font-black uppercase tracking-widest border",
                    currencyMode === "USD"
                      ? "bg-primary/15 text-primary border-primary/30"
                      : "bg-cyan-500/15 text-cyan-600 dark:text-cyan-400 border-cyan-500/30"
                  )}
                >
                  {currencyMode === "USD" ? "USD ($)" : "LD (L$)"}
                </Badge>
              </div>

              {/* Package & Currency Switcher before paying */}
              <div className="bg-gradient-to-br from-cyan-500/10 to-primary/10 border border-primary/15 rounded-2xl p-5 space-y-4">
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 rounded-2xl bg-cyan-500/15 flex items-center justify-center shrink-0">
                      <Gem className="h-6 w-6 text-cyan-500" />
                    </div>
                    <div>
                      <p className="text-xl font-black italic tracking-tight">
                        {selectedPackage.credits.toLocaleString()} C
                      </p>
                      <p className="text-[10px] font-bold uppercase tracking-widest text-muted-foreground">
                        {selectedPackage.label}
                      </p>
                    </div>
                  </div>
                  <div className="text-right">
                    <p className="text-[9px] font-black uppercase tracking-widest text-muted-foreground">
                      Total
                    </p>
                    <p className="text-2xl font-black text-foreground tabular-nums">
                      {activePriceFormatted}
                    </p>
                  </div>
                </div>

                {/* Allow user to switch USD/LD anytime before paying */}
                <div className="flex items-center justify-between pt-3 border-t border-black/5 dark:border-white/10">
                  <span className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                    Pay In
                  </span>
                  <div className="flex items-center gap-1 bg-white dark:bg-white/5 border border-black/5 dark:border-white/10 rounded-full p-1">
                    {(["USD", "LD"] as const).map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => handleCurrencyToggle(mode)}
                        className={cn(
                          "px-4 py-1.5 rounded-full text-[10px] font-black uppercase tracking-widest transition-all",
                          currencyMode === mode
                            ? "bg-primary text-white shadow-sm"
                            : "text-muted-foreground hover:text-foreground"
                        )}
                      >
                        {mode === "USD" ? "USD ($)" : "LD (L$)"}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {/* MTN MoMo Phone Input */}
              <div className="space-y-2">
                <label
                  htmlFor="mtn-momo-phone"
                  className="text-xs font-black uppercase tracking-widest flex items-center gap-2"
                >
                  <Smartphone className="h-4 w-4 text-yellow-500" />
                  MTN MoMo Phone Number
                </label>
                <div className="relative">
                  <div className="absolute left-3.5 top-1/2 -translate-y-1/2 h-8 px-2.5 rounded-lg bg-yellow-500/15 border border-yellow-500/30 flex items-center justify-center">
                    <span className="text-[11px] font-black text-yellow-600 dark:text-yellow-400">
                      MTN +231
                    </span>
                  </div>
                  <input
                    id="mtn-momo-phone"
                    type="tel"
                    inputMode="numeric"
                    autoComplete="tel"
                    placeholder="231889322188"
                    value={msisdnInput}
                    onChange={(e) => {
                      const digitsOnly = normalizeMsisdnInput(e.target.value).replace(/[^\d]/g, "");
                      setMsisdnInput(digitsOnly.slice(0, 12));
                    }}
                    onBlur={() => setMsisdnTouched(true)}
                    className={cn(
                      "w-full h-14 pl-28 pr-4 rounded-2xl bg-black/5 dark:bg-white/5 border text-base font-black tracking-wider font-mono focus:outline-none focus:ring-2 transition-all",
                      msisdnTouched && !msisdnValidation.valid
                        ? "border-destructive focus:ring-destructive/30"
                        : "border-black/10 dark:border-white/10 focus:ring-primary/40"
                    )}
                  />
                </div>
                <p className="text-[11px] text-muted-foreground font-medium">
                  Enter 12 digits starting with <span className="font-black text-foreground">231</span> (e.g. <span className="font-mono font-bold">231889322188</span>).
                </p>
                {msisdnTouched && !msisdnValidation.valid && (
                  <p className="text-xs font-bold text-destructive flex items-center gap-1.5 pt-1">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                    {msisdnValidation.error}
                  </p>
                )}
              </div>

              <div className="bg-emerald-500/10 border border-emerald-500/20 rounded-2xl p-4 flex items-start gap-3">
                <ShieldCheck className="h-4 w-4 text-emerald-500 shrink-0 mt-0.5" />
                <p className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 leading-relaxed">
                  You will receive an instant MTN MoMo PIN prompt directly on your phone. Credits are added automatically as soon as you confirm.
                </p>
              </div>

              <Button
                type="button"
                onClick={() => void submitMomoPayment()}
                className="w-full h-14 rounded-2xl font-black italic uppercase tracking-wider text-sm sm:text-base bg-yellow-500 hover:bg-yellow-400 text-black shadow-xl shadow-yellow-500/20 transition-all"
              >
                PAY WITH MTN MOMO — {activePriceFormatted}
              </Button>
            </div>
          )}

          {/* WIN - DISABLED UNTIL APPROVED - Set WIN_ENABLED=true to enable */}
          {/* Step 4A: Waiting for USSD PIN */}
          {winEnabled && stage === "WAITING_PIN" && selectedPackage && (
            <div className="bg-white dark:bg-[#0D0D12] border border-primary/20 rounded-[2rem] p-8 text-center space-y-6 shadow-xl animate-in zoom-in-95 duration-300">
              <div className="relative mx-auto h-20 w-20 flex items-center justify-center">
                <div className="absolute inset-0 rounded-full bg-yellow-500/20 animate-ping" />
                <div className="relative h-16 w-16 rounded-2xl bg-yellow-500 flex items-center justify-center shadow-lg">
                  <Loader2 className="h-8 w-8 text-black animate-spin" />
                </div>
              </div>

              <div className="space-y-2">
                <Badge className="bg-yellow-500/15 text-yellow-600 dark:text-yellow-400 border-yellow-500/30 uppercase text-[10px] font-black tracking-widest">
                  MTN MoMo Prompt Sent
                </Badge>
                <h3 className="text-xl sm:text-2xl font-black italic uppercase tracking-tight">
                  Check Your Phone
                </h3>
                <p className="text-sm font-medium text-muted-foreground max-w-sm mx-auto leading-relaxed">
                  Check your phone — enter your MTN MoMo PIN to confirm{" "}
                  <span className="font-black text-foreground">{activePriceFormatted}</span> for{" "}
                  <span className="font-black text-primary">
                    +{selectedPackage.credits.toLocaleString()} Credits
                  </span>
                  .
                </p>
              </div>

              <div className="bg-black/5 dark:bg-white/5 rounded-2xl p-4 max-w-sm mx-auto space-y-1.5">
                <p className="text-[10px] font-black uppercase tracking-widest text-muted-foreground">
                  Listening for Confirmation · {elapsedSeconds}s / 90s
                </p>
                {activeExternalId && (
                  <p className="text-[11px] font-mono text-muted-foreground truncate">
                    Ref: {activeExternalId}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Step 4B: Pending after 90s */}
          {winEnabled && stage === "STILL_PENDING" && selectedPackage && (
            <div className="bg-white dark:bg-[#0D0D12] border border-amber-500/30 rounded-[2rem] p-8 text-center space-y-6 shadow-xl animate-in fade-in duration-300">
              <div className="mx-auto h-16 w-16 rounded-2xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center">
                <Clock className="h-8 w-8 text-amber-500" />
              </div>

              <div className="space-y-2">
                <h3 className="text-xl font-black italic uppercase tracking-tight">
                  Still Waiting For Your PIN
                </h3>
                <p className="text-sm font-medium text-muted-foreground max-w-sm mx-auto leading-relaxed">
                  Still waiting for MTN MoMo PIN confirmation. Once you confirm on your phone, tap Check Status below to verify and add your credits.
                </p>
              </div>

              {activeExternalId && (
                <p className="text-xs font-mono text-muted-foreground">
                  Reference: {activeExternalId}
                </p>
              )}

              <div className="flex flex-col sm:flex-row gap-3 max-w-sm mx-auto">
                <Button
                  type="button"
                  disabled={isCheckingStatus}
                  onClick={() => void checkStatusOnce(activeExternalId, activeReferenceId, true)}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs gap-2"
                >
                  <RefreshCw className={cn("h-4 w-4", isCheckingStatus && "animate-spin")} />
                  {isCheckingStatus ? "Checking..." : "Check Status"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => router.push("/")}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs"
                >
                  Back to Home Feed
                </Button>
              </div>
            </div>
          )}

          {/* Step 4C: Payment Successful */}
          {winEnabled && stage === "SUCCESS" && successDetails && (
            <div className="bg-white dark:bg-[#0D0D12] border border-emerald-500/30 rounded-[2rem] p-8 text-center space-y-6 shadow-2xl animate-in zoom-in-95 duration-300">
              <div className="mx-auto h-20 w-20 rounded-3xl bg-emerald-500 flex items-center justify-center shadow-xl shadow-emerald-500/30">
                <CheckCircle2 className="h-10 w-10 text-white" />
              </div>

              <div className="space-y-2">
                <Badge className="bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30 uppercase text-[10px] font-black tracking-widest">
                  MTN MoMo Confirmed
                </Badge>
                <h3 className="text-2xl font-black italic uppercase tracking-tight text-emerald-600 dark:text-emerald-400">
                  Payment Successful!
                </h3>
                <p className="text-base font-bold text-foreground">
                  +{successDetails.creditsAdded.toLocaleString()} Credits added.
                </p>
                <p className="text-sm font-black text-muted-foreground">
                  New balance:{" "}
                  <span className="text-foreground tabular-nums">
                    {successDetails.newBalance.toLocaleString(undefined, {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{" "}
                    C
                  </span>
                </p>
              </div>

              <div className="bg-black/5 dark:bg-white/5 rounded-2xl p-4 max-w-sm mx-auto text-left space-y-1.5 text-xs">
                <div className="flex justify-between">
                  <span className="text-muted-foreground font-bold uppercase text-[10px]">Amount Paid</span>
                  <span className="font-black">
                    {formatCurrencyAmount(successDetails.amountPaid, successDetails.currency)}
                  </span>
                </div>
                {successDetails.externalID && (
                  <div className="flex justify-between gap-2">
                    <span className="text-muted-foreground font-bold uppercase text-[10px]">Receipt ID</span>
                    <span className="font-mono font-bold truncate">{successDetails.externalID}</span>
                  </div>
                )}
              </div>

              <div className="flex flex-col sm:flex-row gap-3 max-w-sm mx-auto">
                <Button
                  type="button"
                  onClick={() => router.push("/")}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                >
                  Back to Home Feed
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={resetCheckout}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs"
                >
                  Buy More
                </Button>
              </div>
            </div>
          )}

          {/* Step 4D: Payment Failed */}
          {winEnabled && stage === "FAILED" && selectedPackage && (
            <div className="bg-white dark:bg-[#0D0D12] border border-destructive/30 rounded-[2rem] p-8 text-center space-y-6 shadow-xl animate-in fade-in duration-300">
              <div className="mx-auto h-16 w-16 rounded-2xl bg-destructive/15 border border-destructive/30 flex items-center justify-center">
                <XCircle className="h-8 w-8 text-destructive" />
              </div>

              <div className="space-y-2">
                <h3 className="text-xl font-black italic uppercase tracking-tight text-destructive">
                  Payment Not Completed
                </h3>
                <p className="text-sm font-medium text-muted-foreground max-w-sm mx-auto leading-relaxed">
                  {failureMessage}
                </p>
              </div>

              <div className="flex flex-col sm:flex-row gap-3 max-w-sm mx-auto">
                <Button
                  type="button"
                  onClick={() => void submitMomoPayment({ isRetry: true })}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs bg-primary text-white gap-2"
                >
                  <RefreshCw className="h-4 w-4" /> Try Again
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => setStage("PAYMENT_INPUT")}
                  className="flex-1 h-12 rounded-2xl font-black uppercase text-xs"
                >
                  Edit Number
                </Button>
              </div>
            </div>
          )}

          {/* Support ticket button */}
          <button
            type="button"
            onClick={() => {
              triggerHaptic(10);
              setIsTicketOpen(true);
            }}
            className="w-full flex items-center gap-4 bg-white dark:bg-white/5 border border-black/5 dark:border-white/5 rounded-[1.5rem] p-4 hover:border-primary/20 transition-all shadow-sm active:scale-[0.98] group"
          >
            <div className="h-10 w-10 bg-primary/10 rounded-xl flex items-center justify-center shrink-0">
              <HelpCircle className="h-5 w-5 text-primary" />
            </div>
            <div className="flex flex-col items-start text-left">
              <span className="text-sm font-black italic uppercase tracking-tight">
                Need Help?
              </span>
              <span className="text-[10px] font-bold text-muted-foreground uppercase tracking-widest">
                Contact support for payment issues
              </span>
            </div>
            <ChevronRight className="h-4 w-4 text-muted-foreground ml-auto group-hover:text-primary transition-colors" />
          </button>

          <div className="text-center opacity-20 pb-4">
            <div className="flex items-center justify-center gap-2">
              <Zap className="h-3 w-3 text-primary" />
              <span className="text-[9px] font-black uppercase tracking-[0.4em]">
                ViMore Vault · Media Tech Liberia
              </span>
            </div>
          </div>
        </main>

        {/* Step 2: Confirm Purchase Overlay */}
        {stage === "CONFIRM" && selectedPackage && (
          <div className="fixed inset-0 z-[100] bg-black/95 backdrop-blur-2xl flex flex-col animate-in fade-in duration-300">
            <header className="h-16 px-4 flex items-center justify-between shrink-0 border-b border-white/5">
              <Button
                variant="ghost"
                size="icon"
                className="text-white/70 hover:text-white rounded-full"
                onClick={resetCheckout}
              >
                <X className="h-5 w-5" />
              </Button>
              <div className="text-center">
                <h2 className="text-sm font-black italic uppercase tracking-widest text-white">
                  Confirm Purchase
                </h2>
                <p className="text-[10px] text-primary font-bold uppercase tracking-widest">
                  {selectedPackage.label}
                </p>
              </div>
              <div className="w-10" />
            </header>

            <div className="flex-1 overflow-y-auto p-6">
              <div className="max-w-sm mx-auto space-y-6">
                {/* Warning */}
                <div className="bg-amber-500/10 border border-amber-500/20 rounded-[2rem] p-6 space-y-3">
                  <div className="flex items-center gap-3">
                    <div className="h-12 w-12 bg-amber-500 rounded-2xl flex items-center justify-center shrink-0">
                      <AlertTriangle className="h-6 w-6 text-black" />
                    </div>
                    <div>
                      <h3 className="font-black italic uppercase tracking-tighter text-amber-400 text-lg">
                        {winEnabled ? "Important Notice" : "Security Warning"}
                      </h3>
                      <p className="text-[10px] text-amber-400/70 font-bold uppercase">
                        {winEnabled ? "MTN MoMo Liberia" : "Keep Your Code Safe"}
                      </p>
                    </div>
                  </div>
                  <p className="text-sm text-amber-100/80 leading-relaxed">
                    {winEnabled
                      ? "Once you proceed, enter your Liberia MTN MoMo number to receive a secure PIN prompt on your phone. Credits are delivered immediately with zero extra fees."
                      : "Do NOT share your payment code with anyone else. Include this reference code when completing your transfer to Amos Kortu and upload your receipt screenshot."}
                  </p>
                </div>

                {/* Package summary */}
                <div className="rounded-[2rem] p-6 space-y-4 bg-gradient-to-br from-cyan-500/20 to-blue-500/10 border border-cyan-500/20">
                  <div className="flex items-center gap-4">
                    <Gem className="h-10 w-10 text-cyan-400" />
                    <div>
                      <p className="text-3xl font-black italic text-white">
                        {selectedPackage.credits.toLocaleString()} C
                      </p>
                      <p className="text-xs font-bold text-white/50 uppercase tracking-widest">
                        {selectedPackage.label}
                      </p>
                    </div>
                  </div>

                  {!winEnabled && manualRefCode && (
                    <div className="bg-black/30 rounded-2xl p-3.5 flex items-center justify-between">
                      <span className="text-[10px] font-black uppercase text-white/50 tracking-widest">
                        Ref Code
                      </span>
                      <span className="font-mono text-sm font-black text-amber-400 tracking-wider">
                        {manualRefCode}
                      </span>
                    </div>
                  )}

                  {/* Quick currency toggle in confirm modal */}
                  <div className="flex items-center justify-between pt-2">
                    <span className="text-[10px] font-black uppercase text-white/50 tracking-widest">
                      Currency
                    </span>
                    <div className="flex items-center gap-1 bg-black/40 rounded-full p-1">
                      {(["USD", "LD"] as const).map((mode) => (
                        <button
                          key={mode}
                          type="button"
                          onClick={() => handleCurrencyToggle(mode)}
                          className={cn(
                            "px-4 py-1 rounded-full text-[10px] font-black uppercase tracking-widest transition-all",
                            currencyMode === mode
                              ? "bg-primary text-white"
                              : "text-white/60 hover:text-white"
                          )}
                        >
                          {mode}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-black/30 rounded-2xl p-4 flex items-center justify-between">
                    <span className="text-xs font-black uppercase text-white/40 tracking-widest">
                      Total
                    </span>
                    <span className="text-2xl font-black text-white">
                      {activePriceFormatted}
                    </span>
                  </div>
                </div>

                <Button
                  type="button"
                  className="w-full h-14 rounded-2xl font-black italic uppercase tracking-[0.15em] bg-primary text-white shadow-xl shadow-primary/20 hover:scale-[1.02] active:scale-95 transition-all"
                  onClick={handleProceedToPaymentInput}
                >
                  {winEnabled ? "Proceed to Payment" : "COMPLETE YOUR PAYMENT"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  className="w-full text-white/40 font-bold uppercase text-[10px]"
                  onClick={resetCheckout}
                >
                  Cancel
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* Support Ticket Overlay */}
        {isTicketOpen && (
          <div className="fixed inset-0 z-[200] bg-black/95 backdrop-blur-2xl flex flex-col animate-in fade-in duration-300">
            <header className="h-16 px-4 flex items-center justify-between shrink-0 border-b border-white/5">
              <Button
                variant="ghost"
                size="icon"
                className="text-white/70 hover:text-white rounded-full"
                onClick={() => setIsTicketOpen(false)}
              >
                <X className="h-5 w-5" />
              </Button>
              <div className="text-center">
                <h2 className="text-sm font-black italic uppercase tracking-widest text-white">
                  Support Ticket
                </h2>
                <p className="text-[10px] text-primary font-bold uppercase tracking-widest">
                  Payment Help
                </p>
              </div>
              <div className="w-10" />
            </header>
            <div className="flex-1 overflow-y-auto p-6">
              <div className="max-w-sm mx-auto space-y-5">
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-[0.3em] text-white/40">
                    Subject
                  </label>
                  <input
                    value={ticketSubject}
                    onChange={(e) => setTicketSubject(e.target.value)}
                    placeholder="Describe your issue..."
                    className="w-full h-12 bg-white/5 border border-white/10 rounded-2xl px-4 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-primary/40 placeholder:text-white/20"
                  />
                </div>
                <div className="space-y-2">
                  <label className="text-[9px] font-black uppercase tracking-[0.3em] text-white/40">
                    Category
                  </label>
                  <div className="flex flex-wrap gap-2">
                    {["Finance", "Technical", "Identity", "Rewards", "Other"].map(
                      (cat) => (
                        <button
                          key={cat}
                          type="button"
                          onClick={() => setTicketCategory(cat)}
                          className={cn(
                            "px-4 py-2 rounded-xl text-[10px] font-black uppercase tracking-wider transition-all",
                            ticketCategory === cat
                              ? "bg-primary text-white"
                              : "bg-white/5 text-white/40 hover:bg-white/10"
                          )}
                        >
                          {cat}
                        </button>
                      )
                    )}
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-[9px] font-black uppercase tracking-[0.3em] text-white/40">
                    Message
                  </label>
                  <textarea
                    value={ticketMessage}
                    onChange={(e) => setTicketMessage(e.target.value)}
                    placeholder="Provide details..."
                    rows={5}
                    className="w-full bg-white/5 border border-white/10 rounded-2xl px-4 py-3 text-sm font-bold text-white focus:outline-none focus:ring-2 focus:ring-primary/40 resize-none placeholder:text-white/20"
                  />
                </div>
                <Button
                  type="button"
                  className={cn(
                    "w-full h-14 rounded-2xl font-black italic uppercase tracking-widest transition-all gap-3",
                    ticketSubject && ticketMessage && !isSubmittingTicket
                      ? "bg-primary text-white shadow-xl shadow-primary/20"
                      : "bg-white/5 text-white/20 cursor-not-allowed"
                  )}
                  onClick={handleSubmitTicket}
                  disabled={
                    !ticketSubject || !ticketMessage || isSubmittingTicket
                  }
                >
                  {isSubmittingTicket ? (
                    <>
                      <Loader2 className="h-5 w-5 animate-spin" /> Submitting...
                    </>
                  ) : (
                    <>
                      <Send className="h-5 w-5" /> Submit Ticket
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        )}
      </div>
    </BiometricGate>
  );
}
