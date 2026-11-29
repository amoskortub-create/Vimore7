'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import {
  Radio,
  ShieldCheck,
  UserPlus,
  Trash2,
  Eye,
  Ban,
  CheckCircle2,
  AlertTriangle,
  Loader2,
  RefreshCw,
  Gift,
  Coins,
  ExternalLink,
  StopCircle,
  Unlock,
} from 'lucide-react';
import { authFetch } from '@/lib/auth-fetch';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { Avatar, AvatarFallback, AvatarImage } from '@/components/ui/avatar';
import { useToast } from '@/hooks/use-toast';
import { isMediaUrl } from '@/lib/appwrite';
import { useLive } from '@/context/LiveContext';

interface AdminLivePayload {
  testingEnabled: boolean;
  bypassUsers: any[];
  liveBans: any[];
  activeLives: any[];
  recentEndedLives: any[];
  reports: any[];
}

export function AdminLiveTab() {
  const { toast } = useToast();
  const { refreshActiveLives, refreshEligibility } = useLive();

  const [data, setData] = useState<AdminLivePayload | null>(null);
  const [loading, setLoading] = useState(true);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [bypassUsername, setBypassUsername] = useState('');
  const [banUsername, setBanUsername] = useState('');
  const [banReason, setBanReason] = useState('Violation of LIVE guidelines');

  const loadData = useCallback(async () => {
    try {
      const res = await authFetch(`/api/admin/live?ts=${Date.now()}`, { cache: 'no-store' });
      const json = await res.json().catch(() => ({}));
      if (res.ok && json.ok) {
        setData({
          testingEnabled: Boolean(json.testingEnabled),
          bypassUsers: json.bypassUsers || [],
          liveBans: json.liveBans || [],
          activeLives: json.activeLives || [],
          recentEndedLives: json.recentEndedLives || [],
          reports: json.reports || [],
        });
      }
    } catch {
      // handled silently on retry
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadData();
    const timer = window.setInterval(() => void loadData(), 15_000);
    return () => window.clearInterval(timer);
  }, [loadData]);

  const runAction = async (key: string, payload: Record<string, any>, successMsg: string) => {
    setBusyKey(key);
    try {
      const res = await authFetch('/api/admin/live', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(json.error || 'Operation failed');
      toast({ title: successMsg });
      await Promise.all([loadData(), refreshActiveLives(), refreshEligibility()]);
      return true;
    } catch (e: any) {
      toast({ variant: 'destructive', title: 'Action failed', description: e?.message });
      return false;
    } finally {
      setBusyKey(null);
    }
  };

  if (loading && !data) {
    return (
      <div className="flex flex-col items-center justify-center py-24 gap-3">
        <Loader2 className="h-8 w-8 animate-spin text-rose-500" />
        <p className="text-xs font-black uppercase tracking-widest text-muted-foreground">
          Loading ViMore LIVE Controls…
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-2xl font-black italic uppercase tracking-tighter flex items-center gap-2">
            <Radio className="h-6 w-6 text-rose-500 animate-pulse" />
            LIVE Studio & Moderation
          </h2>
          <p className="text-xs text-muted-foreground font-medium">
            Manage testing bypasses, active MTL RTC rooms, creator bans, and live safety reports.
          </p>
        </div>
        <Button
          variant="outline"
          size="sm"
          onClick={() => void loadData()}
          className="rounded-xl gap-2 font-bold"
        >
          <RefreshCw className="h-4 w-4" /> Refresh
        </Button>
      </div>

      {/* Testing & Follower Limit Bypass */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="rounded-[2rem] border-rose-500/20">
          <CardHeader>
            <CardTitle className="text-base font-black uppercase tracking-wider flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-rose-500" />
              Testing & Permission Override
            </CardTitle>
            <CardDescription>
              Super Admins always bypass the 1,000-follower requirement. Enable testing mode to allow all accounts to go LIVE temporarily.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex items-center justify-between rounded-2xl bg-secondary/40 p-4 border border-border/50">
              <div>
                <p className="font-bold text-sm">Enable LIVE for testing</p>
                <p className="text-xs text-muted-foreground">
                  Allows accounts with fewer than 1,000 followers to start LIVE streams
                </p>
              </div>
              <Switch
                checked={Boolean(data?.testingEnabled)}
                disabled={busyKey === 'testing'}
                onCheckedChange={(checked) =>
                  void runAction(
                    'testing',
                    { action: 'toggle_testing', enabled: checked },
                    checked ? 'LIVE testing mode enabled' : 'LIVE testing mode disabled'
                  )
                }
              />
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-[2rem] border-primary/20">
          <CardHeader>
            <CardTitle className="text-base font-black uppercase tracking-wider flex items-center gap-2">
              <UserPlus className="h-4 w-4 text-primary" />
              Bypass Follower Limit for Specific User
            </CardTitle>
            <CardDescription>
              Allow selected creators under 1,000 followers to Go LIVE anytime.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex gap-2">
              <Input
                value={bypassUsername}
                onChange={(e) => setBypassUsername(e.target.value)}
                placeholder="Enter @username"
                className="rounded-xl"
              />
              <Button
                disabled={!bypassUsername.trim() || busyKey === 'add_bypass'}
                onClick={async () => {
                  const ok = await runAction(
                    'add_bypass',
                    { action: 'add_bypass', username: bypassUsername.trim() },
                    `Follower bypass granted to @${bypassUsername.trim().replace(/^@/, '')}`
                  );
                  if (ok) setBypassUsername('');
                }}
                className="rounded-xl font-bold shrink-0"
              >
                {busyKey === 'add_bypass' ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Grant Bypass'}
              </Button>
            </div>

            <div className="space-y-2 max-h-44 overflow-y-auto pr-1">
              {(data?.bypassUsers || []).length === 0 ? (
                <p className="text-xs text-muted-foreground italic">No active user bypasses.</p>
              ) : (
                (data?.bypassUsers || []).map((b) => (
                  <div
                    key={b.$id}
                    className="flex items-center justify-between rounded-xl bg-secondary/30 px-3 py-2 text-xs"
                  >
                    <div>
                      <span className="font-bold">@{b.target_username || b.target_user_id}</span>
                      <span className="ml-2 text-muted-foreground">by {b.created_by || 'Admin'}</span>
                    </div>
                    <Button
                      size="sm"
                      variant="ghost"
                      disabled={busyKey === `rem_bypass_${b.$id}`}
                      onClick={() =>
                        void runAction(
                          `rem_bypass_${b.$id}`,
                          { action: 'remove_bypass', targetUserId: b.target_user_id, username: b.target_username },
                          'Bypass removed'
                        )
                      }
                      className="h-7 text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>
      </div>

      {/* Active LIVE Streams Monitor */}
      <Card className="rounded-[2rem]">
        <CardHeader>
          <CardTitle className="text-base font-black uppercase tracking-wider flex items-center gap-2">
            <Radio className="h-4 w-4 text-rose-500" />
            Active LIVE Streams ({data?.activeLives.length || 0})
          </CardTitle>
          <CardDescription>
            Monitor all running broadcasts and terminate or ban hosts immediately if needed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {(data?.activeLives || []).length === 0 ? (
            <div className="py-10 text-center text-sm text-muted-foreground">
              No active LIVE streams right now.
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {(data?.activeLives || []).map((live) => (
                <div
                  key={live.$id}
                  className="rounded-2xl border border-rose-500/20 bg-secondary/20 p-4 space-y-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <Avatar className="h-11 w-11 ring-2 ring-rose-500">
                        {isMediaUrl(live.host_avatar) && <AvatarImage src={live.host_avatar} />}
                        <AvatarFallback>{live.host_name?.[0] || 'V'}</AvatarFallback>
                      </Avatar>
                      <div className="min-w-0">
                        <p className="font-bold text-sm truncate">{live.title}</p>
                        <p className="text-xs text-muted-foreground truncate">
                          {live.host_name} (@{live.host_username}) · {live.category}
                        </p>
                      </div>
                    </div>
                    <Badge className="bg-rose-600 text-white shrink-0">LIVE</Badge>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                    <span className="inline-flex items-center gap-1">
                      <Eye className="h-3.5 w-3.5 text-rose-500" /> {live.viewer_count || 0} watching
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Gift className="h-3.5 w-3.5 text-amber-500" /> {live.total_gifts || 0} gifts
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <Coins className="h-3.5 w-3.5 text-cyan-500" /> {live.total_credits_earned || 0} C
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <Link href={`/live/${encodeURIComponent(live.host_username)}`} className="flex-1">
                      <Button variant="outline" size="sm" className="w-full rounded-xl gap-1.5 font-bold">
                        <ExternalLink className="h-3.5 w-3.5" /> Watch
                      </Button>
                    </Link>
                    <Button
                      size="sm"
                      variant="destructive"
                      disabled={busyKey === `term_${live.$id}`}
                      onClick={() =>
                        void runAction(
                          `term_${live.$id}`,
                          { action: 'terminate_live', liveId: live.$id, reason: 'Terminated by Admin Moderation' },
                          `Terminated @${live.host_username}'s LIVE`
                        )
                      }
                      className="rounded-xl gap-1.5 font-bold"
                    >
                      <StopCircle className="h-3.5 w-3.5" /> Terminate
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyKey === `ban_host_${live.$id}`}
                      onClick={() =>
                        void runAction(
                          `ban_host_${live.$id}`,
                          {
                            action: 'ban_user',
                            targetUserId: live.host_id,
                            targetUsername: live.host_username,
                            reason: 'Banned during active LIVE moderation',
                          },
                          `Banned @${live.host_username} from LIVE`
                        )
                      }
                      className="rounded-xl gap-1.5 border-destructive/40 text-destructive hover:bg-destructive/10 font-bold"
                    >
                      <Ban className="h-3.5 w-3.5" /> Ban
                    </Button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>

      {/* LIVE Bans & Reports */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Card className="rounded-[2rem]">
          <CardHeader>
            <CardTitle className="text-base font-black uppercase tracking-wider flex items-center gap-2">
              <Ban className="h-4 w-4 text-destructive" />
              Banned From LIVE ({data?.liveBans.length || 0})
            </CardTitle>
            <CardDescription>
              Users listed here cannot start LIVE streams (their account remains active for posts/messages).
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="flex flex-col sm:flex-row gap-2">
              <Input
                value={banUsername}
                onChange={(e) => setBanUsername(e.target.value)}
                placeholder="@username to ban"
                className="rounded-xl"
              />
              <Input
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                placeholder="Reason"
                className="rounded-xl"
              />
              <Button
                variant="destructive"
                disabled={!banUsername.trim() || busyKey === 'ban_user'}
                onClick={async () => {
                  const ok = await runAction(
                    'ban_user',
                    {
                      action: 'ban_user',
                      targetUsername: banUsername.trim(),
                      reason: banReason.trim() || 'Violation of LIVE guidelines',
                    },
                    `Banned @${banUsername.trim().replace(/^@/, '')} from LIVE`
                  );
                  if (ok) setBanUsername('');
                }}
                className="rounded-xl font-bold shrink-0"
              >
                Ban
              </Button>
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto pr-1">
              {(data?.liveBans || []).length === 0 ? (
                <p className="text-xs text-muted-foreground italic">No active LIVE bans.</p>
              ) : (
                (data?.liveBans || []).map((ban) => (
                  <div
                    key={ban.$id}
                    className="flex items-center justify-between gap-2 rounded-xl bg-destructive/5 border border-destructive/20 px-3 py-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">@{ban.target_username || ban.target_user_id}</p>
                      <p className="text-muted-foreground truncate">{ban.reason}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyKey === `unban_${ban.$id}`}
                      onClick={() =>
                        void runAction(
                          `unban_${ban.$id}`,
                          { action: 'unban_user', targetUserId: ban.target_user_id, targetUsername: ban.target_username },
                          `Unbanned @${ban.target_username || ban.target_user_id}`
                        )
                      }
                      className="rounded-xl gap-1 text-emerald-600 border-emerald-500/30 shrink-0"
                    >
                      <Unlock className="h-3.5 w-3.5" /> Restore
                    </Button>
                  </div>
                ))
              )}
            </div>
          </CardContent>
        </Card>

        <Card className="rounded-[2rem]">
          <CardHeader>
            <CardTitle className="text-base font-black uppercase tracking-wider flex items-center gap-2">
              <AlertTriangle className="h-4 w-4 text-amber-500" />
              LIVE Stream Reports ({(data?.reports || []).filter((r) => r.status !== 'RESOLVED').length} open)
            </CardTitle>
            <CardDescription>
              Viewer-submitted reports from ongoing or recent LIVE sessions.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-2 max-h-72 overflow-y-auto pr-1">
            {(data?.reports || []).length === 0 ? (
              <p className="text-xs text-muted-foreground italic py-4">No LIVE reports filed.</p>
            ) : (
              (data?.reports || []).map((rep) => {
                const isResolved = rep.status === 'RESOLVED';
                return (
                  <div
                    key={rep.$id}
                    className="rounded-xl border border-border/60 bg-secondary/20 p-3 text-xs space-y-2"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold">
                        Host: @{rep.target_username || rep.target_user_id}
                      </span>
                      <Badge variant={isResolved ? 'secondary' : 'destructive'}>
                        {rep.status || 'OPEN'}
                      </Badge>
                    </div>
                    <p className="text-muted-foreground">{rep.reason || 'Reported LIVE content'}</p>
                    <p className="text-[10px] text-muted-foreground">
                      Reported by {rep.created_by || 'Viewer'}
                    </p>
                    {!isResolved && (
                      <div className="flex flex-wrap gap-2 pt-1">
                        {rep.live_id && (
                          <Button
                            size="sm"
                            variant="destructive"
                            onClick={() =>
                              void runAction(
                                `rep_term_${rep.$id}`,
                                { action: 'terminate_live', liveId: rep.live_id, reason: rep.reason || 'Reported stream terminated' },
                                'Stream terminated'
                              )
                            }
                            className="h-7 rounded-lg text-[11px] font-bold"
                          >
                            Terminate LIVE
                          </Button>
                        )}
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() =>
                            void runAction(
                              `rep_res_${rep.$id}`,
                              { action: 'resolve_report', reportId: rep.$id },
                              'Report marked resolved'
                            )
                          }
                          className="h-7 rounded-lg text-[11px] font-bold gap-1"
                        >
                          <CheckCircle2 className="h-3 w-3 text-emerald-500" /> Resolve
                        </Button>
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </CardContent>
        </Card>
      </div>

      {/* Recent Ended LIVEs Analytics */}
      <Card className="rounded-[2rem]">
        <CardHeader>
          <CardTitle className="text-base font-black uppercase tracking-wider">
            Recent Ended LIVEs
          </CardTitle>
        </CardHeader>
        <CardContent>
          {(data?.recentEndedLives || []).length === 0 ? (
            <p className="text-xs text-muted-foreground italic">No completed LIVE streams yet.</p>
          ) : (
            <div className="space-y-2">
              {(data?.recentEndedLives || []).slice(0, 10).map((live) => (
                <div
                  key={live.$id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-secondary/20 px-4 py-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-bold truncate">{live.title}</p>
                    <p className="text-muted-foreground">@{live.host_username} · {live.category}</p>
                  </div>
                  <div className="flex items-center gap-4 font-bold">
                    <span>Peak: {live.peak_viewers || 1}</span>
                    <span>Gifts: {live.total_gifts || 0}</span>
                    <span className="text-amber-500">{live.total_credits_earned || 0} C</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
