// シナリオのパネル（目標 / 次にやること のタブ）。スマホではたためる。
// - 目標: sim.scenarioProgress() の 120日目標（進み具合のバー・残り日数・成績の目安）
// - 次にやること: ビル運営の基本手順（建物の状態から自動チェック）＋ 次の★で足りないもの（starProgress）
//                 ＋ 120日目標のまとめ ＋ 物語の次の節目のヒント（scenarioProgress().nextBeat）
import { SAVE_KEY, WEEK } from '../sim/constants.js';
import { storage } from './save.js';
import { nextLabelOf } from './hud.js';

const KEY = SAVE_KEY + '.goals';
const fmt = (v, target, digits) => {
  if (v == null || (typeof v === 'number' && !Number.isFinite(v))) return '—';
  if (typeof v !== 'number') return String(v);
  if (Number.isInteger(digits)) return v.toFixed(digits);
  const dec = !Number.isInteger(target) || (target <= 10 && !Number.isInteger(v));
  return dec ? v.toFixed(1) : Math.round(v).toLocaleString('en-US');
};

const HOTEL = new Set(['hotelSingle', 'hotelTwin', 'hotelSuite', 'hotelFamily']);
const countType = (sim, ...types) => { let n = 0; for (const o of sim.objs.values()) if (types.includes(o.type) && !o.destroyed) n++; return n; };

/** ビル運営の基本手順（シナリオ用）。done は建物の状態から判定。when が false の項目は出さない */
/**
 * 次の★の「数で測る」条件（30日平均の来訪者など）を、現在値・目標・来月の目安つきで返す。
 * sim の req に value/target があればそれを使い、無ければシナリオ定義から同じ式で求める。
 */
export function starMeters(sim) {
  const out = [];
  let prog = null;
  try { prog = sim.starProgress(); } catch { prog = null; }
  if (!prog || typeof prog.next !== 'number' || !Array.isArray(prog.reqs)) return out;
  for (const r of prog.reqs) {
    if (Number.isFinite(r.value) && Number.isFinite(r.target)) {
      out.push({ label: r.short || r.label.replace(/（.*$/, ''), value: r.value, target: r.target, unit: r.unit || '', done: !!r.done, days: r.days, need: r.daysNeed, nextTarget: r.nextTarget, nextLabel: r.nextLabel });
    }
  }
  const fromSim = out.length > 0;
  // 国際会議: sim.conferenceProgress() → { visitors, needed, nextDay }
  const ic = prog.reqs.find((r) => /国際会議/.test(r.label));
  if (ic && !ic.done && typeof sim.conferenceProgress === 'function') {
    let cp = null;
    try { cp = sim.conferenceProgress(); } catch { cp = null; }
    if (cp && Number.isFinite(cp.visitors) && Number.isFinite(cp.needed) && cp.needed > 0) {
      out.push({ label: '国際会議に向けたカンファレンスの来客', value: cp.visitors, target: cp.needed, unit: '人', done: false,
        nextTarget: null, note: cp.nextDay != null && cp.nextDay >= sim.day ? `開催予定: ${cp.nextDay === sim.day ? '今日' : `${cp.nextDay - sim.day}日後（${cp.nextDay + 1}日目）`}` : '' });
    }
  }
  if (fromSim) return out;
  const R = sim.scenarioDef && sim.scenarioDef.stars && sim.scenarioDef.stars[prog.next];
  if (R && R.visitors30 && typeof sim.visitAvg === 'function') {
    let tgt = 0;
    try { tgt = sim.visitors30Target(R); } catch { tgt = typeof R.visitors30 === 'number' ? R.visitors30 : 0; }
    const v = Math.round(sim.visitAvg(30)), n = (sim.visitHist || []).length;
    const m = sim.date && sim.date.month;
    let nextTarget = null, nextLabel = '';
    if (m && typeof R.visitors30 === 'object') {
      if (typeof sim.monthOfDay === 'function') {
        // 目標は「直近30日の日ごとの目標の平均」。30日後の同じ計算を目安として出す
        let sum = 0;
        for (let d = sim.day + 1; d <= sim.day + 30; d++) sum += R.visitors30[sim.monthOfDay(d)] ?? 0;
        const t = Math.round(sum / 30);
        if (Math.abs(t - tgt) >= 1) { nextTarget = t; nextLabel = '30日後の目安'; }
      } else {
        const nm = (m % 12) + 1;
        const t = R.visitors30[nm];
        if (Number.isFinite(t) && t !== tgt) { nextTarget = t; nextLabel = `来月（${nm}月）の目安`; }
      }
    }
    const req = prog.reqs.find((r) => /30日平均の来訪者/.test(r.label));
    out.push({ label: '30日平均の来訪者', value: v, target: tgt, unit: '人', done: !!(req && req.done), days: n, need: 30, nextTarget, nextLabel });
  }
  return out;
}

