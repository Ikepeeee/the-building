// node tests/scenario.mjs [-v] — シナリオ「海辺のリゾート」を、上手なプレイヤーと普通のプレイヤーで遊ばせてクリア日を測る
// どちらもオフィスは建てない（ホテル・浜の店・専用施設・別荘のマンション）
import { Tower, AutoPlayer, TYPES, stepTo } from './helpers.mjs';

export class SeasidePlayer extends AutoPlayer {
  constructor(sim, skill = 'competent') {
    super(sim);
    this.skill = skill;
    if (skill === 'average') this.pace = { floorsPerDay: 1, reserve: 400000 };
    // 地上の並び: テラスカフェ 161〜176 の右に、プール・コテージ・浜の水族館（イルカショー付き）・遊園地
    this.beachX = { nightPool: 177, cottage: 201, aquarium: 265, amusement: 325 };
  }

  setup() {
    const s = this.s;
    s.build('lobby', { f: 0, x: 30, x2: 89 });
    s.build('restaurant', { f: 0, x: 90 });
    s.build('floor', { f: 0, x: 114, x2: 160 });
    s.build('umiNoIe', { f: 0, x: 120 });
    s.build('umiNoIe', { f: 0, x: 136 }); // 海の家は並べて（デザイン違い）
    this.buildFloor(1);
    s.build('elevator', { f: 0, f2: 1, x: this.shaftX[0][0] });
    this.top = 1;
    this.basement();
  }

  roomPlan(f) {
    const s = this.s, sp = this.special;
    if (!sp.hk && f >= 2) return 'service';
    // 上手なプレイヤーは、★3 の条件のスーパー銭湯を先に、★3 になったら水族館を最優先（いちばん人を呼ぶ）
    // ファミリールーム（★2 から、★4 の条件は10室）
    if (s.star >= 2 && s.byType.hotelFamily.length < 10 && this.money() > (this.skill === 'average' ? 800000 : 500000)) return 'family';
    { const rooms = s.hotels.filter((o) => o.type !== 'cottage').length; if (rooms < 62 && f % 2 === 1 && ((sp.hotelFloors || 0) < 5 || rooms < 56)) return 'hotel'; }
    if (!sp.onsen && s.star >= 2 && this.money() > (this.skill === 'average' ? 900000 : 500000)) return 'onsen';
    const avg = this.skill === 'average';
    if (!sp.aquarium && s.star >= 3 && this.money() > (avg ? 2700000 : 1500000)) return 'aquarium';
    // 上手なプレイヤーは、資金に余裕があればさらに人を呼ぶ（水族館・店のフロア）
    if (avg && sp.aquarium && s.byType.aquarium.length < 2 && this.money() > 4200000) return 'aquarium';
    // 普通のプレイヤーも、かなり余裕ができたら店のフロアを足す
    if (avg && sp.aquarium && this.money() > 3500000 && f % 3 === 1) return 'commerce';
    // 20F より上: スカイラウンジ（★3）
    if (f >= 19 && s.star >= 3 && !s.byType.skyLounge.length && this.money() > (avg ? 1500000 : 800000)) return 'lounge';
    if (!avg && this.money() > 1500000) {
      if (sp.aquarium && s.byType.aquarium.length < 2 && f % 3 === 0) return 'aquarium';
      if (f % 3 === 1) return 'commerce';
    }
    return 'condo';
  }

  buildFloor(f) {
    const s = this.s;
    if (f > 1 && this.roomPlan(f) === 'wait') return false;
    if (f === 1) {
      // 2F: 浜から来る観光客向けのショップと飲食
      if (!s.build('floor', { f, x: this.X0, x2: this.X1 }).ok && s.cell(f, this.X0) === 0) return false;
      const [s1, s2, s3] = this.segs;
      this.place('shop', f, s1); this.place('fastfood', f, s2); this.place('shop', f, s3);
      this.log.push(`d${s.day} 2F beach`);
      return true;
    }
    const plan = this.roomPlan(f);
    if (plan === 'family') {
      if (!s.build('floor', { f, x: this.X0, x2: this.X1 }).ok && s.cell(f, this.X0) === 0) return false;
      for (const seg of this.segs) this.place('hotelFamily', f, seg);
      this.log.push(`d${s.day} ${f + 1}F family`);
      return true;
    }
    if (plan === 'lounge') {
      if (!s.build('floor', { f, x: this.X0, x2: this.X1 }).ok && s.cell(f, this.X0) === 0) return false;
      s.build('skyLounge', { f, x: 60 });
      this.place('condo', f, this.segs[0]); this.place('condo', f, this.segs[2]);
      this.log.push(`d${s.day} ${f + 1}F lounge`);
      return true;
    }
    if (plan === 'service' || plan === 'onsen' || plan === 'aquarium') {
      const r = s.build('floor', { f, x: this.X0, x2: this.X1 });
      if (!r.ok && s.cell(f, this.X0) === 0) return false;
      if (plan === 'service') {
        if (s.build('housekeeping', { f, x: this.segs[0][0] }).ok) this.special.hk = f;
        s.build('housekeeping', { f, x: this.segs[2][0] });
      } else if (plan === 'onsen') {
        if (s.build('onsen', { f, x: 60 }).ok) this.special.onsen = f;
      } else if (s.build('aquarium', { f, x: 60 }).ok) this.special.aquarium = f;
      this.log.push(`d${s.day} ${f + 1}F ${plan}`);
      return true;
    }
    return super.buildFloor(f);
  }

