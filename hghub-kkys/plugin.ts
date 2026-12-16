/* 可可影视 (kkys14.com) -> MyDouyin moejs 插件
 * 站点特性:
 *  - 前置 cdndefend JS 挑战: 首页返回 SHA1 nonce 挑战页, 需纯 JS 求解后带 Cookie 访问
 *  - 列表/翻页: /show/{channelId}------{page}.html, 服务端渲染, 正则解析
 *  - 详情: /detail/{id}.html, 分集在 .episode-list 块, 播放页 /play/{vod}-{src}-{ep}.html
 *  - 取流: 播放页内嵌真实 m3u8
 *  - 搜索: /search?k={kw}&t={静态签名}
 * 分类整合: 5 个频道(电影/连续剧/动漫/综艺纪录/短剧)合并为单一分类, 按页轮转。
 */
declare const host: {
  config(): { baseUrl: string; proxyUrl: string; direct: boolean };
  kvGet(key: string): string | undefined;
  kvSet(key: string, value: string | null | undefined): void;
};

const BASE = "https://www.kkys14.com";
/* 站点静态资源域名: /vod1/... 封面/上传图必须拼到这里, 拼主站会 403 */
const RES_BASE = "https://vres.jzxjlj.com";
const SEARCH_T = "XSx0tVEDs+kyhzlGY9Xe8w==";
const CHANNELS = [
  { id: 1, label: "电影" },
  { id: 2, label: "连续剧" },
  { id: 3, label: "动漫" },
  { id: 4, label: "综艺纪录" },
  { id: 6, label: "短剧" },
];
/* 次级导航（非频道, 独立页面结构）*/
const EXTRA_NAV = [
  { id: "new", label: "今日更新", path: "/label/new.html" },
  { id: "topic", label: "推荐专题", path: "/topic/home.html" },
  { id: "ranking", label: "排行榜", path: "/ranking/index.html" },
];
const PAGE_SIZE = 18;

/* ---------- 每个频道自己的筛选面板(照站点各库真实选项) ----------
 * 关键: 官方 ChannelSpec 支持 filters 字段, 必须按频道下发,
 * 不能只放 manifest 顶层 catalogFilters —— 否则每个频道看到的都一样。 */
function opts(list: string[]): any[] {
  return list.map(function (v) { return { value: v, label: v }; });
}
const ALL_OPT = [{ value: "", label: "全部" }];
const SORT_OPTS = [
  { value: "1", label: "综合" }, { value: "2", label: "最新" },
  { value: "3", label: "最热" }, { value: "4", label: "评分" },
];
const YEAR_OPTS = ALL_OPT.concat(opts([
  "2026", "2025", "2024", "2023", "2022", "2021", "2020",
  "10年代", "00年代", "90年代", "80年代", "更早",
]));
const LANG_OPTS = ALL_OPT.concat(opts(["国语", "粤语", "英语", "日语", "韩语", "法语", "其他"]));

const LANG_ALL = ["国语", "粤语", "英语", "日语", "韩语", "法语", "其他"];
function filterSet(genres: string[], areas: string[]): any[] {
  return [
    { key: "genre", label: "类型", options: ALL_OPT.concat(opts(genres)) },
    { key: "area", label: "地区", options: ALL_OPT.concat(opts(areas)) },
    { key: "lang", label: "语言", options: ALL_OPT.concat(opts(LANG_ALL)) },
    { key: "year", label: "年份", options: YEAR_OPTS },
    { key: "sort", label: "排序", options: SORT_OPTS },
  ];
}

