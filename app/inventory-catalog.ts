export type BusinessType = "asobe" | "シルク";
export const businessTypes: BusinessType[] = ["asobe", "シルク"];
export const businessTypeLabel = (type: BusinessType) => type === "asobe" ? "asobe(野溝)" : "シルク(上土)";
export type Category = "消耗品" | "プリント備品" | "WS素材" | "ボディ素材";
export type CatalogItem = { name: string; category: Category | ""; businessType: BusinessType };

export const categories: Category[] = ["消耗品", "プリント備品", "WS素材", "ボディ素材"];

export const presets: Array<Omit<CatalogItem, "businessType"> & { reading: string }> = [
  { name: "ウェットティッシュ", category: "消耗品", reading: "うぇっとてぃっしゅ" },
  { name: "ペーパータオル", category: "消耗品", reading: "ぺーぱーたおる" },
  { name: "単４電池", category: "消耗品", reading: "たんよんでんち" },
  { name: "新聞紙", category: "消耗品", reading: "しんぶんし" },
  { name: "ガムテープ", category: "消耗品", reading: "がむてーぷ" },
  { name: "スポンジ", category: "消耗品", reading: "すぽんじ" },
  { name: "養生テープ", category: "消耗品", reading: "ようじょうてーぷ" },
  { name: "マスキングテープ", category: "消耗品", reading: "ますきんぐてーぷ" },
  { name: "燃えるゴミ袋", category: "消耗品", reading: "もえるごみぶくろ" },
  { name: "ゴム手袋", category: "消耗品", reading: "ごむてぶくろ" },
  { name: "コピー用紙(A4)", category: "消耗品", reading: "こぴーようしえーよん" },
  { name: "コピー用紙(A3)", category: "消耗品", reading: "こぴーようしえーさん" },
  { name: "版(BLUEMAX)", category: "プリント備品", reading: "はんぶるーまっくす" },
  { name: "OHPフィルム", category: "プリント備品", reading: "おーえいちぴーふぃるむ" },
  { name: "スプレーのり", category: "プリント備品", reading: "すぷれーのり" },
  { name: "ナイロンボンド", category: "プリント備品", reading: "ないろんぼんど" },
  { name: "プラスチゾル低粘剤", category: "プリント備品", reading: "ぷらすちぞるていねんざい" },
  { name: "乾燥遅効剤", category: "プリント備品", reading: "かんそうちこうざい" },
  { name: "プラスチゾルインクSO-Black", category: "プリント備品", reading: "ぷらすちぞるいんくえすおーぶらっく" },
  { name: "プラスチゾルインクSO-White", category: "プリント備品", reading: "ぷらすちぞるいんくえすおーほわいと" },
  { name: "プラスチゾルインクSO-Yellow", category: "プリント備品", reading: "ぷらすちぞるいんくえすおーいえろー" },
  { name: "プラスチゾルインクSO-Mid Green", category: "プリント備品", reading: "ぷらすちぞるいんくえすおーみっどぐりーん" },
  { name: "プラスチゾルインクSO-Purple", category: "プリント備品", reading: "ぷらすちぞるいんくえすおーぱーぷる" },
  { name: "プラスチゾルインクSO-Royal Blue", category: "プリント備品", reading: "ぷらすちぞるいんくえすおーろいやるぶるー" },
  { name: "プラスチゾルインクSO-Super Red", category: "プリント備品", reading: "ぷらすちぞるいんくえすおーすーぱーれっど" },
  { name: "プラスチゾルインクFL-Orange", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるおれんじ" },
  { name: "プラスチゾルインクFL-Purple", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるぱーぷる" },
  { name: "プラスチゾルインクFL-Yellow", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるいえろー" },
  { name: "プラスチゾルインクFL-Pink", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるぴんく" },
  { name: "プラスチゾルインクFL-Green", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるぐりーん" },
  { name: "プラスチゾルインクFL-Blue", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるぶるー" },
  { name: "プラスチゾルインクFL-Red", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるれっど" },
  { name: "プラスチゾルインクFL-Magenta", category: "プリント備品", reading: "ぷらすちぞるいんくえふえるまぜんた" },
  { name: "プラスチゾルインクSH-Silver", category: "プリント備品", reading: "ぷらすちぞるいんくえすえいちしるばー" },
  { name: "プラスチゾルインクSH-Gold", category: "プリント備品", reading: "ぷらすちぞるいんくえすえいちごーるど" },
  { name: "パフインク", category: "プリント備品", reading: "ぱふいんく" },
  { name: "巾着", category: "WS素材", reading: "きんちゃく" },
  { name: "トートバッグ", category: "WS素材", reading: "とーとばっぐ" },
  { name: "5001-01", category: "ボディ素材", reading: "5001-01" },
];

// These former preset choices were replaced. Existing dated inventory remains visible.
export const retiredPresetNames = new Set(["燃えるごみ袋", "水性インク", "油性インク", "版"]);

const presetCategory = new Map(presets.map(item => [item.name, item.category]));

export function categoryFor(name: string, storedCategory: string): Category | "" {
  if (storedCategory === "シルク関連部品") return "プリント備品";
  if (storedCategory === "WS素材(野溝)") return "WS素材";
  if (categories.includes(storedCategory as Category)) return storedCategory as Category;
  return presetCategory.get(name) ?? "";
}

export function businessFor(storedBusiness: string): BusinessType {
  return storedBusiness === "asobe" ? "asobe" : "シルク";
}
