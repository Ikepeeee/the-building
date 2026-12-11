// node tests/downtown.mjs [long] — シナリオ「ビジネス街」を、上手なプレイヤーと普通のプレイヤーで遊ばせてクリア日を測る
//   long: 120日のあとも続けて、★4・★5・ランドマーク（本社の移転式典）までの日数を測る
import { Tower, AutoPlayer, TYPES, stepTo } from './helpers.mjs';

export class DowntownPlayer extends AutoPlayer {
  constructor(sim, skill = 'competent') {
    super(sim);
    this.skill = skill;
    // 広いフロア（240マス）。エレベーターは4か所のすき間に（段ごとに4マスずらす）
    this.X0 = 30; this.X1 = 269;
    this.segs = [[30, 52], [60, 90], [98, 140], [148, 200], [208, 270]];
    this.shaftX = [[52, 90, 140, 200], [56, 94, 144, 204]];
    this.pace = skill === 'average' ? { floorsPerDay: 1, reserve: 1600000 } : { floorsPerDay: 3, reserve: 900000 };
  }

  setup() {
    const s = this.s;
    s.build('lobby', { f: 0, x: this.X0, x2: this.X1 });
    this.top = 0;
    this.buildFloor(1);
    s.build('elevator', { f: 0, f2: 1, x: this.shaftX[0][0] });
    this.top = 1;
    this.basement();
  }

  // 段ごとに、エレベーターを2基から（高くなれば4基）
  reach(f) {
    const s = this.s;
    const tier = Math.floor((f - 1) / 29), lo = tier * 29;
    const xs = this.shaftX[tier % 2];
    for (let i = 0; i < xs.length; i++) {
      const x = xs[i];
      const e = s.transportAt(lo + 1, x);
      if (i >= 2 && !e && f - lo < 6) continue;
      if (i >= 1 && !e && f - lo < 3) continue;
      if (!e) { if (!s.build('elevator', { f: lo, f2: f, x }).ok) return false; } else {
        while (e.hi < f) { if (!s.act(e, 'extendUp').ok) return false; }
      }
    }
    return true;
  }

  workers() { return this.s.workerCount(); }
  need(type, per) { return Math.ceil(this.workers() / per) > this.s.byType[type].length; }

  roomPlan(f) {
    const s = this.s, avg = this.skill === 'average';
    if (s.star >= 2 && !this.special.security) return 'service';
    // 福利厚生（★2 社員食堂、★3 託児所・ジム）を、ワーカーの数に合わせて足す
    if (s.star >= 2 && this.need('cafeteria', avg ? 900 : 600)) return 'welfare';
    if (s.star >= 3 && (s.daycareNeed > s.daycareCapacity || this.need('gym', avg ? 2500 : 1500))) return 'welfare';
    if (s.star >= 3 && !s.byType.conference.length && this.money() > (avg ? 2500000 : 1200000)) return 'conference';
    if (s.star >= 3 && !s.byType.hotelSuite.length) return 'suite';
    // 大型オフィス（★4 から多めに。★5 の条件は8室）
    if ((s.star >= 4 || (!avg && s.star >= 3)) && s.byType.bigOffice.length < (s.star >= 4 ? 16 : 4) && f % 2 === 0) return 'big';
    return 'office';
  }

  buildFloor(f) {
    const s = this.s;
    const r = s.build('floor', { f, x: this.X0, x2: this.X1 });
    if (!r.ok && r.reason !== 'すでにフロアがあります' && s.cell(f, this.X0) === 0) return false;
    const plan = f <= 1 ? 'office' : this.roomPlan(f);
    const [s1, s2, s3, s4, s5] = this.segs;
    const offices = (...segs) => { for (const g of segs) this.place('office', f, g); };
    switch (plan) {
      case 'service':
        if (s.build('security', { f, x: s1[0] }).ok) this.special.security = f;
        s.build('cafeteria', { f, x: s2[0] });
        s.build('coworking', { f, x: s3[0] });
        offices([s3[0] + 16, s3[1]], s4, s5);
        break;
      case 'welfare': {
        const avg = this.skill === 'average';
        let x = s1[0];
        if (this.need('cafeteria', avg ? 900 : 600)) s.build('cafeteria', { f, x: s2[0] });
        else this.place('daycare', f, s2);
        if (s.star >= 3 && this.need('gym', avg ? 2500 : 1500)) s.build('gym', { f, x: s3[0] });
        if (s.star >= 3) { this.place('daycare', f, s1); this.place('daycare', f, [s3[0] + 24, s3[1]]); this.place('daycare', f, s4); }
        else offices(s1, s3, s4);
        offices(s5);
        void x;
        break;
      }
      case 'conference':
        s.build('floor', { f: f + 1, x: this.X0, x2: this.X1 });
        s.build('conference', { f, x: s4[0] });
        offices(s1, s2, s3, s5);
        break;
      case 'suite':
        this.place('hotelSuite', f, s1);
        s.build('housekeeping', { f, x: s2[0] });
        offices(s3, s4, s5);
        break;
      case 'big':
        for (const g of [s3, s4, s5]) s.build('bigOffice', { f, x: g[0] });
        offices(s1, s2);
        break;
      default:
        offices(s1, s2, s3, s4, s5);
    }
    this.log.push(`d${s.day} ${f + 1}F ${plan}`);
    return true;
  }

