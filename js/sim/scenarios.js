// シナリオ（データ）。SPEC §16。新しいシナリオはここに足す。
// 動きの仕組みは scenario.js（ScenarioMixin）。ここには数値・文面・目標の測り方だけを書く。

// 目標の値の測り方（sim を受け取って数を返す）
export const GOAL_METRICS = {
  // ホテルの客室（コテージは数えない）
  hotelRooms: (s) => s.hotels.reduce((n, o) => n + (o.type !== 'cottage' ? 1 : 0), 0),
  // 直近30日のホテルの平均レビュー（★）。件数が少ないうちは null
  hotelReview30: (s) => {
    let n = 0, sum = 0;
    for (const o of s.hotels) if (o.type !== 'cottage') for (const r of o.reviews || []) if (r.day >= s.day - 30) { n++; sum += r.stars; }
    return n >= 10 ? sum / n : null;
  },
  pop: (s) => s.pop,
  visitorsPerDay: (s) => Math.round(s.visitorsPerDay),
  // ビジネス街: 入居中のオフィス・大型オフィスの所属人数
  workers: (s) => s.workerCount(),
  // 直近5営業日の平日の賃料収入の平均（記録が5日に満たないうちは null）
  weekdayRent5: (s) => {
    const l = (s.scn && s.scn.rentHist) || [];
    return l.length >= 5 ? Math.round(l.reduce((a, b) => a + b, 0) / l.length) : null;
  },
  // オフィスの平均評価（良い3・普通2・悪い1）
  officeRating: (s) => s.officeRating(),
  hotelReviewAll: (s) => {
    let n = 0, sum = 0;
    for (const o of s.hotels) if (o.type !== 'cottage') for (const r of o.reviews || []) { n++; sum += r.stars; }
    return n >= 10 ? sum / n : null;
  },
};