  // 地上に建てる（テラスカフェからの床を伸ばしてつなぐ）
  beach(type, x) {
    this.s.build('floor', { f: 0, x: 177, x2: x - 1 });
    return this.s.build(type, { f: 0, x });
  }
  objAt(f, x, type) { const o = this.s.objAt(f, x); return o && o.type === type ? o : null; }

  // 浜辺の屋外施設（地上は床でつないで並べる）
  beachFacilities() {
    const s = this.s;
    // テラスカフェ・屋外プール・コテージ（★2）、浜の水族館（★3）、遊園地（★4）
    const avg = this.skill === 'average', B = this.beachX;
    if (s.star >= 2 && !s.byType.terraceCafe.length && this.money() > (avg ? 600000 : 250000)) s.build('terraceCafe', { f: 0, x: 161 });
    if (s.byType.terraceCafe.length) {
      if (s.star >= 4 && !s.byType.amusement.length && this.money() > (avg ? 3500000 : 2300000)) this.beach('amusement', B.amusement);
      if (s.star >= 2 && !s.byType.nightPool.length && this.money() > (avg ? 1500000 : 420000)) this.beach('nightPool', B.nightPool);
      if (s.star >= 3 && s.byType.cottage.length >= 4 && !this.objAt(0, B.aquarium, 'aquarium') && this.money() > (avg ? 3600000 : 1900000)) this.beach('aquarium', B.aquarium);
      if (s.byType.nightPool.length && s.byType.cottage.length < 4 && this.money() > (avg ? 1200000 : 250000)) {
        for (let i = 0; i < 4; i++) if (!s.objAt(0, B.cottage + i * 16)) { this.beach('cottage', B.cottage + i * 16); break; }
      }
    }
  }

