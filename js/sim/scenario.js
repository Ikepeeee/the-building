// シナリオの仕組み（Tower.prototype に混ぜ込む）。SPEC §16
// フリープレイ（scenarioDef が null）のときは、どのフックも何もしない／倍率 1 を返す。
import { DAY, W, TYPES, floorName, fmtMoney } from './constants.js';
import { HOTEL, VIEWING, burnable } from './rules.js';
import { scenarioById, GOAL_METRICS } from './scenarios.js';

const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
// 4月1日（0日目）から、その月日までの日数
const daysFromApril1 = (month, day) => {
  let n = 0;
  for (let m = 4; m !== month; m = m % 12 + 1) n += MONTH_DAYS[m - 1];
  return n + day - 1;
};

export const ScenarioMixin = {
  applyScenarioStart(id) {
    const def = scenarioById(id);
    if (!def) return;
    this.scenarioDef = def;
    this.theme = def.theme || 'default';
    const st = def.start || {};
    if (typeof st.money === 'number') this.money = st.money;
    if (st.star) {
      this.star = st.star;
      // ★2 で始めるときは、★2 になったときと同じく事件の予定を立てる
      if (this.star >= 2 && this.flags.nextBomb === null) {
        this.flags.nextBomb = this.day + 10 + Math.floor(this.rand(10));
        this.flags.nextFire = this.day + 14 + Math.floor(this.rand(10));
      }
    }
    if (typeof st.minFloor === 'number') this.minFloor = st.minFloor;
    if (st.month) this.dateOffset = daysFromApril1(st.month, st.day || 1);
    this.scenario = { id: def.id, name: def.name, startDay: this.day, deadlineDay: this.day + def.deadlineDays, state: 'playing', grade: 0 };
    this.scn = { story: {}, poorDays: 0, typhoonAt: null, rainUntil: null };
    this.scn.story.intro = this.day;
    // ビジネス街: 景気（最初の四半期）
    if (def.economy) this.economy = { state: def.economy.first || 'normal', quarter: 1 };
    this.queueBeat('intro', 'intro');
  },

  queueScenario(ev) { this._scnQueue.push(ev); },

  // 節目の会話を1行ずつ通知する（旧形式 {speaker, title, text} の1行も受け付ける）
  queueBeat(key, kind, extra = {}, prefix = '') {
    const s = this.scenarioDef.story[key];
    if (!s) return;
    const lines = s.lines || (Array.isArray(s) ? s : [s]);
    lines.forEach((l, i) => this.queueScenario({ kind, title: s.title || l.title, speaker: l.speaker, text: (i === 0 && prefix ? prefix : '') + l.text, beat: key, ...(i === lines.length - 1 ? extra : {}) }));
  },

  storyOnce(key) {
    const def = this.scenarioDef;
    if (!def || !this.scn || key in this.scn.story) return;
    if (!def.story[key]) return;
    this.scn.story[key] = this.day;
    this.queueBeat(key, 'story');
  },

  // ★が上がったとき（checkStar から）
  onStarUp(star) {
    if (!this.scenarioDef) return;
    this.storyOnce(`star${star}`);
    // 維持費がかかり始める・上がるときは、その額を知らせる
    const U = this.scenarioDef.upkeep;
    if (U && (U.byStar[star] || 0) > (U.byStar[star - 1] || 0)) {
      const b = this.upkeepBreakdown();
      const top = b.items.slice(0, 3).map((i) => `${i.label} ${fmtMoney(i.amount)}`).join('・');
      this.msg(`★${star} のリゾートの基準で、維持費が1日 ${fmtMoney(b.total)} かかります（${top}${b.items.length > 3 ? ' ほか' : ''}）`, 'info');
    }
  },

  // 物語の次の節目（UI の「次にやること」用）
  nextBeat() {
    const def = this.scenarioDef;
    if (!def || !def.storyOrder || !this.scn) return null;
    const last = def.storyOrder[def.storyOrder.length - 1];
    if (last.key in this.scn.story) return null; // 物語は最後まで済んだ
    // 季節の節目（花火大会など）は、その季節でなければ飛ばす
    const m = this.date.month;
    const b = def.storyOrder.find((x) => !(x.key in this.scn.story) && (!x.months || x.months.includes(m)));
    return b ? { key: b.key, label: b.label, hint: b.hint } : null;
  },

  // シナリオ独自の★の条件。6 は伝説のリゾート
  scenarioStarReqs(n) {
    const def = this.scenarioDef, R = def.stars[n];
    if (!R) return [];
    const out = [];
    if (R.visitors30) {
      // 目標は月ごとに変えられる（{ 月: 人数 }）。観光シーズンは高く、冬は低め
      const tgt = this.visitors30Target(R);
      const v = this.visitAvg(30), n = this.visitHist.length;
      out.push({ label: `30日平均の来訪者 ${tgt.toLocaleString('en-US')}人（直近30日の目標・現在 ${Math.round(v).toLocaleString('en-US')}人${n < 30 ? `・記録${n}日` : ''}）`, done: n >= 30 && v >= tgt });
    }
    if (R.workers) {
      const n = this.workerCount();
      out.push({ label: `オフィスワーカー ${R.workers.toLocaleString('en-US')}人（現在 ${n.toLocaleString('en-US')}人）`, done: n >= R.workers });
    }
    if (R.visitors) out.push({ label: `1日の来訪者 ${R.visitors.toLocaleString('en-US')}人（直近3日の平均 ${Math.round(this.visitorsPerDay).toLocaleString('en-US')}人）`, done: this.visitorsPerDay >= R.visitors });
    for (const t of R.types || []) out.push({ label: n === 6 && TYPES[t].minF ? `${floorName(TYPES[t].minF)}以上の${TYPES[t].name}` : TYPES[t].name, done: (this.byType[t] || []).length > 0 });
    for (const a of R.anyOf || []) out.push({ label: a.label, done: a.types.some((t) => (this.byType[t] || []).length > 0) });
    for (const c of R.counts || []) {
      const n = (this.byType[c.type] || []).length;
      const u = c.unit || '室';
      out.push({ label: `${TYPES[c.type].name} ${c.n}${u}（現在 ${n}${u}）`, done: n >= c.n });
    }
    if (R.vip) out.push({ label: this.scenarioDef.vipLabel || 'VIPの高評価', done: this.flags.vipOk, vip: true });
    if (R.review) {
      const v = GOAL_METRICS.hotelReviewAll(this);
      out.push({ label: `ホテルの平均レビュー★${R.review.toFixed(1)}（現在 ${v === null ? '—' : '★' + v.toFixed(1)}）`, done: v !== null && v >= R.review });
    }
    if (R.review30) {
      const v = GOAL_METRICS.hotelReview30(this);
      out.push({ label: `直近30日のホテルの平均レビュー★${R.review30.toFixed(1)}（現在 ${v === null ? '—' : '★' + v.toFixed(1)}）`, done: v !== null && v >= R.review30 });
    }
    if (R.intlConf) out.push({ label: '国際会議の開催', done: !!(this.scn && 'conference' in this.scn.story) });
    if (R.officeRating30) {
      const v = this.officeRating30(), n = ((this.scn && this.scn.ratingHist) || []).length;
      out.push({ label: `直近30日のオフィスの平均評価「良い」（現在 ${v === null ? '—' : v.toFixed(2)}／3${n < 30 ? `・記録${n}日` : ''}）`, done: n >= 30 && v >= R.officeRating30 });
    }
    if (R.officeRating) {
      const v = this.officeRating();
      out.push({ label: `オフィスの平均評価「${R.officeRating >= 2.5 ? '良い' : '普通'}」（現在 ${v === null ? '—' : v.toFixed(1)}／3）`, done: v !== null && v >= R.officeRating });
    }
    if (R.wedding) {
      const wd = this.scenarioDef.wedding || {};
      out.push({ label: wd.label || '夕日の結婚式', done: wd.ending === 'landmark' ? this.landmark : this.legend });
    }
    return out;
  },

  // ---- リゾートの維持費（★が上がるほど基準が上がる） ----
  // 施設1つの1日の維持費（★ star のとき。季節で休業中なら 0）
  upkeepOf(o, star = this.star) {
    const U = this.scenarioDef && this.scenarioDef.upkeep;
    if (!U || o.destroyed) return 0;
    const base = (U.types[o.type] || 0) + ((U.rooms && U.rooms[o.type]) || 0) + (!U.rooms && U.perRoom && HOTEL.has(o.type) && o.type !== 'cottage' ? U.perRoom : 0);
    if (!base) return 0;
    const om = this.scenarioDef.openMonths && this.scenarioDef.openMonths[o.type];
    if (om && !om.includes(this.date.month)) return 0;
    return Math.round(base * this.upkeepMul(star));
  },
  // 維持費の内訳 { total, star, items: [{ key, label, n, amount }] }。star を渡すと、その★になったときの見込み
  upkeepBreakdown(star = this.star) {
    const U = this.scenarioDef && this.scenarioDef.upkeep;
    // ビジネス街: ビルの運営費（平日の夜にかかる）
    if (!U && this.scenarioDef && this.scenarioDef.operating) {
      const O = this.scenarioDef.operating, wk = this.day % 7 < 5;
      const saved = this.star; this.star = star;
      const items = [];
      for (const t of ['office', 'bigOffice']) {
        const n = (this.byType[t] || []).filter((o) => !o.destroyed).length;
        if (!n || star < O.from || !wk) continue;
        items.push({ key: t, label: `運営費（${TYPES[t].name}・平日）`, n, amount: Math.round(n * O[t] * (1 + Math.max(0, this.topBuiltFloor()) / O.size) * ((O.byStar && O.byStar[star]) ?? 1)) });
      }
      this.star = saved;
      // 修繕積立金（平日の昼に、賃料から）。直近の賃料からの見込み
      const RS = this.scenarioDef.reserve, rate = RS ? RS[Math.min(5, star)] || 0 : 0;
      const last = (this.scn && this.scn.rentHist && this.scn.rentHist[this.scn.rentHist.length - 1]) || 0;
      if (rate && wk && last) items.push({ key: 'reserve', label: `修繕積立金（賃料の${Math.round(rate * 100)}%・平日）`, n: 1, amount: Math.round(last * rate) });
      return { total: items.reduce((s, i) => s + i.amount, 0), star, items };
    }
    if (!U) return { total: 0, star, items: [] };
    const k = this.upkeepMul(star);
    const items = [];
    const base = Math.round((U.base || 0) * k);
    if (base) items.push({ key: 'base', label: '浜の監視・清掃・宣伝', n: 1, amount: base });
    const types = new Set([...Object.keys(U.types || {}), ...Object.keys(U.rooms || {})]);
    if (U.perRoom) for (const t of HOTEL) types.add(t);
    for (const t of types) {
      let n = 0, amount = 0;
      for (const o of this.byType[t] || []) { const a = this.upkeepOf(o, star); if (a) { n++; amount += a; } }
      if (amount) items.push({ key: t, label: TYPES[t].name, n, amount });
    }
    items.sort((a, b) => b.amount - a.amount);
    return { total: items.reduce((s, i) => s + i.amount, 0), star, items };
  },
  // ★ごとの維持費の倍率（伝説のリゾートになったあとは afterLegend）
  upkeepMul(star = this.star) {
    const U = this.scenarioDef && this.scenarioDef.upkeep;
    if (!U) return 0;
    const k = U.byStar[star] ?? 1;
    return this.legend && U.afterLegend !== undefined && star >= 5 ? Math.min(k, U.afterLegend) : k;
  },
  scenarioUpkeep() { return this.scenarioDef && this.scenarioDef.upkeep ? this.upkeepBreakdown().total : 0; },
  // 今夜の維持費の見込み（UI 用）。★3 のうちは ★4 になったときの見込みも
  upkeepPreview() {
    if (!this.scenarioDef || !(this.scenarioDef.upkeep || this.scenarioDef.operating)) return null;
    const now = this.upkeepBreakdown();
    return { tonight: now.total, items: now.items, atNextStar: this.star < 5 ? this.upkeepBreakdown(this.star + 1).total : null };
  },
  // ★5 の来訪者の目標。月ごとの表なら、直近30日の各日の目標の平均（月の変わり目で跳ねない）
  visitors30Target(R) {
    if (typeof R.visitors30 === 'number') return R.visitors30;
    let sum = 0;
    for (let d = this.day - 29; d <= this.day; d++) sum += R.visitors30[this.monthOfDay(d)] ?? 0;
    return Math.round(sum / 30);
  },
  // その日（ゲーム日）の月
  monthOfDay(day) {
    let d = ((day + this.dateOffset) % 365 + 365) % 365;
    for (let i = 0; i < 12; i++) {
      const m = (i + 3) % 12;
      if (d < MONTH_DAYS[m]) return m + 1;
      d -= MONTH_DAYS[m];
    }
    return 3;
  },
  // 同じ種類の目玉施設は、2つ目・3つ目…ほど呼べる客が減る（1, 0.67, 0.5, 0.4…）。種類をそろえるほうが効く
  sameKindMul(i, type = 'aquarium') {
    const k = this.scenarioDef && this.scenarioDef.sameKind;
    if (!k || !k.types.includes(type)) return 1;
    const free = (k.free && k.free[type]) || 0; // free: 効き目が落ちない数（海の家は2軒まで）
    const j = free ? Math.max(0, i - free + 1) : i;
    const drop = (k.dropBy && k.dropBy[type]) ?? k.drop;
    return 1 / (1 + drop * j);
  },
  // 冬（オフシーズン）は、季節に関係ない目玉施設（水族館・遊園地など）にも客足が鈍る
  offSeasonMul(A) {
    const O = this.scenarioDef && this.scenarioDef.offSeason;
    if (A && A.allYear) return 1; // スカイラウンジは一年中（夜景は冬もきれい）
    return O && O.months.includes(this.date.month) ? O.mul : 1;
  },
  // 宿泊客の期待（★が上がるほど辛口）。{ plain4, stress, wait } を addReview が使う
  guestExpectation() {
    const E = this.scenarioDef && this.scenarioDef.expectations;
    const k = E ? Math.max(0, this.star - E.from + 1) : 0;
    return { plain4: 0.3 + (E ? E.plain4 * k : 0), stress: 15 - (E ? E.stress * k : 0), stressBad: 40 - (E ? E.stress * 2 * k : 0), wait: 3 - (E ? E.wait * k : 0) };
  },

  // ---- 施設ごとの時間・価格の倍率（海辺の専用施設） ----
  // スカイラウンジは高い階ほど伸びる（20F で ×1、50F で ×1.6）
  heightMul(o) { return o.type === 'skyLounge' ? 1 + Math.max(0, o.f - 19) * 0.02 : 1; },
  timeMul(o, h = this.hour) {
    switch (o.type) {
      case 'skyLounge': return this.heightMul(o) * (h >= 17 ? 2 : 0.7); // 夜景の夜が山、昼は展望の客
      case 'nightPool': { const m = this.date.month; return (m >= 11 || m <= 3) ? 0.2 : 1; } // 冬は大きく減る
      default: return 1;
    }
  },
  priceMul(o, h = this.hour) {
    let m = 1;
    if (o.type === 'skyLounge') m *= this.heightMul(o) * (h >= 17 ? 1.3 : 1);
    if (o.type === 'nightPool' && h >= 18) m *= 1.6; // ナイトプール
    if (this.festivalLive() && VIEWING.has(o.type)) m *= this.scenarioDef.festival.sales;
    return m;
  },
  partyKey(type, h = this.hour) { return type === 'nightPool' ? (h >= 18 ? 'nightPoolNight' : 'nightPoolDay') : type; },

  // ---- 水族館のイルカショー ----
  updateShows() {
    const D = this.scenarioDef && this.scenarioDef.aquariumShow, list = this.byType.aquarium;
    if (!D || !list || !list.length) return;
    const m = this.time % DAY;
    let phase = 'idle', t = 0;
    if (!this.isTyphoon()) {
      for (const st of D.times) if (m >= st && m < st + D.minutes) { phase = 'show'; t = (m - st) / D.minutes; }
    }
    for (const o of list) {
      if (o.destroyed || o.burning) { if (!o.show || o.show.phase !== 'idle') o.show = { phase: 'idle', t: 0 }; continue; }
      if (!o.show || o.show.phase !== phase || phase === 'show') o.show = { phase, t };
    }
  },
  // その時間に始まるショーへ、前の30分で観客が集まる（雨の日は少なめ、台風は中止）
  showCrowd(h) {
    const D = this.scenarioDef && this.scenarioDef.aquariumShow;
    if (!D || this.isTyphoon()) return;
    const list = this.byType.aquarium || [];
    for (let i = 0; i < list.length; i++) {
      const o = list[i];
      if (o.burning || o.destroyed || this.entranceDist(o.f, o.x + o.w / 2) === Infinity) continue;
      const kind = this.sameKindMul(i);
      for (const st of D.times) {
        const lead = st - 30;
        if (lead < h * 60 || lead >= h * 60 + 60) continue;
        const rain = this.weather && this.weather.kind === 'rain' ? D.rain : 1;
        const n = Math.floor(D.crowd * kind * rain * this.evalFactor(o) * (0.6 + this.r() * 0.8));
        for (let k = 0; k < n; k++) this.at(this.day * DAY + lead + this.rand(30), () => this.visit(o));
      }
    }
  },

  // ---- 花火大会 ----
  festivalLive() { return !!this.festival && this.festival.state === 'live'; },
  festivalAnnounce() {
    const F = this.scenarioDef.festival;
    const day = this.day + F.notice;
    const start = day * DAY + F.start;
    this.festival = { kind: 'fireworks', day, start, end: start + F.minutes, state: 'announced', postponed: false };
    // 町長の告知はその夏の最初の回だけ会話で。2回目からはお知らせだけ
    const season = Math.floor((this.day + this.dateOffset) / 365);
    if (this.scn.fwSeason !== season) {
      this.scn.fwSeason = season;
      this.queueScenario({ kind: 'story', title: '花火大会のお知らせ', speaker: '町長', text: '今度の土曜の夜は、浜の花火大会だ！ 夕方からたくさん人が来るぞ。\n屋上や浜の屋外の店、スカイラウンジは、いい観覧席になる。' });
    }
    this.msg(`${F.notice}日後の土曜 19:30 から花火大会です`, 'event');
  },
  festivalCheck(h) {
    const fe = this.festival;
    if (!fe || fe.state !== 'announced' || this.day !== fe.day || h !== 17) return;
    if (!this.weather) return;
    // 雨・台風: 翌日に順延、それも駄目なら中止
    if (!fe.postponed) {
      fe.postponed = true; fe.day++; fe.start += DAY; fe.end += DAY;
      this.msg('天気が悪いため、花火大会は明日に順延します', 'event');
    } else {
      fe.state = 'done'; fe.cancelled = true;
      this.msg('天気が悪いため、今年のこの花火大会は中止になりました', 'event');
    }
  },
  festivalCrowd(h) {
    const fe = this.festival, F = this.scenarioDef.festival;
    if (!fe || fe.state === 'done' || this.day !== fe.day || h < 18 || h > 20 || this.weather) return;
    const spots = [];
    for (const t of VIEWING) for (const o of this.byType[t] || []) if (!o.burning && this.isOpen(o, h) && this.entranceDist(o.f, o.x + o.w / 2) < Infinity) spots.push(o);
    const mul = 2 + Math.min(1, spots.length / 8); // 観覧の場所が多いほど増える（×2〜3）
    const beach = (this.byType.restaurant || []).concat(this.byType.fastfood || [], this.byType.shop || []).filter((o) => o.f <= 1 && this.isOpen(o, h));
    for (const o of spots.concat(beach)) {
      if (HOTEL.has(o.type)) continue; // コテージは宿泊（予約が増える）
      const n = Math.floor(F.crowd * mul * (0.5 + this.r()));
      for (let i = 0; i < n; i++) this.later(this.rand(55), () => this.visit(o));
    }
  },
  festivalTick() {
    const fe = this.festival;
    if (!fe || fe.state === 'done') return;
    if (fe.state === 'announced' && this.time >= fe.start && this.day === fe.day) {
      fe.state = 'live';
      this.eventStart('fireworks', '花火大会が始まりました', '浜の夜空に花火が上がっています。屋外の店やスカイラウンジがにぎわいます', { view: 'sea' });
      this.effect('fireworks', this.topBuiltFloor() + 6, W / 2, fe.end - fe.start);
      this.sound('fireworks');
    } else if (fe.state === 'live' && this.time >= fe.end) {
      fe.state = 'done';
      if (this.star >= 3) this.storyOnce('fireworks');
    }
  },

  // ---- 需要・季節・天気の倍率（フリープレイでは 1） ----
  demandMul(type) {
    const def = this.scenarioDef;
    if (!def || !def.demand) return 1;
    return def.demand[type] ?? (HOTEL.has(type) ? def.demand.hotel : undefined) ?? 1;
  },
  seasonMul() {
    const def = this.scenarioDef;
    return def && def.season ? def.season[this.date.month] ?? 1 : 1;
  },
  isTyphoon() { return !!this.weather && this.weather.kind === 'typhoon'; },
  weatherVisitorMul() {
    if (!this.weather) return 1;
    if (this.weather.kind === 'typhoon') return 0;
    const w = this.scenarioDef && this.scenarioDef.weather;
    return w && w.rain ? w.rain.visitors : 1;
  },

  // 浜から来る観光客（1F・2F の飲食店とショップ）
  beachVisitors(h) {
    const def = this.scenarioDef;
    if (!def || !def.beach || this.isTyphoon()) return;
    // 目玉施設（水族館・海の家・温泉など）は人口に関係なく観光客を呼ぶ
    this.showCrowd(h);
    this.festivalCrowd(h);
    for (const [t, A] of Object.entries(def.attractions || {})) {
      const list = this.byType[t] || [];
      for (let i = 0; i < list.length; i++) {
        const o = list[i];
        if (o.burning || !this.isOpen(o, h)) continue;
        if (this.entranceDist(o.f, o.x + o.w / 2) === Infinity) continue;
        const lam = A.rate * this.sameKindMul(i, t) * this.timeMul(o, h) * (A.season ? this.seasonMul() : this.offSeasonMul(A)) * this.weatherVisitorMul() * this.evalFactor(o) * this.outdoorMul(o);
        const n = Math.floor(lam * (0.5 + this.r()));
        for (let i = 0; i < n; i++) this.later(this.rand(55), () => this.visit(o));
      }
    }
    const B = def.beach, mul = this.seasonMul() * this.weatherVisitorMul();
    for (const t of B.types) {
      for (const o of this.byType[t] || []) {
        if (!B.floors.includes(o.f) || o.burning || !this.isOpen(o, h)) continue;
        if (this.entranceDist(o.f, o.x + o.w / 2) === Infinity) continue;
        const lam = B.rate * mul * this.demandMul(t) * this.evalFactor(o) * this.outdoorMul(o);
        const n = Math.floor(lam * (0.5 + this.r()));
        for (let i = 0; i < n; i++) this.later(this.rand(55), () => this.visit(o));
      }
    }
  },

  // ---- 毎日・毎時 ----
  scenarioDaily() {
    const def = this.scenarioDef, sc = this.scenario;
    if (!def || !sc) return;
    const W = def.weather || {}, m = this.date.month;
    // 台風の予告（来る前日の9時）
    if (W.typhoon && !this.weather && this.scn.typhoonAt === null && W.typhoon.months.includes(m) && this.day > sc.startDay + 5 && this.r() < W.typhoon.daily) {
      this.at(this.day * DAY + 9 * 60, () => this.announceTyphoon());
    } else if (W.rain && !this.weather && this.r() < W.rain.daily) {
      const start = this.day * DAY + (6 + this.rand(12)) * 60;
      const hours = W.rain.hours[0] + this.rand(W.rain.hours[1] - W.rain.hours[0]);
      this.at(start, () => { if (!this.weather) this.weather = { kind: 'rain', intensity: 0.4 + this.rand(0.4), until: this.time + hours * 60 }; });
    }
    const FE = def.festival;
    if (FE && FE.months.includes(m) && this.weekday === (FE.weekday - FE.notice + 7) % 7 && (!this.festival || this.festival.state === 'done')) this.festivalAnnounce();
    if (sc.state !== 'playing') return;
    const elapsed = this.day - sc.startDay;
    if (elapsed === Math.floor(def.deadlineDays / 2)) this.storyOnce('halfway');
    // 失敗: 期限切れ、または資金の大幅なマイナスが続く
    if (this.money < def.fail.money) this.scn.poorDays++; else this.scn.poorDays = 0;
    if (this.day > sc.deadlineDay) this.failScenario('期限の120日が過ぎました');
    else if (this.scn.poorDays >= def.fail.days) this.failScenario(`資金が ${fmtMoney(def.fail.money)} を下回ったまま${def.fail.days}日が過ぎました`);
  },

  scenarioHourly(h = this.hour) {
    const def = this.scenarioDef, sc = this.scenario;
    if (!def || !sc) return;
    if (this.festival) this.festivalCheck(h);
    // 天気の移り変わり
    const w = this.weather;
    if (w) {
      if (this.time >= w.until) this.endWeather();
      else if (w.kind === 'typhoon') {
        // 来始めと去り際は弱く、真ん中が最も強い
        const t = (this.time - w.start) / Math.max(1, w.until - w.start);
        w.intensity = Math.max(0.2, Math.min(1, Math.min(t, 1 - t) * 4));
      }
    }
    if (this.hotels.some((o) => o.type !== 'cottage')) this.storyOnce('firstHotel');
    if ((this.byType.umiNoIe || []).length) this.storyOnce('firstUmiNoIe');
    if ((this.byType.onsen || []).length) this.storyOnce('firstOnsen');
    if ((this.byType.aquarium || []).length) this.storyOnce('firstAquarium');
    if ((this.byType.terraceCafe || []).length || (this.byType.beerGarden || []).length) this.storyOnce('firstOutdoor');
    if ((this.byType.amusement || []).length) this.storyOnce('firstAmusement');
    if ((this.byType.nightPool || []).length) this.storyOnce('firstPool');
    if ((this.byType.cottage || []).length) this.storyOnce('firstCottage');
    if ((this.byType.skyLounge || []).length) this.storyOnce('firstLounge');
    if ((this.byType.seaChapel || []).length) this.storyOnce('chapelBuilt');
    if (sc.state === 'playing' && this.scenarioGoals().every((g) => g.done)) this.clearScenario();
  },

  scenarioGoals() {
    const def = this.scenarioDef;
    if (!def) return [];
    return def.goals.map((g) => {
      const value = GOAL_METRICS[g.metric] ? GOAL_METRICS[g.metric](this) : null;
      return { id: g.id, label: g.label, value, target: g.target, unit: g.unit || '', done: value !== null && value >= g.target };
    });
  },

  clearScenario() {
    const def = this.scenarioDef, sc = this.scenario;
    const elapsed = this.day - sc.startDay;
    let grade = 0;
    for (const r of def.gradeRule) if (elapsed <= r.days) { grade = r.grade; break; }
    sc.state = 'cleared';
    sc.grade = grade;
    sc.clearDay = this.day;
    this.scn.story.clear = this.day;
    this.queueBeat('clear', 'clear', { grade }, `（${elapsed}日で目標達成・成績 ${'★'.repeat(grade)}）\n`);
    this.sound('fanfare');
  },

  failScenario(reason) {
    const sc = this.scenario;
    if (sc.state !== 'playing') return;
    sc.state = 'failed';
    sc.grade = 0;
    sc.failReason = reason;
    this.scn.story.fail = this.day;
    this.queueBeat('fail', 'fail', {}, `${reason}。\n`);
  },

  // ---- 台風 ----
  announceTyphoon() {
    if (this.weather && this.weather.kind === 'typhoon') return false;
    const T = this.scenarioDef && this.scenarioDef.weather && this.scenarioDef.weather.typhoon;
    if (!T) return false;
    const at = (this.day + 1) * DAY + 6 * 60;
    this.scn.typhoonAt = at;
    this.ask('typhoon', '台風が接近しています',
      '明日の朝、台風が上陸する見込みです。\n来ている間は外からのお客さんが来ず、ホテルのキャンセルも出ます。最上階付近は被害を受けることがあります（警備室があれば減らせます）。',
      [{ label: 'OK', value: 'ok' }]);
    this.msg('台風が接近しています。明日の朝に上陸する見込みです', 'event');
    this.sound('alarm');
    this.at(at, () => { if (this.scn && this.scn.typhoonAt === at) this.startTyphoon(); });
    return true;
  },
  _answer_typhoon() {},

  startTyphoon() {
    const T = this.scenarioDef.weather.typhoon;
    this.scn.typhoonAt = null;
    const hours = T.hours[0] + this.rand(T.hours[1] - T.hours[0]);
    this.weather = { kind: 'typhoon', intensity: 0.2, until: this.time + hours * 60, start: this.time };
    // チェックイン前の予約はキャンセルされる
    let cancel = 0;
    for (const o of this.hotels) {
      if (!o.occupied || o.checkedIn || o.vipHold || this.r() >= T.cancel) continue;
      for (const p of o.members.slice()) this.purge(p, false);
      o.members = []; o.occupied = false; o.needsParking = 0;
      cancel++;
    }
    this._popDirty = true;
    this.msg(`台風が上陸しました${cancel ? `。ホテルの予約${cancel}件がキャンセルされました` : ''}`, 'event');
    this.eventStart('typhoon', '台風が上陸しました', `屋外の施設は休業し、観光客が減ります${cancel ? `。ホテルの予約${cancel}件がキャンセルされました` : ''}`, { view: 'sea' });
    this.sound('alarm');
    // 真ん中で最上階付近に被害
    this.at(this.time + hours * 30, () => this.typhoonDamage());
  },

  typhoonDamage() {
    const T = this.scenarioDef.weather.typhoon;
    const top = this.topBuiltFloor(), sec = (this.byType.security || []).length;
    const factor = 1 / (1 + 0.5 * sec);
    let n = 0, cost = 0;
    for (let f = Math.max(0, top - T.topFloors + 1); f <= top; f++) {
      for (const o of this.byFloor.get(f) || []) {
        if (!burnable(o.type) || o.destroyed || this.r() >= T.damage * factor * 2) continue;
        const c = Math.max(5000, Math.round((TYPES[o.type].cost || 20000) * T.repair * factor));
        n++; cost += c;
        o.burnt = Math.min(0.6, (o.burnt || 0) + 0.3); // 見た目の傷み（毎日少しずつ直る）
      }
    }
    if (!n) return;
    this.spend(cost);
    this.msg(`台風で${floorName(top)}付近の施設${n}件が傷み、修理費 ${fmtMoney(cost)} がかかりました${sec ? '（警備室のおかげで被害は少なめです）' : ''}`, 'bad', top, 240);
  },

  endWeather() {
    const w = this.weather;
    this.weather = null;
    if (w && w.kind === 'typhoon') {
      this.msg('台風が去りました', 'good');
      this.storyOnce('typhoonSurvived');
    }
  },

  scenarioProgress() {
    const def = this.scenarioDef, sc = this.scenario;
    if (!def || !sc) return null;
    return {
      name: def.name, goals: this.scenarioGoals(),
      daysLeft: Math.max(0, sc.deadlineDay - this.day), state: sc.state, grade: sc.grade,
      gradeRule: def.gradeRule.map((r) => ({ ...r })),
      nextBeat: this.nextBeat(),
    };
  },

  // ---- 保存 ----
  serializeScenario() {
    if (!this.scenario) return null;
    return { ...this.scenario, scn: { ...this.scn, story: { ...this.scn.story } }, festival: this.festival ? { ...this.festival } : null };
  },
};
