/**
 * ぽかぽか牧場ライフ — 独立農業システム
 * ES module / UI・3Dエンジンに依存しないゲームロジック
 *
 * 仕様:
 * - 通常畑12区画を初期化可能（水田は別タイプとして拡張）
 * - 耕す→種まき→その日の水やり→日付更新で成長
 * - 水やりは同じ区画につき1日1回
 * - 水やりをした区画だけ、その日の更新で成長
 * - 耕す/水やりは各5体力、1日開始時に体力100へ回復
 * - 歩行はこのモジュールの体力を消費しない
 * - 収穫後は耕作済み状態へ戻る
 *
 * 未確定の季節・作物・肥料・品質ルールは外部設定で追加できる。
 */

export const WATERING_MAGIC_MILESTONES = Object.freeze([
  { id: "basic", requiredUses: 0 },
  { id: "trained", requiredUses: 100 },
  { id: "skilled", requiredUses: 300 },
  { id: "mastered", requiredUses: 500 }
]);

/** 水やり魔法の熟練段階。魔力軽減量・効果範囲は魔法システム側の設定で決める。 */
export function getWateringMagicMastery(uses) {
  if (!Number.isInteger(uses) || uses < 0) {
    throw new FarmingError("INVALID_MAGIC_USES", "水やり魔法の使用回数が正しくありません。");
  }
  let current = WATERING_MAGIC_MILESTONES[0];
  let next = null;
  for (let i = 0; i < WATERING_MAGIC_MILESTONES.length; i++) {
    const milestone = WATERING_MAGIC_MILESTONES[i];
    if (uses >= milestone.requiredUses) current = milestone;
    else { next = milestone; break; }
  }
  return {
    tier: current.id,
    uses,
    nextMilestone: next?.requiredUses ?? null,
    usesToNext: next ? next.requiredUses - uses : 0,
    maxed: next === null
  };
}

export const FARMING_RULES = Object.freeze({
  initialStamina: 100,
  tillCost: 5,
  waterCost: 5,
  normalPlotCount: 12,
  waterOncePerPlotPerDay: true,
  growthRequiresDailyWater: true,
  restoreStaminaAtDayStart: true,
  animalFeedPrice: 10 // 仮価格。正式な価格バランスは後から調整可能
});

export const DEFAULT_FERTILIZERS = Object.freeze({
  growth_compost: {
    id: "growth_compost", name: "成長の堆肥", price: 35,
    growthBonus: 0.25, qualityBonus: 0, yieldBonus: 0
  },
  quality_compost: {
    id: "quality_compost", name: "品質の堆肥", price: 45,
    growthBonus: 0, qualityBonus: 1, yieldBonus: 0
  },
  harvest_compost: {
    id: "harvest_compost", name: "豊作の堆肥", price: 55,
    growthBonus: 0, qualityBonus: 0, yieldBonus: 1
  }
});

export const DEFAULT_CROPS = Object.freeze({
  turnip: {
    id: "turnip", name: "かぶ", season: "spring", plotType: "normal",
    growthDays: 4, seedPrice: 12, sellPrice: 32, yield: 1
  },
  cucumber: {
    id: "cucumber", name: "きゅうり", season: "spring", plotType: "normal",
    growthDays: 6, seedPrice: 16, sellPrice: 42, yield: 1, regrowDays: 2, maxHarvests: 4
  },
  tomato: {
    id: "tomato", name: "トマト", season: "summer", plotType: "normal",
    growthDays: 7, seedPrice: 20, sellPrice: 50, yield: 1, regrowDays: 2, maxHarvests: 4
  },
  corn: {
    id: "corn", name: "とうもろこし", season: "summer", plotType: "normal",
    growthDays: 8, seedPrice: 24, sellPrice: 64, yield: 1
  },
  sweet_potato: {
    id: "sweet_potato", name: "さつまいも", season: "autumn", plotType: "normal",
    growthDays: 6, seedPrice: 20, sellPrice: 55, yield: 1
  },
  eggplant: {
    id: "eggplant", name: "なす", season: "autumn", plotType: "normal",
    growthDays: 7, seedPrice: 18, sellPrice: 48, yield: 1, regrowDays: 2, maxHarvests: 4
  },
  spinach: {
    id: "spinach", name: "ほうれん草", season: "winter", plotType: "normal",
    growthDays: 5, seedPrice: 14, sellPrice: 38, yield: 1
  },
  cabbage: {
    id: "cabbage", name: "キャベツ", season: "winter", plotType: "normal",
    growthDays: 8, seedPrice: 22, sellPrice: 62, yield: 1
  },
  rice: {
    id: "rice", name: "お米", season: "summer", plotType: "paddy",
    growthDays: 9, seedPrice: 28, sellPrice: 78, yield: 1
  }
});

const clone = value => JSON.parse(JSON.stringify(value));

export class FarmingError extends Error {
  constructor(code, message) {
    super(message);
    this.name = "FarmingError";
    this.code = code;
  }
}

export class FarmingSystem {
  constructor(options = {}) {
    this.rules = { ...FARMING_RULES, ...(options.rules || {}) };
    this.crops = { ...DEFAULT_CROPS, ...(options.crops || {}) };
    // 魔法作物は通常作物と分離し、具体的な種類・価格・成長日数を後から設定できる。
    // ここでは正式な魔法作物の内容を固定せず、MUSE側の温室実装と独立して管理する。
    this.magicCrops = clone(options.magicCrops || {});
    this.fertilizers = { ...DEFAULT_FERTILIZERS, ...(options.fertilizers || {}) };
    this.qualityTiers = options.qualityTiers || [
      { id: "normal", minScore: 0, priceMultiplier: 1 },
      { id: "silver", minScore: 1, priceMultiplier: 1.25 },
      { id: "gold", minScore: 3, priceMultiplier: 1.6 }
    ];
    this.state = options.state ? clone(options.state) : this.createInitialState(options);
    this.migrateState();
    this.validateState();
  }