  // 終盤の投資: 浜の2つ目の遊園地・プール、マンションの階を水族館やスカイラウンジに建て替える。
  // 上手なプレイヤーは資金に少し余裕があれば、普通のプレイヤーはかなり貯まってから
  lateGame() {
    const s = this.s, avg = this.skill === 'average';
    // ★4〜★5 の間だけ。★5 の来訪者（30日平均）に届いていれば、それ以上は足さない（維持費が増えるだけ）
    if (s.star !== 4) return;
    const R = s.scenarioDef.stars[5];
    if (R.visitors30 && s.visitAvg(30) >= s.visitors30Target(R) * 1.05) return;
    // 上手なプレイヤーは収支も見る: 昨日が赤字なら様子を見る
    const y = s.yesterday;
    if (!avg && y && y.income - (y.maintenance || 0) < 0) return;
    // ★5 に要る施設（遊園地・スカイラウンジ・コテージ4棟）がそろうまでは、ほかに使わない
    if (!s.byType.amusement.length || !s.byType.skyLounge.length || s.byType.cottage.length < 4) return;
    const spare = avg ? 6000000 : 300000;
    const can = (t) => this.money() > TYPES[t].cost + spare;
    const B = this.beachX;
    if (!avg && s.byType.amusement.length === 1 && can('amusement')) { this.beach('amusement', 374); return; }
    // マンションだけの階（2フロア続き）を水族館に
    if (s.byType.aquarium.length < (avg ? 2 : 4) && can('aquarium')) {
      for (let f = 4; f < Math.min(this.top, 40); f++) {
        if (this.condoOnly(f) && this.condoOnly(f + 1)) {
          for (const g of [f, f + 1]) for (const o of [...(s.byFloor.get(g) || [])]) if (o.type === 'condo') s.act(o, 'remove');
          if (s.build('aquarium', { f, x: 60 }).ok) { this.place('shop', f, this.segs[0]); this.log.push(`d${s.day} ${f + 1}F aquarium(renovate)`); return; }
        }
      }
    }
    // 高い階のマンションをスカイラウンジに
    if (s.byType.skyLounge.length < (avg ? 1 : 4) && can('skyLounge')) {
      for (let f = this.top; f >= 30; f--) {
        if (!this.condoOnly(f) || s.byType.skyLounge.some((o) => Math.abs(o.f - f) < 5)) continue;
        for (const o of [...(s.byFloor.get(f) || [])]) if (o.type === 'condo' && o.x >= 60 && o.x < 90) s.act(o, 'remove');
        if (s.build('skyLounge', { f, x: 60 }).ok) return;
      }
    }
    if (s.byType.nightPool.length === 1 && s.byType.amusement.length >= 2 && can('nightPool')) this.beach('nightPool', 422);
  }
  // ★5 のあと: 維持費で赤字が続くなら、重ねすぎた水族館・スカイラウンジ（後から建てたもの）を減らす
  trim() {
    const s = this.s, y = s.yesterday;
    if (s.star < 5 || this.skill === 'average' || !y) return;
    if (y.income - (y.maintenance || 0) >= 0) return;
    let n = 0;
    for (const t of ['skyLounge', 'aquarium', 'skyLounge', 'aquarium']) {
      const extra = s.byType[t].filter((o) => o.f >= 2).sort((a, b) => b.id - a.id);
      if (extra.length > 1) { s.act(extra[0], 'remove'); this.log.push(`d${s.day} trim ${t}`); if (++n >= 2) return; }
    }
  }
  condoOnly(f) {
    const l = this.s.byFloor.get(f) || [];
    return l.length > 0 && l.every((o) => o.type === 'condo');
  }

  act() {
    // 上手なプレイヤーは、上へ伸ばす前に浜の施設へお金を回す
    if (this.skill !== 'average') this.beachFacilities();
    super.act();
    const s = this.s;
    // 爆発・火災で壊れた施設を建て直す（上手なプレイヤーはすぐ、普通のプレイヤーは余裕ができてから）
    {
      const margin = this.skill === 'average' ? 600000 : 150000;
      for (const o of [...s.ruins]) {
        const { type, f, x } = o;
        if (this.money() < (TYPES[type].cost || 0) + margin) continue; // 建て直せるようになってから
        s.act(o, 'remove');
        s.build(type, { f, x });
      }
    }
    // 新しい最上階までエレベーターが届いていなければ、延長をやり直す（資金不足で止まったとき）
    const e0 = s.transportAt(1, this.shaftX[0][0]);
    if (e0 && e0.hi < Math.min(this.top, 29) && this.money() > 100000) this.reach(this.top);
    if (this.skill === 'average') this.beachFacilities();
    const avg = this.skill === 'average';
    // ★4 から: 人を呼ぶ施設を足していく（維持費とのかね合い）
    this.lateGame();
    this.trim();
    // ★5: 30F以上に海のチャペル（伝説のリゾート）
    if (s.star >= 5 && !s.byType.seaChapel.length && this.top >= 28 && this.money() > TYPES.seaChapel.cost + (avg ? 800000 : 300000)) {
      const f = this.top + 1;
      if (s.build('floor', { f, x: this.X0, x2: this.X1 }).ok || s.cell(f, this.X0) !== 0) {
        this.top = f; this.reach(f);
        if (s.build('seaChapel', { f, x: 60 }).ok) this.log.push(`d${s.day} ${f + 1}F chapel`);
      }
    }
    // ★2 で警備室（台風と★3 の条件）
    if (s.star >= 2 && !s.byType.security.length && this.money() > 200000) {
      for (let f = 2; f <= this.top; f++) if (s.build('security', { f, x: 74 }).ok || s.build('security', { f, x: 98 }).ok) break;
    }
  }
}

