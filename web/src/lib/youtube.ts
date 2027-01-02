/**
 * YouTube チャンネル「AI日本の裏側」の動画のうち、お金・金融に関わるものを集める（ビルド時に実行）。
 *
 * - 公開RSS（直近15本）を取得し、金融の動画だけを拾う。
 * - RSS は古い動画が押し出されるため、一度拾った動画は残す:
 *     src/data/youtube-videos.json … リポジトリに入れる初期データ（手で追加・修正してよい）
 *     src/data/youtube-cache.json  … ビルドごとに書き出し、deploy-web.yml の actions/cache で引き継ぐ（コミット不要）
 * - 取得に失敗しても、上の二つだけでページは作れる（ビルドは止めない）。
 */
import fs from "node:fs";
import path from "node:path";
import seed from "@/data/youtube-videos.json";

export type FinanceVideo = {
  id: string;
  url: string;
  title: string;
  /** 「裏側紙芝居」などのシリーズ名（無ければ空） */
  series: string;
  /** 説明欄の冒頭から取った紹介文 */
  hook: string;
  /** 公開日 YYYY-MM-DD */
  published: string;
  /** 対応する記事の slug（無ければ null） */
  guide: string | null;
};

const CHANNEL_ID = "UCAuX-Wk4K0yh4GP6BDc79zQ";
export const CHANNEL_URL = "https://www.youtube.com/@AI%E6%97%A5%E6%9C%AC%E3%81%AE%E8%A3%8F%E5%81%B4";
const CACHE_PATH = path.join(process.cwd(), "src", "data", "youtube-cache.json");

/** お金・金融の動画とみなす言葉（題名と紹介文で判定） */
const FINANCE = /裏側紙芝居|お金|金融|株|証券|取引所|為替|相場|金利|日経平均|バブル|銀行|貨幣|小判|改鋳|両替|米市場|先物|恐慌|インフレ|デフレ|円安|円高|国債|財政/;

/** 動画 → 記事（上から順に最初に当たったもの） */
const GUIDE_RULES: [RegExp, string][] = [
  [/堂島|先物|米市場/, "dojima-rice-exchange"],
  [/渡来銭|宋銭|撰銭|永楽通宝/, "toraisen-chinese-coins"],
  [/徳政|棄捐|札差/, "tokusei-kienrei-debt-relief"],
  [/頼母子|無尽|相互銀行/, "tanomoshi-mujin-history"],
  [/藩札|山田方谷/, "hansatsu-domain-notes"],
  [/元禄|改鋳|荻原/, "genroku-recoinage"],
  [/三貨|両替|金流出|江戸は金/, "edo-ryogae-sanka"],
  [/渋沢|株式取引所/, "shibusawa-rongo-soroban"],
  [/金本位|円の誕生|新貨条例/, "meiji-yen-gold-standard"],
  [/高橋是清|昭和恐慌|金解禁/, "takahashi-showa-depression"],
  [/預金封鎖|新円|財産税/, "deposit-freeze-1946"],
  [/プラザ合意/, "plaza-accord-1985"],
  [/1997|山一|拓銀|金融危機/, "financial-crisis-1997"],
  [/ゼロ金利|量的緩和/, "zero-rate-qe-1999-2006"],
  [/1989|日経平均|バブル/, "bubble-history"],
];

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'");
const tag = (xml: string, name: string) =>
  decode((xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`)) || [])[1] || "").trim();

function cleanTitle(t: string) {
  let series = "";
  let title = t.replace(/#\S+/g, "").trim();
  const m = title.match(/【(裏側紙芝居)】/);
  if (m) {
    series = m[1];
    title = title.replace(m[0], "").replace(/^\s*[|｜]\s*|\s*[|｜]\s*$/g, "").trim();
  }
  return { title: title.replace(/\s{2,}/g, " "), series };
}

/** 説明欄の冒頭（「▼」「■」などの見出しより前）から、定型文でない最初の一文 */
function hookOf(desc: string) {
  for (const raw of desc.split(/\n+/)) {
    const s = raw.trim();
    if (!s) continue;
    if (/^[▼■━📚▶]/.test(s)) break;
    if (!/チャンネル登録|毎週|配信しています|^#|https?:\/\/|^※/.test(s)) return s;
  }
  return "";
}

export function guideFor(text: string): string | null {
  return GUIDE_RULES.find(([re]) => re.test(text))?.[1] ?? null;
}

async function fetchFromRss(): Promise<FinanceVideo[]> {
  const res = await fetch(`https://www.youtube.com/feeds/videos.xml?channel_id=${CHANNEL_ID}`, {
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`RSS ${res.status}`);
  const xml = await res.text();
  return xml
    .split("<entry>")
    .slice(1)
    .map((e) => {
      const id = tag(e, "yt:videoId");
      const url = (e.match(/<link rel="alternate" href="([^"]+)"/) || [])[1] || `https://www.youtube.com/watch?v=${id}`;
      const { title, series } = cleanTitle(tag(e, "title"));
      const hook = hookOf(tag(e, "media:description"));
      return { id, url, title, series, hook, published: tag(e, "published").slice(0, 10), guide: guideFor(`${title} ${hook}`) };
    })
    .filter((v) => v.id && FINANCE.test(`${v.series} ${v.title} ${v.hook}`));
}

function readCache(): FinanceVideo[] {
  try {
    return JSON.parse(fs.readFileSync(CACHE_PATH, "utf8"));
  } catch {
    return [];
  }
}

let memo: Promise<{ videos: FinanceVideo[]; live: boolean }> | null = null;

/** 金融の動画を新しい順に返す。live は RSS から最新を取れたかどうか */
export function loadFinanceVideos() {
  memo ??= (async () => {
    let fresh: FinanceVideo[] = [];
    let live = false;
    try {
      fresh = await fetchFromRss();
      live = true;
    } catch (e) {
      console.warn(`[youtube] RSS を取得できませんでした（保存済みの一覧で表示します）: ${(e as Error).message}`);
    }
    // 優先順位: RSS（最新の題名・説明） > キャッシュ > 初期データ
    const byId = new Map<string, FinanceVideo>();
    for (const v of [...(seed as FinanceVideo[]), ...readCache(), ...fresh]) byId.set(v.id, { ...byId.get(v.id), ...v });
    const videos = [...byId.values()].sort((a, b) => b.published.localeCompare(a.published));
    try {
      fs.writeFileSync(CACHE_PATH, JSON.stringify(videos, null, 2) + "\n", "utf8");
    } catch {
      /* 書き込めなくても表示には影響しない */
    }
    return { videos, live };
  })();
  return memo;
}

export const thumbnailOf = (id: string) => `https://i.ytimg.com/vi/${id}/hqdefault.jpg`;
