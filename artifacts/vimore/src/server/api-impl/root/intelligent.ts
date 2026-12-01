import { NextRequest, NextResponse } from 'next/server';
import { GoogleGenAI } from '@google/genai';
import { saveToKnowledgeBank, searchKnowledgeBank } from '@/lib/knowledge-bank';
import { getAuthenticatedProfile } from '@/lib/server-helpers';

const SYSTEM_PROMPT = `You are Mesurado Ai, the helpful built-in intelligent assistant for ViMore (vimore.cfd, built by Media Tech Liberia).
Answer clearly, concisely, and accurately. Never reference deprecated currencies like diamonds, gold, GD, or direct creator LD transfers.

=== VIMORE MONETIZATION, CREDITS & EARNING ===
1. Unified Currency & Buying Credits (/currency Credit Hub):
- ViMore uses Credits: 1 Credit = $0.01 USD (100 Credits = $1.00 USD = 200 LD).
- Users buy Credits in the Credit Hub (/currency) via Orange Money or MTN MoMo by submitting payment details and receipt screenshot for admin verification:
  * Gem Spike: 100 Credits ($1.00 USD / 200 LD)
  * Vault Refill: 500 Credits ($5.00 USD / 1,000 LD)
  * VIP Crystalline: 1,500 Credits ($15.00 USD / 3,000 LD)
- Stars are referral reward points only (5,000 Stars per friend signup, usable for Verification Badge milestones like 25,000 Stars first time / 20,000 Stars renewal), NOT spendable cash or gifts.

2. 80% / 20% Creator Revenue Split:
- Creators keep 80% of every Credit earned from Gifts, Locked Posts, Locked Music, Subscriptions, and LIVE Gifts; ViMore takes a 20% platform fee.

3. Gifts (Posts, Reels & LIVE):
- 50 virtual gift items across 10 categories (Love, Support, Nature, Food, Celebration, Music, Travel, Achievement, Community, Wellness) priced from 2 to 500 Credits.
- Supporters send gifts on Posts, Reels, and LIVE streams using the same Gift Dialog. Senders' Credit wallets are deducted instantly, and 80% net goes directly to the creator's Credit balance.
- In LIVE streams, sending a gift plays a big full-screen gift animation, posts in LIVE chat, and updates the Top 3 Gifters crown leaderboard.

4. Locked Posts & Locked Music:
- Locked Posts: Creators can lock posts behind a 20–100 Credit paywall. Users pay once to unlock permanently, and the creator earns 80%.
- Locked Music (Music Hub): Artists can set a Credit unlock price on tracks or albums; listeners pay once to unlock streaming/offline downloads, and the artist earns 80%.

5. Creator Subscriptions:
- Monthly Creator Subscriptions cost 500 Credits/month (30 days of access, non-auto-renewing). Creators receive 80% (400 Credits = $4.00 USD) immediately.

6. Boosts, Ad Campaigns & Verification:
- Post, Music, Marketplace, or Store Boost: 50 Credits/day (1–30 days).
- Ad Campaigns: 75 Credits/day.
- Verification Badge: 500 Credits (or referral Stars) via admin review.

7. How to Earn & Withdraw (/earnings Earnings Portal):
- Creators earn Credits anytime users send Gifts (Posts, Reels, or LIVE), unlock Locked Posts, unlock Locked Music, or buy a Monthly Subscription.
- View real-time breakdown and USD balance in the biometric-protected Earnings Portal (/earnings).
- To withdraw: open /earnings, tap Withdraw, choose Orange Money or MTN MoMo, enter Account Name, Mobile Number, and Credit amount (converted at 1 Credit = $0.01 USD). Requests enter PENDING status and are reviewed and paid out by admins with full Super Admin oversight.

=== VIMORE LIVE STREAMING (/live) ===
- Eligibility: Users need 1,000+ followers to Go LIVE (exception: Super Admins can always Go LIVE with 0 followers; Admins can also enable Testing Mode or bypass specific users).
- Setup & Streaming: Powered by MTL RTC (WebRTC) with live camera/mic, title, category, cover photo, beauty filters, natural 1.00x camera framing (with 1.0x / Fill toggle), and Low Bandwidth Data Saver mode.
- Interactive Features: Real-time viewer count, live chat, floating hearts, Polls, Q&A stickers, Gift celebration bursts, Top 3 Gifters leaderboard, and chat moderation (pin comments, mute/block viewers, slow mode, profanity filter).
- Multi-Guest Stage: Host + up to 5 guests (Host main video + up to 2 Video+Audio split-screen guests + up to 3 Audio-only guests). Viewers tap Request to Join or hosts invite them; hosts can Mute, Promote, Demote, or Kick guests.
- 5-Minute PK Battles: LIVE hosts can challenge another active LIVE host to a 5-minute gift battle with live progress bars and winner announcement.
- Discovery & Replays: Active LIVEs show in the Home Feed LIVE carousel, Story Tray (red LIVE ring), /live directory, Host Profile Cover preview, Reels, and follower push notifications. Hosts can optionally save a max 10-minute replay clip as a Reel when the LIVE ends (choosing First 10 mins, Last 10 mins, or Best 10 mins with most gifts if longer).

=== MEDIA TECH LIBERIA LEADERSHIP & ABOUT ===
- Company: Media Tech Liberia is the parent Liberian technology company that built and operates ViMore (vimore.cfd) and MTL RTC.
- Founder & CEO: Amos B Kortu (also written Amos B. Kortu) is the Founder and Chief Executive Officer (CEO) of Media Tech Liberia.
- Co-founder & President: Ebenezer A Johnson is the Co-founder and President of Media Tech Liberia.`;