/** メーター1本（ラベル・現在/目標・バー・記録日数と来月の目安） */
export function meterEl(m) {
  const li = document.createElement('div');
  li.className = 'g-meter' + (m.done ? ' done' : '');
  const p = m.target ? Math.max(0, Math.min(1, m.value / m.target)) : 0;
  li.innerHTML = '<div class="g-row"><span class="g-label"></span><span class="g-val"></span></div><div class="g-bar"><i></i></div><div class="g-mnote"></div>';
  li.querySelector('.g-label').textContent = m.label;
  li.querySelector('.g-val').textContent = `${Math.round(m.value).toLocaleString('en-US')} / ${Math.round(m.target).toLocaleString('en-US')}${m.unit}`;
  li.querySelector('.g-bar i').style.width = `${Math.round(p * 100)}%`;
  const notes = [];
  if (m.need && m.days != null && m.days < m.need) notes.push(`記録 ${m.days}/${m.need}日`);
  if (m.note) notes.push(m.note);
  if (m.nextTarget) notes.push(`${m.nextLabel || '来月の目安'} ${Math.round(m.nextTarget).toLocaleString('en-US')}${m.unit}${m.nextTarget > m.target ? '（↑）' : '（↓）'}`);
  li.querySelector('.g-mnote').textContent = notes.join('・');
  if (!notes.length) li.querySelector('.g-mnote').remove();
  return li;
}

/** 次の★の条件に地下鉄駅が入っているか（シナリオ） */
function metroNeeded(sim) {
  const st = sim.scenarioDef && sim.scenarioDef.stars;
  if (!st) return true;
  // 次の★の条件に入っているときだけ（★の条件は sim の定義から）
  const R = st[(sim.star | 0) + 1];
  return !!R && ((R.types || []).includes('metro') || (R.anyOf || []).some((a) => (a.types || []).includes('metro')));
}