  act() {
    const s = this.s, avg = this.skill === 'average';
    // 上手なプレイヤーは、オフィスの評価が落ちてきたら（エレベーターが足りない）上へ伸ばすのを控える
    if (!avg) {
      const r30 = s.officeRating30 ? s.officeRating30() : null;
      this.pace.floorsPerDay = r30 !== null && r30 < 2.75 && s.star >= 4 ? 0 : 3;
    }
    // ★5 になったら、本社フロアの資金をためる（上へ伸ばすのもカゴを足すのも控える）
    const saving = s.star >= 5 && !s.byType.headquarters.length;
    if (saving) { this.pace.floorsPerDay = 0; this.pace.reserve = TYPES.headquarters.cost + 500000; } else this.pace.reserve = avg ? 1600000 : 900000;
    super.act();
    // 地下鉄駅（★3）: B3F〜B1F
    if (s.star >= 3 && !s.byType.metro.length && this.money() > (avg ? 2500000 : 1500000)) {
      for (const f of [-1, -2, -3]) s.build('floor', { f, x: 150, x2: 200 });
      s.build('metro', { f: -3, x: 160 });
      const e = s.transportAt(1, this.shaftX[0][2]) || s.transportAt(1, this.shaftX[0][0]);
      if (e && e.lo > -3) for (let i = 0; i < 3 && e.lo > -3; i++) if (!s.act(e, 'extendDown').ok) break;
    }
    // ★3 の条件のコワーキング（社員食堂の階に置けなかったとき）
    if (s.star >= 2 && !s.byType.coworking.length && this.money() > 200000) {
      for (let f = 2; f <= this.top; f++) if (s.build('coworking', { f, x: 98 }).ok || s.build('coworking', { f, x: 148 }).ok) break;
    }
    // スイート（投資家の視察）の清掃
    if (s.byType.hotelSuite.length && !s.byType.housekeeping.length) {
      const f = s.byType.hotelSuite[0].f;
      for (const x of [98, 148, 208]) if (s.build('housekeeping', { f, x }).ok) break;
    }
    // ★5: 40F以上に本社フロア
    if (s.star >= 5 && !s.byType.headquarters.length && this.top >= 39 && this.money() > TYPES.headquarters.cost + 300000) {
      const f = this.top + 1;
      s.build('floor', { f, x: this.X0, x2: this.X1 });
      s.build('floor', { f: f + 1, x: this.X0, x2: this.X1 });
      this.top = f + 1; this.reach(this.top);
      if (s.build('headquarters', { f, x: 60 }).ok) this.log.push(`d${s.day} ${f + 1}F HQ`);
    }
    // 爆発・火災で壊れた施設を建て直す
    for (const o of [...s.ruins]) {
      if (this.money() < (TYPES[o.type].cost || 0) + (avg ? 500000 : 150000)) continue;
      const { type, f, x } = o;
      s.act(o, 'remove');
      s.build(type, { f, x });
    }
  }
}

export function runDowntown(kind, seed, days = 130, opts = {}) {
  const s = new Tower({ seed, scenario: 'downtown', construction: true });
  s.on('prompt', (p) => s.answer(p.id, p.kind === 'bomb' ? 'refuse' : p.choices[p.choices.length - 1].value));
  const story = [];
  s.on('scenario', (e) => story.push([s.day, e.kind, e.title]));
  const ap = new DowntownPlayer(s, kind);
  ap.setup();
  const at = { clear: null, star2: null, star3: null, star4: null, star5: null, hq: null, landmark: null };
  let minMoney = Infinity;
  const trace = [];
  for (let d = 0; d < days; d++) {
    stepTo(s, d + 1, 1);
    ap.act();
    const day = d + 1;
    minMoney = Math.min(minMoney, s.money);
    for (const k of [2, 3, 4, 5]) if (at[`star${k}`] === null && s.star >= k) at[`star${k}`] = day;
    if (at.hq === null && s.byType.headquarters.length) at.hq = day;
    if (at.landmark === null && s.landmark) at.landmark = day;
    if (at.clear === null && s.scenario.state === 'cleared') at.clear = s.scenario.clearDay - s.scenario.startDay;
    if (day % 15 === 0) {
      const g = s.scenarioGoals().map((x) => (x.value === null ? '-' : Math.round(x.value * 10) / 10)).join('/');
      trace.push(`d${day}:★${s.star} ${s.economy.state[0]} 目標${g} 資金$${Math.round(s.money / 1000)}k top${ap.top}`);
    }
    if (!opts.long && at.clear !== null) break;
    if (opts.long && at.landmark !== null) break;
  }
  const g = s.scenarioProgress();
  return {
    kind, seed, ...at, state: s.scenario.state, grade: s.scenario.grade, star: s.star, minK: Math.round(minMoney / 1000),
    goals: g.goals.map((x) => (x.value === null ? null : +(+x.value).toFixed(1))), story, trace, sim: s, player: ap,
  };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const long = process.argv[2] === 'long';
  const seeds = (process.argv[3] || '1,2,3').split(',').map(Number);
  for (const k of ['competent', 'average']) {
    for (const seed of seeds) {
      const r = runDowntown(k, seed, long ? +(process.argv[4] || 365) : 130, { long });
      console.log(`${k} seed${seed}: ${r.state} クリア${r.clear ?? '-'} 成績★${r.grade} ★2=${r.star2 ?? '-'} ★3=${r.star3 ?? '-'} ★4=${r.star4 ?? '-'} ★5=${r.star5 ?? '-'} 本社=${r.hq ?? '-'} ランドマーク=${r.landmark ?? '-'} 最低資金 $${r.minK}k 目標 ${JSON.stringify(r.goals)}`);
      if (process.argv.includes('-v')) console.log('   ', r.trace.join(' '));
    }
  }
}
