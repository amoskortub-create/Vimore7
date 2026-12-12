import { NextRequest, NextResponse } from 'next/server';
import { APPWRITE_ENDPOINT, APPWRITE_PROJECT_ID, isHttpsRequest } from '@/lib/server-helpers';
import { extractRequestSessionToken } from '@/lib/session';

export async function POST(req: NextRequest) {
  const token = extractRequestSessionToken(req);

  if (token) {
    try {
      await fetch(`${APPWRITE_ENDPOINT}/account/sessions/current`, {
        method: 'DELETE',
        headers: {
          'X-Appwrite-Project': APPWRITE_PROJECT_ID,
          'X-Appwrite-Session': token,
          Cookie: `a_session_${APPWRITE_PROJECT_ID}=${encodeURIComponent(token)}`,
        },
        cache: 'no-store',
      });
    } catch {
      // Ignore upstream errors during logout
    }
  }

  const response = NextResponse.json({ ok: true });
  response.cookies.set(`a_session_${APPWRITE_PROJECT_ID}`, '', {
    httpOnly: true,
    secure: isHttpsRequest(req),
    sameSite: 'lax',
    path: '/',
    maxAge: 0,
  });
  return response;
}