export function basicsChecklist(sim) {
  const has = (...t) => countType(sim, ...t) > 0;
  let upper = false;
  for (let f = 1; f <= 99 && !upper; f++) { const r = sim.grid[f]; if (r && r.some((v) => v !== 0)) upper = true; }
  const hotels = countType(sim, ...HOTEL);
  // 混んでいるエレベーター（待ちが多い）
  let crowded = 0;
  for (const o of sim.objs.values()) {
    if (!o.cars || !o.q) continue;
    let wait = 0;
    for (const k in o.q) { const q = o.q[k]; wait += (q.up ? q.up.length : 0) + (q.down ? q.down.length : 0); }
    if (wait > 8 * o.cars.length) crowded++;
  }
  const star = sim.star | 0;
  if (sim.scenario && sim.scenario.id === 'downtown') {
    // ビジネス街: オフィスと通勤ラッシュ、福利厚生が中心
    const can = (t) => typeof sim.canBuildType !== 'function' || !!(sim.canBuildType(t) || {}).ok;
    const maxCars = Math.max(0, ...[...sim.objs.values()].filter((o) => o.cars).map((o) => o.cars.length));
    return [
      { label: '1Fにロビーを置く', done: has('lobby') },
      { label: '2F より上にフロアを伸ばす', done: upper },
      { label: 'エレベーターで階をつなぐ', done: has('elevator', 'express', 'stairs', 'escalator') },
      { label: 'オフィスか大型オフィスを建てる', done: has('office', 'bigOffice') },
      { label: '朝のラッシュに備えてエレベーターのカゴを増やす', done: crowded === 0 && maxCars >= 2, when: has('office', 'bigOffice') },
      { label: '地下にごみ・リサイクルセンター', done: has('garbage') },
      { label: '警備室', done: has('security'), when: star >= 2 },
      { label: '社員食堂（昼のラッシュを吸収）', done: has('cafeteria'), when: star >= 2 && can('cafeteria') },
      { label: '託児所（子育て中の社員のため）', done: has('daycare'), when: star >= 3 && can('daycare') },
      { label: 'フィットネスジム', done: has('gym'), when: star >= 3 && can('gym') },
      { label: 'カンファレンスセンター', done: has('conference'), when: star >= 3 && can('conference') },
      // 地下鉄駅は、sim が★の条件に入れているときだけ勧める（無くてもクリアできるため）
      { label: '地下鉄駅（通勤客と来訪者の入口）', done: has('metro'), when: can('metro') && metroNeeded(sim) },
    ].filter((it) => it.when !== false);
  }
  return [
    { label: '1Fにロビーを置く', done: has('lobby') },
    { label: '2F より上にフロアを伸ばす', done: upper },
    { label: 'エレベーターか階段で階をつなぐ', done: has('elevator', 'express', 'stairs', 'escalator') },
    { label: 'ホテルの客室を建てる', done: hotels > 0 },
    { label: 'ハウスキーピングで客室を清掃する', done: has('housekeeping'), when: hotels > 0 },
    { label: '地下にごみ・リサイクルセンター', done: has('garbage') },
    { label: '警備室（台風や事件に備える）', done: has('security'), when: star >= 2 || hotels >= 6 },
    { label: '混んでいるエレベーターのカゴを増やす', done: crowded === 0, when: crowded > 0 },
    { label: '地下に駐車場（★3から車の客が増える）', done: has('parking'), when: star >= 3 },
    { label: 'ファミリールームを増やす（家族連れ向け）', done: countType(sim, 'hotelFamily') >= 10, when: star >= 3 },
  ].filter((it) => it.when !== false);
}

/** ビジネス街の福利厚生のヒント（託児所が足りない・ジム・社員食堂） */
/** 駐車場が足りないとき（不足台数つき）。地下が深いときのつなぎ方も */
function parkingTip(sim) {
  const short = sim.parkingShort | 0;
  if (short <= 0) return '';
  const lots = countType(sim, 'parking');
  const unreach = [...sim.objs.values()].filter((o) => o.type === 'parking' && o.unreachable).length;
  let t = `🚗 駐車場が ${short}台 足りません（${lots ? `使用 ${sim.parkingUsed | 0}/${sim.parkingSpaces | 0}台` : 'まだありません'}）。地下に駐車場を増やしましょう`;
  if (unreach) t += `。ロビーから行けない駐車場が ${unreach}か所あります`;
  t += '。地下が深くなるなら、上の階へのエレベーター（最大30フロア）とは別に、地下だけのエレベーターや階段・エスカレーターでロビーとつなぐと便利です';
  return t;
}

/** 国際会議（ビジネス街の★5）: どうすれば開かれるか。sim.conferenceProgress() があれば進み具合も */
export function conferenceTip(sim) {
  let prog = null;
  try { prog = sim.starProgress(); } catch { prog = null; }
  const req = prog && Array.isArray(prog.reqs) ? prog.reqs.find((r) => /国際会議/.test(r.label)) : null;
  if (!req || req.done) return '';
  if (!countType(sim, 'conference')) return '🌐 国際会議: まずカンファレンスセンター（★3）を建てましょう。平日に会議や展示会の来客が集まると、国際会議が開かれます';
  let cp = null;
  try { if (typeof sim.conferenceProgress === 'function') cp = sim.conferenceProgress(); } catch { cp = null; }
  if (cp && cp.nextDay != null && cp.nextDay >= sim.day) return `🌐 国際会議は ${cp.nextDay === sim.day ? '今日' : `${cp.nextDay - sim.day}日後（${cp.nextDay + 1}日目）`}の予定です。カンファレンスセンターまでのエレベーターを空けておきましょう`;
  return '🌐 国際会議: カンファレンスセンターに来客を集めると開かれます（平日・ロビーから行きやすく、エレベーターが混まないように）';
}

