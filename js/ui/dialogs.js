// モーダル類: 事件の prompt、確認、メニュー、遊び方、状況（★進捗・財務）、セーブ入出力、★昇格演出、エンディング
import { TYPES, STAR_POP, LOBBY_FLOORS, SAVE_KEY, fmtMoney, floorName } from '../sim/constants.js';
import { SPEED_ONE } from './speeds.js';
import { topTitleOf, nextLabelOf, finalNameOf } from './hud.js';
import { iconURL } from './icons.js';
import { starMeters, meterEl, conferenceTip } from './goals.js';
import { portraitURL } from './portraits.js';
import { upkeepBreakdown, scenarioUpkeepRows } from './upkeep.js';
import { exportText, parseImport, downloadText, peekSave, storage } from './save.js';

const GO_KEY = SAVE_KEY + '.goSee';
const EVENT_ICON = { typhoon: '🌀', fireworks: '🎆', vip: '🎩', wedding: '💒', ceremony: '🎀', conference: '🎤', fire: '🔥', bomb: '💣', explosion: '💥', heli: '🚁' };
const PROMPT_ICON = { bomb: '💣', fire: '🔥', vip: '🎩', wedding: '💒', ceremony: '🎀', conference: '🎤', roach: '🪳', santa: '🎅' };
// ビジネス街の本社の移転式典は sim では kind 'wedding' で来る（題名で見分けて、式典らしいアイコンにする）
const isCeremony = (d) => !!d && (d.kind === 'ceremony' || (d.kind === 'wedding' && /式典|本社/.test(`${d.title || ''}`)));
const promptIcon = (d) => (isCeremony(d) ? '🎀' : EVENT_ICON[d.kind] || PROMPT_ICON[d.kind] || '📢');

function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k === 'text') el.textContent = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) el.append(c);
  return el;
}

export class Dialogs {
  constructor(app) {
    this.app = app;
    this.root = document.getElementById('modal-root');
    this.stack = []; // 開いているモーダル
    this.queue = []; // 順番に見せる事件・演出
    this.busy = false; // 事件・演出を表示中
  }

  get count() { return this.stack.length + (this.busy ? 1 : 0); }

  /**
   * 汎用モーダル
   * opts: {title, kind, body: Node|string, buttons:[{label, primary, danger, value, onClick}], closable, wide, col}
   * 戻り値: Promise<value>（閉じる操作は null）
   */
  open(opts) {
    return new Promise((resolve) => {
      const wrap = h('div', { class: 'modal-wrap' });
      const box = h('div', { class: `modal frame ${opts.wide ? 'wide' : ''} ${opts.kind ? 'k-' + opts.kind : ''}`, role: 'dialog', 'aria-modal': 'true' });
      const bar = h('div', { class: 'titlebar' }, h('span', { class: 'tb-title', text: opts.title || '' }));
      const entry = { wrap, closable: opts.closable !== false, close: null };
      const close = (v) => {
        if (!wrap.isConnected) return;
        wrap.remove();
        this.stack = this.stack.filter((e) => e !== entry);
        this.app.onModalChange();
        if (opts.onClose) opts.onClose(v);
        resolve(v);
      };
      entry.close = close;
      if (entry.closable) bar.append(h('button', { class: 'btn-close', 'aria-label': '閉じる', text: '✕', onclick: () => close(null) }));
      const body = h('div', { class: 'm-body' });
      if (typeof opts.body === 'string') body.innerHTML = opts.body;
      else if (opts.body) body.append(opts.body);
      box.append(bar, body);
      if (opts.buttons && opts.buttons.length) {
        const foot = h('div', { class: 'm-foot' + (opts.col ? ' col' : '') });
        for (const b of opts.buttons) {
          const btn = h('button', { class: 'btn' + (b.primary ? ' btn-primary' : '') + (b.danger ? ' btn-danger' : ''), text: b.label });
          if (b.disabled) btn.disabled = true;
          btn.addEventListener('click', () => {
            this.app.sound.play('click');
            if (b.onClick && b.onClick(close) === false) return;
            close(b.value !== undefined ? b.value : b.label);
          });
          foot.append(btn);
        }
        box.append(foot);
      }
      wrap.append(box);
      // 後から開いたモーダルは、★の演出やエンディングなどの全画面の上に重ねる（裏に隠れて操作できなくならないように）
      wrap.style.zIndex = String(85 + this.stack.length);
      if (entry.closable) {
        // 背景の押下と離しの両方が背景上のときだけ閉じる（タッチのゴーストクリックが下のボタンに届かないように）
        let downOnBackdrop = false;
        wrap.addEventListener('pointerdown', (e) => { downOnBackdrop = e.target === wrap; });
        wrap.addEventListener('click', (e) => { if (downOnBackdrop && e.target === wrap) close(null); downOnBackdrop = false; });
      }
      this.root.append(wrap);
      this.stack.push(entry);
      this.app.onModalChange();
      const first = box.querySelector('.m-foot .btn-primary') || box.querySelector('.m-foot .btn');
      if (first && !('ontouchstart' in window)) setTimeout(() => first.focus({ preventScroll: true }), 30);
    });
  }

  /** Esc: 一番上の閉じられるモーダルを閉じる。閉じたら true */
  escape() {
    const top = this.stack[this.stack.length - 1];
    if (top && top.closable) { top.close(null); return true; }
    return !!top;
  }

  closeAll() {
    for (const e of [...this.stack]) e.close(null);
  }

  confirm(title, o = {}) {
    return this.open({
      title, body: o.text ? h('p', { text: o.text }) : null,
      buttons: [{ label: o.cancelLabel || 'やめる', value: false }, { label: o.okLabel || 'OK', value: true, primary: !o.danger, danger: !!o.danger }],
    }).then((v) => v === true);
  }

  // ---------- 順番待ちの事件・演出 ----------
  enqueue(item) {
    // 同じ prompt（id）が何度届いても1回だけ。★・TOWER も重ねない。待ち行列は上限つき
    const key = item.type === 'prompt' ? `p:${item.data && item.data.id}` : item.type === 'star' ? `s:${item.star}`
      // 物語の1つの節目は、同じ title の通知が話し手ごとに複数届く → 話し手と本文まで含めて区別する
      : item.type === 'eventStart' ? `es:${item.data && item.data.kind}:${item.data && item.data._t}`
      : item.type === 'scenario' ? `sc:${item.data && item.data.kind}:${item.data && (item.data.beat || '')}:${item.data && item.data.title}:${item.data && item.data.speaker}:${item.data && item.data.text}` : item.type;
    this.seen ||= new Set();
    if (this.seen.has(key)) return;
    if (this.queue.length >= 8) return;
    this.seen.add(key);
    item.key = key;
    this.queue.push(item);
    this.pump();
  }

  pump() {
    if (this.busy || !this.queue.length) return;
    const item = this.queue.shift();
    this.busy = true;
    this.current = item;
    this.app.onModalChange();
    const done = () => {
      this.busy = false;
      this.current = null;
      // 答えた prompt は、同じ id でまた届いても出さない（sim が再送しても重複しない）。★は次の昇格のために消す
      if (item.type !== 'prompt' && this.seen) this.seen.delete(item.key);
      this.app.onModalChange();
      setTimeout(() => this.pump(), 50);
    };
    try {
      if (item.type === 'prompt') this.showPrompt(item.data, done);
      else if (item.type === 'star') this.showStar(item.star, done);
      else if (item.type === 'tower') this.showEnding(done, item.data);
      else if (item.type === 'scenario') this.showScenario(item.data, done);
      else if (item.type === 'eventStart') this.showEventStart(item.data, done);
      else done();
    } catch (e) {
      console.error(e);
      done();
    }
  }

