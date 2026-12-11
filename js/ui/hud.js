// 上部 HUD（★・資金・人口・日付と時刻・速度・ミュート・メニュー）
import { WEEK, fmtMoney } from '../sim/constants.js';
import { UI_SPEEDS } from './speeds.js';
import { upkeepBreakdown } from './upkeep.js';

/** 最高ランクの称号（フリープレイ TOWER／海辺 LEGEND／ビジネス街 LANDMARK）。sim が titleText を持てばそれ */
export function topTitleOf(sim) {
  if (!sim) return '';
  const scn = sim.scenario && sim.scenario.id;
  const done = !!(sim.tower || sim.legend || sim.landmark);
  if (!done) return '';
  if (sim.titleText) return sim.titleText;
  if (scn === 'downtown') return 'LANDMARK';
  if (scn) return 'LEGEND';
  return 'TOWER';
}

/** starProgress().next の表示名: 数字は ★n、最終目標はシナリオごとの名前（海辺 LEGEND・ビジネス街 LANDMARK・フリープレイ TOWER） */
export function nextLabelOf(sim, next) {
  if (next == null) return null;
  if (typeof next === 'number') return `★${next}`;
  const scn = sim && sim.scenario && sim.scenario.id;
  if (!scn) return String(next);
  if (next === 'TOWER') return scn === 'downtown' ? 'LANDMARK' : 'LEGEND';
  return String(next);
}
/** 最終目標の日本語名 */
export function finalNameOf(sim, next) {
  const l = nextLabelOf(sim, next);
  return { LEGEND: '伝説のリゾート', LANDMARK: '街のランドマーク', TOWER: 'TOWER' }[l] || l;
}

export const isIOS = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
export const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone), (display-mode: fullscreen)').matches;


export class Hud {
  constructor(app) {
    this.app = app;
    const $ = (id) => document.getElementById(id);
    this.el = { stars: $('hud-stars'), star: $('hud-star'), money: $('hud-money-val'), net: $('hud-net'), pop: $('hud-pop'), day: $('hud-day'), time: $('hud-time'), speed: $('hud-speed'), mute: $('btn-mute'), menu: $('btn-menu'), moneyBtn: $('hud-money'), badge: $('pause-badge') };
    this.cache = {};
    this.speedBtns = UI_SPEEDS.map((s, i) => {
      const b = document.createElement('button');
      b.textContent = s.label;
      b.title = s.title;
      b.setAttribute('aria-label', s.title);
      if (i === 0) b.classList.add('pause');
      if (s.rt) b.classList.add('rt');
      b.addEventListener('click', () => { app.userGesture(); i === 0 ? app.togglePause() : app.setSpeed(i); });
      this.el.speed.append(b);
      return b;
    });
    this.el.star.addEventListener('click', () => app.dialogs.status());
    this.el.moneyBtn.addEventListener('click', () => app.dialogs.status());
    this.el.mute.addEventListener('click', () => app.toggleMute());
    this.el.menu.addEventListener('click', () => app.dialogs.menu());
    this.el.night = document.getElementById('night-badge');
    const fs = document.getElementById('btn-fs');
    const canFs = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
    // iPhone の Safari は全画面 API が無いので、ボタンで「ホーム画面に追加」を案内する。ホーム画面から起動中なら不要
    fs.hidden = (!canFs && !isIOS()) || isStandalone();
    if (!canFs) fs.classList.add('fs-guide');
    fs.addEventListener('click', () => app.toggleFullscreen());
  }

  set(key, el, text, prop = 'textContent') {
    if (this.cache[key] === text) return;
    this.cache[key] = text;
    el[prop] = text;
  }

