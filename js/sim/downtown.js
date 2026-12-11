// シナリオ「ビジネス街」（id 'downtown'）の仕組み（Tower.prototype に混ぜ込む）。SPEC §22
// 景気の波・通勤と昼のラッシュ・福利厚生（社員食堂・託児所・ジム）・専用施設（大型オフィス・コワーキング・
// カンファレンスセンター・本社フロア）。数値と文面は scenarios.js の定義に置く。
// フリープレイと海辺（定義に commute / economy / welfare が無い）では、どのフックも何もしない／倍率 1 を返す。
import { DAY, TYPES, floorName } from './constants.js';
import { makeRng } from './util.js';
import { OFFICES, WELFARE, isOfficeType } from './rules.js';

const ECO_STATES = ['boom', 'normal', 'recession'];
const ECO_TEXT = { boom: '好況', normal: '普通', recession: '不況' };

export const DowntownMixin = {
  // ---- オフィス全体 ----
  officeList() { return this.byType.office.concat(this.byType.bigOffice || []); },
  // 入居中のオフィス・大型オフィスの所属人数
  workerCount() {
    let n = 0;
    for (const t of OFFICES) for (const o of this.byType[t] || []) if (o.occupied && !o.destroyed) n += TYPES[t].cap;
    return n;
  },
  // オフィスの平均評価（良い3・普通2・悪い1）。入居中で評価のあるオフィスだけ。無ければ null
  officeRating() {
    let n = 0, sum = 0;
    for (const o of this.officeList()) {
      if (!o.occupied || o.destroyed) continue;
      const l = this.evalLevel(o);
      if (!l) continue;
      n++; sum += l === 'good' ? 3 : l === 'fair' ? 2 : 1;
    }
    return n ? sum / n : null;
  },

  // ---- 景気（四半期ごと） ----
  economyDef() { return this.scenarioDef && this.scenarioDef.economy; },
  // 4月・7月・10月・1月の1日に新しい四半期
  economyDaily() {
    const E = this.economyDef();
    if (!E) return;
    const dt = this.date;
    if (!this.economy) { this.economy = { state: E.first || 'normal', quarter: 1 }; return; }
    if (dt.day !== 1 || ![1, 4, 7, 10].includes(dt.month)) return;
    const quarter = this.economy.quarter + 1;
    // 景気は別の乱数で決める（ゲームの乱数の並びに影響しない）
    const rng = makeRng(((this.seed + 911) ^ (quarter * 2654435761)) >>> 0);
    const fixed = E.fixed && E.fixed[quarter];
    let state = fixed;
    if (!state) {
      const w = E.weights[this.economy.state] || E.weights.normal, r = rng();
      state = r < w[0] ? 'boom' : r < w[0] + w[1] ? 'normal' : 'recession';
    }
    const prev = this.economy.state;
    this.economy = { state, quarter };
    this.msg(`第${quarter}四半期の景気は「${ECO_TEXT[state]}」です${state === 'recession' ? '。評価の悪いオフィスから退去が出て、入居も減ります' : state === 'boom' ? '。オフィスの入居が増え、賃料も上がります' : ''}`, state === 'recession' ? 'bad' : state === 'boom' ? 'good' : 'info');
    this.emit('economy', { ...this.economy, prev });
    if (state === 'recession') this.storyOnce('firstRecession');
  },
  ecoEffect(key) {
    const E = this.economyDef();
    if (!E || !this.economy) return 1;
    const v = E.effects[this.economy.state];
    return v && v[key] !== undefined ? v[key] : 1;
  },
  // 評価が悪いオフィスが何日で退去するか（フリープレイは2日）
  badDaysLimit(o) {
    if (!this.economyDef() || !isOfficeType(o.type)) return 2;
    return this.ecoEffect('badDays');
  },

  // ---- 福利厚生 ----
  welfareCount() {
    if (!this.scenarioDef || !this.scenarioDef.welfare) return 0;
    let n = 0;
    for (const t of WELFARE) if ((this.byType[t] || []).some((o) => !o.destroyed)) n++;
    return n;
  },
  welfareMul(key) {
    const W = this.scenarioDef && this.scenarioDef.welfare;
    if (!W) return 1;
    const n = this.welfareCount();
    return (W[key] && W[key][n]) || 1;
  },
  // 賃料の倍率（景気 × 福利厚生）
  rentMul() { return this.scenarioDef ? (this.scenarioDef.rentBase || 1) * this.ecoEffect('rent') * this.welfareMul('rent') : 1; },
  // 入居の倍率（オフィスだけ。景気 × 福利厚生）
  tenancyMul(type) {
    const def = this.scenarioDef;
    if (!def || !isOfficeType(type)) return 1;
    let m = this.ecoEffect('tenancy') * this.welfareMul('tenancy');
    if (def.metroTenancy && (this.byType.metro || []).some((o) => !o.destroyed)) m *= def.metroTenancy;
    if (def.coworkingTenancy && type === 'office') {
      const n = (this.byType.coworking || []).filter((o) => !o.destroyed).length, C = def.coworkingTenancy;
      m *= 1 + C.per * Math.min(C.max, n);
    }
    return m;
  },
  // カンファレンスの来場が多いほど、オフィスの評価が少し上がる（evalScore から引く）
  conferenceBonus() {
    const C = this.scenarioDef && this.scenarioDef.conferenceBonus;
    if (!C) return 0;
    let n = 0;
    for (const o of this.byType.conference || []) n += o.custYesterday || 0;
    return Math.min(C.max, Math.floor(n / C.per));
  },

  // 時間帯の需要（ビジネス街: 平日の昼は飲食 ×1.8、休日は外の客 ×0.4）
  visitDemand(type, h = this.hour) {
    const F = this.scenarioDef && this.scenarioDef.foodDemand;
    if (!F) return 1;
    if (this.isWeekend()) return F.holiday;
    return F.types.includes(type) && h >= 11 && h < 14 ? F.weekdayLunch : 1;
  },

  // ---- 託児所 ----
  // 入居時に、ワーカーの一部が子育て中（needsDaycare）。人数は o.kids に残す（セーブ用）
  onMoveIn(o) {
    const D = this.scenarioDef && this.scenarioDef.daycare;
    if (!D || !isOfficeType(o.type)) return;
    let k = 0;
    for (const p of o.members) if (this.r() < D.share) k++;
    o.kids = k;
    this.markKids(o);
    this.assignDaycare();
  },
  markKids(o) { o.members.forEach((p, i) => { p.needsDaycare = i < (o.kids || 0); if (!p.needsDaycare) delete p.needsDaycare; }); },
  // 子育て中のワーカーを、近い託児所から定員まで割り当てる。足りない分はオフィスの daycareShort
  assignDaycare() {
    const D = this.scenarioDef && this.scenarioDef.daycare;
    if (!D) return;
    const cares = (this.byType.daycare || []).filter((c) => !c.destroyed && !c.burning);
    const left = new Map(cares.map((c) => [c, D.cap]));
    let need = 0;
    // 大型オフィス（大企業）から先に割り当てる
    const offices = this.officeList().slice().sort((a, b) => (b.type === 'bigOffice') - (a.type === 'bigOffice'));
    for (const o of offices) {
      o.daycareShort = 0;
      if (!o.occupied || o.destroyed) continue;
      for (const p of o.members) {
        if (!p.needsDaycare) continue;
        need++;
        let best = null, bd = Infinity;
        for (const c of cares) {
          if (!left.get(c)) continue;
          const d = Math.abs(c.f - o.f) * 4 + Math.abs(c.x - o.x) * 0.05;
          if (d < bd) { bd = d; best = c; }
        }
        if (best) { left.set(best, left.get(best) - 1); p.daycare = best; } else { p.daycare = null; o.daycareShort++; }
      }
    }
    this.daycareNeed = need;
    this.daycareCapacity = cares.length * D.cap;
  },

  // 建物に入り、まず施設 o に寄ってから職場へ（託児所に子どもを預ける・朝のジム）
  enterVia(p, o, stay, atStop) {
    const h = p.home;
    if (p.state !== 'out' || !h || h.dead || !h.occupied) return;
    if (!o || o.dead || o.destroyed) { this.enterBuilding(p); return; }
    const ent = this.pickEntranceTo(o.f, o.x + o.w / 2);
    if (!ent || this.dist(ent.f, o.f, ent.x0, o.x + o.w / 2) === Infinity) { this.enterBuilding(p); return; }
    this.spawnAt(p, ent, this.doorAim(ent, o.f, o.x + o.w / 2));
    if (!this.startTrip(p, o.f, this.spotIn(o), (pp) => {
      if (atStop) { atStop(pp, o); return; }
      this.settle(pp, o);
      this.later(stay, () => { if (pp.state === 'in') this.goBack(pp); });
    })) this.leave(p);
  },
  // 職場から施設 o に寄って帰る（託児所のお迎え）
  leaveVia(p, o, stay) {
    if (p.state !== 'in' || !o || o.dead || o.destroyed) { this.leaveBuilding(p); return; }
    if (!this.startTrip(p, o.f, this.spotIn(o), (pp) => {
      this.settle(pp, o);
      this.later(stay, () => this.leaveBuilding(pp));
    })) this.leaveBuilding(p);
  },

  // ---- オフィスの1日（ビジネス街: 朝 8:00〜9:30 の強いラッシュ、11:45〜13:00 の昼食） ----
  planOfficeDowntown(o, day, from) {
    const C = this.scenarioDef.commute, b = day * DAY;
    const gym = (this.byType.gym || []).filter((g) => !g.destroyed);
    for (const p of o.members) {
      // 出社: 2つの乱数の和で山を作る（ラッシュの真ん中に集中する）
      const tIn = b + C.in[0] + (this.rand(C.in[1]) + this.rand(C.in[1])) / 2;
      const tOut = b + C.out[0] + this.rand(C.out[1]);
      const care = p.needsDaycare && p.daycare && !p.daycare.destroyed ? p.daycare : null;
      const g = gym.length ? gym[Math.floor(this.rand(gym.length))] : null;
      const gymAm = g && this.r() < C.gym, gymPm = g && !gymAm && this.r() < C.gym;
      if (tIn >= from) {
        if (care) this.at(tIn - 15, () => this.enterVia(p, care, 2 + this.rand(3)));
        else if (gymAm) this.at(tIn - 60, () => this.enterVia(p, g, 0, (pp, gg) => this.atShop(pp, gg)));
        else this.at(tIn, () => this.enterBuilding(p));
      } else if (tOut > from + 60 && p.state === 'out') this.at(from + this.rand(30), () => this.enterBuilding(p));
      if (this.r() < C.lunchP) {
        const t = b + C.lunch[0] + this.rand(C.lunch[1]);
        if (t >= from) this.at(t, () => this.lunchOuting(p));
      }
      if (tOut >= from) {
        if (care) this.at(tOut, () => this.leaveVia(p, care, 2 + this.rand(3)));
        else if (gymPm) {
          this.at(tOut, () => this.outing(p, ['gym']));
          this.at(tOut + 70 + this.rand(20), () => this.leaveBuilding(p));
        } else this.at(tOut, () => this.leaveBuilding(p));
      }
    }
  },
  // 昼食: 社員食堂があれば最優先（混んでいれば外の店）
  lunchOuting(p) {
    if (p.state !== 'in') return;
    const C = this.scenarioDef && this.scenarioDef.commute;
    const meals = this.scenarioDef && this.scenarioDef.cafeteriaMeals;
    const open = (this.byType.cafeteria || []).filter((o) => !o.destroyed && (!meals || (o.custToday || 0) < meals));
    if (open.length && this.r() < (C ? C.cafeteria : 1)) {
      const best = this.nearestOf(p, open);
      if (best && this.startTrip(p, best.f, this.spotIn(best), (pp) => this.atShop(pp, best))) return;
    }
    this.outing(p, ['fastfood', 'restaurant']);
  },
  nearestOf(p, list) {
    let best = null, bc = Infinity;
    for (const o of list) {
      if (o.burning || !this.isOpen(o)) continue;
      const d = this.dist(p.f, o.f, p.x, o.x + o.w / 2);
      if (d < bc) { bc = d; best = o; }
    }
    return best;
  },
  // 店に着いたとき（社員食堂は職場の評価が上がる、ジムはその日のストレスが下がる）
  onShopVisit(p, o) {
    if (o.type === 'cafeteria' && p.kind === 'worker' && p.home && !p.home.dead) {
      // ゆっくり食べて落ち着く。職場の評価も少し上がる（evalScore の welfare ボーナス）
      p.stress *= 0.6;
      p.home.lunchToday = (p.home.lunchToday || 0) + 1;
    } else if (o.type === 'gym') {
      p.relaxUntil = (this.day + 1) * DAY;
      p.stress = Math.max(0, p.stress * 0.5);
    }
  },

  // ---- 外から来る人（コワーキング・カンファレンス）。平日の昼だけ ----
  downtownVisitors(h) {
    const def = this.scenarioDef;
    if (!def || !def.businessVisitors || this.isWeekend()) return;
    for (const [t, A] of Object.entries(def.businessVisitors)) {
      if (h < A.hours[0] || h >= A.hours[1]) continue;
      for (const o of this.byType[t] || []) {
        if (o.burning || o.destroyed || !this.isOpen(o, h)) continue;
        if (this.entranceDist(o.f, o.x + o.w / 2) === Infinity) continue;
        const intl = t === 'conference' && this.intlConf && this.intlConf.day === this.day ? def.intlConference.mul : 1;
        const lam = A.rate * intl * this.ecoEffect('visitors') * this.evalFactor(o);
        const n = Math.floor(lam * (0.5 + this.r()));
        for (let i = 0; i < n; i++) this.later(this.rand(55), () => this.visit(o));
      }
    }
  },

  // ---- 国際会議（ときどき。当日 10時に eventStart） ----
  // 毎晩: カンファレンスの来場者をためて、たまったら次の水曜（notice 日以上先）に国際会議を告知
  conferenceDaily() {
    const I = this.scenarioDef && this.scenarioDef.intlConference;
    if (!I || !this.scn) return;
    const confs = (this.byType.conference || []).filter((o) => !o.destroyed);
    for (const o of confs) this.scn.confVisitors = (this.scn.confVisitors || 0) + (o.custYesterday || 0);
    const c = this.intlConf;
    if (!confs.length || (c && c.day >= this.day)) return; // 予定済み
    const last = c ? c.day : -Infinity;
    if ((this.scn.confVisitors || 0) < I.needed || this.day - last < I.minGap) return;
    let day = this.day + I.notice;
    while (day % 7 !== I.weekday) day++;
    const o = confs[0];
    this.intlConf = { day, id: o.id, started: false };
    this.scn.confVisitors = 0;
    const d = day - this.day;
    this.msg(`${d}日後の水曜に、${floorName(o.f)}の${o.brand || TYPES.conference.name}で国際会議が開かれます。10時から大勢の参加者が来ます`, 'event', o.f, o.x + o.w / 2);
  },
  // UI 用: 国際会議までの進み具合 { visitors, needed, nextDay }（nextDay は予定が決まっていればその日、無ければ null）
  conferenceProgress() {
    const I = this.scenarioDef && this.scenarioDef.intlConference;
    if (!I) return null;
    const c = this.intlConf;
    return { visitors: (this.scn && this.scn.confVisitors) || 0, needed: I.needed, nextDay: c && c.day >= this.day && !c.started ? c.day : null };
  },
  conferenceHourly(h) {
    const c = this.intlConf;
    if (!c || c.started || c.day !== this.day || h !== 10) return;
    const o = this.objs.get(c.id);
    if (!o || o.destroyed) return;
    c.started = true;
    this.eventStart('conference', '国際会議が始まりました', `${floorName(o.f)}の${o.brand || TYPES.conference.name}に、世界中から参加者が集まっています`, { f: o.f, x: o.x + o.w / 2 });
    this.storyOnce('conference');
  },

  // ---- 物語の節目（ビジネス街） ----
  downtownStory(h) {
    if (this.officeList().some((o) => o.occupied)) this.storyOnce('firstOffice');
    if ((this.byType.cafeteria || []).length) this.storyOnce('firstCafeteria');
    if ((this.byType.daycare || []).length) this.storyOnce('firstDaycare');
    if ((this.byType.bigOffice || []).some((o) => o.occupied)) this.storyOnce('firstBigOffice');
    if ((this.byType.headquarters || []).length && this.scn.ceremonyDay === undefined) {
      this.announceCeremony();
      this.storyOnce('hqBuilt');
    }
    // 朝のラッシュでエレベーターが詰まった（待ち 4分以上）
    if (h === 10 && !this.isWeekend() && this.elevs.some((e) => (e.peakWait || 0) >= 4)) this.storyOnce('firstJam');
  },
  // 本社フロアが建ったら告知し、notice 日以上先の月曜の朝に移転式典
  announceCeremony() {
    const wd = this.scenarioDef.wedding;
    let day = this.day + (wd.notice || 2);
    while (day % 7 !== 0) day++;
    this.scn.ceremonyDay = day;
    this.flags.weddingNext = day;
    const hq = this.byType.headquarters[0];
    const d = this.flags.weddingNext - this.day;
    const when = d === 1 ? '明日（月曜）' : d <= 6 ? `${d}日後の月曜` : '来週の月曜';
    this.msg(`${when}の ${wd.hour}:${String(wd.minute || 0).padStart(2, '0')} から、本社の移転式典が行われます。社長たちがロビーから${floorName(hq.f)}の本社フロアへ向かいます`, 'event', hq.f, hq.x + hq.w / 2);
  },

  downtownDaily() {
    if (!this.scenarioDef || !this.scenarioDef.economy) return;
    this.economyDaily();
    this.assignDaycare();
    for (const o of this.officeList()) if (o.lunchToday) o.lunchToday = 0;
    this.conferenceDaily();
    // 不況: 評価が「普通」のオフィスからも、ときどき退去が出る
    const leave = this.ecoEffect('fairLeave');
    if (leave < 1 && leave > 0) {
      const left = [];
      const good = this.ecoEffect('goodLeave') === 1 ? 0 : this.ecoEffect('goodLeave');
      for (const o of this.officeList()) {
        if (!o.occupied || o.destroyed) continue;
        const l = this.evalLevel(o);
        const pr = l === 'fair' ? leave : l === 'good' && o.type === 'office' ? good : 0;
        if (pr && this.r() < pr) { this.vacate(o, true); left.push(o); }
      }
      if (left.length) {
        this.msg(`不況のため ${floorName(left[0].f)}の${left[0].brand || TYPES[left[0].type].name}${left.length > 1 ? ` ほか${left.length - 1}件` : ''} が退去しました`, 'bad', left[0].f, left[0].x + left[0].w / 2);
        this._popDirty = true;
      }
    }
  },
  downtownHourly(h) {
    if (!this.scenarioDef || !this.scenarioDef.economy) return;
    this.conferenceHourly(h);
    this.downtownStory(h);
  },

  // ---- ビルの運営費（ビルが大きく、高いほどかかる。空室でもかかる） ----
  // workday: 終わった日が平日か（休日はビルを動かさないのでかからない）。省略時は平日として見積もる
  operatingCost(workday = true) {
    const O = this.scenarioDef && this.scenarioDef.operating;
    if (!O || this.star < O.from || !workday) return 0;
    const k = (1 + Math.max(0, this.topBuiltFloor()) / O.size) * ((O.byStar && O.byStar[this.star]) ?? 1);
    let c = 0;
    for (const t of ['office', 'bigOffice']) c += Math.round((this.byType[t] || []).filter((o) => !o.destroyed).length * O[t] * k);
    return c;
  },
  // 毎晩、オフィスの平均評価を記録（★5 の「直近30日」）
  noteRating() {
    if (!this.scn || !this.scenarioDef || !this.scenarioDef.economy) return;
    const v = this.officeRating();
    if (v === null) return;
    const l = this.scn.ratingHist || (this.scn.ratingHist = []);
    l.push(+v.toFixed(3));
    if (l.length > 30) l.shift();
  },
  officeRating30() {
    const l = (this.scn && this.scn.ratingHist) || [];
    return l.length ? l.reduce((a, b) => a + b, 0) / l.length : null;
  },
  // 大企業の要求（福利厚生がそろっていないと評価が下がる）
  bigOfficePenalty(o) {
    const B = this.scenarioDef && this.scenarioDef.bigDemands;
    return B && o.type === 'bigOffice' && this.welfareCount() < B.welfare ? B.penalty : 0;
  },

  // 修繕積立金（★4 から、平日の賃料の一定割合）。collectRent から
  rentReserve(v) {
    const R = this.scenarioDef && this.scenarioDef.reserve;
    const rate = R ? R[Math.min(5, this.star)] || 0 : 0;
    if (!rate || !v) return 0;
    const c = Math.round(v * rate);
    this.spend(c);
    this.dayLog.reserve = (this.dayLog.reserve || 0) + c;
    return c;
  },
  // 直近5営業日の平日の賃料（collectRent から）
  noteRent(v) {
    if (!this.scn || !this.scenarioDef || !this.scenarioDef.economy) return;
    const l = this.scn.rentHist || (this.scn.rentHist = []);
    l.push(v);
    if (l.length > 5) l.shift();
  },
};