/* 各频道筛选集: 严格照站点对应库的下拉项, 类型/地区各库不同 */
const FILTERS_BY_CHANNEL: any = {
  "1": filterSet(
    ["爱情", "喜剧", "动作", "恐怖", "惊悚", "犯罪", "科幻", "悬疑", "奇幻", "冒险", "战争",
     "历史", "古装", "家庭", "传记", "武侠", "歌舞", "短片", "动画", "儿童", "职场"],
    ["大陆", "香港", "台湾", "美国", "日本", "韩国", "英国", "法国", "德国", "泰国", "印度",
     "丹麦", "瑞典", "巴西", "加拿大", "俄罗斯", "意大利", "比利时", "爱尔兰", "西班牙", "澳大利亚", "其他"]),
  "2": filterSet(
    ["剧情", "爱情", "喜剧", "犯罪", "悬疑", "惊悚", "动作", "家庭", "奇幻", "科幻",
     "战争", "武侠", "恐怖", "冒险", "都市"],
    ["大陆", "香港", "韩国", "美国", "日本", "法国", "英国", "德国", "台湾", "泰国", "印度", "其他"]),
  /* 动漫/综艺/短剧按站点同类维度给全集, 频道页只展示有效项 */
  "3": filterSet(["动画", "动漫", "热血", "冒险", "搞笑", "科幻", "奇幻", "魔法", "少女", "治愈", "运动", "亲子"],
                 ["大陆", "日本", "韩国", "美国", "欧洲", "其他"]),
  "4": filterSet(["综艺", "纪录", "真人秀", "脱口秀", "访谈", "音乐", "舞蹈", "美食", "旅游", "纪实"],
                 ["大陆", "香港", "台湾", "韩国", "日本", "美国", "英国", "其他"]),
  "6": filterSet(["爱情", "逆袭", "复仇", "甜宠", "虐心", "悬疑", "喜剧", "古装", "都市", "穿越"],
                 ["大陆", "韩国", "其他"]),
};

function str(v: any): string {
  return v == null ? "" : String(v);
}

/* ---------------- SHA1 (纯 JS, goja 无 crypto.subtle) ---------------- */
function sha1Bytes(msg: string): Uint8Array {
  const bytes: number[] = [];
  for (let i = 0; i < msg.length; i++) {
    let c = msg.charCodeAt(i);
    if (c < 0x80) bytes.push(c);
    else if (c < 0x800) bytes.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else bytes.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  const ml = bytes.length;
  bytes.push(0x80);
  while (bytes.length % 64 !== 56) bytes.push(0);
  const bits = ml * 8;
  for (let i = 7; i >= 0; i--) bytes.push(Math.floor(bits / Math.pow(2, i * 8)) & 0xff);

  const H = [0x67452301, 0xefcdab89, 0x98badcfe, 0x10325476, 0xc3d2e1f0];
  const K = [
    0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6,
    0x5a827999, 0x6ed9eba1, 0x8f1bbcdc, 0xca62c1d6,
  ];
  const W = new Array(80);
  const rotl = (x: number, n: number) => (x << n) | (x >>> (32 - n));
  for (let off = 0; off < bytes.length; off += 64) {
    for (let t = 0; t < 16; t++) {
      W[t] = (bytes[off + t * 4] << 24) | (bytes[off + t * 4 + 1] << 16) |
        (bytes[off + t * 4 + 2] << 8) | bytes[off + t * 4 + 3];
    }
    for (let t = 16; t < 80; t++) {
      W[t] = rotl(W[t - 3] ^ W[t - 8] ^ W[t - 14] ^ W[t - 16], 1);
    }
    let [a, b, c, d, e] = H;
    for (let t = 0; t < 80; t++) {
      let f: number, k: number;
      if (t < 20) { f = (b & c) | (~b & d); k = K[0]; }
      else if (t < 40) { f = b ^ c ^ d; k = K[1]; }
      else if (t < 60) { f = (b & c) | (b & d) | (c & d); k = K[2]; }
      else { f = b ^ c ^ d; k = K[3]; }
      const tmp = (rotl(a, 5) + f + e + k + W[t]) | 0;
      e = d; d = c; c = rotl(b, 30); b = a; a = tmp;
    }
    H[0] = (H[0] + a) | 0; H[1] = (H[1] + b) | 0; H[2] = (H[2] + c) | 0;
    H[3] = (H[3] + d) | 0; H[4] = (H[4] + e) | 0;
  }
  const out = new Uint8Array(20);
  for (let i = 0; i < 5; i++) {
    out[i * 4] = (H[i] >>> 24) & 0xff;
    out[i * 4 + 1] = (H[i] >>> 16) & 0xff;
    out[i * 4 + 2] = (H[i] >>> 8) & 0xff;
    out[i * 4 + 3] = H[i] & 0xff;
  }
  return out;
}

/* ---------------- cdndefend 挑战求解 ---------------- */
function solveChallenge(html: string): string | null {
  const m = html.match(/a0_0x2a54=\[([^\]]+)\]/);
  if (!m) return null;
  let arr: string[];
  try { arr = eval("[" + m[1] + "]"); } catch (_) { return null; }
  if (!arr || arr.length < 3) return null;
  // 数组旋转 0x178 次
  let n = 0x178 % arr.length;
  const a2 = arr.slice();
  for (let i = 0; i < n; i++) a2.push(a2.shift() as string);
  const c = a2[2];
  const name = a2[0];
  if (!c || !name || !/^[0-9a-fA-F]/.test(c)) return null;
  const n1 = parseInt("0x" + c.charAt(0), 16);
  if (n1 < 0 || n1 > 18) return null;
  for (let i = 0; i < 2000000; i++) {
    const h = sha1Bytes(c + i);
    if (h[n1] === 0xb0 && h[n1 + 1] === 0x0b) return name + c + i;
  }
  return null;
}