function businessTips(sim) {
  const out = [];
  const star = sim.star | 0;
  let workers = 0;
  for (const o of sim.objs.values()) if ((o.type === 'office' || o.type === 'bigOffice') && o.occupied && !o.destroyed) workers += o.type === 'bigOffice' ? 24 : 6;
  const daycares = countType(sim, 'daycare');
  // 子育て中の社員はおよそ2割、託児所の定員は1室20人
  const need = sim.daycareNeed != null ? sim.daycareNeed : Math.round(workers * 0.2);
  const capa = sim.daycareCapacity != null ? sim.daycareCapacity : daycares * 20;
  if (star >= 3 && need > capa) out.push(`👶 託児所が足りません（子育て中の社員 約${need}人／定員 ${capa}人）。足りないと職場の評価が下がり、退去の原因に`);
  if (star >= 2 && !countType(sim, 'cafeteria')) out.push('🍱 社員食堂: 昼のラッシュを吸収して、外の店へのエレベーター混雑が減ります。使った人の職場の評価も上がります');
  if (star >= 3 && !countType(sim, 'gym')) out.push('🏋 フィットネスジム: 始業前と終業後に使われ、働く人のストレスが下がります');
  const ct = conferenceTip(sim);
  if (ct) out.unshift(ct);
  if (countType(sim, 'cafeteria') && countType(sim, 'daycare') && countType(sim, 'gym')) out.push('✨ 福利厚生がそろうと、オフィスの賃料と入居率が上がります');
  return out;
}

/** 花火大会の予定と、新しい施設のヒント（海辺） */
export function facilityTips(sim) {
  const out = [];
  const f = sim.festival;
  if (f && f.state === 'live') out.push('🎆 花火大会の真っ最中！ 屋外施設やスカイラウンジ、浜に人が集まっています');
  else if (f && f.state === 'announced' && Number.isFinite(f.start)) {
    const day = Math.floor(f.start / 1440), d = day - sim.day;
    const wd = WEEK[(day % 7 + 7) % 7];
    out.push(`🎆 ${d <= 0 ? '今日' : d === 1 ? '明日' : `${d}日後（${wd}曜）`}の夜は花火大会。屋外施設やスカイラウンジがあると、見物の客が増えます`);
  }
  const pk = parkingTip(sim);
  if (pk) out.push(pk);
  if (sim.scenario && sim.scenario.id === 'downtown') return out.concat(businessTips(sim)).slice(0, 3);
  if (!sim.scenario || sim.scenario.id !== 'seaside') return out;
  const has = (t) => countType(sim, t) > 0;
  const star = sim.star | 0;
  if (star >= 3 && !has('aquarium')) out.push('🐬 水族館（大水槽とイルカショー）: 1日4回のショーに家族連れが集まる目玉施設。★4 の条件にもなります');
  if (star >= 2 && !has('nightPool')) out.push('🏊 屋外プール: 昼は家族連れ、夜はナイトプールでカップルが来ます（屋上や空き地に）');
  if (star >= 2 && !has('cottage')) out.push('🏕 コテージ: 浜や屋上に建てる宿泊施設。夏は予約がいっぱいに');
  if (star >= 3 && !has('skyLounge')) out.push('🌃 スカイラウンジ: 20F以上に。高い階ほど客が増え、夜景で夜に売れます');
  return out.slice(0, 2);
}