  createInitialState(options = {}) {
    const count = options.normalPlotCount ?? this.rules.normalPlotCount;
    return {
      version: 1,
      day: options.day ?? 1,
      season: options.season ?? "spring",
      stamina: this.rules.initialStamina,
      inventory: { seeds: {}, fertilizers: {}, crops: {}, produce: {}, produceByQuality: {}, animalFeed: 0, money: options.money ?? 500 },
      plots: Array.from({ length: count }, (_, i) => ({
        id: `plot_${i + 1}`,
        type: "normal",
        soil: "untilled", // untilled | tilled
        cropId: null,
        growth: 0,
        wateredOnDay: null,
        plantedOnDay: null,
        harvestCount: 0,
        fertilizer: null
      })),
      magicGreenhouse: Array.from({ length: options.magicGreenhousePlotCount ?? 4 }, (_, i) => ({
        id: `magic_plot_${i + 1}`, type: "magic_greenhouse", soil: "untilled",
        cropId: null, growth: 0, wateredOnDay: null, plantedOnDay: null,
        harvestCount: 0, fertilizer: null, magicBlessing: null
      })),
      paddy: {
        id: "paddy_1",
        type: "paddy",
        soil: "untilled",
        cropId: null,
        growth: 0,
        wateredOnDay: null,
        plantedOnDay: null,
        harvestCount: 0,
        fertilizer: null
      },
      shippingBin: [],
      log: []
    };
  }

  migrateState() {
    // 旧セーブデータとの互換性を保ち、品質別在庫を追加する。
    this.state.inventory.produce ||= {};
    this.state.inventory.produceByQuality ||= {};
    this.state.inventory.seeds ||= {};
    this.state.inventory.fertilizers ||= {};
    this.state.inventory.crops ||= {};
    this.state.inventory.animalFeed ??= 0;
    for (const plot of [...(this.state.plots || []), ...(this.state.paddy ? [this.state.paddy] : [])]) {
      plot.harvestCount ??= 0;
      plot.magicBlessing ??= null;
    }
    this.state.paddy ||= { id: "paddy_1", type: "paddy", soil: "untilled", cropId: null, growth: 0, wateredOnDay: null, plantedOnDay: null, harvestCount: 0, fertilizer: null, magicBlessing: null };
    this.state.magicGreenhouse ||= [];
    this.state.magicGreenhouse.forEach(plot => { plot.harvestCount ??= 0; plot.magicBlessing ??= null; });
    for (const [cropId, amount] of Object.entries(this.state.inventory.produce)) {
      if (!this.state.inventory.produceByQuality[cropId]) {
        this.state.inventory.produceByQuality[cropId] = { normal: amount };
      }
    }
  }

  validateState() {
    if (!this.state || !Array.isArray(this.state.plots) || !this.state.inventory) {
      throw new FarmingError("INVALID_STATE", "農業データの形式が正しくありません。");
    }
    if (!Number.isFinite(this.state.day) || this.state.day < 1) {
      throw new FarmingError("INVALID_DAY", "日付データが正しくありません。");
    }
    if (!Number.isFinite(this.state.stamina) || this.state.stamina < 0) {
      throw new FarmingError("INVALID_STAMINA", "体力データが正しくありません。");
    }
  }

  getState() { return clone(this.state); }

  getPlot(plotId) {
    const plot = this.state.plots.find(p => p.id === plotId) ||
      (this.state.paddy.id === plotId ? this.state.paddy : null) ||
      (this.state.magicGreenhouse || []).find(p => p.id === plotId);
    if (!plot) throw new FarmingError("PLOT_NOT_FOUND", `区画 ${plotId} が見つかりません。`);
    return plot;
  }

  getCrop(cropId) {
    const crop = this.crops[cropId];
    if (!crop) throw new FarmingError("CROP_NOT_FOUND", "作物データが見つかりません。");
    return crop;
  }

  getMagicCrop(cropId) {
    const crop = this.magicCrops[cropId];
    if (!crop || !this.getMagicCropCatalog().some(item => item.id === cropId && item.configured)) {
      throw new FarmingError("MAGIC_CROP_NOT_CONFIGURED", "魔法作物の設定が不足しています。");
    }
    return crop;
  }

  requireStamina(cost) {
    if (this.state.stamina < cost) {
      throw new FarmingError("NOT_ENOUGH_STAMINA", "体力が足りません。");
    }
  }

  spendStamina(cost) { this.state.stamina -= cost; }

  addLog(type, details = {}) {
    this.state.log.push({ day: this.state.day, season: this.state.season, type, ...details });
    if (this.state.log.length > 200) this.state.log.splice(0, this.state.log.length - 200);
  }