  update() {
    const app = this.app, sim = app.sim;
    if (!sim) return;
    const star = Math.max(1, Math.min(5, sim.star | 0));
    // 最高ランクの称号: フリープレイは TOWER、海辺は LEGEND（sim が titleText を持てばそれ）
    const topTitle = topTitleOf(sim);
    const starHtml = topTitle || '★'.repeat(star) + `<span class="dim">${'★'.repeat(5 - star)}</span>`;
    this.set('stars', this.el.stars, starHtml, 'innerHTML');
    this.el.star.classList.toggle('is-tower', !!topTitle);
    this.el.star.title = topTitle ? `${topTitle} 達成！` : `★${star}（クリックで進捗）`;
    this.set('money', this.el.money, fmtMoney(sim.money));
    this.el.money.classList.toggle('neg', sim.money < 0);
    const lg = sim.ledger || { income: 0, expense: 0 };
    const net = (lg.income || 0) - (lg.expense || 0);
    this.el.net.className = 'hud-sub ' + (net >= 0 ? 'pos' : 'neg');
    // 今夜（0時）の維持費の見込み（建物が変わったか、数秒ごとに計算し直す）
    const now = performance.now();
    const usig = `${sim.revision}|${sim.star}|${sim.day}`;
    if (usig !== this.upSig || now - (this.upAt || 0) > 3000) {
      this.upSig = usig; this.upAt = now;
      let up = null;
      try { up = upkeepBreakdown(sim); } catch (e) { up = null; }
      const tip = up && up.total ? `今夜の維持費 ${fmtMoney(up.total)}\n` + up.rows.concat(up.scn ? up.scn.rows : []).map((r) => `・${r.label} ${fmtMoney(r.v)}`).join('\n') + (up.scn && up.scn.operating && up.scn.weekdayTotal ? (up.scn.weekday ? '\n（運営費は平日の夜だけ）' : `\n（今夜は休日。平日の夜は運営費 ${fmtMoney(up.scn.weekdayTotal)} が加わります）`) : '') + '\n（クリックで詳細）' : 'クリックで財務';
      if (this.el.moneyBtn.title !== tip) this.el.moneyBtn.title = tip;
      this.upTotal = up ? up.total : 0;
    }
    // シナリオ（リゾートの維持費がある）では今日の収支の横に今夜の維持費
    this.set('net', this.el.net, `今日 ${net >= 0 ? '+' : ''}${fmtMoney(net)}${this.upTotal && sim.scenarioDef && (sim.scenarioDef.upkeep || sim.scenarioDef.operating) ? `・今夜 -${fmtMoney(this.upTotal)}` : ''}`);
    this.set('pop', this.el.pop, (sim.pop | 0).toLocaleString('en-US'));
    const wd = WEEK[((sim.weekday ?? sim.day % 7) + 7) % 7] || '';
    // 月日（sim.date: フリープレイは 4/1、海辺は 7/1 始まり）と経過日数
    const dt = sim.date;
    const dateText = dt && dt.month ? `${dt.month}月${dt.day}日・` : '';
    // ビジネス街: 四半期の景気（好況／普通／不況）
    const eco = sim.economy;
    const ecoTxt = eco && eco.state ? ` ${{ boom: '📈好況', good: '📈好況', normal: '普通', bust: '📉不況', bad: '📉不況', recession: '📉不況' }[eco.state] || eco.state}` : '';
    this.set('day', this.el.day, `${dateText}${(sim.day | 0) + 1}日目${ecoTxt}`);
    this.el.day.title = eco ? `${eco.quarter ? `第${eco.quarter}四半期の` : ''}景気:${ecoTxt}` : '';
    const hh = String(sim.hour | 0).padStart(2, '0'), mm = String(sim.minute | 0).padStart(2, '0');
    const w = sim.weather;
    // 天気があれば天気、なければ季節のマーク
    const m = dt && dt.month;
    const season = !m ? null : m >= 3 && m <= 5 ? ['🌸', '春'] : m >= 6 && m <= 8 ? ['☀️', '夏'] : m >= 9 && m <= 11 ? ['🍁', '秋'] : ['⛄', '冬'];
    const mark = w ? (w.kind === 'typhoon' ? ' 🌀' : ' ☂') : season ? ` ${season[0]}` : '';
    this.set('time', this.el.time, `${wd} ${hh}:${mm}${mark}`);
    this.el.time.title = w ? (w.kind === 'typhoon' ? '台風が来ています' : '雨') : season ? season[1] : '';
    const cur = app.speedIdx;
    this.speedBtns.forEach((b, i) => b.classList.toggle('is-on', i === cur));
    this.el.badge.hidden = !(cur === 0 && !app.blocked());
    const ff = !!app.nightFF && cur > 0 && !app.blocked();
    if (this.el.night.hidden === ff) this.el.night.hidden = !ff;
    if (ff) this.set('night', this.el.night, `🌙 早送り中 ×${((UI_SPEEDS[cur] || {}).v || 1) * 4}`);
    this.set('mute', this.el.mute, app.sound.muted ? '🔇' : '🔊');
    // 花火大会の告知・開催中
    const fest = sim.festival;
    const fb = this.el.fest || (this.el.fest = document.getElementById('fest-badge'));
    let ft = '';
    if (fest && fest.state === 'live') ft = '🎆 花火大会 開催中！';
    else if (fest && fest.state === 'announced' && Number.isFinite(fest.start)) {
      const d = Math.floor(fest.start / 1440);
      const wd = WEEK[(d % 7 + 7) % 7];
      const left = d - sim.day;
      ft = `🎆 ${left <= 0 ? '今日' : left === 1 ? '明日' : `${wd}曜`} ${String(Math.floor((fest.start % 1440) / 60)).padStart(2, '0')}:${String(Math.floor(fest.start % 60)).padStart(2, '0')} 花火大会`;
    }
    if (fb) {
      if (fb.hidden === !!ft) fb.hidden = !ft;
      if (ft) this.set('fest', fb, ft);
      fb.classList.toggle('live', !!(fest && fest.state === 'live'));
      app.root.classList.toggle('badge-stack', !!ft && (!this.el.badge.hidden || !this.el.night.hidden));
    }
  }
}