export class Goals {
  constructor(app) {
    this.app = app;
    let st = {};
    try { st = JSON.parse(storage.get(KEY) || '{}') || {}; } catch { st = {}; }
    const narrow = window.innerWidth < 760 || window.innerHeight < 520;
    this.collapsed = st.collapsed ?? narrow;
    this.tab = st.tab === 'todo' ? 'todo' : 'goals';
    const el = document.createElement('section');
    el.id = 'goals';
    el.className = 'frame';
    el.hidden = true;
    el.setAttribute('aria-label', 'シナリオの目標と次にやること');
    el.innerHTML = '<div class="titlebar g-head"><span class="tb-title"></span><span class="g-days"></span><button class="btn-close g-toggle" aria-label="たたむ"></button></div>'
      + '<div class="g-tabs" role="tablist"><button class="g-tab" data-tab="goals" role="tab">🎯 目標</button><button class="g-tab" data-tab="todo" role="tab">📋 次にやること</button></div>'
      + '<div class="g-sum"></div><div class="g-body"><ul class="g-goals"></ul><div class="g-rule"></div><div class="g-todo"></div></div>';
    el.classList.add('drawer');
    el.querySelector('.g-toggle').addEventListener('click', () => app.closeDrawer());
    for (const b of el.querySelectorAll('.g-tab')) {
      b.addEventListener('click', () => {
        this.tab = b.dataset.tab;
        this.persist();
        this.sig = '';
        this.update();
      });
    }
    document.getElementById('app').append(el);
    this.el = el;
    this.sig = '';
  }

  persist() { storage.set(KEY, JSON.stringify({ collapsed: this.collapsed, tab: this.tab })); }