export function runSeaside(kind, seed, days = 130) {
  const s = new Tower({ seed, scenario: 'seaside', construction: true });
  s.on('prompt', (p) => s.answer(p.id, p.kind === 'bomb' ? 'refuse' : p.choices[p.choices.length - 1].value));
  const story = [];
  s.on('scenario', (e) => story.push([s.day, e.kind, e.title]));
  const ap = new SeasidePlayer(s, kind);
  ap.setup();
  let clearDay = null, minMoney = Infinity;
  const trace = [];
  for (let d = 0; d < days && clearDay === null; d++) {
    stepTo(s, d + 1, 1);
    ap.act();
    minMoney = Math.min(minMoney, s.money);
    if ((d + 1) % 15 === 0) trace.push(`d${d + 1}:★${s.star} 来訪${Math.round(s.visitorsPerDay)} 客室${s.hotels.length} $${Math.round(s.money / 1000)}k`);
    if (s.scenario.state === 'cleared') clearDay = s.scenario.clearDay - s.scenario.startDay;
  }
  const g = s.scenarioProgress();
  return {
    kind, seed, clearDay, grade: s.scenario.grade, state: s.scenario.state, minK: Math.round(minMoney / 1000), star: s.star,
    offices: s.byType.office.length, goals: g.goals.map((x) => (x.value === null ? null : +(+x.value).toFixed(1))), story, trace, sim: s,
  };
}

// クリアのあとも続けて、★4・★5・伝説（チャペルの結婚式）までの日数と、終盤の資金を測る
export function runSeasideLong(kind, seed, days = 365) {
  const s = new Tower({ seed, scenario: 'seaside', construction: true });
  s.on('prompt', (p) => s.answer(p.id, p.kind === 'bomb' ? 'refuse' : p.choices[p.choices.length - 1].value));
  const ap = new SeasidePlayer(s, kind);
  ap.setup();
  const at = { clear: null, star4: null, star5: null, chapel: null, legend: null };
  const cash = [];
  let weddings = 0, tightAll = 0;
  s.on('eventStart', (e) => { if (e.kind === 'wedding') weddings++; });
  for (let d = 0; d < days && at.legend === null; d++) {
    stepTo(s, d + 1, 1);
    ap.act();
    const day = d + 1;
    if (at.clear === null && s.scenario.state === 'cleared') at.clear = s.scenario.clearDay - s.scenario.startDay;
    if (at.star4 === null && s.star >= 4) at.star4 = day;
    if (at.star5 === null && s.star >= 5) at.star5 = day;
    if (at.chapel === null && s.byType.seaChapel.length) at.chapel = day;
    if (at.legend === null && s.legend) at.legend = day;
    if (day > 120) cash.push(s.money);
    if (s.money < 300000) tightAll++;
  }
  const sorted = cash.slice().sort((a, b) => a - b);
  const k = (v) => Math.round(v / 1000);
  // 「資金が効いている」日: 手元が $50万 未満（次の施設が買えない）
  const tight = cash.filter((m) => m < 500000).length;
  return {
    kind, seed, ...at, weddings, sim: s,
    cashMinK: sorted.length ? k(sorted[0]) : null, cashMedK: sorted.length ? k(sorted[sorted.length >> 1]) : null,
    tightDays: tight, lateDays: cash.length, tightAll,
    built: ['nightPool', 'skyLounge', 'cottage', 'umiNoIe', 'onsen', 'aquarium', 'amusement', 'terraceCafe', 'beerGarden', 'hotelFamily', 'hotelSuite', 'hotelSingle', 'hotelTwin', 'seaChapel'].filter((t) => s.byType[t].length),
  };
}

if (import.meta.url === `file://${process.argv[1]}` && process.argv[2] === 'long') {
  for (const k of (process.argv[5] || 'competent,average').split(',')) {
    for (const seed of (process.argv[3] || '1,2,3').split(',').map(Number)) {
      const r = runSeasideLong(k, seed, +(process.argv[4] || 365));
      console.log(`${k} seed${seed}: クリア${r.clear ?? '-'} ★4=${r.star4 ?? '-'} ★5=${r.star5 ?? '-'} チャペル=${r.chapel ?? '-'} 伝説=${r.legend ?? '-'} 式${r.weddings}回 ` +
        `120日以降の資金 最低$${r.cashMinK}k 中央$${r.cashMedK}k 苦しい日${r.tightDays}/${r.lateDays}（全期間で $30万未満 ${r.tightAll}日） 建てた: ${r.built.join(',')}`);
    }
  }
} else if (import.meta.url === `file://${process.argv[1]}`) {
  for (const k of ['competent', 'average']) {
    for (const seed of [1, 2, 3]) {
      const r = runSeaside(k, seed);
      console.log(`${k} seed${seed}: ${r.state} ${r.clearDay ?? '-'}日 成績★${r.grade} ★${r.star} オフィス${r.offices} 最低資金 $${r.minK}k 目標 ${JSON.stringify(r.goals)}`);
      if (process.argv[2] === '-v') console.log('   ', r.trace.join(' '));
    }
  }
}