let cookieCache: string | null = null;
let cookiePromise: Promise<string> | null = null;
let lastDiag = "";

async function ensureCookie(): Promise<string> {
  if (cookieCache) return cookieCache;
  if (cookiePromise) return cookiePromise;
  cookiePromise = (async () => {
    try {
      const cached = host.kvGet("kkys:cdnck");
      if (cached) {
        const probe = await fetchImpl(BASE + "/", { Cookie: cached });
        if (probe && probe.indexOf("a0_0x2a54") < 0) {
          cookieCache = cached;
          return cached;
        }
      }
    } catch (_) {}
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const r = await fetchImpl(BASE + "/", {});
        if (!r) { lastDiag = lastDiag || "fetchImpl 返回空"; continue; }
        const ck = solveChallenge(r);
        if (ck) {
          cookieCache = ck;
          try { host.kvSet("kkys:cdnck", ck); } catch (_) {}
          return ck;
        }
        lastDiag = "求解失败, 响应头 120 字: " + r.slice(0, 120).replace(/\s+/g, " ");
      } catch (e) { lastDiag = "异常: " + String(e); }
    }
    throw new Error("可可影视 CDN 挑战求解失败 [" + lastDiag + "]");
  })();
  return cookiePromise;
}

async function fetchImpl(url: string, headers: Record<string, string>): Promise<string | null> {
  /* 网络抖动/超时重试 3 次(尤其 GUI 宿主 fetch 与 CLI 连接池行为不同) */
  for (let attempt = 0; attempt < 3; attempt++) {
    try {
      const res = await fetch(url, { headers: headers || {} });
      if (!res) { lastDiag = "no-res @ " + url; continue; }
      const text = await res.text();
      if (text === undefined || text === null) { lastDiag = "text() 空 @ " + url; continue; }
      return text;
    } catch (e) {
      lastDiag = "fetch 异常 " + String(e && (e as any).message || e).slice(0, 200) + " @ " + url;
    }
    if (attempt < 2) await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
  }
  return null;
}

async function kkGet(path: string): Promise<string> {
  const ck = await ensureCookie();
  let html = await fetchImpl(BASE + path, { Cookie: ck });
  if (!html) throw new Error("请求失败: " + path + " [" + lastDiag + "]");
  if (html.indexOf("a0_0x2a54") >= 0) {
    const ck2 = solveChallenge(html);
    if (ck2) {
      cookieCache = ck2;
      try { host.kvSet("kkys:cdnck", ck2); } catch (_) {}
      html = await fetchImpl(BASE + path, { Cookie: ck2 });
    }
  }
  if (!html || html.indexOf("a0_0x2a54") >= 0) {
    throw new Error("CDN 挑战未通过: " + path);
  }
  return html;
}

