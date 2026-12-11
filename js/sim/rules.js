// sim 内部で共有するルール定数（constants.js にない、sim 固有の数値）
import { MIN_F, MAX_F, LOBBY_FLOORS } from './constants.js';

export const SAVE_VERSION = 3;
export const NF = MAX_F - MIN_F + 1;      // フロア数
export const FI = (f) => f - MIN_F;       // フロア → 配列添字
export const LOBBY_SET = new Set(LOBBY_FLOORS);

export const TRANSPORT = new Set(['stairs', 'escalator', 'elevator', 'express']);
export const ELEV = new Set(['elevator', 'express']);
// 宿泊施設（予約・清掃・レビュー・ゴキブリ）。コテージも含むが、ホテルの「客室」数には数えない
export const HOTEL = new Set(['hotelSingle', 'hotelTwin', 'hotelSuite', 'hotelFamily', 'cottage']);
export const isHotelRoom = (o) => o.type !== 'cottage';
export const COMMERCE = new Set(['fastfood', 'restaurant', 'shop', 'cinema', 'partyHall', 'umiNoIe', 'onsen', 'aquarium', 'terraceCafe', 'beerGarden', 'amusement', 'nightPool', 'skyLounge', 'coworking', 'conference', 'cafeteria', 'gym']);
// シナリオ専用の集客施設（その利用者も「来訪者」に数える）
export const RESORT = new Set(['umiNoIe', 'onsen', 'aquarium', 'amusement', 'nightPool', 'skyLounge']);
// 花火大会の観覧に向く施設
export const VIEWING = new Set(['beerGarden', 'terraceCafe', 'nightPool', 'amusement', 'cottage', 'skyLounge']);
export const NOISY = new Set(['fastfood', 'restaurant', 'cinema', 'partyHall', 'beerGarden', 'amusement']);
// 連れの種類の割合 [ひとり, カップル, 家族]。施設の種類ごと（無ければ既定）
export const PARTY_MIX = {
  default: [0.5, 0.3, 0.2],
  aquarium: [0.15, 0.25, 0.6], amusement: [0.1, 0.35, 0.55], umiNoIe: [0.2, 0.25, 0.55],
  restaurant: [0.3, 0.55, 0.15], beerGarden: [0.25, 0.6, 0.15], seaChapel: [0, 1, 0],
  terraceCafe: [0.35, 0.45, 0.2], onsen: [0.35, 0.3, 0.35],
  skyLounge: [0.25, 0.6, 0.15], cottage: [0, 0.45, 0.55],
  nightPoolDay: [0.15, 0.2, 0.65], nightPoolNight: [0.1, 0.8, 0.1],
};
export const TENANT = new Set(['office', 'condo', 'bigOffice']);
// オフィス（ワーカーが通勤する入居区画）。大型オフィスはビジネス街の専用
export const OFFICES = ['office', 'bigOffice'];
export const isOfficeType = (t) => t === 'office' || t === 'bigOffice';
// ビジネス街の福利厚生
export const WELFARE = ['cafeteria', 'daycare', 'gym'];
export const TRANSIENT = new Set(['visitor', 'vip', 'bride', 'groom', 'weddingGuest']);
export const STAFF_KIND = { security: 'guard', housekeeping: 'maid' };

// 燃える施設（移動手段とロビー以外）
export const burnable = (t) => !TRANSPORT.has(t) && t !== 'lobby' && t !== 'bridge';

export const isStopFloor = (type, f) => type !== 'express' || f < 0 || LOBBY_SET.has(f);

