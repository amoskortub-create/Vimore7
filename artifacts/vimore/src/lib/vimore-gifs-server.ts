import 'server-only';
import { Databases, Permission, Query, Role } from 'node-appwrite';
import { COL } from '@/lib/appwrite';
import { DATABASE_ID } from '@/lib/appwrite-server';
import { VIMORE_GIFS, type VimoreGifItem, type GifCategory, GIF_CATEGORIES } from '@/lib/vimore-gifs';

let gifsReadyPromise: Promise<boolean> | null = null;

function normalizeCategory(raw: unknown): GifCategory {
  const s = String(raw || '').trim();
  if ((GIF_CATEGORIES as readonly string[]).includes(s)) return s as GifCategory;
  if (s.toLowerCase() === 'vimore/money') return 'ViMore';
  return 'Trending';
}

export async function ensureVimoreGifsSchemaAndSeed(db: Databases): Promise<boolean> {
  if (gifsReadyPromise) {
    return gifsReadyPromise;
  }

  gifsReadyPromise = (async () => {
    try {
      let createdNew = false;
      try {
        await db.getCollection(DATABASE_ID, COL.VIMORE_GIFS);
      } catch (err: any) {
        if (err?.code !== 404) throw err;
        await db.createCollection(
          DATABASE_ID,
          COL.VIMORE_GIFS,
          'ViMore GIFs',
          [Permission.read(Role.any())],
          false,
          true
        );
        createdNew = true;
      }

      const col = await db.getCollection(DATABASE_ID, COL.VIMORE_GIFS);
      const existingAttrs = new Set((col.attributes || []).map((a: any) => a.key));

      const attrCreators: Array<[string, () => Promise<unknown>]> = [
        ['name', () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_GIFS, 'name', 128, true)],
        ['category', () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_GIFS, 'category', 64, true)],
        ['file_url', () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_GIFS, 'file_url', 1000, true)],
        ['tags', () => db.createStringAttribute(DATABASE_ID, COL.VIMORE_GIFS, 'tags', 500, false, '')],
        ['is_active', () => db.createBooleanAttribute(DATABASE_ID, COL.VIMORE_GIFS, 'is_active', false, true)],
        ['order', () => db.createIntegerAttribute(DATABASE_ID, COL.VIMORE_GIFS, 'order', false, 0, 100000, 0)],
      ];

      let addedAttr = false;
      for (const [key, create] of attrCreators) {
        if (!existingAttrs.has(key)) {
          try {
            await create();
            addedAttr = true;
          } catch (e: any) {
            if (e?.code !== 409) throw e;
          }
        }
      }

      if (createdNew || addedAttr) {
        const deadline = Date.now() + 30_000;
        while (Date.now() < deadline) {
          const freshCol = await db.getCollection(DATABASE_ID, COL.VIMORE_GIFS);
          const allReady = (freshCol.attributes || []).every((a: any) => a.status === 'available');
          if (allReady) break;
          await new Promise((r) => setTimeout(r, 500));
        }

        const existingIndexes = new Set((col.indexes || []).map((idx: any) => idx.key));
        const indexes: Array<[string, any, string[], string[]]> = [
          ['idx_category_order', 'key', ['category', 'order'], ['ASC', 'ASC']],
          ['idx_name_unique', 'unique', ['name'], ['ASC']],
          ['idx_is_active', 'key', ['is_active'], ['ASC']],
        ];
        for (const [key, type, attrs, orders] of indexes) {
          if (!existingIndexes.has(key)) {
            try {
              await db.createIndex(DATABASE_ID, COL.VIMORE_GIFS, key, type, attrs, orders);
            } catch {
              // ignore duplicate index
            }
          }
        }
      }

      // Seed missing GIF documents idempotently
      const existingDocs = await db.listDocuments(DATABASE_ID, COL.VIMORE_GIFS, [Query.limit(200)]);
      const byName = new Map<string, any>();
      for (const doc of existingDocs.documents) {
        byName.set(String(doc.name), doc);
      }

      for (const gif of VIMORE_GIFS) {
        const docId = `gif_${String(gif.order).padStart(3, '0')}`;
        const existing = byName.get(gif.name);
        if (!existing) {
          try {
            await db.createDocument(DATABASE_ID, COL.VIMORE_GIFS, docId, {
              name: gif.name,
              category: gif.category,
              file_url: gif.file_url,
              tags: gif.tags,
              is_active: gif.is_active,
              order: gif.order,
            });
          } catch (e: any) {
            if (e?.code !== 409) throw e;
          }
        }
      }

      return true;
    } catch (err) {
      gifsReadyPromise = null;
      console.error('[vimore_gifs] ensure schema/seed error:', err);
      return false;
    }
  })();

  return gifsReadyPromise;
}

export async function listActiveVimoreGifs(db: Databases): Promise<VimoreGifItem[]> {
  await ensureVimoreGifsSchemaAndSeed(db);
  try {
    const res = await db.listDocuments(DATABASE_ID, COL.VIMORE_GIFS, [
      Query.equal('is_active', true),
      Query.orderAsc('order'),
      Query.limit(200),
    ]);
    if (!res.documents.length) return VIMORE_GIFS;
    return res.documents.map((doc: any) => ({
      $id: doc.$id,
      name: String(doc.name),
      category: normalizeCategory(doc.category),
      file_url: String(doc.file_url),
      tags: String(doc.tags || ''),
      is_active: doc.is_active !== false,
      order: Number(doc.order || 0),
    }));
  } catch {
    return VIMORE_GIFS;
  }
}