/* ---------------- HTML 解析 ---------------- */
function htmlToText(s: string): string {
  return s.replace(/<script.*?<\/script>/g, " ").replace(/<style.*?<\/style>/g, " ")
    .replace(/<[^>]+>/g, " ").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/\s+/g, " ").trim();
}

function absUrl(u: string): string {
  if (!u) return "";
  if (/^https?:\/\//i.test(u)) return u;
  const p = u.charAt(0) === "/" ? u : "/" + u;
  /* /vod1/ 是图片资源, 走独立静态域名; 其余相对链接走主站 */
  if (/^\/vod1\//.test(p)) return RES_BASE + p;
  return BASE + p;
}

function parseItems(html: string): any[] {
  const out: any[] = [];
  const re = /<div class="module-item">[\s\S]*?<a href="(\/detail\/(\d+)\.html)"[\s\S]*?<div class="v-item-title">([^<]*)<\/div>/g;
  let m: any;
  while ((m = re.exec(html)) !== null) {
    let cover = "";
    // 封面取第二个 img 的 data-original, 跳过占位图
    const seg = html.slice(m.index, m.index + 3000);
    const imgs = seg.match(/data-original="([^"]+)"/g) || [];
    for (const tag of imgs) {
      const u = tag.slice("data-original=\"".length, -1);
      if (u && u.indexOf("logo_placeholder") < 0 && u.indexOf("/vod") >= 0) { cover = u; break; }
      if (u && u.indexOf("logo_placeholder") < 0) { cover = u; }
    }
    out.push({
      id: m[2],
      title: htmlToText(m[3]) || ("作品 " + m[2]),
      poster_url: absUrl(cover),
    });
  }
  return out;
}

function parseDetail(html: string, id: string) {
  const titleM = html.match(/<title>([^<]*?)<\/title>/);
  const title = titleM ? htmlToText(titleM[1]).replace(/-可可影视$/, "").trim() : ("作品 " + id);
  let desc = "";
  const descM = html.match(/<div class="detail-desc">([\s\S]*?)<\/div>/);
  if (descM) desc = htmlToText(descM[1]).slice(0, 500);
  let cover = "";
  const coverM = html.match(/data-original="(\/vod[^"]+\.(?:jpg|jpeg|png|webp))"/);
  if (coverM) cover = absUrl(coverM[1]);
  // 分集: 每个 .episode-list 块是一条线路
  const lines: { src: string; episodes: { n: number; label: string; url: string }[] }[] = [];
  const blockRe = /<div class="episode-list"[^>]*>([\s\S]*?)<\/div>/g;
  let bm: any;
  while ((bm = blockRe.exec(html)) !== null) {
    const items: { n: number; label: string; url: string }[] = [];
    const itemRe = /<a href="(\/play\/(\d+)-(\d+)-(\d+)\.html)"[\s\S]*?data-index="(\d+)"[\s\S]*?<span>([^<]*)<\/span>/g;
    let im: any;
    while ((im = itemRe.exec(bm[1])) !== null) {
      items.push({ n: Number(im[5]), label: htmlToText(im[6]), url: im[1] });
    }
    if (items.length) {
      const src = items[0].url.match(/\/play\/\d+-(\d+)-\d+\.html/)![1];
      lines.push({ src: src, episodes: items });
    }
  }
  return { title, desc, cover, lines };
}

