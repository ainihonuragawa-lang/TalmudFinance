// タルムードの教え - データ型とロジック
// モノリポ構成: Android 版のアセット（app/src/main/assets/talmud_teachings.json）を
// ビルド時に直接読み込む。教えJSON は1箇所のみで管理される。

export interface TalmudTeaching {
  id: number;
  teaching: string;
  source: string;
  lesson: string;
  financial_interpretation: string;
}

export interface TalmudCollection {
  version: number;
  note: string;
  teachings: TalmudTeaching[];
}

/**
 * サイトでは掲載しない教え。出典が「伝統的格言」「タルムード（趣旨）」などで、
 * 原典の箇所を示せないものと、示した箇所の原文から文言が離れすぎているもの（23・75・86）。JSON は Android 版と共用のため、変更せずにここで外す。
 */
const UNSOURCED_IDS = new Set([
  16, 18, 19, 21, 22, 23, 24, 25, 26, 27, 29, 30, 32, 36, 37, 42, 44, 46, 50, 73, 74, 75, 76,
  77, 78, 80, 82, 83, 85, 86, 87, 88, 89, 90, 92, 93, 95, 96, 98, 99, 100,
]);

/**
 * サイト用に差し替える解説。投資の実行を促す表現や、根拠のない断定、
 * 計算の前提が誤っているものを、編集方針（投資を勧めない）に合わせて書き直したもの。
 */
const INTERPRETATION_OVERRIDES: Record<number, string> = {
  6: "一夜で2倍になりうる方法は、一夜で半分になりうる方法でもある。仮に年率10%の複利が20年続いたとすると、元本は約6.7倍になる（計算例であり、実際の利回りは一定ではない）。増え方の速さより、続けられるかどうかに目を向けたい。",
  17: "知識を集めるだけで記録も振り返りもしなければ、学びは定着しにくい。市場を見て気づいたことを一行書き留める、分からない言葉を一つ調べる。お金を動かさなくてもできる小さな行動が、理解を確かなものにする。",
  34: "借入の利息は決まった額で確実に出ていくが、投資の成果は不確かで、約束されていない。何に投資するかを考える前に、自分の負債の金利と残高を確かめておくと、家計全体のリスクが見えやすくなる。",
  39: "数を増やすほど、一つひとつに目を配る時間は減っていく。分散には値動きの偏りをならす働きがある一方で、中身を理解しないまま数だけを増やしても安心にはつながりにくい。自分が把握できる範囲を知っておきたい。",
  40: "学び始めは、知らない言葉が多く、いちばん負担が重い。最初から全体を理解しようとせず、一つの指標の意味を調べるところから始めると、次の言葉が少しずつ読めるようになる。",
  41: "うまくいっている時ほど、欲が判断を曇らせやすい。どこまでで十分とするかを落ち着いている時に決めて書いておくと、気持ちが高ぶった日に立ち返る基準になる。",
  56: "若さにも、年齢を重ねた経験にも、それぞれの強みがある。引き受けられるリスクの大きさは、年齢だけでなく、収入、家族の状況、お金を使う時期によって変わる。同じ人でも、時期が変われば見直しが必要になる。",
  57: "皆が買っているから買う、皆が売っているから売るという判断には、自分の理由がない。かといって、逆を行けば正しいわけでもない。多数と同じか違うかではなく、自分の根拠を言葉にできるかを確かめたい。",
  72: "本で読んだ知識は、自分で確かめて初めて身につくことがある。過去の相場の出来事をたどり、その時の自分ならどう感じたかを書いてみるだけでも、理論と実感の距離は縮まる。",
};

/** 出典から文献の種類を返す。聖書の言葉を「タルムード」と呼ばないための表示用。 */
export function getSourceKind(source: string): string {
  if (/^(ババ・|タミッド|タアニート|エルヴィン|ベラホート)/.test(source)) return "タルムード";
  if (/^ピルケイ・アボット/.test(source)) return "ミシュナー";
  if (/^(コヘレト・ラバ|ラシ|アヴォット・デラビ・ナタン)/.test(source)) return "ラビ文献";
  if (/^(箴言|コヘレト|レビ記|出エジプト記|申命記)/.test(source)) return "ヘブライ語聖書";
  throw new Error(`出典の種類を判定できません: ${source}`);
}

/**
 * ビルド時に Android アセットの教えJSONを読み込む。
 * Astro は web/ 配下で実行されるため、相対パスは ../app/...
 */
export async function loadTeachings(): Promise<TalmudCollection> {
  const fs = await import("node:fs/promises");
  const path = await import("node:path");
  const filePath = path.resolve("../app/src/main/assets/talmud_teachings.json");
  const text = await fs.readFile(filePath, "utf-8");
  const collection = JSON.parse(text) as TalmudCollection;
  return {
    ...collection,
    teachings: collection.teachings
      .filter((t) => !UNSOURCED_IDS.has(t.id))
      .map((t) => ({
        ...t,
        financial_interpretation:
          INTERPRETATION_OVERRIDES[t.id] ?? t.financial_interpretation,
      })),
  };
}

/** 日本時間の日付から決定論的に「今日の教え」を返す（掲載件数が違うため Android 版とは別の教えになる） */
export function getTodaysTeaching(
  teachings: TalmudTeaching[],
  date: Date = new Date(),
): TalmudTeaching {
  if (teachings.length === 0) {
    throw new Error("teachings is empty");
  }
  const epochDay = Math.floor((date.getTime() + 9 * 3600000) / 86400000);
  const idx = ((epochDay % teachings.length) + teachings.length) %
    teachings.length;
  return teachings[idx]!;
}