  addSeeds(cropId, amount = 1) {
    this.getCrop(cropId);
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "個数が正しくありません。");
    this.state.inventory.seeds[cropId] = (this.state.inventory.seeds[cropId] || 0) + amount;
    return this.getState();
  }

  getAnimalFeedCatalog() { return { id: "animal_feed", name: "動物の餌", price: this.rules.animalFeedPrice ?? 10, owned: this.state.inventory.animalFeed || 0, source: "seed_order_box" }; }

  buyAnimalFeed(amount = 1) {
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "餌の個数が正しくありません。");
    const price = this.rules.animalFeedPrice ?? 10;
    const total = price * amount;
    if (this.state.inventory.money < total) throw new FarmingError("NOT_ENOUGH_MONEY", "お金が足りません。");
    this.state.inventory.money -= total;
    this.state.inventory.animalFeed = (this.state.inventory.animalFeed || 0) + amount;
    this.addLog("animal_feed_purchase", { amount, total, source: "seed_order_box" });
    return this.getAnimalFeedCatalog();
  }

  consumeAnimalFeed(amount = 1) {
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "餌の個数が正しくありません。");
    if ((this.state.inventory.animalFeed || 0) < amount) throw new FarmingError("NOT_ENOUGH_ANIMAL_FEED", "動物の餌が足りません。");
    this.state.inventory.animalFeed -= amount;
    this.addLog("animal_feed_loaded", { amount });
    return this.getAnimalFeedCatalog();
  }

  buySeeds(cropId, amount = 1) {
    const crop = this.getCrop(cropId);
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "個数が正しくありません。");
    const total = crop.seedPrice * amount;
    if (this.state.inventory.money < total) throw new FarmingError("NOT_ENOUGH_MONEY", "お金が足りません。");
    this.state.inventory.money -= total;
    this.addSeeds(cropId, amount);
    this.addLog("seed_purchase", { cropId, amount, total });
    return this.getState();
  }

  till(plotId) {
    const plot = this.getPlot(plotId);
    if (plot.cropId) throw new FarmingError("PLOT_OCCUPIED", "作物が育っている区画は耕せません。");
    if (plot.soil === "tilled") throw new FarmingError("ALREADY_TILLED", "この区画はすでに耕されています。");
    this.requireStamina(this.rules.tillCost);
    this.spendStamina(this.rules.tillCost);
    plot.soil = "tilled";
    this.addLog("till", { plotId });
    return this.getState();
  }

  plant(plotId, cropId) {
    const plot = this.getPlot(plotId);
    const crop = this.getCrop(cropId);
    if (plot.soil !== "tilled" || plot.cropId) throw new FarmingError("NOT_READY_TO_PLANT", "先に空いている区画を耕してください。");
    if (crop.season && crop.season !== this.state.season) {
      throw new FarmingError("WRONG_SEASON", "この種は現在の季節には植えられません。");
    }
    if (crop.plotType && crop.plotType !== plot.type) {
      throw new FarmingError("WRONG_PLOT_TYPE", crop.plotType === "paddy" ? "この作物は水田に植えてください。" : "この作物は通常の畑に植えてください。");
    }
    const stock = this.state.inventory.seeds[cropId] || 0;
    if (stock < 1) throw new FarmingError("NO_SEEDS", "種を持っていません。");
    this.state.inventory.seeds[cropId] = stock - 1;
    plot.cropId = cropId;
    plot.growth = 0;
    plot.plantedOnDay = this.state.day;
    plot.harvestCount = 0;
    plot.wateredOnDay = null;
    plot.fertilizer = null;
    this.addLog("plant", { plotId, cropId });
    return this.getState();
  }

  water(plotId) {
    const plot = this.getPlot(plotId);
    if (!plot.cropId) throw new FarmingError("NO_CROP", "水やりする作物がありません。");
    if (plot.wateredOnDay === this.state.day) {
      throw new FarmingError("ALREADY_WATERED", "この区画には今日は水やり済みです。");
    }
    this.requireStamina(this.rules.waterCost);
    this.spendStamina(this.rules.waterCost);
    plot.wateredOnDay = this.state.day;
    this.addLog("water", { plotId, cropId: plot.cropId });
    return this.getState();
  }

  /**
   * 水やり魔法で複数区画を一度に潤す。
   * 魔力消費と対象範囲の決定は魔法システム側で行い、ここでは畑の状態だけ更新する。
   * 体力は消費せず、作物なし・本日水やり済みの区画は skipped に返す。
   */
  waterWithMagic(plotIds) {
    if (!Array.isArray(plotIds) || plotIds.length === 0) {
      throw new FarmingError("INVALID_PLOT_LIST", "魔法の対象区画が指定されていません。");
    }
    const watered = [];
    const skipped = [];
    const seen = new Set();
    // 全IDを先に解決し、不正なIDが混ざっていても途中まで水やりされないようにする。
    const resolved = plotIds.map(plotId => ({ plotId, plot: this.getPlot(plotId) }));
    for (const { plotId, plot } of resolved) {
      if (seen.has(plotId)) {
        skipped.push({ plotId, reason: "DUPLICATE_TARGET" });
        continue;
      }
      seen.add(plotId);
      if (!plot.cropId) {
        skipped.push({ plotId, reason: "NO_CROP" });
        continue;
      }
      if (plot.wateredOnDay === this.state.day) {
        skipped.push({ plotId, reason: "ALREADY_WATERED" });
        continue;
      }
      plot.wateredOnDay = this.state.day;
      watered.push({ plotId, cropId: plot.cropId });
      this.addLog("magic_water", { plotId, cropId: plot.cropId });
    }
    return { watered, skipped, state: this.getState() };
  }

  addFertilizer(fertilizerId, amount = 1) {
    if (!this.fertilizers[fertilizerId]) throw new FarmingError("FERTILIZER_NOT_FOUND", "肥料データが見つかりません。");
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "個数が正しくありません。");
    this.state.inventory.fertilizers[fertilizerId] = (this.state.inventory.fertilizers[fertilizerId] || 0) + amount;
    return this.getState();
  }

  buyFertilizer(fertilizerId, amount = 1) {
    const fertilizer = this.fertilizers[fertilizerId];
    if (!fertilizer) throw new FarmingError("FERTILIZER_NOT_FOUND", "肥料データが見つかりません。");
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "個数が正しくありません。");
    const total = fertilizer.price * amount;
    if (this.state.inventory.money < total) throw new FarmingError("NOT_ENOUGH_MONEY", "お金が足りません。");
    this.state.inventory.money -= total;
    this.addFertilizer(fertilizerId, amount);
    this.addLog("fertilizer_purchase", { fertilizerId, amount, total });
    return this.getState();
  }

  applyFertilizer(plotId, fertilizerId, effect = null) {
    const plot = this.getPlot(plotId);
    if (!plot.cropId) throw new FarmingError("NO_CROP", "肥料を使う作物がありません。");
    if (plot.fertilizer) throw new FarmingError("ALREADY_FERTILIZED", "この作物にはすでに肥料を使っています。");
    const catalogEntry = this.fertilizers[fertilizerId];
    const stock = this.state.inventory.fertilizers[fertilizerId] || 0;
    if (catalogEntry && stock < 1) throw new FarmingError("NO_FERTILIZER", "その肥料を持っていません。");
    if (!catalogEntry && !effect) throw new FarmingError("FERTILIZER_NOT_FOUND", "肥料データが見つかりません。");
    const selected = effect || catalogEntry;
    const values = [selected.growthBonus || 0, selected.qualityBonus || 0, selected.yieldBonus || 0];
    if (values.some(value => !Number.isFinite(value) || value < 0)) throw new FarmingError("INVALID_FERTILIZER_EFFECT", "肥料の効果値が正しくありません。");
    if (catalogEntry) this.state.inventory.fertilizers[fertilizerId] = stock - 1;
    plot.fertilizer = {
      id: fertilizerId,
      growthBonus: Number(selected.growthBonus || 0),
      qualityBonus: Number(selected.qualityBonus || 0),
      yieldBonus: Number(selected.yieldBonus || 0)
    };
    this.addLog("fertilize", { plotId, fertilizerId });
    return this.getState();
  }

  getAvailableFertilizers() {
    return Object.values(this.fertilizers).map(fertilizer => ({
      ...clone(fertilizer),
      stock: this.state.inventory.fertilizers[fertilizer.id] || 0
    }));
  }

  applyMagicBlessing(plotId, effect = {}) {
    const plot = this.getPlot(plotId);
    if (!plot.cropId) throw new FarmingError("NO_CROP", "魔法をかける作物がありません。");
    // 魔法熟練度・魔力消費は魔法システム側で管理する。
    // 同じ魔法の重ね掛けは防ぎ、異なる種類の魔法効果は併用できる。
    const values = [effect.growthBonus ?? 0, effect.qualityBonus ?? 0, effect.yieldBonus ?? 0];
    if (values.some(value => !Number.isFinite(value) || value < 0)) {
      throw new FarmingError("INVALID_MAGIC_EFFECT", "魔法の効果値が正しくありません。");
    }
    const spellId = effect.spellId || effect.type || "farm_blessing";
    if (typeof spellId !== "string" || !spellId.trim()) {
      throw new FarmingError("INVALID_MAGIC_ID", "魔法の識別子が正しくありません。");
    }
    plot.magicBlessing ||= { growthBonus: 0, qualityBonus: 0, yieldBonus: 0, spellIds: [] };
    plot.magicBlessing.spellIds ||= [];
    if (plot.magicBlessing.spellIds.includes(spellId)) {
      throw new FarmingError("MAGIC_ALREADY_APPLIED", "この作物には同じ魔法をすでに使っています。");
    }
    plot.magicBlessing.growthBonus += Number(effect.growthBonus ?? 0);
    plot.magicBlessing.qualityBonus += Number(effect.qualityBonus ?? 0);
    plot.magicBlessing.yieldBonus += Number(effect.yieldBonus ?? 0);
    plot.magicBlessing.spellIds.push(spellId);
    this.addLog("magic_blessing", { plotId, cropId: plot.cropId, spellId, effect: clone(plot.magicBlessing) });
    return this.getState();
  }

  advanceDay(nextSeason = this.state.season) {
    const grown = [];
    const previousSeason = this.state.season;
    const seasonChanged = nextSeason !== previousSeason;
    const seasonCleared = [];
    for (const plot of [...this.state.plots, this.state.paddy]) {
      if (!plot.cropId) continue;
      // 季節の切り替わりでは、成長処理より先に作物を片付ける。
      // 枯れた見た目は作らず、区画を空の未耕作状態に戻す。
      if (seasonChanged) {
        seasonCleared.push({ plotId: plot.id, cropId: plot.cropId });
        Object.assign(plot, {
          soil: "untilled", cropId: null, growth: 0,
          wateredOnDay: null, plantedOnDay: null, harvestCount: 0,
          fertilizer: null, magicBlessing: null
        });
        continue;
      }
      if (plot.wateredOnDay === this.state.day) {
        const crop = this.getCrop(plot.cropId);
        const bonus = (plot.fertilizer?.growthBonus || 0) + (plot.magicBlessing?.growthBonus || 0);
        plot.growth = Math.min(crop.growthDays, plot.growth + 1 + bonus);
        grown.push({ plotId: plot.id, cropId: plot.cropId, growth: plot.growth, growthDays: crop.growthDays });
      }
      plot.wateredOnDay = null;
    }
    // 温室は季節変更の影響を受けず、通常畑とは別に成長する。
    for (const plot of this.state.magicGreenhouse || []) {
      if (!plot.cropId) continue;
      if (plot.wateredOnDay === this.state.day) {
        const crop = this.getMagicCrop(plot.cropId);
        plot.growth = Math.min(crop.growthDays, plot.growth + 1 + (plot.fertilizer?.growthBonus || 0) + (plot.magicBlessing?.growthBonus || 0));
        grown.push({ plotId: plot.id, cropId: plot.cropId, growth: plot.growth, growthDays: crop.growthDays, greenhouse: true });
      }
      plot.wateredOnDay = null;
    }
    this.state.day += 1;
    this.state.season = nextSeason;
    if (this.rules.restoreStaminaAtDayStart) this.state.stamina = this.rules.initialStamina;
    if (seasonChanged) this.addLog("season_crop_clear", { fromSeason: previousSeason, toSeason: nextSeason, plots: seasonCleared });
    this.addLog("day_advanced", { grown, seasonChanged, seasonCleared });
    return { state: this.getState(), grown, seasonChanged, seasonCleared };
  }

  harvest(plotId) {
    const plot = this.getPlot(plotId);
    if (!plot.cropId) throw new FarmingError("NO_CROP", "収穫できる作物がありません。");
    const crop = this.getCrop(plot.cropId);
    if (plot.growth < crop.growthDays) throw new FarmingError("NOT_MATURE", "作物はまだ育ちきっていません。");
    const fertilizer = plot.fertilizer || {};
    const magic = plot.magicBlessing || {};
    const amount = Math.max(1, crop.yield + (fertilizer.yieldBonus || 0) + (magic.yieldBonus || 0));
    const qualityScore = (crop.baseQuality || 0) + (fertilizer.qualityBonus || 0) + (magic.qualityBonus || 0);
    const tier = [...this.qualityTiers].sort((a, b) => b.minScore - a.minScore)
      .find(candidate => qualityScore >= candidate.minScore) || this.qualityTiers[0];
    const item = {
      cropId: crop.id,
      name: crop.name,
      amount,
      quality: tier.id,
      qualityScore,
      unitPrice: Math.round(crop.sellPrice * tier.priceMultiplier),
      harvestedOnDay: this.state.day
    };
    this.state.inventory.produce[crop.id] = (this.state.inventory.produce[crop.id] || 0) + amount;
    this.state.inventory.produceByQuality[crop.id] ||= {};
    this.state.inventory.produceByQuality[crop.id][tier.id] =
      (this.state.inventory.produceByQuality[crop.id][tier.id] || 0) + amount;
    plot.harvestCount = (plot.harvestCount || 0) + 1;
    const harvestedCount = plot.harvestCount;
    const canRegrow = Number.isInteger(crop.maxHarvests) && crop.maxHarvests > 1 &&
      Number.isFinite(crop.regrowDays) && crop.regrowDays > 0 &&
      plot.harvestCount < crop.maxHarvests;
    if (canRegrow) {
      // 収穫後も株を残し、指定日数の水やりで次の実をつける。
      plot.growth = Math.max(0, crop.growthDays - crop.regrowDays);
      plot.wateredOnDay = null;
    } else {
      Object.assign(plot, {
        soil: "tilled", cropId: null, growth: 0,
        wateredOnDay: null, plantedOnDay: null, harvestCount: 0,
        fertilizer: null, magicBlessing: null
      });
    }
    this.addLog("harvest", { plotId, item, regrowing: canRegrow, harvestCount: harvestedCount });
    return { item, state: this.getState(), regrowing: canRegrow, harvestCount: harvestedCount };
  }

  ship(cropId, amount, quality = "normal") {
    // 通常作物と温室の魔法作物を同じ出荷箱で扱う。IDは両カタログで一意にする。
    const crop = this.crops[cropId] || (this.magicCrops[cropId] ? this.getMagicCrop(cropId) : null);
    if (!crop) throw new FarmingError("CROP_NOT_FOUND", "出荷する作物データが見つかりません。");
    const stock = this.state.inventory.produce[cropId] || 0;
    const qualityStock = this.state.inventory.produceByQuality[cropId]?.[quality] || 0;
    if (!Number.isInteger(amount) || amount < 1 || amount > stock || amount > qualityStock) {
      throw new FarmingError("INVALID_SHIP_AMOUNT", "指定した品質の出荷在庫が足りません。");
    }
    this.state.inventory.produce[cropId] = stock - amount;
    this.state.inventory.produceByQuality[cropId][quality] = qualityStock - amount;
    const tier = this.qualityTiers.find(candidate => candidate.id === quality);
    const unitPrice = Math.round(crop.sellPrice * (tier?.priceMultiplier ?? 1));
    const revenue = unitPrice * amount;
    this.state.inventory.money += revenue;
    const shipment = { cropId, name: crop.name, amount, quality, unitPrice, revenue, day: this.state.day, magicCrop: Boolean(this.magicCrops[cropId]) };
    this.state.shippingBin.push(shipment);
    this.addLog("ship", shipment);
    return { shipment, state: this.getState() };
  }

  /** 収穫物一覧。料理・加工側はこの一覧で在庫を表示し、consumeProduceで材料を確保する。 */
  getProduceInventory() {
    const rows = [];
    for (const [cropId, qualities] of Object.entries(this.state.inventory.produceByQuality || {})) {
      const crop = this.crops[cropId] || this.magicCrops[cropId];
      for (const [quality, amount] of Object.entries(qualities || {})) {
        if (amount > 0) rows.push({ cropId, name: crop?.name || cropId, amount, quality, magicCrop: Boolean(this.magicCrops[cropId]) });
      }
    }
    return rows.sort((a, b) => a.name.localeCompare(b.name, "ja") || a.quality.localeCompare(b.quality));
  }

  /** 料理・加工の材料消費用。全材料を検証してから一括消費し、途中失敗を防ぐ。 */
  consumeProduce(requirements) {
    if (!Array.isArray(requirements) || requirements.length === 0) throw new FarmingError("INVALID_REQUIREMENTS", "材料指定が正しくありません。");
    const normalized = requirements.map(item => ({ cropId: item.cropId, amount: item.amount, quality: item.quality || null }));
    const totals = new Map();
    const qualityTotals = new Map();
    for (const item of normalized) {
      if (typeof item.cropId !== "string" || !Number.isInteger(item.amount) || item.amount < 1) throw new FarmingError("INVALID_REQUIREMENTS", "材料指定が正しくありません。");
      totals.set(item.cropId, (totals.get(item.cropId) || 0) + item.amount);
      if (item.quality) {
        const key = `${item.cropId}\u0000${item.quality}`;
        qualityTotals.set(key, (qualityTotals.get(key) || 0) + item.amount);
      }
    }
    // 同一作物の重複指定も合算してから検証し、在庫の二重消費を防ぐ。
    for (const [cropId, amount] of totals) {
      if ((this.state.inventory.produce[cropId] || 0) < amount) throw new FarmingError("NOT_ENOUGH_PRODUCE", `${cropId} の材料が足りません。`);
    }
    for (const [key, amount] of qualityTotals) {
      const [cropId, quality] = key.split("\u0000");
      if ((this.state.inventory.produceByQuality[cropId]?.[quality] || 0) < amount) throw new FarmingError("NOT_ENOUGH_PRODUCE", `${cropId} の指定品質の材料が足りません。`);
    }
    // 品質指定分を先に確保し、品質指定なしの分は残りから消費する。
    for (const item of normalized.filter(entry => entry.quality)) {
      this.state.inventory.produceByQuality[item.cropId][item.quality] -= item.amount;
      this.state.inventory.produce[item.cropId] -= item.amount;
    }
    for (const item of normalized.filter(entry => !entry.quality)) {
      let remaining = item.amount;
      const qualities = this.state.inventory.produceByQuality[item.cropId] || {};
      for (const key of Object.keys(qualities)) {
        const used = Math.min(remaining, qualities[key]);
        qualities[key] -= used;
        remaining -= used;
        if (!remaining) break;
      }
      this.state.inventory.produce[item.cropId] -= item.amount;
    }
    this.addLog("produce_consumed", { requirements: normalized });
    return { consumed: normalized, inventory: this.getProduceInventory(), state: this.getState() };
  }

  /**
   * 牧場の種の注文箱向けカタログ。
   * 現在の季節に植えられる種だけを表示し、購入可否・水田用かどうかも返す。
   * 実際の購入は既存の buySeeds() を利用する。
   */
  getSeedOrderCatalog() {
    return Object.values(this.crops)
      .filter(crop => !crop.season || crop.season === this.state.season)
      .map(crop => ({
        id: crop.id,
        name: crop.name,
        season: crop.season || null,
        plotType: crop.plotType || "normal",
        growthDays: crop.growthDays,
        seedPrice: crop.seedPrice,
        sellPrice: crop.sellPrice,
        owned: this.state.inventory.seeds[crop.id] || 0,
        affordable: this.state.inventory.money >= crop.seedPrice,
        maxAffordable: crop.seedPrice > 0
          ? Math.floor(this.state.inventory.money / crop.seedPrice)
          : null
      }))
      .concat([{
        id: "animal_feed", name: "動物の餌", season: null, plotType: "supply",
        growthDays: null, seedPrice: this.rules.animalFeedPrice ?? 10, sellPrice: null,
        owned: this.state.inventory.animalFeed || 0,
        affordable: this.state.inventory.money >= (this.rules.animalFeedPrice ?? 10),
        maxAffordable: Math.floor(this.state.inventory.money / (this.rules.animalFeedPrice ?? 10)),
        itemType: "animal_feed", purchaseMethod: "buyAnimalFeed"
      }])
      .sort((a, b) => a.name.localeCompare(b.name, "ja"));
  }

  /** 種の所持数を、注文箱・インベントリ画面向けに一覧化する。 */
  getSeedInventory() {
    return Object.entries(this.state.inventory.seeds)
      .filter(([, amount]) => amount > 0)
      .map(([cropId, amount]) => ({
        cropId,
        name: this.crops[cropId]?.name || cropId,
        amount,
        season: this.crops[cropId]?.season || null,
        plotType: this.crops[cropId]?.plotType || "normal"
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "ja"));
  }

  /**
   * 魔法作物専用温室向けの拡張カタログ。
   * magicCrops は createFarmingSystem({ magicCrops: { ... } }) で注入する。
   * 通常畑の季節カタログには混ぜず、正式な作物バランスは別途設定可能。
   */
  getMagicGreenhousePlots() { return clone(this.state.magicGreenhouse || []); }

  tillMagicGreenhouse(plotId) {
    const plot = this.getPlot(plotId);
    if (plot.type !== "magic_greenhouse") throw new FarmingError("WRONG_PLOT_TYPE", "温室区画ではありません。");
    if (plot.cropId) throw new FarmingError("PLOT_OCCUPIED", "作物が育っている区画は耕せません。");
    if (plot.soil === "tilled") throw new FarmingError("ALREADY_TILLED", "この区画はすでに耕されています。");
    plot.soil = "tilled";
    this.addLog("greenhouse_till", { plotId });
    return this.getState();
  }

  addMagicSeeds(cropId, amount = 1) {
    this.getMagicCrop(cropId);
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "個数が正しくありません。");
    this.state.inventory.seeds[cropId] = (this.state.inventory.seeds[cropId] || 0) + amount;
    return this.getState();
  }

  buyMagicSeeds(cropId, amount = 1) {
    const crop = this.getMagicCrop(cropId);
    if (!Number.isInteger(amount) || amount < 1) throw new FarmingError("INVALID_AMOUNT", "個数が正しくありません。");
    const total = crop.seedPrice * amount;
    if (this.state.inventory.money < total) throw new FarmingError("NOT_ENOUGH_MONEY", "お金が足りません。");
    this.state.inventory.money -= total;
    this.addMagicSeeds(cropId, amount);
    this.addLog("magic_seed_purchase", { cropId, amount, total });
    return this.getState();
  }

  plantMagicCrop(plotId, cropId) {
    const plot = this.getPlot(plotId);
    const crop = this.getMagicCrop(cropId);
    if (plot.type !== "magic_greenhouse") throw new FarmingError("WRONG_PLOT_TYPE", "魔法作物は専用温室に植えてください。");
    if (plot.soil !== "tilled" || plot.cropId) throw new FarmingError("NOT_READY_TO_PLANT", "先に空いている温室区画を耕してください。");
    if ((this.state.inventory.seeds[cropId] || 0) < 1) throw new FarmingError("NO_SEEDS", "魔法作物の種を持っていません。");
    this.state.inventory.seeds[cropId]--;
    Object.assign(plot, { cropId, growth: 0, plantedOnDay: this.state.day, wateredOnDay: null, harvestCount: 0, fertilizer: null, magicBlessing: null });
    this.addLog("magic_crop_plant", { plotId, cropId });
    return this.getState();
  }

  waterMagicGreenhouse(plotId) {
    const plot = this.getPlot(plotId);
    if (plot.type !== "magic_greenhouse") throw new FarmingError("WRONG_PLOT_TYPE", "温室区画ではありません。");
    if (!plot.cropId) throw new FarmingError("NO_CROP", "水やりする作物がありません。");
    if (plot.wateredOnDay === this.state.day) throw new FarmingError("ALREADY_WATERED", "この区画には今日は水やり済みです。");
    plot.wateredOnDay = this.state.day;
    this.addLog("magic_greenhouse_water", { plotId, cropId: plot.cropId });
    return this.getState();
  }

  harvestMagicCrop(plotId) {
    const plot = this.getPlot(plotId);
    if (plot.type !== "magic_greenhouse" || !plot.cropId) throw new FarmingError("NO_MAGIC_CROP", "収穫できる魔法作物がありません。");
    const crop = this.getMagicCrop(plot.cropId);
    if (plot.growth < crop.growthDays) throw new FarmingError("NOT_MATURE", "魔法作物はまだ育ちきっていません。");
    const fertilizer = plot.fertilizer || {};
    const magic = plot.magicBlessing || {};
    const amount = Math.max(1, Math.floor((crop.yield ?? 1) + (fertilizer.yieldBonus || 0) + (magic.yieldBonus || 0)));
    const qualityScore = (crop.baseQuality || 0) + (fertilizer.qualityBonus || 0) + (magic.qualityBonus || 0);
    const tier = [...this.qualityTiers].sort((a, b) => b.minScore - a.minScore)
      .find(candidate => qualityScore >= candidate.minScore) || this.qualityTiers[0];
    const item = { cropId: crop.id, name: crop.name, amount, quality: tier.id, qualityScore, unitPrice: Math.round(crop.sellPrice * tier.priceMultiplier), harvestedOnDay: this.state.day, magicCrop: true };
    this.state.inventory.produce[crop.id] = (this.state.inventory.produce[crop.id] || 0) + amount;
    this.state.inventory.produceByQuality[crop.id] ||= {};
    this.state.inventory.produceByQuality[crop.id][tier.id] = (this.state.inventory.produceByQuality[crop.id][tier.id] || 0) + amount;
    Object.assign(plot, { soil: "tilled", cropId: null, growth: 0, wateredOnDay: null, plantedOnDay: null, harvestCount: 0, fertilizer: null, magicBlessing: null });
    this.addLog("magic_crop_harvest", { plotId, item });
    return { item, state: this.getState(), regrowing: false, harvestCount: 1 };
  }

  getMagicCropCatalog() {
    return Object.values(this.magicCrops)
      .filter(crop => crop && typeof crop.id === "string" && typeof crop.name === "string")
      .map(crop => ({
        id: crop.id, name: crop.name,
        plotType: "magic_greenhouse",
        growthDays: Number.isFinite(crop.growthDays) ? crop.growthDays : null,
        seedPrice: Number.isFinite(crop.seedPrice) ? crop.seedPrice : null,
        sellPrice: Number.isFinite(crop.sellPrice) ? crop.sellPrice : null,
        description: typeof crop.description === "string" ? crop.description : "",
        seasonIndependent: true,
        configured: Number.isFinite(crop.growthDays) && crop.growthDays > 0 &&
          Number.isFinite(crop.seedPrice) && crop.seedPrice >= 0 &&
          Number.isFinite(crop.sellPrice) && crop.sellPrice >= 0
      }))
      .sort((a, b) => a.name.localeCompare(b.name, "ja"));
  }

  getAvailableCrops() {
    return Object.values(this.crops)
      .filter(c => !c.season || c.season === this.state.season)
      .map(clone);
  }

  getPlotSummary(plotId) {
    const plot = this.getPlot(plotId);
    if (!plot.cropId) return { ...clone(plot), status: plot.soil === "tilled" ? "tilled" : "untilled" };
    const crop = plot.type === "magic_greenhouse" ? this.getMagicCrop(plot.cropId) : this.getCrop(plot.cropId);
    const progress = Math.min(1, plot.growth / crop.growthDays);
    return {
      ...clone(plot),
      crop: clone(crop),
      status: plot.growth >= crop.growthDays ? "ready" : "growing",
      progress
    };
  }

  /**
   * 3D/UI側が作物モデルや演出を選ぶための表示用状態を返す。
   * ここではモデル・画像・アニメーション自体を読み込まない。
   */
  getPlotVisualState(plotId) {
    const plot = this.getPlot(plotId);
    const wateredToday = plot.wateredOnDay === this.state.day;
    if (!plot.cropId) {
      return {
        plotId: plot.id,
        plotType: plot.type,
        soil: plot.soil,
        cropId: null,
        stage: plot.soil === "tilled" ? "tilled_soil" : "empty_soil",
        progress: 0,
        wateredToday,
        harvestCount: 0
      };
    }

    const crop = plot.type === "magic_greenhouse" ? this.getMagicCrop(plot.cropId) : this.getCrop(plot.cropId);
    const progress = Math.min(1, plot.growth / crop.growthDays);
    const stage = progress >= 1 ? "mature"
      : progress < 0.25 ? "seedling"
      : progress < 0.75 ? "growing" : "nearly_mature";

    return {
      plotId: plot.id,
      plotType: plot.type,
      soil: plot.soil,
      cropId: crop.id,
      cropName: crop.name,
      stage,
      progress,
      growth: plot.growth,
      growthDays: crop.growthDays,
      wateredToday,
      harvestReady: progress >= 1,
      harvestCount: plot.harvestCount || 0,
      maxHarvests: crop.maxHarvests ?? 1,
      regrowDays: crop.regrowDays ?? null,
      fertilizerId: plot.fertilizer?.id ?? null,
      magicBlessed: Boolean(plot.magicBlessing)
    };
  }

  getAllPlotVisualStates() {
    return [...this.state.plots, this.state.paddy].map(plot => this.getPlotVisualState(plot.id));
  }

  getAllMagicGreenhouseVisualStates() {
    return (this.state.magicGreenhouse || []).map(plot => this.getPlotVisualState(plot.id));
  }

  /**
   * UI側が区画ごとの操作ボタンを決めるための候補一覧。
   * 実行可否の最終判定は till/plant/water/harvest 側でも必ず行う。
   */
  getPlotActions(plotId) {
    const visual = this.getPlotVisualState(plotId);
    const actions = [];
    if (!visual.cropId) {
      if (visual.soil === "untilled") actions.push({ id: "till", enabled: this.state.stamina >= this.rules.tillCost });
      if (visual.soil === "tilled") actions.push({ id: "plant", enabled: true });
      return actions;
    }
    if (!visual.wateredToday) {
      actions.push({ id: "water", enabled: this.state.stamina >= this.rules.waterCost });
    }
    if (visual.harvestReady) actions.push({ id: "harvest", enabled: true });
    if (!visual.fertilizerId) {
      const available = Object.values(this.state.inventory.fertilizers || {}).some(amount => amount > 0);
      if (available) actions.push({ id: "fertilize", enabled: true });
    }
    actions.push({ id: "magic_blessing", enabled: true });
    return actions;
  }

  /**
   * 季節変更前に、消滅対象をUIで知らせるためのプレビュー。
   * このメソッド自体はセーブデータを変更しない。
   */
  getSeasonTransitionPreview(nextSeason) {
    const seasonChanged = nextSeason !== this.state.season;
    const cropsToClear = seasonChanged
      ? [...this.state.plots, this.state.paddy]
          .filter(plot => plot.cropId)
          .map(plot => ({ plotId: plot.id, cropId: plot.cropId, cropName: this.getCrop(plot.cropId).name }))
      : [];
    return {
      fromSeason: this.state.season,
      toSeason: nextSeason,
      seasonChanged,
      cropsToClear,
      affectedPlotCount: cropsToClear.length
    };
  }

  /** 集約した農場情報。ホーム画面や農業メニューで利用する。 */
  getFarmOverview() {
    const visuals = this.getAllPlotVisualStates();
    const planted = visuals.filter(plot => plot.cropId);
    const ready = planted.filter(plot => plot.harvestReady);
    return {
      day: this.state.day,
      season: this.state.season,
      stamina: this.state.stamina,
      maxStamina: this.rules.initialStamina,
      money: this.state.inventory.money,
      animalFeed: this.state.inventory.animalFeed || 0,
      plantedCount: planted.length,
      emptyCount: visuals.length - planted.length,
      harvestReadyCount: ready.length,
      wateredTodayCount: planted.filter(plot => plot.wateredToday).length,
      plots: visuals
    };
  }
}

export function createFarmingSystem(options) {
  return new FarmingSystem(options);
}
