import LiveRoomClient from './_client';

export const dynamic = 'force-dynamic';

export default async function LiveRoomPage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  return <LiveRoomClient username={username} />;
}