export const SIM = {
  TICK: 0.25,
  WALK: 40,             // マス/分（1マス=2m、80m/分。横幅480マスを12分で歩く）
  STAIR_TIME: 0.4,      // 階段1階分（分）≈ 24秒
  ESC_TIME: 0.3,        // エスカレーター1階分（分）≈ 18秒
  DOOR: 0.12,           // ドア開閉（分）≈ 7秒（実際は elevator.js の DOOR_TIME）
  BOARD: 1 / 60,        // 1人の乗降（分）= 1秒
  WAIT_GRACE: 1,        // この時間（分）を超える待ちでストレス増（実在の速さのエレベーターでは1分でも長い）
  WAIT_STRESS: 3,       // /分
  WALK_GRACE: 4,        // 1回の移動でこれ以上歩くとストレス（分）
  WALK_STRESS: 2,       // /分
  CROWD_STRESS: 0.3,    // 定員の8割を超えたカゴに乗っている間 /分
  STAIR_STRESS: 5,      // /階
  ESC_STRESS: 1,        // /階
  TRIP_LIMIT: 360,
  MAX_BACKLOG: 30,
  OLD_AQUARIUM_COST: 800000, OLD_DOLPHIN_COST: 600000, // §20: 旧い水族館（w32）・イルカショーの代金（読み込みで払い戻す）
  OLD_ONSEN_COST: 300000, // 旧い温泉（§17）の代金。読み込みで建て替えられないときに払い戻す
  MEDICAL: { beds: 8, daily: 0.003, stay: [120, 120], penalty: 6 }, // 1日に体調を崩す確率、入院（分）
  MAX_EFFECTS: 120,     // 同時に出す演出の上限      // 予算付き step で持ち越すゲーム分の上限      // これを超えた移動は救済（リーク防止）
  EXTEND_COST: { elevator: 10000, express: 20000 },
  EXTERMINATE: 10000,
  HELI: 500000,
  HELI_SPEED: 60,       // マス/分
  HELI_CLIMB: 8,        // フロア/分
  HELI_SPRAY: 5,        // 散水（分）
  BURN_TIME: 150,       // 施設が焼失するまで（分）
  BOMB_TIME: 180,
  CAR_MAINT: { elevator: 1000, express: 2000 },
  FLOOR_MAINT: 5,       // 構造のあるマス1つにつき/日
  LOBBY_MAINT: 20,      // ロビー1マスにつき/日（フロア分に上乗せ）
  DAYCARE_PENALTY: 15,  // 子育て中の社員を託児所が受け入れられないオフィスの評価の悪化（ビジネス街）
  CAFETERIA_BONUS: 4,   // 社員食堂で昼食をとった人がいるオフィスの評価の改善
  BIG_OFFICE_STRICT: 1.3, // 大型オフィスの評価の厳しさ（ストレスの倍率）
  TENANCY: { office: 0.7, condo: 0.45 }, // 空き区画に入居が決まる確率（6時。14時はその半分）
  BAD_COOLDOWN: 3 * 1440, // 悪評で退去した区画に次の入居者が付くまで（分）
  BUYBACK: 1.0,         // マンションの住人が退去したときの買い戻し（販売価格に対する割合）
  SQUAD: 3,             // 警備室1室から出動する警備員
  GUARD_RANGE: 15,      // 警備室がカバーする上下のフロア数
  SEARCH_BASE: 10,      // 1フロアの捜索時間 = BASE + 構造マス数 / PER（分）
  SEARCH_PER: 7,
  FIGHT_TIME: 30,       // 警備員1人が1施設を消火するのにかかる時間（分）
  GARBAGE: {
    perDay: { office: 1, condo: 1, hotel: 0.5, shop: 4 }, // 1日あたりの袋（容量は TYPES.garbage.capacity × 室数）
    fee: 15,                  // 1袋あたりの回収料金（分別するので割引はない）
    penalty: 12,              // 集積所が無い・満杯のときの評価（ストレス）加算
  },
  PARKING: {
    share: { office: 0.3, condo: 0.4 }, // ★3以上で車を持つ割合（スイートは全室）
    penalty: 10,              // 駐車場が足りないテナントの評価（ストレス）加算
  },
  MAINT: { garbage: 500, parking: 300, escalator: 300, security: 1500, housekeeping: 800, medical: 3000, metro: 8000, cathedral: 5000 },
  STAFF: { security: 6, housekeeping: 6 },
  // 経路コスト（ダイクストラ）
  // 経路のコスト（分の見込み）: エレベーターは待ち＋乗り降りの基本分と1フロアごとの分、階段は疲れの分を上乗せ
  COST: { elevBase: 1.0, elevPer: 0.05, expBase: 1.2, expPer: 0.01, stairs: 0.8, esc: 0.35 },
  STAIR_PENALTY: 0.4,   // 階段1階分の「疲れ」を分に換算したもの（その場の判断用）
};

// 商業施設: 滞在時間 [最小, 幅]、来客率、1時間あたりの上限
export const STAY = { fastfood: [20, 25], restaurant: [40, 40], shop: [20, 30], cinema: [110, 20], partyHall: [120, 30], umiNoIe: [30, 40], onsen: [60, 60], aquarium: [70, 50], terraceCafe: [30, 30], beerGarden: [60, 60], amusement: [120, 60], nightPool: [70, 60], skyLounge: [50, 40], coworking: [180, 120], conference: [120, 60], cafeteria: [25, 15], gym: [50, 20] };
export const VISIT_RATE = { fastfood: 1, restaurant: 0.8, shop: 0.8, cinema: 1.2, partyHall: 0.8, umiNoIe: 1, onsen: 0.8, aquarium: 1, terraceCafe: 1, beerGarden: 0.9, amusement: 1.2, nightPool: 0.9, skyLounge: 0.8, coworking: 0, conference: 0, cafeteria: 0, gym: 0.3 };
export const VISIT_CAP = { fastfood: 14, restaurant: 12, shop: 10, cinema: 25, partyHall: 14, umiNoIe: 16, onsen: 20, aquarium: 24, terraceCafe: 14, beerGarden: 16, amusement: 30, nightPool: 16, skyLounge: 16, coworking: 0, conference: 0, cafeteria: 0, gym: 6 };
// 中にいられる人数の上限（スーパー銭湯は大きいが無限ではない）
export const CAPACITY = { onsen: 80, amusement: 120, aquarium: 160, nightPool: 60, skyLounge: 60, cafeteria: 90, gym: 30, coworking: 24, conference: 300 };
// 屋外施設の天気による来客の倍率
export const OUTDOOR_WEATHER = { rain: 0.2, typhoon: 0 };

export const KIND_NAME = {
  worker: '会社員', resident: '住人', guest: '宿泊客', visitor: '来客', guard: '警備員',
  maid: 'メイド', vip: 'VIP', bride: '新婦', groom: '新郎', weddingGuest: '招待客',
};