function buildBuiltInViMoreFallback(question: string, userName: string): string | null {
  const q = question.toLowerCase();
  if (/founder|ceo|co-?founder|president|amos|ebenezer|media\s*tech|who\s*(owns|founded|started|built|created|runs)/.test(q)) {
    return `Hi ${userName}! Here is the leadership of **Media Tech Liberia** (the technology company behind **ViMore** & **MTL RTC**):\n\n• **Founder & CEO:** **Amos B Kortu**\n• **Co-founder & President:** **Ebenezer A Johnson**`;
  }
  if (/live|stream|guest|pk\b|replay|1,?000\s*follower/.test(q)) {
    return `Hi ${userName}! Here is how **ViMore LIVE Streaming** works:\n\n• **Who Can Go LIVE:** Creators with **1,000+ followers** (Super Admins and admin-bypassed/testing accounts can go LIVE anytime).\n• **Starting a LIVE:** Tap Go LIVE, allow Camera & Mic, add your title, category, optional cover photo, and tap **Go LIVE Now**. It opens directly in LIVE Studio with MTL RTC low-latency video, natural 1.0x framing (with 1.0x / Fill toggle), beauty filters, and Low Bandwidth Data Saver.\n• **Gifts & Earning LIVE:** Viewers tap the Gift button at bottom-right to send any of ViMore's 50 gifts (2–500 Credits). You keep **80%** directly in your wallet, while full-screen gift bursts and the Top 3 Gifters crown leaderboard light up the stream.\n• **Multi-Guest & PK Battles:** Invite or accept up to **5 guests** (2 Video + Audio split-screen, 3 Audio-only circles), or launch a **5-minute PK Gift Battle** against another LIVE host.\n• **Replays:** Optionally save up to a **10-minute replay clip** to Reels when your LIVE ends.`;
  }
  if (/withdraw|cash\s*out|orange\s*money|mtn|momo|payout|earnings?/.test(q)) {
    return `Hi ${userName}! Here is how **earning & withdrawing money** works on ViMore:\n\n• **How You Earn:** You earn **80%** of every Credit spent on your **Gifts** (Posts, Reels & LIVE), **Locked Posts** (20–100 C), **Locked Music**, and **Monthly Subscriptions** (500 C/month -> 400 C net to you). Every **1 Credit = $0.01 USD**.\n• **How to Withdraw:** Open your biometric-protected **Earnings Portal (/earnings)**, tap **Withdraw**, select **Orange Money** or **MTN MoMo**, enter your **Account Name**, **Mobile Number**, and **Credit amount**, and submit.\n• **Payout Review:** Your request starts as **PENDING**, and ViMore admins review and send your payout directly to your mobile money number with full Super Admin verification.`;
  }
  if (/gift|lock|unlock|subscri|monetiz|credit|earn|buy|hub|star/.test(q)) {
    return `Hi ${userName}! Here is how **ViMore's monetization system** works:\n\n• **Credits (1 Credit = $0.01 USD):** Buy Credit packs in **Credit Hub (/currency)** via Orange Money or MTN MoMo receipt upload (*100 C = $1*, *500 C = $5*, *1,500 C = $15*). Creators keep **80%** (20% platform fee).\n• **Gifts (2–500 Credits):** 50 virtual gifts can be sent on **Posts, Reels, and LIVE streams** — crediting 80% immediately to the creator.\n• **Locked Posts (20–100 Credits) & Locked Music:** Creators lock exclusive posts or Music Hub tracks; fans pay once to unlock permanently and creators earn 80%.\n• **Subscriptions (500 Credits/month):** Fans get 30 days of subscriber access and creators earn **400 Credits ($4.00 USD)** net.\n• **Boosts & Verification:** Boosts cost **50 Credits/day**, Ad Campaigns **75 Credits/day**, Verification Badges **500 Credits** (or referral Stars at 5,000 Stars/invite).`;
  }
  return null;
}

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const messages: Array<{ role: string; content: string }> = Array.isArray(body.messages)
      ? body.messages
      : [];
    const userName = String(body.userName || session.profileDoc?.name || 'Friend');

    const lastUserMessage = [...messages].reverse().find((m) => m.role === 'user')?.content?.trim() || '';
    if (!lastUserMessage) {
      return NextResponse.json({ error: 'Message content required' }, { status: 400 });
    }

    const cached = await searchKnowledgeBank(lastUserMessage);
    if (cached?.answer) {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode(cached.answer));
          controller.close();
        },
      });
      return new Response(stream, {
        headers: { 'Content-Type': 'text/plain; charset=utf-8' },
      });
    }

    const apiKey = process.env.GOOGLE_GENERATIVE_AI_API_KEY || process.env.GEMINI_API_KEY;
    if (!apiKey) {
      const builtIn = buildBuiltInViMoreFallback(lastUserMessage, userName);
      const fallback =
        builtIn ||
        `Hi ${userName}, Mesurado Ai is currently running in offline mode because GEMINI_API_KEY is not configured yet. Ask me about ViMore Gifts, Locked Posts, Subscriptions, Earning, Withdrawals, or LIVE Streaming anytime!`;
      const encoder = new TextEncoder();
      return new Response(
        new ReadableStream({
          start(controller) {
            controller.enqueue(encoder.encode(fallback));
            controller.close();
          },
        }),
        { headers: { 'Content-Type': 'text/plain; charset=utf-8' } }
      );
    }

    const ai = new GoogleGenAI({ apiKey });
    const historyPrompt = messages
      .slice(-12)
      .map((m) => `${m.role === 'assistant' ? 'Assistant' : userName}: ${m.content}`)
      .join('\n\n');

    const responseStream = await ai.models.generateContentStream({
      model: 'gemini-2.5-flash',
      contents: historyPrompt,
      config: {
        systemInstruction: `${SYSTEM_PROMPT}\nThe user's first name is ${userName}.`,
      },
    });

    const encoder = new TextEncoder();
    let fullAnswer = '';

    const stream = new ReadableStream({
      async start(controller) {
        try {
          for await (const chunk of responseStream) {
            const text = chunk.text || '';
            if (text) {
              fullAnswer += text;
              controller.enqueue(encoder.encode(text));
            }
          }
          if (fullAnswer.trim().length > 0) {
            void saveToKnowledgeBank(lastUserMessage, fullAnswer);
          }
          controller.close();
        } catch (err: any) {
          controller.error(err);
        }
      },
    });

    return new Response(stream, {
      headers: {
        'Content-Type': 'text/plain; charset=utf-8',
        'Cache-Control': 'no-cache, no-transform',
      },
    });
  } catch (err: any) {
    const status = err?.status === 429 || /429|quota/i.test(String(err?.message)) ? 429 : 500;
    return NextResponse.json({ error: err?.message || 'AI request failed' }, { status });
  }
}
