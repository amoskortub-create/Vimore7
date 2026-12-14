import { NextRequest, NextResponse } from 'next/server';
import { getAdminDatabases } from '@/lib/appwrite-server';
import { listActiveVimoreGifs } from '@/lib/vimore-gifs-server';
import { VIMORE_GIFS, GIF_CATEGORIES } from '@/lib/vimore-gifs';

export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const category = (searchParams.get('category') || '').trim();
  const q = (searchParams.get('q') || '').trim().toLowerCase();

  let gifs = VIMORE_GIFS;
  let source: 'appwrite' | 'fallback' = 'fallback';

  try {
    const db = getAdminDatabases();
    gifs = await listActiveVimoreGifs(db);
    source = 'appwrite';
  } catch {
    gifs = VIMORE_GIFS;
  }

  let filtered = gifs.filter((g) => g.is_active !== false);
  if (category && category.toLowerCase() !== 'all') {
    filtered = filtered.filter((g) => g.category.toLowerCase() === category.toLowerCase());
  }
  if (q) {
    filtered = filtered.filter(
      (g) =>
        g.name.toLowerCase().includes(q) ||
        g.tags.toLowerCase().includes(q) ||
        g.category.toLowerCase().includes(q)
    );
  }

  return NextResponse.json(
    {
      ok: true,
      source,
      categories: GIF_CATEGORIES,
      total: filtered.length,
      gifs: filtered,
    },
    {
      headers: {
        'Cache-Control': 'public, max-age=300, stale-while-revalidate=3600',
      },
    }
  );
}