  clearQueue() { this.queue = []; this.seen = new Set(); }

  /** 見えている全画面の演出（★昇格・エンディング・シナリオのクリア／失敗） */
  visibleOverlay() {
    for (const el of document.querySelectorAll('#app > .celebrate, #app > .ending')) if (el.getClientRects().length) return el;
    return null;
  }

  /**
   * 見張り: モーダルのせいで止まっているのに、見える（答えられる）ものが何も無い状態が 2 秒続いたら解除する。
   * 待ち行列も必ず流す。app のループから 0.5 秒ごとに呼ぶ。
   */
  watchdog(now) {
    this.stack = this.stack.filter((e) => e.wrap.isConnected);
    const visible = this.stack.some((e) => e.wrap.getClientRects().length) || !!this.visibleOverlay();
    if (this.count > 0 && !visible) {
      if (!this.wdSince) this.wdSince = now;
      else if (now - this.wdSince > 2000) {
        console.warn('[watchdog] 表示中のダイアログが無いのに一時停止していたので解除しました', { busy: this.busy, stack: this.stack.length, queue: this.queue.length });
        this.busy = false;
        this.current = null;
        this.escHandler = null;
        this.wdSince = 0;
        this.app.onModalChange();
        this.pump();
      }
    } else this.wdSince = 0;
    if (!this.busy && this.queue.length) this.pump();
  }

  /** 事件が始まった: 見に行くか確認（見に行く → 等速＋カメラ、このまま → 元の速度） */
  showEventStart(d, done) {
    const app = this.app;
    if (app.decidedRecently(d.kind)) { done(); return; } // 判断の prompt で答え済み
    const what = d.title || '事件';
    const body = h('div', {},
      h('div', { class: 'prompt-icon', text: promptIcon(d) }),
      d.text ? h('p', { text: d.text }) : null,
      // sim の title が文（〜ました／〜ます）ならそのまま、名詞なら「〜が始まりました」
      h('p', { class: 'es-q', text: `${/(ました|ます)$/.test(what) ? what : `${what}が始まりました`}。見に行きますか？` }));
    this.open({
      title: what, kind: d.kind, body, closable: true,
      buttons: [{ label: 'このまま', value: false }, { label: '📍 見に行く', value: true, primary: true }],
    }).then((v) => {
      if (v === true && app.sim) { app.setSpeed(SPEED_ONE); app.goSee(d); }
      done();
    });
  }

  /** 爆破予告: 警備の担当範囲（sim.securityCoverage() があるときだけ） */
  coverageLine() {
    let rs = [];
    try { rs = this.app.securityRanges(null); } catch { rs = []; }
    const sim = this.app.sim;
    if (typeof sim.securityCoverage !== 'function') return null;
    let un = [];
    try { un = typeof sim.uncoveredFloors === 'function' ? sim.uncoveredFloors() || [] : []; } catch { un = []; }
    const fr = (r) => (r.lo === r.hi ? floorName(r.lo) : `${floorName(r.lo)}〜${floorName(r.hi)}`);
    const t = rs.length ? `🛡 警備の担当範囲: ${rs.map(fr).join('・')}` : '🛡 担当できる警備室がありません';
    return h('p', { class: 'small', text: t + (un.length ? `（担当外: ${un.map(fr).join('・')}）` : '') });
  }

  showPrompt(p, done) {
    const app = this.app;
    const sim = app.sim;
    // 判断が必要な事件（火災・爆破予告）: 答えたあと現場を見に行くか（等速）
    const decision = p.kind === 'fire' || p.kind === 'bomb';
    let goChk = null;
    if (decision) {
      goChk = h('input', { type: 'checkbox', id: 'go-see' });
      goChk.checked = storage.get(GO_KEY) === '1';
      goChk.addEventListener('change', () => storage.set(GO_KEY, goChk.checked ? '1' : '0'));
    }
    const body = h('div', {},
      h('div', { class: 'prompt-icon', text: isCeremony(p) ? '🎀' : PROMPT_ICON[p.kind] || '📢' }),
      ...(String(p.text || '').split('\n').map((line) => h('p', { text: line }))),
      p.kind === 'bomb' ? this.coverageLine() : null,
      decision ? h('label', { class: 'go-see' }, goChk, ' 答えたあと現場を見に行く（等速）') : null);
    const choices = Array.isArray(p.choices) && p.choices.length ? p.choices : [{ label: 'OK', value: true }];
    const wrapClose = { closed: false };
    this.open({
      title: p.title || 'お知らせ', kind: p.kind, body, closable: false, col: choices.length > 2,
      buttons: choices.map((c, i) => ({ label: c.label, value: c.value, primary: i === 0 })),
    }).then((v) => {
      if (wrapClose.closed) return;
      wrapClose.closed = true;
      if (sim === app.sim) {
        try { sim.answer(p.id, v); } catch (e) { console.error(e); }
        if (decision) {
          (app.decisionAt ||= {})[p.kind] = performance.now();
          if (goChk && goChk.checked) {
            app.setSpeed(SPEED_ONE);
            const fire = sim.fire;
            if (p.kind === 'fire' && fire && Number.isFinite(fire.f)) app.goSee({ f: fire.f, x: Math.round(fire.x) });
            else if (p.kind === 'fire' && p.data && Number.isFinite(p.data.f)) app.goSee({ f: p.data.f, x: p.data.x });
            else app.goSee({ view: 'building' });
          }
        }
      }
      done();
    });
  }

