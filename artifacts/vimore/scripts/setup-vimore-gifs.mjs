import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Client, Databases, Permission, Query, Role } from 'node-appwrite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function loadEnvLocal() {
  const envPath = path.resolve(__dirname, '..', '.env.local');
  if (!fs.existsSync(envPath)) return;
  const content = fs.readFileSync(envPath, 'utf8');
  for (const line of content.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq === -1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim().replace(/^["']|["']$/g, '');
    if (!process.env[key]) process.env[key] = val;
  }
}

loadEnvLocal();

const endpoint = (process.env.NEXT_PUBLIC_APPWRITE_ENDPOINT || 'https://appwrite.mediatechliberia.online/v1').replace(/\/$/, '');
const projectId = process.env.NEXT_PUBLIC_APPWRITE_PROJECT_ID || 'vimore123';
const databaseId = process.env.APPWRITE_DATABASE_ID || process.env.NEXT_PUBLIC_APPWRITE_DATABASE_ID || 'vimoreprod';
const apiKey = process.env.APPWRITE_API_KEY;

if (!apiKey) {
  console.error('APPWRITE_API_KEY is required');
  process.exit(1);
}

const COLLECTION_ID = 'vimore_gifs';
const driveUrl = (id) => `https://drive.google.com/uc?export=view&id=${id}`;

const VIMORE_GIFS = [
  ['like.gif', 'Trending', driveUrl('1vbUoGHpcq6Rh12vPEI7GvlmZd_Ac_qrq'), 'like thumbs up approve good nice yes trending', 1],
  ['love.gif', 'Trending', driveUrl('1Fs4IZhtpZ4r62Htve7m1HHWanah4z2KO'), 'love heart romance crush adore affection trending', 2],
  ['laugh.gif', 'Trending', driveUrl('1Wcl4uqhWQXZJnGgp1bJnNGPZV4QBQYSy'), 'laugh haha lol funny lmao comedy trending', 3],
  ['fire.gif', 'Trending', driveUrl('1ldKOB7AD2K7qlqNutzFMtn964bbpbIFh'), 'fire lit flame hot burn amazing hype trending', 4],
  ['party.gif', 'Trending', driveUrl('1MzA7EGtiKlytZPg5JXhydJOZxu5VdIfU'), 'party celebrate confetti turn up vibe trending', 5],
  ['crown.gif', 'Trending', driveUrl('1yPyPbK5SLK6xpezg33L2s-PWEcX_ZKzZ'), 'crown king queen royalty boss vip winner trending', 6],
  ['24_wow.gif', 'Reactions', driveUrl('1CZrFa_9KTH-30m0906NB-ccbvKDV-qKw'), 'wow amazed shocked omg surprise reaction', 7],
  ['10_angry.gif', 'Reactions', driveUrl('1rSV5-fcW6Rlq-IIeRjdUE3Tgzebv9Q0u'), 'angry mad vex upset annoyed reaction', 8],
  ['11_clap.gif', 'Reactions', driveUrl('1TPOhTMRP03EtPzyKWwvkFa-w9F6xgZOP'), 'clap applause bravo congrats well done reaction', 9],
  ['12_thanks.gif', 'Reactions', driveUrl('1En-HynDKdoHVc5TYjU3qv-epOPmNjr6S'), 'thanks thank you grateful appreciate reaction', 10],
  ['13_yes.gif', 'Chat', driveUrl('1zMAodZgPCamOPgGxu6bH81wrdn5rvake'), 'yes yeah yep sure okay agree chat', 11],
  ['14_no.gif', 'Chat', driveUrl('1QhwbMYydRdKD7JTiccC2sEtdXOYqvCZ0'), 'no nope nah never disagree chat', 12],
  ['15_please.gif', 'Chat', driveUrl('1Mo8Vq7haPTXwpNks9rrP1Fo0g9uRRCf1'), 'please pls kindly beg ask chat', 13],
  ['19_welcome.gif', 'Chat', driveUrl('1JPWGFFw44WkrAnitgVtZ3y3pxzFZqloI'), 'welcome hello greet enter chat', 14],
  ['26_follow.gif', 'Chat', driveUrl('1-Ea1mEaptwWcCA3QQqTOraB3mam9AP3t'), 'follow subscribe connect friend chat', 15],
  ['27_comment.gif', 'Chat', driveUrl('13PXTzjbsvK5SlxPMTx605HQT4dQviLkd'), 'comment reply talk message chat', 16],
  ['28_share.gif', 'Chat', driveUrl('1k9Xyd1N3ISiLllJVBT5Xh6BTDCjTpi3F'), 'share repost spread forward chat', 17],
  ['45_like_back.gif', 'Chat', driveUrl('12B3aBXRpBljP_Cp0T53YGnnHhO0Rbcv8'), 'like back follow back mutual support chat', 18],
  ['41_thinking.gif', 'Chat', driveUrl('18boIfbm3WI0ssZ2HktUHFqBRYw7YPNpv'), 'thinking hmm wonder consider curious chat', 19],
  ['liberia.gif', 'Liberia', driveUrl('1Csmnnrkl4cog1MuCkvFEYb9lizpnbssP'), 'liberia flag monrovia lone star 231 mama liberia', 20],
  ['48_na_true.gif', 'Liberia', driveUrl('15A5tdxufDE5EJgLa5hV-DKobaNCbTwDI'), 'na true facts real talk liberia slang', 21],
  ['49_ehn.gif', 'Liberia', driveUrl('1mS7eUUs0eTYpQAe_OOd3CVXb2RXUmdR5'), 'ehn really what liberia expression slang', 22],
  ['43_you_sabi.gif', 'Liberia', driveUrl('1U7Kgx6AB40L13de4Vhv4pyBB6osjpwwT'), 'you sabi smart know pro liberia slang', 23],
  ['42_wahala.gif', 'Liberia', driveUrl('1encCZZC7NFIlC5oOjwxMaNXZzv3d_oFe'), 'wahala trouble drama problem liberia slang', 24],
  ['47_abeg.gif', 'Liberia', driveUrl('1z1yUO5d4QObDsZHeJtUn4JsA3QwpIkNY'), 'abeg please excuse me liberia slang', 25],
  ['38_county.gif', 'Liberia', driveUrl('1RgZHW4R38b4thR3jgLGs85335QKOfepV'), 'county montserrado nimba bong grand bassa liberia', 26],
  ['44_goal.gif', 'Liberia', driveUrl('12mgAU68xEZ3bZGR9lRnFU-BZqm-sdPYZ'), 'goal score football soccer win liberia', 27],
  ['23_football.gif', 'Liberia', driveUrl('1bJrfzvBL46KT9j1sJ_1UU1HtuLDxbhQ9'), 'football soccer lone star match sport liberia', 28],
  ['50_vimore_heart.gif', 'ViMore', driveUrl('1LNpa9wh8Au2Bv_xtVIT_18GDJbxfZxkD'), 'vimore heart purple love platform community', 29],
  ['music.gif', 'ViMore', driveUrl('1llx8P9TaubLQjlrGN-krxsLolNs8WxPU'), 'music beat song audio rhythm vimore', 30],
  ['20_money.gif', 'ViMore', driveUrl('16tZGRuZIMBzrVhgVOHsrH95OrQPD3S-q'), 'money cash dollar ld earn rich vimore', 31],
  ['37_momo.gif', 'ViMore', driveUrl('1G2mulRPyTeoAiBJkVgPXirkN_dl7h5FL'), 'momo mtn mobile money payment cashout vimore', 32],
  ['25_credits.gif', 'ViMore', driveUrl('1CTdmsj42-nnsBpmgya2mzVbKICzTGQGO'), 'credits coins vault topup reward vimore', 33],
  ['21_gift.gif', 'ViMore', driveUrl('1SSUSIW_NCq-UNF9LwRPiojtTPx6nVHt-'), 'gift present surprise reward creator vimore', 34],
  ['36_trophy.gif', 'ViMore', driveUrl('1Tz7q7M5sKiQdhqMsT3iqsc6SyNlvp9HM'), 'trophy champion win award creator vimore', 35],
  ['40_rocket.gif', 'ViMore', driveUrl('1L07vmN321Y5cTOJ-SWD9SHec_c4MliXe'), 'rocket boost launch moon fast vimore', 36],
  ['39_2027.gif', 'ViMore', driveUrl('1YDghrT1iQF-sTBMcYiX7t9zmU4wEdQbu'), '2027 future vision year vimore', 37],
  ['22_hug.gif', 'Feelings', driveUrl('1_OyHJRm4M7bKIByHO12-NaWU03D9UcUe'), 'hug embrace care comfort feelings', 38],
  ['29_miss_you.gif', 'Feelings', driveUrl('1eZFfHpc9kbt1DI8jU6VUakfXUMsakxi8'), 'miss you love thinking of you feelings', 39],
  ['30_sorry.gif', 'Feelings', driveUrl('1KLQC8iy_n3iK6t464WxAVNG7bpuSNsCt'), 'sorry apologize forgive me feelings', 40],
  ['31_god_bless.gif', 'Feelings', driveUrl('1mDd6IVtVFY-dBzs6EjAqVKBEKLHvlW2X'), 'god bless amen pray grace feelings', 41],
  ['32_chill.gif', 'Feelings', driveUrl('1Yn0t9DfKx4kS9xtfBecUgXUEQMvgpyWn'), 'chill relax cool calm vibe feelings', 42],
  ['33_sleep.gif', 'Feelings', driveUrl('1K-V8HFN0wKoKjDwRANF7pMc5Iyy5cOz1'), 'sleep tired sleepy nap bed feelings', 43],
  ['34_hungry.gif', 'Feelings', driveUrl('1aLn3yDD3bwvWJGuu39bn9IV2kA97KSC8'), 'hungry food eat starving chop feelings', 44],
  ['35_dance.gif', 'Feelings', driveUrl('1mR6Fe2_P1eujkoy7MsDZDgmf7Ox-OSR5'), 'dance party move happy groove feelings', 45],
  ['46_begging.gif', 'Feelings', driveUrl('1RbNPiYvKPRHZ4lR16IW7jw1ND1rvLH-I'), 'begging please puppy eyes ask feelings', 46],
  ['16_good_morning.gif', 'Greetings', driveUrl('1x0Oqb4O-BJy-KMx0PMtB0JMJmUB6pDtl'), 'good morning gm sunrise greetings', 47],
  ['17_good_night.gif', 'Greetings', driveUrl('1Kzjd3LiT298pEGt54TnOUSiRb8SWxwLG'), 'good night gn sweet dreams moon greetings', 48],
  ['18_birthday.gif', 'Greetings', driveUrl('1akN4s_Du41CH6Z2dPKikprdtU1ftXM0Z'), 'happy birthday cake celebrate bday greetings', 49],
];

const client = new Client().setEndpoint(endpoint).setProject(projectId).setKey(apiKey);
const db = new Databases(client);

async function run() {
  try {
    await db.getCollection(databaseId, COLLECTION_ID);
    console.log('Collection vimore_gifs already exists');
  } catch (err) {
    if (err?.code !== 404) throw err;
    await db.createCollection(databaseId, COLLECTION_ID, 'ViMore GIFs', [Permission.read(Role.any())], false, true);
    console.log('Created collection vimore_gifs');
  }

  const col = await db.getCollection(databaseId, COLLECTION_ID);
  const existingAttrs = new Set((col.attributes || []).map((a) => a.key));
  const attrs = [
    ['name', () => db.createStringAttribute(databaseId, COLLECTION_ID, 'name', 128, true)],
    ['category', () => db.createStringAttribute(databaseId, COLLECTION_ID, 'category', 64, true)],
    ['file_url', () => db.createStringAttribute(databaseId, COLLECTION_ID, 'file_url', 1000, true)],
    ['tags', () => db.createStringAttribute(databaseId, COLLECTION_ID, 'tags', 500, false, '')],
    ['is_active', () => db.createBooleanAttribute(databaseId, COLLECTION_ID, 'is_active', false, true)],
    ['order', () => db.createIntegerAttribute(databaseId, COLLECTION_ID, 'order', false, 0, 100000, 0)],
  ];
  for (const [key, create] of attrs) {
    if (!existingAttrs.has(key)) {
      await create();
      console.log('Created attribute:', key);
    }
  }

  const deadline = Date.now() + 30000;
  while (Date.now() < deadline) {
    const fresh = await db.getCollection(databaseId, COLLECTION_ID);
    if ((fresh.attributes || []).every((a) => a.status === 'available')) break;
    await new Promise((r) => setTimeout(r, 800));
  }

  const freshCol = await db.getCollection(databaseId, COLLECTION_ID);
  const existingIdx = new Set((freshCol.indexes || []).map((i) => i.key));
  for (const [key, type, fields, orders] of [
    ['idx_category_order', 'key', ['category', 'order'], ['ASC', 'ASC']],
    ['idx_name_unique', 'unique', ['name'], ['ASC']],
    ['idx_is_active', 'key', ['is_active'], ['ASC']],
  ]) {
    if (!existingIdx.has(key)) {
      await db.createIndex(databaseId, COLLECTION_ID, key, type, fields, orders);
      console.log('Created index:', key);
    }
  }

  const existingDocs = await db.listDocuments(databaseId, COLLECTION_ID, [Query.limit(200)]);
  const seen = new Set(existingDocs.documents.map((d) => d.name));
  let inserted = 0;
  for (const [name, category, file_url, tags, order] of VIMORE_GIFS) {
    if (seen.has(name)) continue;
    await db.createDocument(databaseId, COLLECTION_ID, `gif_${String(order).padStart(3, '0')}`, {
      name,
      category,
      file_url,
      tags,
      is_active: true,
      order,
    });
    inserted++;
  }
  console.log(`Seed complete: inserted ${inserted}, total ${VIMORE_GIFS.length}`);
}

run().catch((err) => {
  console.error(err);
  process.exit(1);
});
