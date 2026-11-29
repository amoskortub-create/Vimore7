import { NextRequest, NextResponse } from 'next/server';
import { ID } from 'node-appwrite';
import { DATABASE_ID, getAdminDatabases } from '@/lib/appwrite-server';
import { COL } from '@/lib/appwrite';
import { CREDIT_LIMITS } from '@/lib/credit-pricing';
import { GIFT_ITEMS } from '@/lib/ld-monetization';
import {
  calculateCreatorShare,
  calculatePlatformFee,
  roundCredits,
} from '@/lib/transaction-fee';
import { getAuthenticatedProfile, getUserBalance, safeNotify } from '@/lib/server-helpers';
import { resolveLiveAvatar } from '@/lib/live-server';

export async function POST(req: NextRequest) {
  try {
    const session = await getAuthenticatedProfile(req);
    if (!session?.profileDoc) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const body = await req.json().catch(() => ({}));
    const liveId = String(body.liveId || '').trim();
    const itemId = String(body.itemId || '').trim();
    const requestedItemName = String(body.itemName || '').trim();
    const requestedAmount = roundCredits(Number(body.amount || 0));

    if (!liveId) {
      return NextResponse.json({ error: 'liveId is required' }, { status: 400 });
    }

    // Match authoritative gift catalog item if provided so prices stay 100% consistent with GiftHub
    const catalogGift = GIFT_ITEMS.find((g) => g.id === itemId);
    const amount = catalogGift ? catalogGift.priceCredits : requestedAmount;
    const itemName = catalogGift ? catalogGift.name : requestedItemName || 'ViMore Gift';
    const giftEmoji = catalogGift ? catalogGift.emoji : String(body.giftEmoji || '🎁');

    if (amount < CREDIT_LIMITS.giftMin || amount > CREDIT_LIMITS.giftMax) {
      return NextResponse.json(
        { error: `Gift amount must be between ${CREDIT_LIMITS.giftMin} and ${CREDIT_LIMITS.giftMax} Credits` },
        { status: 400 }
      );
    }

    const db = getAdminDatabases();
    const liveDoc = await db.getDocument(DATABASE_ID, COL.LIVES, liveId).catch(() => null);
    if (!liveDoc || liveDoc.status !== 'LIVE') {
      return NextResponse.json({ error: 'LIVE stream is not active' }, { status: 404 });
    }

    const recipientId = String(liveDoc.host_id || '');
    if (!recipientId || recipientId === session.authUser.$id) {
      return NextResponse.json({ error: 'Cannot send a gift to your own LIVE' }, { status: 400 });
    }

    const senderBalance = getUserBalance(session.profileDoc);
    if (senderBalance < amount) {
      return NextResponse.json({ error: 'Insufficient Credits' }, { status: 400 });
    }

    const platformFee = calculatePlatformFee(amount);
    const creatorShare = calculateCreatorShare(amount);
    const recipientDoc = await db.getDocument(DATABASE_ID, COL.USERS, recipientId);

    const senderNewBalance = roundCredits(senderBalance - amount);
    await db.updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
      diamond_balance: senderNewBalance,
      credit_balance: senderNewBalance,
    });

    const recipientNewBalance = roundCredits(getUserBalance(recipientDoc) + creatorShare);
    try {
      await db.updateDocument(DATABASE_ID, COL.USERS, recipientId, {
        diamond_balance: recipientNewBalance,
        credit_balance: recipientNewBalance,
      });
    } catch (creditErr) {
      await db.updateDocument(DATABASE_ID, COL.USERS, session.authUser.$id, {
        diamond_balance: senderBalance,
        credit_balance: senderBalance,
      }).catch(() => {});
      throw creditErr;
    }

    const txId = ID.unique();
    const nowIso = new Date().toISOString();
    const senderName = String(session.profileDoc.name || session.profileDoc.username || 'Viewer');
    const senderUsername = String(session.profileDoc.username || session.authUser.$id);
    const senderAvatar = resolveLiveAvatar(session.profileDoc);

    await db.createDocument(DATABASE_ID, COL.TRANSACTIONS, txId, {
      user_id: session.authUser.$id,
      from_user_id: session.authUser.$id,
      to_user_id: recipientId,
      from_user_name: senderName,
      from_user_avatar: senderAvatar,
      type: 'GIFT_SENT',
      amount,
      amountCredits: amount,
      currency: 'DIAMOND',
      description: `LIVE ${itemName} gift · ${creatorShare} Credits to host, ${platformFee} Credits platform fee`,
      reference_id: liveId,
      status: 'COMPLETED',
      transactionId: txId,
      senderUserId: session.authUser.$id,
      receiverUserId: recipientId,
      transactionType: 'gift',
      itemId: itemId || undefined,
      itemType: 'gift_item',
      createdAt: nowIso,
    });

    const liveGiftDoc = await db.createDocument(DATABASE_ID, COL.LIVE_GIFTS, ID.unique(), {
      live_id: liveId,
      host_id: recipientId,
      sender_id: session.authUser.$id,
      sender_username: senderUsername,
      sender_name: senderName,
      sender_avatar: senderAvatar,
      gift_id: itemId || 'custom',
      gift_name: itemName,
      gift_emoji: giftEmoji,
      credit_cost: amount,
      creator_share: creatorShare,
      created_at: nowIso,
    });

    const giftCommentDoc = await db.createDocument(DATABASE_ID, COL.LIVE_COMMENTS, ID.unique(), {
      live_id: liveId,
      user_id: session.authUser.$id,
      username: senderUsername,
      name: senderName,
      avatar: senderAvatar,
      content: `sent ${giftEmoji} ${itemName} (${amount} Credits)`,
      type: 'GIFT',
      is_pinned: false,
      is_deleted: false,
      created_at: nowIso,
    });

    const nextGiftsCount = Number(liveDoc.total_gifts || 0) + 1;
    const nextCreditsEarned = roundCredits(Number(liveDoc.total_credits_earned || 0) + creatorShare);

    // Update PK score if PK battle is active and not yet expired
    const pkActive =
      liveDoc.pk_status === 'ACTIVE' &&
      (!liveDoc.pk_ends_at || Date.parse(String(liveDoc.pk_ends_at)) > Date.now());
    const nextPkHostScore = pkActive ? roundCredits(Number(liveDoc.pk_host_score || 0) + amount) : liveDoc.pk_host_score;

    await db.updateDocument(DATABASE_ID, COL.LIVES, liveId, {
      total_gifts: nextGiftsCount,
      total_credits_earned: nextCreditsEarned,
      ...(pkActive ? { pk_host_score: nextPkHostScore } : {}),
    });

    if (pkActive && liveDoc.pk_partner_live_id) {
      await db.updateDocument(DATABASE_ID, COL.LIVES, liveDoc.pk_partner_live_id, {
        pk_partner_score: nextPkHostScore,
      }).catch(() => {});
    }

    await safeNotify({
      user_id: recipientId,
      from_user_id: session.authUser.$id,
      from_user_name: senderName,
      from_user_avatar: senderAvatar,
      type: 'GIFT',
      title: 'LIVE Gift Received',
      content: `${senderName} sent ${giftEmoji} ${itemName} during your LIVE (+${creatorShare} Credits after 20% fee).`,
      action_href: '/earnings',
    });

    return NextResponse.json({
      ok: true,
      senderNewBalance,
      creatorShare,
      platformFee,
      gift: liveGiftDoc,
      comment: giftCommentDoc,
    });
  } catch (err: any) {
    return NextResponse.json({ error: err?.message || 'LIVE gift transaction failed' }, { status: 500 });
  }
}
