// 1日の維持費の内訳（sim の endDay と同じ計算。夜0時に引かれる）
// シナリオ分は sim.upkeepBreakdown(star) を使う（無い古い sim では同じ式で自前計算）。
import { TYPES, fmtMoney } from '../sim/constants.js';
import { SIM } from '../sim/rules.js';
import { GOAL_METRICS } from '../sim/scenarios.js';

const rooms = (sim) => { try { return GOAL_METRICS.hotelRooms(sim); } catch { return 0; } };

/** シナリオ（リゾート）の維持費の内訳。star を渡すとその★での見込み */
export function scenarioUpkeepRows(sim, star = sim.star) {
  const U = sim.scenarioDef && sim.scenarioDef.upkeep;
  if (!U) return { total: 0, rows: [] };
  const k = (U.byStar && U.byStar[star]) ?? 1;
  // sim の内訳（upkeepBreakdown(star)）があればそれを使う
  if (typeof sim.upkeepBreakdown === 'function') {
    const b = sim.upkeepBreakdown(star);
    if (b && Array.isArray(b.items)) {
      return { total: b.total || 0, k, rows: b.items.map((i) => ({ label: `${i.label}${i.n > 1 ? ` ×${i.n}` : ''}`, v: i.amount })) };
    }
  }
  const rows = [];
  let total = 0;
  const n = rooms(sim);
  const base = Math.round((U.base || 0) * k);
  const fixed = Math.round(((U.base || 0) + (U.perRoom || 0) * n) * k);
  if (fixed) {
    rows.push({ label: 'リゾートの基本（監視・清掃・宣伝）', v: base });
    if (fixed - base) rows.push({ label: `客室のサービス（${n}室）`, v: fixed - base });
    total += fixed;
  }
  for (const t in U.types || {}) {
    const list = (sim.byType && sim.byType[t]) || [];
    let c = 0, cnt = 0;
    for (const o of list) if (!o.destroyed) { c += Math.round(U.types[t] * k); cnt++; }
    if (c) { rows.push({ label: `${TYPES[t]?.name || t}${cnt > 1 ? ` ×${cnt}` : ''}`, v: c }); total += c; }
  }
  return { total, rows, k };
}

/** 今夜引かれる維持費の合計と内訳 */
export function upkeepBreakdown(sim) {
  const rows = [];
  let total = 0;
  const add = (label, v) => { if (v > 0) { rows.push({ label, v }); total += v; } };
  let cars = 0, ce = 0;
  for (const e of sim.elevs || []) { try { ce += sim.carMaint(e); } catch {} cars += (e.cars || []).length; }
  add(`エレベーター（カゴ ${cars}台）`, ce);
  for (const t in SIM.MAINT || {}) {
    const n = ((sim.byType && sim.byType[t]) || []).length;
    add(`${TYPES[t]?.name || t}${n > 1 ? ` ×${n}` : ''}`, n * SIM.MAINT[t]);
  }
  let tiles = 0;
  const grid = sim.grid;
  if (grid) for (const f in grid) { const row = grid[f]; if (row) for (let x = 0; x < row.length; x++) if (row[x] !== 0) tiles++; }
  let lobby = 0;
  for (const o of (sim.byType && sim.byType.lobby) || []) lobby += o.w;
  add('フロア・ロビー', tiles * (SIM.FLOOR_MAINT || 0) + lobby * (SIM.LOBBY_MAINT || 0));
  let scn = null;
  if (sim.scenarioDef && sim.scenarioDef.upkeep) {
    scn = scenarioUpkeepRows(sim);
    // sim の値と食い違うときは sim を正とする
    let real = scn.total;
    try { if (typeof sim.scenarioUpkeep === 'function') real = sim.scenarioUpkeep(); } catch {}
    if (real !== scn.total && scn.rows.length) { scn.rows[0] = { ...scn.rows[0], v: scn.rows[0].v + real - scn.total }; scn.total = real; }
    total += scn.total;
  }
  return { total, rows, scn };
}

export const upkeepLine = (r) => `${r.label} ${fmtMoney(r.v)}`;
