import { Suspense } from 'react';
import LiveRoomClient from './_client';

export const dynamic = 'force-dynamic';

export default async function LiveRoomPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  return (
    <Suspense fallback={<div className="fixed inset-0 bg-[#06070c]" />}>
      <LiveRoomClient username={username} />
    </Suspense>
  );
}