/* 播放页取流: 苹果CMS 把地址藏在 player_aaaa={"url":...} / 变量 / iframe 里, 多种写法都要认 */
function unescUrl(s: string): string {
  let u = str(s).replace(/\\\//g, "/").replace(/&amp;/g, "&")
    .replace(/^\s+|\s+$/g, "").replace(/^["']|["']$/g, "");
  u = u.replace(/^(https?:)\/{2,}/i, "$1//");   // 去掉多余斜杠
  u = u.replace(/^(https?:)\/\/(.+)$/i, (m0, p, rest) => p + "//" + rest.replace(/\/{2,}/g, "/"));
  return u;
}
function parsePlayPage(html: string): string {
  const text = str(html);
  const isM3u8 = (u: string) => /\.m3u8($|\?|#)/i.test(u) || /\.m3u8/i.test(u);
  const isMedia = (u: string) => isM3u8(u) || /\.(mp4|flv|ts|mkv)($|\?|#)/i.test(u);
  const clean = (u: string) => {
    u = unescUrl(u);
    if (/^\/\//.test(u)) u = "https:" + u;
    return u;
  };
  /* 1. player_aaaa={"url":"....m3u8..."} 苹果CMS V10 最常见 */
  const pm = text.match(/player_aaaa\s*=\s*(\{[\s\S]*?\})\s*;?/);
  if (pm) {
    const um = pm[1].match(/["']url["']\s*:\s*["']([^"']+)["']/);
    if (um && isMedia(um[1])) return clean(um[1]);
  }
  /* 2. 任意 "url"/"playurl"/"src" 字段后跟媒体地址 (站点用 const playSource={src:"...m3u8"}) */
  const fm = text.match(/(?:["']?(?:url|playurl|m3u8|video|file|src)["']?\s*[:=]\s*["'])([^"']+\.(?:m3u8|mp4|flv|ts)[^"']*)(["'])/i);
  if (fm) return clean(fm[1]);
  /* 3. 裸地址 (含 \"https:\\/\\/...m3u8\" 转义写法) */
  const bm = text.match(/https?:\\?\/\\?\/[^\s"'<>\\]+\.m3u8[^\s"'<>\\]*/i)
          || text.match(/https?:\/\/[^\s"'<>]+\.(?:m3u8|mp4|flv|ts)[^\s"'<>]*/i);
  if (bm) return clean(bm[0]);
  /* 4. iframe src (部分资源站套一层) */
  const im = text.match(/<iframe[^>]+src=["']([^"']+)["']/i);
  if (im && isMedia(im[1])) return clean(im[1]);
  return "";
}

/* 播放页诊断: 失败时带出真实返回, 便于定位是挑战页/换链/无流 */
function playDiag(html: string): string {
  const t = str(html);
  const title = (t.match(/<title>([^<]*)</) || [])[1] || "";
  if (/a0_0x|cdndefend|challenge/i.test(t)) return "CDN挑战页";
  if (/访问密码|密码|password/i.test(t) && t.length < 3000) return "需密码";
  return "len=" + t.length + (title ? " title=" + title.slice(0, 40) : "");
}

/* ---------------- 官方 hooks ---------------- */
export async function channels(): Promise<any> {
  /* 侧边栏: 五大分类 + 分隔后三项导航; 每个频道带自己的筛选面板 */
  return [
    { id: "1", title: "电影", kind: "grid", filters: FILTERS_BY_CHANNEL["1"] },
    { id: "2", title: "连续剧", kind: "grid", filters: FILTERS_BY_CHANNEL["2"] },
    { id: "3", title: "动漫", kind: "grid", filters: FILTERS_BY_CHANNEL["3"] },
    { id: "4", title: "综艺纪录", kind: "grid", filters: FILTERS_BY_CHANNEL["4"] },
    { id: "6", title: "短剧", kind: "grid", filters: FILTERS_BY_CHANNEL["6"] },
    { id: "new", title: "今日更新", kind: "grid" },
    { id: "topic", title: "推荐专题", kind: "grid" },
    { id: "ranking", title: "排行榜", kind: "grid" },
  ];
}

/* 宿主可能把筛选值放在 q 顶层(genre/area/year/sort)或 q.filters[key]，两者都要认 */
function pickF(q: any, names: string[]): string {
  for (const n of names) {
    if (q && q[n] != null) { const v = str(q[n]); if (v) return v; }
    if (q && q.filters && q.filters[n] != null) { const v = str(q.filters[n]); if (v) return v; }
  }
  return "";
}
function normQuery(q: any): any {
  return {
    kind: pickF(q, ["kind", "category", "categoryId"]),
    genre: pickF(q, ["genre", "type", "subtype"]),
    area: pickF(q, ["area", "region"]),
    lang: pickF(q, ["lang", "language"]),
    year: pickF(q, ["year"]),
    sort: pickF(q, ["sort", "order"]),
    page: Math.max(1, Number(q && q.page) || 1),
  };
}

/* 排序值: 1=综合 2=最新 3=最热 4=评分 */
function sortCode(filters: any): string {
  const s = str((filters && (filters.sort || filters.order)) || "");
  const map: any = {
    default: "1", comprehensive: "1", newest: "2", latest: "2", hot: "3", score: "4", rating: "4",
    "综合": "1", "最新": "2", "最热": "3", "评分": "4",
  };
  if (/^[1-4]$/.test(s)) return s;
  return map[s] || "3";
}

/* 构造 /show/{id}-{类型}-{地区}-{语言}-{年份}-{排序}-{页}.html */
function showUrl(id: string | number, filters: any, page: number): string {
  const f = filters || {};
  const enc = (v: string) => (v ? encodeURIComponent(v) : "");
  const type = enc(str(f.genre || f.type || f.subtype));
  const area = enc(str(f.area || f.region));
  const lang = enc(str(f.lang || f.language));
  const year = enc(str(f.year));
  const sort = sortCode(f);
  return "/show/" + id + "-" + type + "-" + area + "-" + lang + "-" + year + "-" + sort + "-" + page + ".html";
}

/* 推荐专题: /topic/home.html 里的专题合集卡片 */
function parseTopics(html: string): any[] {
  const out: any[] = [];
  const re = /<a[^>]+href="(\/topic\/(?:timeline|detail|list)\/(\d+)\.html)"[^>]*>([\s\S]*?)<\/a>/g;
  let m: any;
  const seen: any = {};
  while ((m = re.exec(html)) !== null) {
    if (seen[m[2]]) continue;
    seen[m[2]] = 1;
    let cover = "";
    const cm = m[3].match(/data-original="([^"]+)"/) || m[3].match(/src="([^"]+)"/);
    if (cm) cover = cm[1];
    const t = htmlToText(m[3]) || ("专题 " + m[2]);
    out.push({ id: "t" + m[2], title: t, poster_url: cover ? absUrl(cover) : "", _topic_url: m[1] });
  }
  return out;
}

/* 排行榜: .rank-row 结构, 无封面 */
function parseRank(html: string): any[] {
  const out: any[] = [];
  const re = /<a href="\/detail\/(\d+)\.html" class="rank-row">[\s\S]*?<div class="rank-row-title">([^<]*)<\/div>/g;
  let m: any;
  const seen: any = {};
  while ((m = re.exec(html)) !== null) {
    if (seen[m[1]]) continue;
    seen[m[1]] = 1;
    const title = htmlToText(m[2]);
    out.push({
      id: m[1], title: title || ("作品 " + m[1]), poster_url: "",
      description: m[1],
    });
  }
  return out;
}

/* 今日更新: /label/new.html 用 module-item, 直接复用 parseItems */

export async function homeFeed(): Promise<any> {
  const sections: any[] = [];
  let lastErr = "";
  for (const ch of CHANNELS.slice(0, 5)) {
    try {
      const html = await kkGet(showUrl(ch.id, {}, 1));
      const items = parseItems(html).map(cardOf);
      if (!items.length) continue;
      sections.push({
        section_id: String(ch.id),
        title: ch.label,
        cards: items,
        more: true,
        cursor: "2",
      });
    } catch (e) { lastErr = String(e && (e as any).message || e); }
  }
  if (!sections.length) throw new Error("可可影视首页全部频道请求失败 [" + lastErr + "]");
  return { sections: sections, page: 1, next_cursor: null, has_more: true };
}

export async function listSection(sectionId: string, cursor: any): Promise<any> {
  const chId = Number(sectionId) || 1;
  const page = Math.max(2, Number(cursor) || 2);
  const html = await kkGet(showUrl(chId, {}, page));
  const items = parseItems(html).map(cardOf);
  const hasMore = items.length >= PAGE_SIZE;
  return {
    cards: items,
    page: page,
    next_cursor: hasMore ? String(page + 1) : null,
    has_more: hasMore,
  };
}

/* 分类页: 数字 ID 返回对应频道(带筛选), 次级导航走独立页面 */
export async function browseCatalog(q: any): Promise<any> {
  const f = normQuery(q);
  const page = f.page;
  const catId = f.kind;

  /* 推荐页 → 返回 shelves 结构 */
  if (catId === "home") return await homeFeed();

  /* 次级导航: 今日更新 */
  if (catId === "new") {
    const html = await kkGet("/label/new.html");
    const items = parseItems(html).map(cardOf);
    return { cards: items, title: "今日更新", page, next_cursor: null, has_more: false };
  }
  /* 次级导航: 排行榜 */
  if (catId === "ranking") {
    const html = await kkGet("/ranking/index.html");
    const items = parseRank(html).map(cardOf);
    return { cards: items, title: "排行榜", page, next_cursor: null, has_more: false };
  }
  /* 次级导航: 推荐专题 (专题合集页, 取 timeline 列表) */
  if (catId === "topic") {
    try {
      const html = await kkGet("/topic/home.html");
      const items = parseTopics(html).map(cardOf);
      if (items.length) return { cards: items, title: "推荐专题", page, next_cursor: null, has_more: false };
    } catch (_) {}
    /* 站点专题页无标准 module-item 时, 退化为今日更新保证有内容 */
    const html = await kkGet("/label/new.html");
    const items = parseItems(html).map(cardOf);
    return { cards: items, title: "推荐专题", page, next_cursor: null, has_more: false };
  }

  /* 具体频道: /show/{id}-{筛选}-{页}.html, 筛选条件完整透传 */
  const ch = CHANNELS.find((c) => String(c.id) === catId);
  if (ch) {
    const html = await kkGet(showUrl(ch.id, f, page));
    const items = parseItems(html).map(cardOf);
    return { cards: items, title: ch.label, page, next_cursor: String(page + 1), has_more: items.length >= PAGE_SIZE };
  }

  /* 无分类(undefined/空/all): 轮转频道, 且必须带上筛选条件 */
  const chIdx = (page - 1) % CHANNELS.length;
  const fallbackCh = CHANNELS[chIdx];
  const showPage = Math.floor((page - 1) / CHANNELS.length) + 1;
  const html = await kkGet(showUrl(fallbackCh.id, f, showPage));
  const items = parseItems(html).map(cardOf);
  return { cards: items, title: fallbackCh.label, page, next_cursor: String(page + 1), has_more: items.length >= PAGE_SIZE };
}

function cardOf(it: any): any {
  return {
    id: it.id,
    title: it.title,
    description: "",
    poster_url: it.poster_url || "",
    backdrop_url: "",
    publisher: "",
    available_at: null,
    variants: [{ id: it.id, title: it.title }],
    _source: "kkys",
    _media_id: it.id,
  };
}

export async function detail(variantId: string): Promise<any> {
  const d = parseDetail(await kkGet("/detail/" + variantId + ".html"), variantId);
  const firstLine = d.lines[0] || { src: "", episodes: [] };
  return {
    card: {
      id: variantId,
      title: d.title,
      description: d.desc,
      poster_url: d.cover,
      variants: [{ id: variantId, title: d.title }],
      _source: "kkys",
    },
    description: d.desc,
    current_episode_count: firstLine.episodes.length,
    total_episode_count: firstLine.episodes.length,
    variants: [{ id: variantId, title: d.title }],
  };
}

/* 从分集真实 URL 里取 playId: /play/376294-41-6296595.html -> 6296595 */
function playIdOf(url: string): string {
  const m = str(url).match(/\/play\/\d+-\d+-(\d+)\.html/);
  return m ? m[1] : "";
}

export async function episodes(variantId: string, offset: number, limit: number): Promise<any> {
  const d = parseDetail(await kkGet("/detail/" + variantId + ".html"), variantId);
  const eps = (d.lines[0] || { episodes: [] }).episodes;
  const slice = eps.slice(offset, offset + limit);
  const src = d.lines[0] ? d.lines[0].src : "";
  return {
    episodes: slice.map((e: any, i: number) => {
      const epIdx = offset + i + 1;
      /* token = vodId:src:真实playId:集数序号 —— 取流必须用真实 playId, 不能用序号 */
      const pid = playIdOf(e.url) || String(epIdx);
      return {
        id: String(epIdx),
        number: e.n || epIdx,
        title: e.label || ("第" + String(epIdx).padStart(2, "0") + "集"),
        token: variantId + ":" + src + ":" + pid + ":" + epIdx,
      };
    }),
    offset: offset,
    limit: limit,
    total_count: eps.length,
    has_more: offset + limit < eps.length,
  };
}

export async function resolveEpisode(episodeToken: string): Promise<any> {
  const parts = String(episodeToken || "").split(":");
  const vodId = parts[0] || "";
  const n = Number((parts[parts.length - 1].match(/(\d+)$/) || [])[1]) || 1;
  let title = "第 " + n + " 集";
  try {
    const d = parseDetail(await kkGet("/detail/" + vodId + ".html"), vodId);
    const eps = (d.lines[0] || { episodes: [] }).episodes;
    const found = eps.find((e: any) => e.n === n);
    if (found && found.label) title = found.label;
  } catch (_) {}
  return {
    episode_id: episodeToken,
    episode_token: episodeToken,
    display_name: title,
    episode_number: n,
    lines: [],
  };
}

export async function resolvePlayable(episodeToken: string, preferredProviderId: string): Promise<any> {
  const parts = String(episodeToken || "").split(":");
  const vodId = parts[0] || preferredProviderId || "";
  const src = parts[1] || "";
  const epIdx = Number((parts[parts.length - 1].match(/(\d+)$/) || [])[1]) || 1;
  /* 第3段是真实 playId (>=4段的新 token); 旧 token 只有3段, 退回用序号 */
  const playId = parts.length >= 4 ? (parts[2] || String(epIdx)) : String(epIdx);
  const html = await kkGet("/play/" + vodId + "-" + src + "-" + playId + ".html");
  const url = parsePlayPage(html);
  if (!url) throw new Error("取流失败 [" + playDiag(html) + "]: " + episodeToken);
  return {
    stream_url: url,
    url_kind: /\.m3u8($|\?)/i.test(url) ? "m3u8" : "mp4",
    provider_id: preferredProviderId || "auto",
    label: "可可影视",
    episode_id: episodeToken,
    episode_token: episodeToken,
    lines: [{ id: "1", provider_id: "auto", label: "可可影视", url: url, url_kind: "m3u8", preference_weight: 100 }],
  };
}

export async function search(q: any): Promise<any> {
  const kw = str(q && (q.query || q.key || q.term || q.text));
  if (!kw) return { results: [] };
  const html = await kkGet("/search?k=" + encodeURIComponent(kw) + "&t=" + SEARCH_T);
  const items = parseItems(html).map(cardOf);
  return { results: items, total: items.length };
}

export async function suggest(q: any): Promise<any> {
  const kw = str(q && (q.query || q.key || q.text || "")).trim();
  if (!kw || kw.length < 1) return { suggestions: [] };
  const html = await kkGet("/search?k=" + encodeURIComponent(kw) + "&t=" + SEARCH_T);
  const titles: string[] = [];
  const re = /<div class="v-item-title">([^<]+)<\/div>/g;
  let m: any;
  while ((m = re.exec(html)) !== null) {
    const t = htmlToText(m[1]);
    if (titles.indexOf(t) < 0) titles.push(t);
    if (titles.length >= 8) break;
  }
  return { suggestions: titles.map((t, i) => ({ text: t, kind: "vod", id: null, index: i })) };
}