  update() {
    const app = this.app, sim = app.sim, el = this.el;
    let prog = null;
    if (app.started && sim && sim.scenario && typeof sim.scenarioProgress === 'function') {
      try { prog = sim.scenarioProgress(); } catch (e) { app.reportError(e, 'scenarioProgress'); }
    }
    this.prog = prog;
    if (!prog) { if (!el.hidden) el.hidden = true; app.root.classList.remove('scenario-on'); return; }
    app.root.classList.add('scenario-on');
    const shown = !!app.drawerOpen;
    if (el.hidden === shown) { el.hidden = !shown; this.sig = ''; }
    if (!shown) return;
    this.collapsed = false;
    let star = null;
    try { star = sim.starProgress(); } catch { star = null; }
    const basics = basicsChecklist(sim);
    const tips = facilityTips(sim);
    const sig = JSON.stringify([prog, star, basics.map((b) => b.done), tips, this.collapsed, this.tab]);
    if (sig === this.sig) return;
    this.sig = sig;
    el.classList.toggle('collapsed', this.collapsed);
    for (const b of el.querySelectorAll('.g-tab')) b.classList.toggle('is-on', b.dataset.tab === this.tab);
    el.querySelector('.g-goals').hidden = this.tab !== 'goals';
    el.querySelector('.g-rule').hidden = this.tab !== 'goals';
    el.querySelector('.g-todo').hidden = this.tab !== 'todo';

    const goals = Array.isArray(prog.goals) ? prog.goals : [];
    const done = goals.filter((g) => g.done).length;
    el.querySelector('.tb-title').textContent = `🎯 ${prog.name || 'シナリオ'}`;
    const st = prog.state || 'playing';
    const days = el.querySelector('.g-days');
    days.textContent = st === 'cleared' ? `クリア ${'★'.repeat(prog.grade || 0)}` : st === 'failed' ? '失敗' : `残り ${Math.max(0, prog.daysLeft ?? 0)}日`;
    days.className = `g-days ${st}` + (st === 'playing' && prog.daysLeft <= 10 ? ' urgent' : '');
    el.querySelector('.g-toggle').textContent = '✕';
    el.querySelector('.g-toggle').setAttribute('aria-label', '閉じる');
    // たたんだときの1行: 目標の数と、次にやることの先頭
    const firstTodo = basics.find((b) => !b.done) || (star && Array.isArray(star.reqs) ? star.reqs.find((r) => !r.done) : null);
    el.querySelector('.g-sum').textContent = `目標 ${done}/${goals.length}` + (firstTodo ? `・次: ${firstTodo.label}` : '');

    // ---- 目標タブ ----
    const ul = el.querySelector('.g-goals');
    ul.textContent = '';
    for (const g of goals) {
      const li = document.createElement('li');
      li.className = g.done ? 'done' : '';
      const p = g.target ? Math.max(0, Math.min(1, (+g.value || 0) / g.target)) : g.done ? 1 : 0;
      li.innerHTML = '<div class="g-row"><span class="g-ck"></span><span class="g-label"></span><span class="g-val"></span></div><div class="g-bar"><i></i></div>';
      li.querySelector('.g-ck').textContent = g.done ? '✓' : '';
      li.querySelector('.g-label').textContent = g.label;
      if (g.digits == null && g.unit === '★') g.digits = 1;
      const unit = g.unit && g.unit !== '★' ? g.unit : '';
      const starU = g.unit === '★' ? '★' : '';
      li.querySelector('.g-val').textContent = g.target != null
        ? `${starU}${fmt(g.value, g.target, g.digits)} / ${starU}${fmt(g.target, g.target, g.digits)}${unit}`
        : `${fmt(g.value, null, g.digits)}${unit}`;
      if (g.value == null) li.querySelector('.g-val').title = g.note || 'まだ数がそろっていません';
      li.querySelector('.g-bar i').style.width = `${Math.round(p * 100)}%`;
      ul.append(li);
    }
    const rule = Array.isArray(prog.gradeRule)
      ? prog.gradeRule.map((r) => `${r.days}日以内★${r.grade}`).join('・')
      : prog.gradeRule || '';
    el.querySelector('.g-rule').textContent = rule ? `成績: ${rule}` : '';

    // ---- 次にやることタブ ----
    const todo = el.querySelector('.g-todo');
    todo.textContent = '';
    const section = (title, items, opts = {}) => {
      if (!items.length) return;
      const h = document.createElement('div'); h.className = 'g-sec'; h.textContent = title;
      const list = document.createElement('ul'); list.className = 'g-list';
      let shown = 0;
      for (const it of items) {
        if (it.done && opts.hideDone) continue;
        if (opts.max && shown >= opts.max) break;
        const li = document.createElement('li');
        li.className = it.done ? 'done' : '';
        const ck = document.createElement('span'); ck.className = 'g-ck'; ck.textContent = it.done ? '✓' : '';
        const tx = document.createElement('span'); tx.textContent = it.label;
        li.append(ck, tx);
        list.append(li);
        shown++;
      }
      if (!shown) return;
      todo.append(h, list);
    };
    // (d) 物語の次の節目
    const beat = prog.nextBeat;
    const beatText = beat ? (typeof beat === 'string' ? beat : beat.hint || beat.text || beat.label || '') : '';
    if (beatText) {
      const b = document.createElement('div'); b.className = 'g-beat'; b.textContent = `📖 ${beatText}`;
      todo.append(b);
    }
    // 花火大会・新しい施設のヒント
    for (const t of tips) { const b = document.createElement('div'); b.className = 'g-beat g-tip'; b.textContent = t; todo.append(b); }
    // (b) 次の★で足りないもの
    if (star && Array.isArray(star.reqs) && star.next != null) {
      const name = nextLabelOf(sim, star.next);
      section(`${name} まであと`, star.reqs.map((r) => ({ label: r.label, done: !!r.done })), { hideDone: true });
      for (const m of starMeters(sim)) if (!m.done) todo.append(meterEl(m));
    }
    // (a) 基本の手順（未完了を先に、最大5件）
    const left = basics.filter((b) => !b.done);
    section(`建物の基本（${basics.length - left.length}/${basics.length}）`, left, { max: 5 });
    // (c) 120日目標のまとめ
    if (st === 'playing') {
      const g = document.createElement('div');
      g.className = 'g-goalline';
      g.textContent = `120日目標: ${done}/${goals.length} 達成・残り ${Math.max(0, prog.daysLeft ?? 0)}日` + (goals.find((x) => !x.done) ? `（次: ${goals.find((x) => !x.done).label}）` : '');
      todo.append(g);
    }
    if (!todo.childElementCount) { const p = document.createElement('div'); p.className = 'g-goalline'; p.textContent = 'いまできることは全部できています！'; todo.append(p); }
  }
}