export const SCENARIOS = [
  {
    id: 'seaside',
    name: '海辺のリゾート',
    subtitle: '寂れた浜に、もう一度人を呼ぶ',
    desc: '夏の観光客をつかまえて、評判のよいリゾートホテルを建てよう。台風には気をつけて。',
    theme: 'seaside',
    start: { money: 1500000, star: 1, month: 7, day: 1, minFloor: -3 },
    // ★の解放の上書き（型 → 必要な★）
    unlock: { hotelSingle: 1, hotelTwin: 1, restaurant: 1, shop: 1, escalator: 1, housekeeping: 1 },
    // このシナリオでは使わない型
    disabled: ['cathedral'],
    // シナリオ独自の★の条件（6 は伝説のリゾート）
    stars: {
      2: { visitors: 300, types: ['umiNoIe'] },
      3: { visitors: 800, types: ['security', 'onsen'], anyOf: [{ types: ['terraceCafe', 'beerGarden'], label: '屋外レストラン（テラスカフェかビアガーデン）' }] },
      4: { visitors: 2000, types: ['aquarium', 'nightPool'], counts: [{ type: 'hotelFamily', n: 10 }], vip: true },
      // ★5 の来訪者は30日平均。目標は「その30日の各日の目標（月ごと）の平均」なので、月の変わり目で跳ねない。
      // 観光シーズンは高く、冬は低め（冬でも水族館・遊園地・スカイラウンジ・温泉があれば届く）
      5: { visitors30: { 1: 2600, 2: 2600, 3: 2800, 4: 3200, 5: 3600, 6: 4200, 7: 6000, 8: 6000, 9: 7000, 10: 7000, 11: 5000, 12: 3800 }, types: ['amusement', 'skyLounge'], counts: [{ type: 'cottage', n: 4, unit: '棟' }], review30: 4.5 },
      6: { types: ['seaChapel'], wedding: true },
    },
    // 季節だけ営業する店（月）
    openMonths: { umiNoIe: [7, 8, 9], nightPool: [5, 6, 7, 8, 9, 10] },
    // 目玉施設: 人口や季節に関係なく観光客を呼ぶ（1時間・1施設あたり）
    // （来訪者は連れの人数で数えるので、組の数で書く。家族連れが多い施設ほど1組の人数が多い）
    attractions: {
      aquarium: { rate: 12, season: false }, umiNoIe: { rate: 2.5, season: true }, onsen: { rate: 3, season: true }, amusement: { rate: 15, season: false },
      nightPool: { rate: 4, season: true }, skyLounge: { rate: 4, season: false, allYear: true },
    },
    // 水族館のイルカショー（1日4回。ショーの前に観客が集まる）
    aquariumShow: { times: [630, 750, 870, 960], minutes: 25, crowd: 8, rain: 0.4 },
    // 花火大会: 7〜8月の土曜 19:30〜20:30。3日前に告知、雨・台風なら翌日に順延（それも駄目なら中止）
    festival: { months: [7, 8], weekday: 5, start: 19 * 60 + 30, minutes: 60, notice: 3, crowd: 1.5, sales: 1.3 },
    // 温泉があるとホテルのレビューが上がる（確率）
    onsenReview: 0.5,
    // 結婚式（伝説のリゾート）: 土日の夕方、海のチャペルで。直近30日のレビューが review 未満なら1週間延期
    // prepDays: プロポーズ（★5）から式までの準備の日数
    // 雨・台風の日は延期（翌日）
    wedding: { venue: 'seaChapel', hour: 17, minutes: 60, ending: 'legend', review: 4.5, postponeDays: 7, prepDays: 28, weather: true },
    // リゾートの維持費（1日）。★4 からかかり、★5 で少し上がる（★ごとの倍率 byStar）
    // base は浜の監視・清掃・宣伝、rooms は客室1室ごと（種類別）、types は施設ごと。季節で休業中の施設はかからない。
    // 伝説のリゾートになったあとは afterLegend の倍率（★5 の上乗せが無くなる）
    upkeep: {
      byStar: { 1: 0, 2: 0, 3: 0, 4: 1.0, 5: 1.5 }, afterLegend: 1.0, base: 80000,
      rooms: { hotelSingle: 300, hotelTwin: 450, hotelFamily: 700, hotelSuite: 2000, cottage: 1200 },
      types: { aquarium: 32000, nightPool: 6000, amusement: 38000, skyLounge: 10000, onsen: 8000, umiNoIe: 1500, terraceCafe: 1500, beerGarden: 1500, seaChapel: 10000 },
    },
    // 同じ種類の目玉施設を重ねたときの効き目の落ち方（i 番目は 1/(1 + sameKind×i)）。海の家を並べるだけでは伸びない
    // 水族館・遊園地・スカイラウンジは 0.3 で、3〜4つまでは十分に効く
    sameKind: { drop: 0.5, dropBy: { aquarium: 0.3, amusement: 0.3, skyLounge: 0.3 }, types: ['aquarium', 'amusement', 'skyLounge', 'nightPool', 'umiNoIe'], free: { umiNoIe: 2 } },
    // 火災: 大きな施設（幅×高さが area 以上）は焼け落ちず、修理費（建設費の repair）で済む。次の火災までの日数
    fire: { area: 24, repair: 0.25, gap: [35, 21] },
    // オフシーズン（11〜3月）は、季節に関係ない目玉施設（水族館・遊園地・スカイラウンジ）の客足も鈍る
    offSeason: { months: [11, 12, 1, 2, 3], mul: 1.0 },
    // 宿泊客の期待は★とともに上がる（★3 から、★1つごとに）
    expectations: { from: 4, plain4: 0.1, stress: 4, wait: 0.5 },
    deadlineDays: 120,
    gradeRule: [{ days: 50, grade: 3 }, { days: 80, grade: 2 }, { days: 120, grade: 1 }],
    fail: { money: -500000, days: 7 },
    goals: [
      { id: 'rooms', label: 'ホテルの客室', metric: 'hotelRooms', target: 50, unit: '室' },
      { id: 'review', label: 'ホテルの平均レビュー（直近30日）', metric: 'hotelReview30', target: 4.0, unit: '★', digits: 1 },
      { id: 'visitors', label: '1日の来訪者（直近3日の平均）', metric: 'visitorsPerDay', target: 1700, unit: '人' },
    ],
    // 需要の倍率（施設の種類ごと）。ホテルは予約の確率、商業は来客、テナントは入居
    demand: { hotel: 1.6, restaurant: 1.6, shop: 1.5, fastfood: 1.4, cinema: 1.2, partyHall: 1.2, office: 0.25, condo: 1.1, umiNoIe: 1.5, onsen: 1.3, aquarium: 1.0 },
    // 季節の波（月ごと）。観光客・ホテル予約・浜からの来客にかかる
    season: { 1: 0.5, 2: 0.5, 3: 0.7, 4: 0.9, 5: 1.0, 6: 1.2, 7: 2.0, 8: 2.0, 9: 1.6, 10: 1.3, 11: 0.8, 12: 0.6 },
    // 浜からの観光客: 1F・2F の飲食店とショップに、人口に関係なく来る（1時間・1店あたり）
    beach: { floors: [0, 1], types: ['fastfood', 'restaurant', 'shop', 'umiNoIe', 'terraceCafe', 'beerGarden'], rate: 1.2 },
    weather: {
      typhoon: { months: [8, 9, 10], daily: 0.05, hours: [18, 30], cancel: 0.6, damage: 0.15, topFloors: 3, repair: 0.05 },
      rain: { daily: 0.12, hours: [3, 8], visitors: 0.6 },
    },
    // 物語の節目。lines は会話の行（1行が1つの 'scenario' 通知）。順番は storyOrder
    story: {
      intro: { title: '海辺の町へようこそ', lines: [
        { speaker: '町長', text: 'よく来てくれた。この浜も昔は海水浴客でにぎわったが、今はこの通りだ。\nもう一度、人を呼べるリゾートを建ててくれないか。まずは120日、頼んだよ。' },
        { speaker: '民宿のおかみさん', text: 'あらまあ、若い人が来てくれて嬉しいわ。うちの民宿も手伝うからね。\n夏は浜のお客さんが多いけど、秋の台風には気をつけて。' },
      ] },
      firstHotel: { title: 'フロントの渚', lines: [
        { speaker: '渚', text: '今日からフロントに立つ、渚です！ 母がいつもお世話になってます。\nお客さんを一番に迎えるのが私の仕事。お部屋はきれいにしておいてくださいね。' },
        { speaker: '民宿のおかみさん', text: 'うちの娘よ。にぎやかでしょう？ よろしくね。' },
      ] },
      firstUmiNoIe: { title: '浜のライフガード', lines: [
        { speaker: '航', text: 'あ、どうも……。この浜のライフガードの、航です。\n海の家ができたなら、泳ぐ人も増えますね。見張り、がんばります。' },
        { speaker: '渚', text: '航くん、相変わらず声が小さいなあ。でも、浜に人が戻ってきて嬉しいね！' },
      ] },
      star2: { title: '★2 リゾートらしく', lines: [
        { speaker: '町長', text: '★2だ！ 町の評判が少しずつ上がってきたよ。' },
        { speaker: '渚', text: 'だんだんリゾートらしくなってきましたね！ フロントも忙しくなってきました。' },
      ] },
      firstOutdoor: { title: '夕暮れのテラス', lines: [
        { speaker: '渚', text: '外で食べるのって気持ちいいね。海が夕焼けで真っ赤。' },
        { speaker: '航', text: '……うん。こういう景色、ずっと見ていたいな。' },
        { speaker: '渚', text: 'え、今なにか言った？' },
      ] },
      firstOnsen: { title: 'スーパー銭湯', lines: [
        { speaker: '民宿のおかみさん', text: 'まあ、立派なお風呂！ 露天風呂から海が見えるなんて贅沢ねえ。\n泊まったお客さんの評判も、きっと良くなるわよ。' },
      ] },
      star3: { title: '★3 町に人が戻る', lines: [
        { speaker: '町長', text: '★3だ！ 町を出ていった若い人たちが、少しずつ戻ってきているそうだ。\n商店街にも明かりが増えた。君のおかげだよ。' },
      ] },
      typhoonSurvived: { title: '台風の夜', lines: [
        { speaker: '民宿のおかみさん', text: 'ひどい風だったわねえ。でも、みんな無事でよかった。' },
        { speaker: '渚', text: '航くんが、浜のお客さんを一人ずつビルの中に案内してくれたんです。\n……ちょっと、かっこよかった。' },
        { speaker: '航', text: 'い、いや。仕事だから。' },
      ] },
      fireworks: { title: '花火大会', lines: [
        { speaker: '渚', text: 'わあ、大きい！ 浜から見る花火って、こんなにきれいだったんだ。' },
        { speaker: '航', text: '子どものころ、毎年ここで見てた。……今年は、渚さんと見られてよかった。' },
        { speaker: '渚', text: 'え？ 花火の音で聞こえなかった。もう一回言って？' },
      ] },
      firstPool: { title: '屋外プールの監視台', lines: [
        { speaker: '航', text: 'プールの監視台、浜よりずっと楽だね。……って言ったら、渚さんに怒られた。' },
        { speaker: '渚', text: '夜はライトアップしてナイトプールになるんだって。お客さんにも勧めてみるね！' },
      ] },
      firstCottage: { title: '浜のコテージ', lines: [
        { speaker: '民宿のおかみさん', text: '砂浜にコテージだなんて、うちの民宿も負けていられないわね。' },
        { speaker: '渚', text: '波の音で眠れるって、家族連れに人気なんです。お掃除の手配、忘れないでくださいね。' },
      ] },
      firstLounge: { title: '雲の上のラウンジ', lines: [
        { speaker: '渚', text: 'スカイラウンジから見ると、浜の灯りが星みたい。' },
        { speaker: '航', text: '高いところは苦手だけど……ここは、悪くないね。' },
      ] },
      firstAquarium: { title: '水族館の飼育員', lines: [
        { speaker: '航', text: '水族館の飼育員になりました。海の生き物のことなら、少しは詳しいので……。' },
        { speaker: '渚', text: 'ウミガメの前で、航くんがずっと楽しそうに説明してくれたの。\nあんなにしゃべる航くん、初めて見たかも。' },
      ] },
      star4: { title: '★4 VIPのお墨付き', lines: [
        { speaker: '町長', text: 'あのVIPが、うちの浜を「また来たい」と言ってくれたそうだ！ 信じられないよ。' },
        { speaker: '渚', text: 'フロントでお見送りしたとき、手を振ってくださったんです！' },
      ] },
      firstAmusement: { title: '観覧車のてっぺんで', lines: [
        { speaker: '航', text: '観覧車のてっぺんから見ると、浜もビルも全部見えるんだね。' },
        { speaker: '航', text: '（……決めた。次の★が上がったら、ちゃんと言おう。）' },
      ] },
      star5: { title: '★5 プロポーズ', lines: [
        { speaker: '航', text: '渚さん。僕と、結婚してください。' },
        { speaker: '渚', text: '……はい！ ねえ、式はこの浜でしたいな。30階より上の、海が全部見える場所で。' },
        { speaker: '町長', text: 'それなら「海のチャペル」だ。ビルの30階より上に建ててくれないか。' },
      ] },
      chapelBuilt: { title: '海のチャペル', lines: [
        { speaker: '民宿のおかみさん', text: 'なんてきれいなチャペル……。衣装と招待状の準備に、ひと月はかかるわね。\nプロポーズからひと月たったら、週末の夕方に式を挙げましょう。' },
        { speaker: '渚', text: '夕日の時間に、ロビーからみんなでチャペルへ上がるの。エレベーターが混まないといいな。' },
      ] },
      legend: { title: '伝説のリゾート', lines: [
        { speaker: '渚', text: '夕日がチャペルいっぱいに差し込んで……。最高の式でした！' },
        { speaker: '航', text: 'この浜で、ずっと一緒に。ありがとう、渚。' },
        { speaker: '民宿のおかみさん', text: 'よかったねえ、二人とも。' },
        { speaker: '町長', text: 'この浜は、もう伝説のリゾートだ。本当にありがとう！' },
      ] },
      firstFiveStar: { title: '★5 のレビュー', lines: [
        { speaker: '渚', text: '★5 のレビューが付きました！ 「フロントの笑顔がよかった」ですって。えへへ。' },
      ] },
      halfway: { title: '折り返し', lines: [
        { speaker: '町長', text: '期限の半分が過ぎた。客室と評判、それに1日の来訪者。目標の進み具合はどうかね。' },
      ] },
      clear: { title: 'リゾートの完成', lines: [
        { speaker: '町長', text: 'ありがとう！ 120日の約束は果たしてくれた。浜にまた人が戻ってきたよ。' },
        { speaker: '民宿のおかみさん', text: 'でも、まだまだこれから。あの二人も、なんだかいい感じだしね。\n★5 を目指して、もっと素敵な浜にしてちょうだい。' },
      ] },
      fail: { title: '計画の見直し', lines: [
        { speaker: '町長', text: '残念だが、今回の計画はここまでのようだ……。それでも、続けたいなら止めはしないよ。' },
      ] },
    },
    // 物語の順番と、「次の節目」のヒント
    storyOrder: [
      { key: 'firstHotel', label: '最初の客室', hint: 'ホテルの客室を建てると、フロントに誰かが立つ…？' },
      { key: 'firstUmiNoIe', label: '海の家', hint: '1Fに海の家を建てると、浜で誰かに会えるかも' },
      { key: 'star2', label: '★2', hint: '1日の来訪者 300人と海の家で★2' },
      { key: 'firstOutdoor', label: '夕暮れのテラス', hint: 'テラスカフェかビアガーデンを建てると…？' },
      { key: 'firstOnsen', label: 'スーパー銭湯', hint: 'スーパー銭湯を建てると、おかみさんが喜ぶ' },
      { key: 'star3', label: '★3', hint: '来訪者 800人・警備室・スーパー銭湯・屋外レストランで★3' },
      { key: 'typhoonSurvived', label: '台風の夜', hint: '台風を乗り越えると…？' },
      { key: 'fireworks', label: '花火大会', months: [7, 8], hint: '7〜8月の土曜の夜は花火大会。★3 になったら、浜で二人が…？' },
      { key: 'firstAquarium', label: '水族館', hint: '水族館を建てると、航に新しい仕事が' },
      { key: 'firstPool', label: '屋外プール', hint: '浜か屋上に屋外プールを建てると、航が監視台に…？（★4 の条件）' },
      { key: 'firstCottage', label: 'コテージ', hint: '浜にコテージを建てると、おかみさんが…？（★5 には4棟）' },
      { key: 'star4', label: '★4', hint: '来訪者 2,000人・水族館・屋外プール・ファミリールーム10室・VIP の高評価で★4' },
      { key: 'firstAmusement', label: '観覧車', hint: '遊園地を建てると、観覧車で…？' },
      { key: 'firstLounge', label: 'スカイラウンジ', hint: '20F以上にスカイラウンジを建てると、二人で夜景を…？（★5 の条件）' },
      { key: 'star5', label: '★5', hint: '30日平均の来訪者（目標は季節で変わる。冬は2,600人）・遊園地・スカイラウンジ・コテージ4棟・直近30日のレビュー★4.5で★5。冬は客足が鈍り、維持費も重くなる' },
      { key: 'chapelBuilt', label: '海のチャペル', hint: '30F以上に海のチャペルを建てる' },
      { key: 'legend', label: '結婚式', hint: 'プロポーズ（★5）からひと月の準備のあと、土日の夕方にロビーからチャペルまで二人を送り届ける。直近30日のレビューが★4.5を下回ると延期' },
    ],
  },
  {
    id: 'downtown',
    name: 'ビジネス街',
    subtitle: '駅前に、街の顔になるオフィスビルを',
    desc: '再開発中の駅前に、最先端のオフィスビルを建てよう。通勤ラッシュのエレベーターと、働く人の福利厚生が勝負どころ。',
    theme: 'business',
    start: { money: 2500000, star: 1, month: 4, day: 1, minFloor: -10 },
    // ★の解放の上書き: 地下鉄駅（通勤客の入口）は★3から
    unlock: { metro: 3 },
    disabled: ['cathedral'],
    finalTitle: 'LANDMARK',
    vipLabel: 'VIP（投資家の視察）の高評価',
    stars: {
      2: { workers: 500 },
      3: { workers: 1500, types: ['cafeteria', 'security', 'coworking'] },
      4: { workers: 3500, types: ['daycare', 'gym', 'conference', 'metro'], vip: true },
      // ★5 のオフィスの評価は直近30日の平均（毎晩の記録）。国際会議を1回以上開いていること
      5: { workers: 7500, counts: [{ type: 'bigOffice', n: 8 }], officeRating30: 2.6, intlConf: true },
      6: { types: ['headquarters'], wedding: true },
    },
    // 需要の倍率（オフィスはとても高い、マンションは低い、ホテルは出張のシングルだけ高め）
    demand: { office: 1.8, bigOffice: 1.6, condo: 0.4, hotel: 0.7, hotelSingle: 1.3 },
    // 入居の立ち上がり: 1日に新しく決まるオフィスは、空き区画のうち最大この割合（翌日に全部埋まらない）
    fillRate: 0.25,
    // 地下鉄駅があると通勤が便利になり、オフィスの入居が増える
    metroTenancy: 1.2,
    // オフィスの賃料の基準（駅前は競合が多く、相場は低め）
    rentBase: 0.75,
    // 飲食は平日の昼に混み、休日は外の客が少ない
    foodDemand: { types: ['fastfood', 'restaurant', 'shop'], weekdayLunch: 1.8, holiday: 0.4 },
    // 通勤: 出社は 8:00〜9:30 に強く集中、昼食は 11:45〜13:00、退社は 17:30〜19:00。
    // lunchP は昼に出る人の割合、cafeteria は社員食堂を選ぶ割合、gym は朝（または夕方）にジムへ寄る割合
    commute: { in: [480, 90], lunch: [705, 75], lunchP: 0.85, out: [1050, 90], cafeteria: 0.85, gym: 0.12 },
    // 景気（四半期ごと）。weights は前の四半期の景気から次の [好況, 普通, 不況] の確率。
    // 2つ目の四半期は不況（再開発の反動）。効果: 入居の倍率・賃料の倍率・外からの客・評価の悪いオフィスが退去するまでの日数・評価「普通」の退去確率
    economy: {
      first: 'normal', fixed: { 2: 'recession' },
      weights: { boom: [0.4, 0.45, 0.15], normal: [0.3, 0.45, 0.25], recession: [0.35, 0.45, 0.2] },
      effects: {
        boom: { tenancy: 1.4, rent: 1.1, visitors: 1.2, badDays: 3, fairLeave: 0 },
        normal: { tenancy: 1, rent: 1, visitors: 1, badDays: 2, fairLeave: 0 },
        recession: { tenancy: 0.5, rent: 0.8, visitors: 0.6, badDays: 1, fairLeave: 0.03, goodLeave: 0.005 },
      },
    },
    // ビルの運営費（平日1日）: 建てたオフィス1区画ごとの清掃・警備・設備（空室でもかかる）。ビルが高いほど上がる（× (1 + 最上階/size)）。
    // 大型オフィスは専用のエレベーター保守もかかる。★3 から
    operating: { from: 3, office: 1000, bigOffice: 6500, size: 25 },
    // 修繕積立金: ★5 から、平日の賃料収入の一定割合を積み立てる（大きく稼ぐビルほど多い）
    reserve: { 5: 0.1 },
    // 大企業（大型オフィス）の要求: 福利厚生が need 種類そろっていないと評価が下がる（penalty）
    bigDemands: { welfare: 3, penalty: 15 },
    // 福利厚生（社員食堂・託児所・ジム）の種類の数ごとの、オフィスの賃料と入居の倍率
    welfare: { rent: { 2: 1.1, 3: 1.2 }, tenancy: { 2: 1.15, 3: 1.3 } },
    // 託児所: 子育て中のワーカーの割合と、1室の定員
    daycare: { share: 0.09, cap: 50 },
    // 社員食堂1室で1日に出せる昼食の数（超えると外の店へ）
    cafeteriaMeals: 150,
    // カンファレンスセンターの来場者（平日1日あたり）が多いほど、オフィスの評価が少し上がる（ビジネス街の格）
    conferenceBonus: { per: 300, max: 3 },
    // コワーキング1室ごとに、小さなオフィスの入居が +5%（3室まで。起業の街）
    coworkingTenancy: { per: 0.05, max: 3 },
    // 外から来る人（平日だけ。1時間・1施設あたり）
    businessVisitors: { coworking: { rate: 3, hours: [9, 18] }, conference: { rate: 30, hours: [9, 17] } },
    // 国際会議: カンファレンスセンターの来場者が前回から needed 人たまり、前回から minGap 日以上あいたら、
    // notice 日以上先の水曜に開く（告知つき）。その日はカンファレンスの客が mul 倍
    intlConference: { needed: 2000, minGap: 14, notice: 2, weekday: 2, mul: 4 },
    // 本社の移転式典: 本社フロアが建った翌週の平日10時。全員のストレスが stress 未満で着けば成功
    // 本社フロアが完成したら告知し、2日以上先の月曜の朝 8:40（通勤ラッシュのさなか）に始まる。20分以内に全員がストレス 20 未満で着けば成功
    wedding: { venue: 'headquarters', hour: 8, minute: 40, minutes: 20, ending: 'landmark', weekday: true, people: 8, stress: 20, notice: 2, label: '本社の移転式典の成功' },
    deadlineDays: 120,
    gradeRule: [{ days: 60, grade: 3 }, { days: 90, grade: 2 }, { days: 120, grade: 1 }],
    fail: { money: -1000000, days: 7 },
    goals: [
      { id: 'workers', label: 'オフィスワーカー', metric: 'workers', target: 3000, unit: '人' },
      { id: 'rent', label: '平日1日の賃料収入（直近5営業日の平均）', metric: 'weekdayRent5', target: 1800000, unit: '$' },
      { id: 'rating', label: 'オフィスの平均評価（良い3・普通2・悪い1）', metric: 'officeRating', target: 2.0, unit: '', digits: 1 },
    ],
    story: {
      intro: { title: '駅前の再開発', lines: [
        { speaker: '霧島 遥', text: 'みなと地所の霧島です。駅前のこの一角に、街の顔になるオフィスビルを建てたいんです。\nまずは120日。働く人が集まるビルにしてください。' },
        { speaker: '大門さん', text: '守衛の大門です。朝の8時半のエレベーターホールは戦場ですよ。お手並み拝見といきましょう。' },
      ] },
      firstOffice: { title: '最初の入居者', lines: [
        { speaker: '早瀬 蒼', text: '早瀬です！ 社員6人のベンチャーですけど、ここから大きくなります。よろしくお願いします！' },
        { speaker: '霧島 遥', text: '最初の入居者が早瀬さんでよかった。にぎやかになりそうね。' },
      ] },
      firstJam: { title: '朝のエレベーターホール', lines: [
        { speaker: '大門さん', text: 'ほら、言ったでしょう。8時45分には列が外まで伸びてましたよ。' },
        { speaker: '大門さん', text: 'カゴを増やすか、急行を通すか。ラッシュ運転って手もありますな。' },
      ] },
      star2: { title: '★2 駅前の新名所', lines: [
        { speaker: '霧島 遥', text: '★2になりました。駅を出た人が、このビルを見上げていくんですって。' },
      ] },
      firstCafeteria: { title: '社員食堂', lines: [
        { speaker: '早瀬 蒼', text: '社員食堂、安くてうまい！ 昼にエレベーターで外まで降りなくていいのは助かります。' },
        { speaker: '大門さん', text: '昼のホールが少し静かになりましたな。' },
      ] },
      star3: { title: '★3 働く人の街', lines: [
        { speaker: '霧島 遥', text: '★3です。入居の問い合わせが毎日来るようになりました。' },
        { speaker: '霧島 遥', text: '次は、働く人がずっと働き続けられるビルにしたいですね。' },
      ] },
      firstDaycare: { title: '託児所', lines: [
        { speaker: '早瀬 蒼', text: '実は、先月子どもが生まれまして……。ビルの中に託児所があるなんて、本当にありがたいです。' },
        { speaker: '霧島 遥', text: '朝は預けてから出社、夕方はお迎え。定員が足りるように見ておきますね。' },
      ] },
      firstRecession: { title: '不況の四半期', lines: [
        { speaker: '霧島 遥', text: '景気が冷えこんできました。評判の悪いオフィスから、退去の相談が来ています。' },
        { speaker: '大門さん', text: 'こういうときこそ、居心地のいいビルが強いんですよ。' },
      ] },
      conference: { title: '国際会議', lines: [
        { speaker: '霧島 遥', text: '今日はカンファレンスセンターで国際会議です。世界中から人が来ています！' },
        { speaker: '大門さん', text: '地下鉄の出口からロビーまで、案内係を増やしておきました。' },
      ] },
      star4: { title: '★4 投資家のお墨付き', lines: [
        { speaker: '霧島 遥', text: '視察に来た投資家が、このビルに投資を決めてくれました。★4です！' },
        { speaker: '早瀬 蒼', text: 'うちも社員が30人になりました。そろそろ大きいフロアに移りたいな。' },
      ] },
      firstBigOffice: { title: '大企業の入居', lines: [
        { speaker: '霧島 遥', text: '大型オフィスに大企業が入りました。評価の目は厳しいので、エレベーター待ちに気をつけて。' },
        { speaker: '大門さん', text: 'スーツの数が一気に増えましたな。' },
      ] },
      star5: { title: '★5 本社誘致', lines: [
        { speaker: '霧島 遥', text: '★5です！ そして……世界的企業から、本社をこのビルに移したいという話が来ました。' },
        { speaker: '霧島 遥', text: '条件は40F以上の本社フロア。最後の大仕事です。' },
      ] },
      hqBuilt: { title: '本社フロア', lines: [
        { speaker: '大門さん', text: '次の月曜の8時40分、社長が一行でロビーから本社フロアへ上がるそうです。' },
        { speaker: '大門さん', text: 'よりによって朝のラッシュのど真ん中。急行か、専用のカゴが要りますな。' },
      ] },
      landmark: { title: '街のランドマーク', lines: [
        { speaker: '霧島 遥', text: 'テープカット、無事に終わりました。このビルは、もう街のランドマークです。' },
        { speaker: '早瀬 蒼', text: 'うちの会社、本社の皆さんと提携することになりました！ 同じビルの仲間として、がんばります。' },
        { speaker: '大門さん', text: '明日の朝も8時半は戦場ですよ。……それが、いいビルってもんです。' },
      ] },
      halfway: { title: '折り返し', lines: [
        { speaker: '霧島 遥', text: '期限の半分が過ぎました。ワーカーの数、賃料、それにオフィスの評価。進み具合はどうでしょう。' },
      ] },
      clear: { title: '駅前のオフィスビル', lines: [
        { speaker: '霧島 遥', text: 'ありがとうございます。120日の約束は果たしていただきました。' },
        { speaker: '大門さん', text: 'まだまだ伸びますよ、このビルは。★5を目指しましょう。' },
      ] },
      fail: { title: '計画の見直し', lines: [
        { speaker: '霧島 遥', text: '今回の計画は、ここまでのようです……。それでも続けるなら、私も付き合います。' },
      ] },
    },
    storyOrder: [
      { key: 'firstOffice', label: '最初の入居者', hint: 'オフィスを建てて、最初の入居者を迎える' },
      { key: 'firstJam', label: '朝のラッシュ', hint: '平日の朝8時〜9時半は通勤ラッシュ。エレベーターが詰まると、守衛の大門さんが…？' },
      { key: 'star2', label: '★2', hint: 'オフィスワーカー 500人で★2' },
      { key: 'firstCafeteria', label: '社員食堂', hint: '★2 で社員食堂。昼のラッシュを吸収する' },
      { key: 'star3', label: '★3', hint: 'ワーカー 1,500人・社員食堂・警備室・コワーキングで★3' },
      { key: 'firstDaycare', label: '託児所', hint: '託児所を建てると、早瀬に知らせが…？' },
      { key: 'firstRecession', label: '不況', hint: '四半期ごとの景気に注意。不況では評価の悪いオフィスから退去が出る' },
      { key: 'conference', label: '国際会議', hint: 'カンファレンスセンターの来場者が2,000人たまると、次の水曜に国際会議が開かれる' },
      { key: 'star4', label: '★4', hint: 'ワーカー 3,500人・託児所・ジム・カンファレンスセンター・地下鉄駅・投資家の視察（スイートに泊まる）で★4' },
      { key: 'firstBigOffice', label: '大企業', hint: '大型オフィスに大企業を迎える（評価が厳しい）' },
      { key: 'star5', label: '★5', hint: 'ワーカー 7,500人・大型オフィス8室・直近30日のオフィスの平均評価「良い」・国際会議の開催で★5。ビルの運営費と景気に注意' },
      { key: 'hqBuilt', label: '本社フロア', hint: '40F以上に本社フロアを建てると、翌週に移転式典' },
      { key: 'landmark', label: '移転式典', hint: '平日の朝8:40（通勤ラッシュのさなか）、社長たちを20分以内にロビーから本社フロアまで疲れさせずに送り届ける' },
    ],
  },
];

export const scenarioById = (id) => SCENARIOS.find((s) => s.id === id) || null;