  showStar(star, done) {
    const app = this.app;
    app.sound.play('fanfare');
    // 新しく建てられるもの（シナリオでは sim.canBuildType の判定に従う）
    const unlocked = app.toolbar.unlockedAt(star);
    const el = h('div', { class: 'celebrate', role: 'dialog', 'aria-label': `★${star}` });
    el.append(this.confetti(60));
    el.append(h('div', { class: 'c-star', text: '★' }));
    const sim = app.sim;
    const scn = !!(sim && sim.scenarioDef);
    el.append(h('h2', { text: star >= 5 && !scn ? '★5 超高層ビルに認定！' : `★${star} に昇格！` }));
    el.append(...this.starMessage(sim, star).map((t) => h('p', { text: t })));
    if (unlocked.length) {
      const u = h('div', { class: 'c-unlock' }, h('div', { text: '新しく建てられる施設' }));
      for (const [k, t] of unlocked) u.append(h('span', { class: 'u' }, h('img', { src: iconURL(k), alt: '' }), t.name));
      el.append(u);
    }
    el.append(h('div', { class: 'c-tap', text: 'タップして続ける' }));
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      el.remove();
      if (unlocked.length) app.toolbar.update(true);
      done();
    };
    setTimeout(() => el.addEventListener('click', close), 500);
    this.escHandler = close;
    document.getElementById('app').append(el);
  }

  /** ★が上がったときの一言。シナリオでは starProgress() の次の条件と、維持費の変化から作る */
  starMessage(sim, star) {
    const out = [];
    if (!sim || !sim.scenarioDef) {
      const msg = { 2: 'ホテルや商業施設が建てられるようになりました。', 3: '急行エレベーターや映画館などが解放されました。', 4: '地下鉄駅を建てて、さらに人を呼び込もう。', 5: '100Fに大聖堂を建てて、結婚式を成功させよう！' }[star];
      if (msg) out.push(msg);
      return out;
    }
    let prog = null;
    try { prog = sim.starProgress(); } catch (e) { console.error(e); }
    if (prog && prog.next != null && Array.isArray(prog.reqs) && prog.reqs.length) {
      const left = prog.reqs.filter((r) => !r.done).map((r) => r.label);
      const final = typeof prog.next !== 'number';
      const name = final ? `「${finalNameOf(sim, prog.next)}」` : `★${prog.next}`;
      const list = (left.length ? left : prog.reqs.map((r) => r.label)).slice(0, 4).join('・');
      out.push(final ? `最後の目標${name}へ: ${list}` : `次の${name}へ: ${list}`);
    }
    // 維持費が上がったとき（★で基準が変わる）
    try {
      const a = scenarioUpkeepRows(sim, star - 1), b = scenarioUpkeepRows(sim, star);
      if (b.operating) {
        if (star === b.from && b.weekdayTotal > 0) out.push(`★${star} からビルの運営費がかかります（平日の夜だけ・いまの規模で 1日 ${fmtMoney(b.weekdayTotal)}。ビルが高く・大きくなるほど上がります）。`);
      } else if (b.total !== a.total) out.push(`リゾートの基準が上がり、維持費は 1日 ${fmtMoney(b.total)}（${b.total > a.total ? '+' : ''}${fmtMoney(b.total - a.total)}）になります。`);
    } catch (e) { console.error(e); }
    return out;
  }

  confetti(n) {
    const box = h('div', { class: 'confetti' });
    const colors = ['#ffcc33', '#ff5a7a', '#5ad1ff', '#7cff6a', '#ffffff', '#b07aff'];
    for (let i = 0; i < n; i++) {
      const c = h('i');
      c.style.left = (Math.random() * 100).toFixed(1) + '%';
      c.style.background = colors[i % colors.length];
      c.style.animationDuration = (2.2 + Math.random() * 2.5).toFixed(2) + 's';
      c.style.animationDelay = (Math.random() * 1.5).toFixed(2) + 's';
      box.append(c);
    }
    return box;
  }

  showEnding(done, d) {
    const app = this.app;
    const sim = app.sim;
    // シナリオの最終目標: 海辺は「伝説のリゾート」、ビジネス街は「街のランドマーク」（どちらも TOWER 相当）
    const landmark = !!((sim.scenario && sim.scenario.id === 'downtown') || (d && d.kind === 'landmark'));
    const legend = !landmark && !!(sim.scenario || (d && d.kind === 'legend'));
    app.sound.play('bells');
    setTimeout(() => app.sound.play('fanfare'), 1800);
    let shops = 0, tenants = 0;
    for (const o of sim.objs.values()) { if (TYPES[o.type]?.cat === 'commerce') shops++; if (o.occupied) tenants++; }
    const el = h('div', { class: 'ending' + (legend ? ' legend' : '') + (landmark ? ' landmark' : ''), role: 'dialog', 'aria-label': landmark ? '街のランドマーク' : legend ? '伝説のリゾート' : 'TOWER 達成' });
    el.append(this.confetti(90));
    const fin = h('table', { class: 'fin' },
      h('tr', {}, h('th', { text: '達成までの日数' }), h('td', { text: `${sim.day + 1}日` })),
      h('tr', {}, h('th', { text: '人口' }), h('td', { text: `${(sim.pop | 0).toLocaleString('en-US')}人` })),
      h('tr', {}, h('th', { text: '資金' }), h('td', { text: fmtMoney(sim.money) })),
      h('tr', {}, h('th', { text: '施設の数' }), h('td', { text: `${sim.objs.size}` })),
      h('tr', {}, h('th', { text: '商業施設' }), h('td', { text: `${shops}` })),
      h('tr', {}, h('th', { text: '稼働中の施設' }), h('td', { text: `${tenants}` })));
    // 伝説のリゾート: 主役の2人（渚と航）と、町長・おかみさん
    const talk = legend
      ? h('div', { class: 'couple' },
        h('div', { class: 'couple-main' },
          h('figure', {}, h('img', { class: 'talk-face big', src: portraitURL('渚'), alt: '' }), h('figcaption', { text: '渚' })),
          h('span', { class: 'couple-heart', text: '♥' }),
          h('figure', {}, h('img', { class: 'talk-face big', src: portraitURL('航'), alt: '' }), h('figcaption', { text: '航' }))),
        h('div', { class: 'couple-sub' },
          h('figure', {}, h('img', { class: 'talk-face', src: portraitURL('町長'), alt: '' }), h('figcaption', { text: '町長' })),
          h('figure', {}, h('img', { class: 'talk-face', src: portraitURL('民宿のおかみさん'), alt: '' }), h('figcaption', { text: 'おかみさん' }))),
        d && d.text ? h('p', { class: 'couple-text', text: `${d.speaker ? d.speaker + '「' : '「'}${d.text}」` }) : h('p', { class: 'couple-text', text: '「ふたりの門出を、町じゅうで祝おう！」' }))
      : landmark
        ? h('div', { class: 'couple' },
          h('div', { class: 'couple-main' },
            h('figure', {}, h('img', { class: 'talk-face big', src: portraitURL('霧島'), alt: '' }), h('figcaption', { text: '霧島 遥' })),
            h('figure', {}, h('img', { class: 'talk-face big', src: portraitURL('早瀬'), alt: '' }), h('figcaption', { text: '早瀬 蒼' })),
            h('figure', {}, h('img', { class: 'talk-face big', src: portraitURL('大門'), alt: '' }), h('figcaption', { text: '大門さん' }))),
          h('p', { class: 'couple-text', text: d && d.text ? `${d.speaker ? d.speaker + '「' : '「'}${d.text}」` : '「このビルが、街の新しい顔になりました。」' }))
        : null;
    const box = h('div', { class: 'e-box' },
      h('p', { text: landmark ? '世界的企業の本社の移転式典が、テープカットとともに無事に終わりました。' : legend ? '海のチャペルで、渚と航の夕日の結婚式が無事に挙がりました。' : '100Fの大聖堂で、結婚式が無事に挙がりました。' }),
      h('h1', { class: 'e-tower', text: landmark ? (sim.titleText || 'LANDMARK') : legend ? (sim.titleText || 'LEGEND') : 'TOWER' }),
      h('h2', { text: landmark ? 'おめでとうございます！「街のランドマーク」になりました' : legend ? 'おめでとうございます！「伝説のリゾート」になりました' : 'おめでとうございます！ 最高ランク「TOWER」に認定されました' }),
      h('p', { text: landmark ? '駅前の再開発地は、世界中の企業が集まる街のランドマークになりました。早瀬の会社も、本社ビルの一員です。' : legend ? '寂れた浜は、誰もが憧れる伝説のリゾートとしてよみがえりました。' : 'ロビーから始まった小さなビルは、街いちばんの超高層タワーになりました。' }),
      talk,
      fin,
      h('div', { class: 'e-btns' },
        h('button', { class: 'btn btn-big btn-primary', text: 'このまま続けて遊ぶ', onclick: () => { app.sound.play('click'); close(); } }),
        h('button', { class: 'btn btn-big', text: 'タイトルへ', onclick: () => { close(); app.toTitle(); } })));
    box.querySelectorAll('.btn-big').forEach((b) => { b.style.width = 'auto'; });
    el.append(box);
    let closed = false;
    const close = () => {
      if (closed) return;
      closed = true;
      el.remove();
      app.manualSave(true);
      done();
    };
    this.escHandler = null;
    document.getElementById('app').append(el);
  }

  // ---------- シナリオ ----------
  showScenario(d, done) {
    if (!d) { done(); return; }
    if (d.kind === 'clear') { this.showScenarioClear(d, done); return; }
    if (d.kind === 'fail') { this.showScenarioFail(d, done); return; }
    const speaker = d.speaker || '';
    const body = h('div', { class: 'talk' },
      h('div', { class: 'talk-who' }, h('img', { class: 'talk-face', src: portraitURL(speaker), alt: '' }), h('b', { text: speaker || 'お知らせ' })),
      h('div', { class: 'talk-text' }, ...String(d.text || '').split('\n').map((line) => h('p', { text: line }))));
    this.open({
      title: d.title || '', kind: 'talk', body, closable: false,
      buttons: [{ label: d.kind === 'intro' && !this.queue.some((i) => i.type === 'scenario') ? 'はじめる ▶' : 'つぎへ ▶', primary: true }],
    }).then(() => done());
  }

  /** シナリオの経過日数（sim の clearScenario と同じ: 終わった日 − 開始日） */
  scenarioDays(sim) {
    const sc = sim.scenario || {};
    const end = sc.clearDay ?? sc.failDay ?? sim.day;
    return Math.max(0, end - (sc.startDay || 0));
  }

  scenarioStats(sim) {
    const days = h('tr', {}, h('th', { text: 'かかった日数' }), h('td', { text: `${this.scenarioDays(sim)}日` }));
    // ビジネス街: ワーカー・平日の賃料・オフィスの評価
    if (sim.scenarioDef && sim.scenarioDef.economy) {
      let workers = null, rating = null, rent = null;
      try { workers = sim.workerCount(); } catch { workers = null; }
      try { rating = sim.officeRating(); } catch { rating = null; }
      const rh = sim.scn && sim.scn.rentHist;
      if (Array.isArray(rh) && rh.length) rent = Math.round(rh.reduce((a, b) => a + b, 0) / rh.length);
      return h('table', { class: 'fin' }, days,
        h('tr', {}, h('th', { text: 'オフィスワーカー' }), h('td', { text: workers == null ? '—' : `${workers.toLocaleString('en-US')}人` })),
        h('tr', {}, h('th', { text: '平日の賃料（直近の平均）' }), h('td', { text: rent == null ? '—' : `${fmtMoney(rent)}/日` })),
        h('tr', {}, h('th', { text: 'オフィスの平均評価' }), h('td', { text: rating == null ? '—' : `${rating.toFixed(1)} / 3` })),
        h('tr', {}, h('th', { text: '資金' }), h('td', { text: fmtMoney(sim.money) })));
    }
    const rooms = [...sim.objs.values()].filter((o) => /^hotel/.test(o.type)).length;
    return h('table', { class: 'fin' },
      days,
      h('tr', {}, h('th', { text: 'ホテルの客室' }), h('td', { text: `${rooms}室` })),
      h('tr', {}, h('th', { text: '人口' }), h('td', { text: `${(sim.pop | 0).toLocaleString('en-US')}人` })),
      h('tr', {}, h('th', { text: '資金' }), h('td', { text: fmtMoney(sim.money) })));
  }

  showScenarioClear(d, done) {
    const app = this.app, sim = app.sim;
    const grade = Math.max(0, Math.min(3, d.grade ?? (sim.scenario && sim.scenario.grade) ?? 0));
    const best = sim.scenario ? app.recordScenario(sim.scenario.id, grade, this.scenarioDays(sim)) : false;
    app.sound.play('fanfare');
    const el = h('div', { class: 'ending scn-end clear', role: 'dialog', 'aria-label': 'シナリオクリア' });
    el.append(this.confetti(70));
    const close = (fn) => { el.remove(); done(); if (fn) fn(); };
    el.append(h('div', { class: 'e-box' },
      h('p', { text: sim.scenario ? sim.scenario.name : '' }),
      h('h1', { class: 'e-tower', text: 'CLEAR!' }),
      h('div', { class: 'big-stars', html: '★'.repeat(grade) + `<span class="dim">${'★'.repeat(3 - grade)}</span>` }),
      best ? h('p', { class: 'best', text: '🏆 最高記録を更新しました！' }) : null,
      h('div', { class: 'talk end-talk' }, h('img', { class: 'talk-face', src: portraitURL(d.speaker || '町長'), alt: '' }),
        h('div', {}, h('b', { text: d.speaker || '町長' }), h('p', { text: d.text || 'ありがとう！ 浜に人が戻ってきました。' }))),
      this.scenarioStats(sim),
      h('div', { class: 'e-btns' },
        h('button', { class: 'btn btn-big btn-primary', text: 'このまま続ける', onclick: () => close() }),
        h('button', { class: 'btn btn-big', text: 'タイトルへ', onclick: () => close(() => app.toTitle()) }))));
    el.querySelectorAll('.btn-big').forEach((b) => { b.style.width = 'auto'; });
    document.getElementById('app').append(el);
    app.manualSave(true);
  }

  showScenarioFail(d, done) {
    const app = this.app, sim = app.sim;
    app.sound.play('error');
    const el = h('div', { class: 'ending scn-end fail', role: 'dialog', 'aria-label': 'シナリオ失敗' });
    const close = (fn) => { el.remove(); done(); if (fn) fn(); };
    const id = sim.scenario && sim.scenario.id;
    el.append(h('div', { class: 'e-box' },
      h('p', { text: sim.scenario ? sim.scenario.name : '' }),
      h('h1', { class: 'e-tower', text: '残念…' }),
      h('h2', { text: d.title || 'シナリオ失敗' }),
      h('div', { class: 'talk end-talk' }, h('img', { class: 'talk-face', src: portraitURL(d.speaker || '民宿のおかみさん'), alt: '' }),
        h('div', {}, h('b', { text: d.speaker || '民宿のおかみさん' }), h('p', { text: d.text || 'また一緒にがんばりましょう。' }))),
      this.scenarioStats(sim),
      h('p', { class: 'small', text: '「このまま続ける」と、成績は付きませんがこのビルで遊び続けられます。' }),
      h('div', { class: 'e-btns' },
        h('button', { class: 'btn btn-big btn-primary', text: 'このまま続ける', onclick: () => close() }),
        h('button', { class: 'btn btn-big', text: '最初から', onclick: () => close(() => app.newGame(id)) }),
        h('button', { class: 'btn btn-big', text: 'タイトルへ', onclick: () => close(() => app.toTitle()) }))));
    el.querySelectorAll('.btn-big').forEach((b) => { b.style.width = 'auto'; });
    document.getElementById('app').append(el);
    app.manualSave(true);
  }

  // ---------- メニュー・情報 ----------
  menu() {
    const app = this.app;
    const item = (label, key, fn, cls = '') => h('button', { class: 'btn ' + cls, onclick: () => { app.sound.play('click'); close(); fn(); } }, label, key ? h('span', { class: 'k', text: key }) : null);
    let close = () => {};
    const sc = app.sim && app.sim.scenario;
    const modeLine = h('div', { class: 'menu-mode' }, h('span', { text: sc ? '🎯 シナリオ' : '🏗 フリープレイ' }), h('b', { text: sc ? sc.name : '期限なし' }));
    const list = h('div', { class: 'menu-list' }, modeLine,
      item('💾 セーブする', 'Ctrl+S', () => app.manualSave()),
      item('📂 最後のセーブを読み込む', '', () => app.askLoad()),
      item('🗂 バックアップから読み込む', '', () => app.askLoadBackup()),
      sc ? item('🔁 このシナリオを最初から', '', () => app.startScenario(sc.id, true)) : item('🏗 新しく建てる', '', () => app.askNewGame()),
      item('⇅ セーブデータの書き出し／読み込み', '', () => this.saveIO()),
      item('📊 タワーの状況・財務', '', () => this.status()),
      item('❓ 遊び方・操作方法', '', () => this.help()),
      item(app.sim && app.sim.scenario ? '🎯 目標・次にやることを開く' : '📋 次にやることを開く', '', () => app.toggleDrawer(true)),
      item('🔊 サウンド設定（効果音・環境音）', 'M で全体ミュート', () => this.soundSettings()),
      item('⛶ 全画面表示の切り替え', '', () => app.toggleFullscreen()),
      item(app.perf.visible ? '📈 性能表示を隠す' : '📈 性能表示（FPS など）', 'F3', () => app.perf.toggle()),
      item(app.perf.adaptive ? '🖥 重いときに解像度を自動で下げる: オン' : '🖥 重いときに解像度を自動で下げる: オフ', '', () => { app.perf.setAdaptive(!app.perf.adaptive); app.toasts.show({ text: `解像度の自動調整を${app.perf.adaptive ? 'オン' : 'オフ'}にしました`, kind: 'info' }); }),
      item('🏠 タイトルへ戻る', '', () => app.toTitle()));
    const p = this.open({ title: 'メニュー', body: list });
    close = () => { const top = this.stack[this.stack.length - 1]; if (top) top.close(null); };
    return p;
  }

  /** セグメント（択一ボタン）を作る */
  seg(options, cur, onPick) {
    const box = h('div', { class: 'seg', role: 'radiogroup' });
    for (const [value, label] of options) {
      const b = h('button', { class: 'btn seg-b' + (value === cur ? ' is-on' : ''), role: 'radio', 'aria-checked': value === cur ? 'true' : 'false', text: label });
      b.addEventListener('click', () => { if (value !== cur) onPick(value); });
      box.append(b);
    }
    return box;
  }

  /** 全画面 API が無いブラウザ（iPhone の Safari など）向けの案内 */
  installGuide() {
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    const body = h('div', { html: ios ? `
      <p><b>共有ボタン →「ホーム画面に追加」で全画面で遊べます。</b></p>
      <ol class="steps">
        <li>Safari の下（または上）にある <span class="kbdish">共有 <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true"><path d="M8 1v9M5 4l3-3 3 3M3 7v7h10V7" fill="none" stroke="currentColor" stroke-width="1.6"/></svg></span> ボタンを押す</li>
        <li>メニューを下へスクロールして「<b>ホーム画面に追加</b>」を選ぶ</li>
        <li>ホーム画面にできた「The Building」のアイコンから起動する</li>
      </ol>
      <p class="small">ホーム画面から起動すると、アドレスバーなどが消えて画面いっぱいに表示されます。セーブデータは Safari とは別に保存されるので、続きから遊ぶときは「セーブデータの書き出し／読み込み」で移してください。</p>` : `
      <p>このブラウザでは全画面表示が使えません。</p>
      <p>ブラウザのメニューから「<b>ホーム画面に追加</b>」（または「アプリをインストール」）を選ぶと、全画面のアプリとして遊べます。</p>` });
    return this.open({ title: '全画面で遊ぶには', body, buttons: [{ label: 'OK', primary: true }] });
  }

  soundSettings() {
    const app = this.app;
    const body = h('div');
    const render = () => {
      body.textContent = '';
      body.append(
        h('h3', { text: '全体' }),
        this.seg([[false, '🔊 鳴らす'], [true, '🔇 ミュート']], app.sound.muted, (v) => { app.sound.unlock(); app.sound.setMuted(v); app.hud.update(); render(); }),
        h('h3', { text: '効果音' }),
        h('p', { class: 'small', text: '建設・お金・事件などの音' }),
        this.seg([[true, 'オン'], [false, 'オフ']], app.sound.sfxOn, (v) => { app.sound.setSfx(v); render(); }),
        h('h3', { text: '環境音' }),
        h('p', { class: 'small', text: '画面に映っているものに合わせた音（エレベーターの走行音とチャイム、オフィスのタイピングと電話、飲食店の雑談と調理音、ロビーのざわめき、消防ヘリ）。音量は控えめです。' }),
        this.seg([[true, 'オン'], [false, 'オフ']], app.ambience.enabled, (v) => { app.ambience.setEnabled(v); render(); }));
    };
    render();
    return this.open({ title: 'サウンド設定', body, buttons: [{ label: '閉じる', primary: true }] });
  }

  /** ラッシュ運転の説明（時間帯は sim.rushWindow() があればそれ。無ければ sim の既定 7〜9時・17〜19時） */
  rushText() {
    const sim = this.app.sim;
    const hm = (m) => `${Math.floor(m / 60)}:${String(Math.round(m % 60)).padStart(2, '0')}`;
    let w = null;
    try { if (typeof sim.rushWindow === 'function') w = sim.rushWindow(); } catch { w = null; }
    const morning = w && w.morning ? `${hm(w.morning[0])}〜${hm(w.morning[1])}` : '7:00〜9:00';
    const evening = w && w.evening ? `${hm(w.evening[0])}〜${hm(w.evening[1])}` : '17:00〜19:00';
    let t = `平日の朝（${morning}）は空のカゴをロビーへ、夕方（${evening}）は上の階へ回します`;
    // シナリオの通勤時間が違うときは知らせる（sim がまだ合わせていない場合）
    const c = sim.scenarioDef && sim.scenarioDef.commute;
    if (!w && c && Array.isArray(c.in)) t += `（このシナリオの出社は ${hm(c.in[0])}〜${hm(c.in[0] + c.in[1])} ごろ）`;
    return t;
  }

  /** エレベーターの設定（カゴの数・速度・ドア・待機・ラッシュ・停止階） */
  elevatorSettings(id) {
    const app = this.app;
    const sim = app.sim;
    const body = h('div', { class: 'elev-cfg' });
    let closeFn = null;
    const apply = (patch) => {
      const e = sim.objs.get(id);
      if (!e) return;
      let r;
      try { r = sim.setElevatorConfig(e, patch); } catch (err) { console.error(err); r = { ok: false, reason: 'エラーが発生しました' }; }
      if (!r || !r.ok) { app.toasts.show({ text: (r && r.reason) || '変更できませんでした', kind: 'bad' }); app.sound.play('error'); }
      else {
        app.sound.play('click');
        if (r.warning) app.toasts.show({ text: r.warning, kind: 'info' });
      }
      render();
    };
    const act = (actionId) => {
      const e = sim.objs.get(id);
      if (!e) return;
      app.withSoundCheck(() => {
        let r;
        try { r = sim.act(e, actionId); } catch (err) { console.error(err); r = { ok: false, reason: 'エラーが発生しました' }; }
        if (!r || !r.ok) { app.toasts.show({ text: (r && r.reason) || 'できませんでした', kind: 'bad' }); return 'error'; }
        return actionId === 'addCar' ? 'build' : 'click';
      });
      render();
    };
    const render = () => {
      const e = sim.objs.get(id);
      body.textContent = '';
      if (!e) { body.append(h('p', { text: 'このエレベーターはもうありません。' })); return; }
      const T = TYPES[e.type] || {};
      const n = e.cars ? e.cars.length : 0;
      body.append(h('h3', { text: `カゴ（${n} / ${T.maxCars || 8}台）` }),
        h('div', { class: 'cars-row' },
          h('button', { class: 'btn', text: '－ 減らす', disabled: n <= 1, onclick: () => act('removeCar') }),
          h('span', { class: 'cars-n', text: '🛗'.repeat(Math.min(n, 8)) || '—' }),
          h('button', { class: 'btn btn-primary', disabled: n >= (T.maxCars || 8), onclick: () => act('addCar') }, `＋ 増やす ${T.carCost ? fmtMoney(T.carCost) : ''}`)));
      const cfg = e.config;
      if (!cfg || typeof sim.setElevatorConfig !== 'function') {
        body.append(h('p', { class: 'small', text: '（この版のシミュレーションでは運転設定は使えません）' }));
        return;
      }
      body.append(
        h('h3', { text: 'モーター' }),
        this.seg([[1, '標準'], [2, '高速（維持費2倍）']], cfg.speed ?? 1, (v) => apply({ speed: v })),
        h('h3', { text: 'ドアの開閉' }),
        this.seg([['short', '短い'], ['normal', '普通'], ['long', '長い']], cfg.door ?? 'normal', (v) => apply({ door: v })),
        h('h3', { text: '待機中のカゴ' }),
        this.seg([['none', 'その場'], ['lobby', 'ロビーへ'], ['spread', '分散']], cfg.standby ?? 'none', (v) => apply({ standby: v })),
        h('h3', { text: 'ラッシュ運転' }),
        h('p', { class: 'small', text: this.rushText() }),
        this.seg([[false, 'オフ'], [true, 'オン']], !!cfg.rush, (v) => apply({ rush: v })));
      // 停止階
      const skip = new Set(cfg.skip || []);
      const express = e.type === 'express';
      const floors = [];
      for (let f = e.hi; f >= e.lo; f--) floors.push(f);
      body.append(h('h3', { text: '停止階（押すと止まる／通過を切り替え）' }));
      body.append(h('p', { class: 'small', text: express
        ? '急行は最初はロビー階（★印）と地下だけに止まります。ほかの階も止まるようにできます。'
        : '★印はロビー階です。' }));
      // 止まる階が2つ未満のときは、sim の警告（describe().warning）か既定の文で知らせる
      let stopsN = 0;
      for (let f = e.lo; f <= e.hi; f++) if (!skip.has(f)) stopsN++;
      if (stopsN < 2) {
        let warn = '';
        try { warn = (sim.describe(e) || {}).warning || ''; } catch { /* */ }
        body.append(h('p', { class: 'warnline', text: `⚠ ${warn || '止まる階が2つ未満なので、このエレベーターはまだ使われません。止まる階を増やすか、範囲を伸ばしてください。'}` }));
      }
      const grid = h('div', { class: 'stops' });
      for (const f of floors) {
        const stop = !skip.has(f);
        const lobby = LOBBY_FLOORS.includes(f);
        grid.append(h('button', {
          class: 'btn stop-b' + (stop ? ' is-on' : '') + (lobby ? ' lobby' : ''), 'aria-pressed': stop ? 'true' : 'false',
          title: `${floorName(f)}${lobby ? '（ロビー階）' : ''}: ${stop ? '止まる' : '通過'}`,
          text: (lobby ? '★' : '') + floorName(f),
          onclick: () => { const ns = new Set(skip); if (stop) ns.add(f); else ns.delete(f); apply({ skip: [...ns].sort((a, b) => a - b) }); },
        }));
      }
      body.append(grid, h('div', { class: 'stops-foot' },
        h('span', { class: 'small', text: `通過 ${skip.size}階` }),
        h('button', { class: 'btn btn-small', text: 'すべて止まる', disabled: !skip.size, onclick: () => apply({ skip: [] }) })));
    };
    render();
    const e0 = sim.objs.get(id);
    const p = this.open({ title: `${TYPES[e0?.type]?.name || 'エレベーター'}の設定`, body, wide: true, buttons: [{ label: '閉じる', primary: true }] });
    closeFn = p;
    return closeFn;
  }

  /** ヘルプ: いま遊んでいるシナリオの★の条件（sim.starProgress() から作るので数値がずれない） */
  helpStarHtml() {
    const sim = this.app.sim;
    if (!sim || !sim.scenarioDef || !this.app.started) return '';
    let prog = null;
    try { prog = sim.starProgress(); } catch { prog = null; }
    if (!prog || prog.next == null || !Array.isArray(prog.reqs) || !prog.reqs.length) return '';
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const name = nextLabelOf(sim, prog.next);
    return `<h3>いまの次の目標（${esc(name)}）</h3><ul>${prog.reqs.map((r) => `<li>${r.done ? '✓ ' : ''}${esc(r.label)}</li>`).join('')}</ul>`;
  }

  status() {
    const app = this.app;
    const sim = app.sim;
    if (!sim) return;
    const body = h('div');
    const star = Math.max(1, Math.min(5, sim.star | 0));
    body.append(h('div', { class: 'big-stars', html: topTitleOf(sim) || '★'.repeat(star) + `<span class="dim">${'★'.repeat(5 - star)}</span>` }));
    let prog = null;
    try { prog = sim.starProgress(); } catch (e) { console.error(e); }
    if (prog) {
      const nextLabel = nextLabelOf(sim, prog.next);
      body.append(h('h3', { text: nextLabel ? `${nextLabel} への条件` : '最高ランクに到達しました' }));
      if (Array.isArray(prog.reqs) && prog.reqs.length) {
        const ul = h('ul', { class: 'reqs' });
        for (const r of prog.reqs) ul.append(h('li', { class: r.done ? 'done' : '' }, h('span', { class: 'ck', text: r.done ? '✓' : '' }), h('span', { text: r.label })));
        body.append(ul);
        let ms = [];
        try { ms = starMeters(sim); } catch (e) { console.error(e); }
        for (const m of ms) body.append(meterEl(m));
        const ct = conferenceTip(sim);
        if (ct) body.append(h('p', { class: 'small', text: ct }));
      }
    } else if (star < 5) {
      body.append(h('p', { text: `次の★まで: 人口 ${STAR_POP[star + 1].toLocaleString()}人` }));
    }
    body.append(h('h3', { text: '財務' }));
    const lg = sim.ledger || { income: 0, expense: 0 };
    const y = sim.yesterday;
    const cell = (v, sign) => h('td', { class: v == null ? '' : sign > 0 ? 'pos' : sign < 0 ? 'neg' : '', text: v == null ? '—' : fmtMoney(v) });
    const net = (l) => (l ? (l.income || 0) - (l.expense || 0) : null);
    body.append(h('table', { class: 'fin' },
      h('tr', {}, h('th', { text: '' }), h('th', { text: '今日' }), h('th', { text: '昨日' })),
      h('tr', {}, h('th', { text: '収入' }), cell(lg.income || 0, 1), cell(y ? y.income || 0 : null, 1)),
      h('tr', {}, h('th', { text: '支出' }), cell(lg.expense || 0, -1), cell(y ? y.expense || 0 : null, -1)),
      h('tr', {}, h('th', { text: '収支' }), cell(net(lg), Math.sign(net(lg))), cell(net(y), y ? Math.sign(net(y)) : 0))));
    // 今夜（0時）に引かれる維持費の内訳
    let up = null;
    try { up = upkeepBreakdown(sim); } catch (e) { console.error(e); }
    if (up && up.total > 0) {
      body.append(h('h3', { text: `今夜の維持費 ${fmtMoney(up.total)}（毎日0時）` }));
      const t = h('table', { class: 'stats upkeep' });
      for (const r of up.rows) t.append(h('tr', {}, h('th', { text: r.label }), h('td', { text: fmtMoney(r.v) })));
      if (up.scn && up.scn.rows.length) {
        const head = up.scn.operating ? 'ビルの運営費（平日の夜）' : `リゾートの維持費（★${sim.star}・×${up.scn.k}）`;
        t.append(h('tr', { class: 'sub-h' }, h('th', { text: head }), h('td', { text: fmtMoney(up.scn.total) })));
        for (const r of up.scn.rows) t.append(h('tr', { class: 'sub' }, h('th', { text: `　${r.label}` }), h('td', { text: fmtMoney(r.v) })));
      }
      body.append(t);
    }
    // ビジネス街: 平日と休日で違う（運営費は平日の夜だけ）
    if (up && up.scn && up.scn.operating && up.scn.weekdayTotal > 0) {
      body.append(h('p', { class: 'small upkeep-note', text: up.scn.weekday
        ? `運営費は平日の夜だけかかります（土日の夜は $0）。平日の夜の合計の目安: ${fmtMoney(up.total)}`
        : `今夜は休日なので運営費はかかりません。平日の夜は運営費 ${fmtMoney(up.scn.weekdayTotal)} が加わり、合計 ${fmtMoney(up.total + up.scn.weekdayTotal)} の見込みです` }));
    }
    body.append(h('table', { class: 'stats', style: 'margin-top:10px' },
      h('tr', {}, h('th', { text: '資金' }), h('td', { text: fmtMoney(sim.money) })),
      h('tr', {}, h('th', { text: '人口' }), h('td', { text: `${(sim.pop | 0).toLocaleString('en-US')}人` })),
      h('tr', {}, h('th', { text: '施設の数' }), h('td', { text: `${sim.objs ? sim.objs.size : 0}` }))));
    return this.open({ title: 'タワーの状況', body, buttons: [{ label: '閉じる', primary: true }] });
  }

  help() {
    const touch = matchMedia('(hover: none)').matches;
    const body = h('div', { html: `
      <h3>目標</h3>
      <p>1Fにロビーを作り、オフィス・マンション・ホテル・お店を建ててビルに人を呼び込みましょう。人口が増えると★が上がり、新しい施設が建てられるようになります。★5で100Fに大聖堂を建て、結婚式が成功すれば最高ランク「TOWER」達成です。</p>
      <h3>フリープレイとシナリオ</h3>
      <p><b>フリープレイ</b>は期限なしで TOWER を目指す遊び方。<b>シナリオ</b>は目標と期限のある物語つきのステージで、シナリオごとに別に保存され、クリアすると成績（★1〜3）が残ります。シナリオ中は下のメニューの「🎯 目標」ボタンで、進み具合・残り日数・次にやること・物語のヒントが見られます。</p>
      <p>「海辺のリゾート」: 120日以内に、ホテルの客室40室・平均レビュー★4.0（直近30日）・1日の来訪者1,500人を同時に達成。★は人口ではなく、来訪者（季節ごとの目標）・段階ごとの目玉施設・ホテルのレビューで上がります（いまの条件は HUD の★で確認）。★4 からはリゾートの維持費（毎日0時）がかかります（資金のボタンで内訳）。夏は観光客が倍増、浜からの客は 1F・2F の店に多く来ます。秋の台風に注意（警備室があると被害が減ります）。</p>
      <p>「リゾート」タブの専用施設: <b>海の家</b>（1F・夏だけ）、<b>スーパー銭湯</b>（2フロア・ホテルの評判が上がる）、<b>水族館</b>（2フロア・大水槽とイルカショーあり（1日4回）・季節を問わず人を呼ぶ）、<b>遊園地</b>（3フロアの屋外施設・★4）、<b>屋外プール</b>（昼は家族、夜はナイトプール）、<b>スカイラウンジ</b>（20F以上・夜景）、<b>コテージ</b>（浜や屋上の宿泊施設）、<b>海のチャペル</b>（30F以上・★5）。屋外施設の上には何も建てられません。</p>
      <p><b>花火大会</b>: 7〜8月の毎週土曜の夜。3日前にお知らせ（HUD の下に 🎆）。当日は観光客が2〜3倍になり、屋外施設やスカイラウンジがあるほど人が集まります。</p>
      <p>物語: 渚（ホテルのフロント係）と航（ライフガード）の関係が節目ごとに進み、★5 でプロポーズ。海のチャペルで2人の結婚式が成功すると「伝説のリゾート」（LEGEND）達成。「🎯 目標」ボタンの「📋 次にやること」に、建物の基本・次の★で足りないもの・目標・物語のヒントがまとまっています。</p>
      <p>「ビジネス街」: 駅前にオフィスビルを建てる。朝と昼のラッシュに備えてエレベーターと地下鉄駅を、働く人のために社員食堂・託児所・ジムを。四半期ごとの景気（HUD に 📈好況／📉不況）にも注意。★5 で本社フロア（40F以上）の移転式典が成功すると「街のランドマーク」（LANDMARK）。</p>
      ${this.helpStarHtml()}
      <h3>事件が起きたら</h3>
      <p>お知らせ（予告）では速度は変わりません。事件が始まると「見に行きますか？」と聞かれ、「📍 見に行く」で等速になって現場へ移動します。火災・爆破予告では「答えたあと現場を見に行く（等速）」にチェックしておくと、答えたあと現場へ移動します。</p>
      <h3>はじめの一歩</h3>
      <ul>
        <li>「基本」の<b>ロビー</b>を1Fに横長に置く（人の出入口）</li>
        <li>上の階に<b>フロア</b>を伸ばし、<b>エレベーター</b>を縦にドラッグして各階をつなぐ</li>
        <li><b>オフィス</b>や<b>マンション</b>を置くと入居者が来て収入が入る</li>
        <li>エレベーターが混んだら施設を選んで<b>カゴを増やす</b>。待ち時間が長いと人のストレス（ピンク→赤）が上がり、評価が下がって退去してしまう</li>
        <li>ホテルは<b>ハウスキーピング</b>、事件には<b>警備室</b>が必要</li>
        <li>建てた施設はしばらく<b>工事中</b>（足場とクレーン）。完成するまで使えません</li>
        <li><b>ファミリールーム</b>（ホテル・★2）: 家族4人で泊まれる客室</li>
        <li><b>テラスカフェ・ビアガーデン</b>（商業・★2）: 屋外の飲食店。上には何も建てられない（屋上や空き地に）。ただし間を3階あければ、上空に連絡通路だけは架けられる。雨の日は客が減る</li>
        <li><b>連絡通路</b>（基本・★2）: 下に支えがなくても架けられる橋。片方の端は建物につなぐ。離れた棟やフロアの切れ目を人が歩いて渡れる（上に施設は置けない）</li>
        <li>地下に<b>ごみ・リサイクルセンター</b>（サービス・地下2フロア分）を建てる。ビル全体のごみを集めて分別し、毎朝収集車が回収する。無い・溢れると評価が下がる（★4の条件にもなる）</li>
        <li>★3からは車で来る入居者がいる。地下に<b>駐車場</b>（★2で解放）を用意しないと評価が下がる</li>
      </ul>
      <h3>便利な機能</h3>
      <ul>
        <li><b>全体図</b>（右下）: タップでその場所へ移動</li>
        <li><b>エレベーター</b>を選ぶと ▲▼ のつまみで伸縮。「⚙ 運転設定」で止まる階・速度・ドア・待機・ラッシュ運転</li>
        <li><b>コピー</b>: 範囲や施設を選んで（✔）、別の階にまとめて建てる。横位置は元と同じ（Shift／「↔」で解除）</li>
        <li><b>評価</b>ボタン: 施設の評価を色の網掛けで一覧</li>
        <li>「調べる」で<b>人</b>を選ぶとプロフィール。追いかけることもできる</li>
        <li>ホテルの客室では<b>レビュー</b>（★とコメント）が読める</li>
        <li>深夜 0〜6 時は自動で ×4 の<b>早送り</b>（事件中は止まる）</li>
        <li>施設のパネルの<b>評価の内訳</b>で、評価が悪い理由がわかる</li>
      </ul>
      <h3>操作（${touch ? 'スマホ・タブレット' : 'パソコン'}）</h3>
      ${touch ? `
      <table class="keys">
        <tr><td>1本指でドラッグ</td><td>スクロール（建設ツールの「フロア・ロビー・撤去・エレベーター」選択中は配置）</td></tr>
        <tr><td>指を置いて滑らせる</td><td>施設を選んでいるとき: ゴーストが指の少し上に出て、指に合わせて動く。離すと仮置き → ✓ で確定</td></tr>
        <tr><td>2本指</td><td>ピンチでズーム、ドラッグでスクロール</td></tr>
        <tr><td>タップ</td><td>施設を調べる／施設を仮置き → もう一度タップか「✓ 建設」で確定</td></tr>
        <tr><td>下のツールバー</td><td>横にスクロールして施設を選ぶ。もう一度押すと「調べる」に戻る</td></tr>
      </table>` : `
      <table class="keys">
        <tr><td>左クリック／ドラッグ</td><td>建設（フロア・ロビー・撤去は横、エレベーターは縦にドラッグ）</td></tr>
        <tr><td>右・中ドラッグ／<kbd>Space</kbd>＋ドラッグ</td><td>スクロール（「調べる」中は左ドラッグでも可）</td></tr>
        <tr><td>ホイール</td><td>スクロール（<kbd>Shift</kbd>で横）</td></tr>
        <tr><td><kbd>Ctrl</kbd>＋ホイール／ピンチ</td><td>ズーム（<kbd>+</kbd> <kbd>-</kbd> キーでも）</td></tr>
        <tr><td><kbd>←↑↓→</kbd> / <kbd>WASD</kbd></td><td>スクロール</td></tr>
        <tr><td><kbd>Space</kbd></td><td>一時停止／再開</td></tr>
        <tr><td><kbd>0</kbd>〜<kbd>4</kbd> / <kbd>5</kbd></td><td>速度（停止・1・2・4・8倍）／リアルタイム</td></tr>
        <tr><td><kbd>F3</kbd></td><td>性能表示</td></tr>
        <tr><td><kbd>Esc</kbd> / <kbd>I</kbd></td><td>「調べる」に戻る・閉じる</td></tr>
        <tr><td><kbd>F</kbd> <kbd>L</kbd> <kbd>E</kbd> <kbd>X</kbd> <kbd>T</kbd></td><td>フロア・ロビー・エレベーター・急行・階段</td></tr>
        <tr><td><kbd>O</kbd> <kbd>C</kbd> <kbd>H</kbd> <kbd>R</kbd> <kbd>B</kbd></td><td>オフィス・マンション・シングル・レストラン・撤去</td></tr>
        <tr><td><kbd>K</kbd> / <kbd>Ctrl+C</kbd></td><td>コピー（Enter で貼り付けへ、Shift で横にも）</td></tr>
        <tr><td><kbd>V</kbd></td><td>評価の一括表示</td></tr>
        <tr><td><kbd>Home</kbd> / <kbd>M</kbd> / <kbd>Ctrl+S</kbd></td><td>1Fへ戻る／効果音／セーブ</td></tr>
      </table>`}
      <h3>セーブ</h3>
      <p>ゲーム内の1日ごとと、ページを閉じるときに自動でブラウザに保存されます。別の端末へ移すときはメニューの「セーブデータの書き出し／読み込み」を使ってください。</p>
      <p style="font-size:12px;color:#666">このゲームはファンメイドのオリジナル作品で、既存のゲーム会社・作品とは関係ありません。</p>` });
    return this.open({ title: '遊び方', body, wide: true, buttons: [{ label: 'OK', primary: true }] });
  }

  /** セーブデータの書き出し・読み込み（ファイル or コピペ） */
  saveIO(importOnly = false) {
    const app = this.app;
    const body = h('div');
    if (!importOnly && app.sim && app.started) {
      let text = '';
      try { text = exportText(app.sim, app.uiState()); } catch (e) { text = ''; }
      const ta = h('textarea', { class: 'io', readonly: true, spellcheck: 'false' });
      ta.value = text;
      body.append(
        h('h3', { text: '書き出し' }),
        h('p', { text: '今の状態をファイルに保存するか、下の文字列をコピーして保管してください。' }),
        h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px' },
          h('button', { class: 'btn', text: '⬇ ファイルに保存', onclick: () => {
            const d = new Date();
            const name = `the-building-${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}-${app.sim.day + 1}d.json`;
            if (downloadText(name, text)) app.toasts.show({ text: 'セーブデータをファイルに保存しました', kind: 'good' });
          } }),
          h('button', { class: 'btn', text: '📋 コピー', onclick: async () => {
            try { await navigator.clipboard.writeText(text); app.toasts.show({ text: 'クリップボードにコピーしました', kind: 'good' }); } catch {
              ta.focus(); ta.select();
              try { document.execCommand('copy'); app.toasts.show({ text: 'コピーしました', kind: 'good' }); } catch { app.toasts.show({ text: '文字列を選択してコピーしてください', kind: 'info' }); }
            }
          } })),
        ta);
    }
    const ta2 = h('textarea', { class: 'io', placeholder: 'ここにセーブデータの文字列を貼り付け', spellcheck: 'false' });
    const file = h('input', { type: 'file', accept: '.json,application/json,text/plain', style: 'display:none' });
    const doImport = (text) => {
      let obj;
      try { obj = parseImport(text); } catch (e) { app.toasts.show({ text: '読み込めません: ' + e.message, kind: 'bad' }); app.sound.play('error'); return false; }
      const top = this.stack[this.stack.length - 1];
      if (top) top.close(null);
      app.loadFromObject(obj, true);
      return true;
    };
    file.addEventListener('change', () => {
      const f = file.files && file.files[0];
      if (!f) return;
      const rd = new FileReader();
      rd.onload = () => doImport(String(rd.result || ''));
      rd.onerror = () => app.toasts.show({ text: 'ファイルを読めませんでした', kind: 'bad' });
      rd.readAsText(f);
      file.value = '';
    });
    body.append(
      h('h3', { text: '読み込み' }),
      h('p', { text: '読み込むと今の進行は置き換わります。' }),
      h('div', { style: 'display:flex;gap:8px;flex-wrap:wrap;margin-bottom:8px' },
        h('button', { class: 'btn', text: '📂 ファイルを選ぶ', onclick: () => file.click() }), file),
      ta2,
      h('div', { style: 'display:flex;justify-content:flex-end;margin-top:8px' },
        h('button', { class: 'btn btn-primary', text: '貼り付けた文字列を読み込む', onclick: () => doImport(ta2.value) })));
    if (!storage.available) body.prepend(h('p', { style: 'color:#b22', text: '※ このブラウザ（プライベートモード等）では自動保存が使えません。書き出しで保存してください。' }));
    return this.open({ title: importOnly ? 'セーブデータを読み込む' : 'セーブデータの書き出し／読み込み', body, wide: true });
  }

  saveInfoText(key) {
    const s = peekSave(key);
    if (!s) return '';
    const m = s.meta || {};
    const parts = [];
    if (m.tower) parts.push('TOWER');
    else if (m.star) parts.push('★' + m.star);
    if (m.pop != null) parts.push(`人口 ${Number(m.pop).toLocaleString('en-US')}`);
    if (m.day != null) parts.push(`${m.day + 1}日目`);
    if (s.savedAt) {
      const d = new Date(s.savedAt);
      parts.push(`${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 保存`);
    }
    return parts.join(' ・ ');
  }
}
