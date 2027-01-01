/** ぽかぽか牧場ライフ：動物・生産物システム（独立モジュール） */
export class AnimalError extends Error {
  constructor(code, message) { super(message); this.name = 'AnimalError'; this.code = code; }
}

const DEFAULT_SPECIES = {
  chicken: { name: 'にわとり', housing: 'coop', productId: 'egg', productName: '卵', daysPerProduct: 1, amountPerCycle: 1 },
  cow: { name: '牛', housing: 'cow_barn', productId: 'milk', productName: 'ミルク', daysPerProduct: 1, amountPerCycle: 1 },
  sheep: { name: '羊', housing: 'sheep_barn', productId: 'wool', productName: '羊毛', daysPerProduct: 3, amountPerCycle: 1 }
};
const clone = value => structuredClone(value);
const positiveInt = n => Number.isInteger(n) && n > 0;

export function createAnimalSystem(options = {}) {
  const species = clone(options.species || DEFAULT_SPECIES);
  const state = {
    version: 1,
    housing: clone(options.housing || { coop: false, cow_barn: false, sheep_barn: false }),
    feedTroughs: clone(options.feedTroughs || {}),
    animals: clone(options.animals || {}),
    products: clone(options.products || {}),
    productionProgress: clone(options.productionProgress || {}),
    day: Number.isInteger(options.day) && options.day >= 0 ? options.day : 0,
    log: []
  };
  if (state.housing.barn) { state.housing.cow_barn = true; state.housing.sheep_barn = true; delete state.housing.barn; }
  const record = (type, data) => state.log.push({ type, data: clone(data), day: state.day });
  const getState = () => clone(state);
  const getHousing = () => Object.entries(state.housing).map(([id, built]) => ({ id, built: Boolean(built), capacity: id === 'coop' ? 7 : id === 'cow_barn' ? 5 : id === 'sheep_barn' ? 5 : null, animalCount: Object.entries(state.animals).filter(([speciesId]) => species[speciesId]?.housing === id).reduce((sum, [, count]) => sum + count, 0), feedStored: state.feedTroughs[id] || 0, feedCapacity: 3 }));
  const canonicalHousingId = id => id === 'barn' ? 'cow_barn' : id;
  function getAnimalHousingOverview() { return getHousing().map(h => ({ ...h, available: h.capacity === null ? null : Math.max(0, h.capacity - h.animalCount), canFeed: h.built && h.feedStored < 3 })); }
  function canAddAnimals(speciesId, amount = 1) {
    const definition = species[speciesId];
    if (!definition || !positiveInt(amount)) return { allowed: false, reason: 'INVALID_REQUEST' };
    const housingId = definition.housing;
    const capacity = housingId === 'coop' ? 7 : housingId === 'cow_barn' || housingId === 'sheep_barn' ? 5 : null;
    const current = state.animals[speciesId] || 0;
    return { allowed: Boolean(state.housing[housingId]) && (capacity === null || current + amount <= capacity), housingId, current, amount, capacity, available: capacity === null ? null : Math.max(0, capacity - current), reason: !state.housing[housingId] ? 'HOUSING_NOT_BUILT' : capacity !== null && current + amount > capacity ? 'HOUSING_FULL' : null };
  }
  const getAnimalInventory = () => Object.entries(state.animals).filter(([, count]) => count > 0).map(([speciesId, count]) => ({ speciesId, name: species[speciesId]?.name || speciesId, count }));
  const getProductInventory = () => Object.entries(state.products).filter(([, amount]) => amount > 0).map(([productId, amount]) => ({ productId, name: Object.values(species).find(s => s.productId === productId)?.productName || productId, amount }));

  function buildHousing(housingId) {
    if (housingId === 'barn') { const a = buildHousing('cow_barn'); const b = buildHousing('sheep_barn'); return { alreadyBuilt: a.alreadyBuilt && b.alreadyBuilt, housing: getHousing() }; }
    if (!Object.values(species).some(s => s.housing === housingId)) throw new AnimalError('UNKNOWN_HOUSING', 'この飼育施設は登録されていません。');
    if (state.housing[housingId]) return { alreadyBuilt: true, housing: getHousing() };
    state.housing[housingId] = true;
    record('housing_built', { housingId });
    return { alreadyBuilt: false, housing: getHousing() };
  }
  function addAnimals(speciesId, amount = 1) {
    const definition = species[speciesId];
    if (!definition) throw new AnimalError('UNKNOWN_SPECIES', '動物の種類が見つかりません。');
    if (!positiveInt(amount)) throw new AnimalError('INVALID_AMOUNT', '頭数は1以上の整数にしてください。');
    if (!state.housing[definition.housing]) throw new AnimalError('HOUSING_NOT_BUILT', '先に対応する飼育施設を建築してください。');
    const eligibility = canAddAnimals(speciesId, amount);
    if (!eligibility.allowed) throw new AnimalError(eligibility.reason || 'HOUSING_FULL', eligibility.reason === 'HOUSING_NOT_BUILT' ? '先に対応する飼育施設を建築してください。' : 'この小屋の飼育上限に達します。');
    const previousCount = state.animals[speciesId] || 0;
    state.animals[speciesId] = previousCount + amount;
    if (previousCount === 0) state.productionProgress[speciesId] = 0;
    record('animals_added', { speciesId, amount });
    return getAnimalInventory();
  }
  function removeAnimals(speciesId, amount = 1) {
    if (!positiveInt(amount) || (state.animals[speciesId] || 0) < amount) throw new AnimalError('NOT_ENOUGH_ANIMALS', '指定した頭数の動物がいません。');
    state.animals[speciesId] -= amount;
    if (state.animals[speciesId] === 0) state.productionProgress[speciesId] = 0;
    record('animals_removed', { speciesId, amount });
    return getAnimalInventory();
  }
  function addFeed(housingId, amount = 1) {
    housingId = canonicalHousingId(housingId);
    if (!state.housing[housingId]) throw new AnimalError('HOUSING_NOT_BUILT', '先に飼育施設を建築してください。');
    if (!positiveInt(amount)) throw new AnimalError('INVALID_AMOUNT', '餌の個数は1以上の整数にしてください。');
    const current = state.feedTroughs[housingId] || 0;
    if (current + amount > 3) throw new AnimalError('FEED_TROUGH_FULL', '餌場には最大3日分まで置けます。');
    state.feedTroughs[housingId] = current + amount;
    record('feed_added', { housingId, amount });
    return getAnimalHousingOverview();
  }
  function loadFeedFromFarm(farm, housingId, amount = 1) {
    housingId = canonicalHousingId(housingId);
    if (!state.housing[housingId]) throw new AnimalError('HOUSING_NOT_BUILT', '先に飼育施設を建築してください。');
    if (!positiveInt(amount)) throw new AnimalError('INVALID_AMOUNT', '餌の個数は1以上の整数にしてください。');
    if (!farm || typeof farm.consumeAnimalFeed !== 'function') throw new AnimalError('FARM_REQUIRED', '種購入箱の餌在庫と接続できません。');
    housingId = canonicalHousingId(housingId);
    const current = state.feedTroughs[housingId] || 0;
    if (current + amount > 3) throw new AnimalError('FEED_TROUGH_FULL', '餌場には最大3日分まで置けます。');
    farm.consumeAnimalFeed(amount);
    return addFeed(housingId, amount);
  }
  function advanceDay(days = 1) {
    if (!positiveInt(days)) throw new AnimalError('INVALID_DAYS', '日数は1以上の整数にしてください。');
    const produced = [];
    for (let step = 0; step < days; step++) {
      state.day += 1;
      const fedHousing = new Set();
      for (const [housingId, built] of Object.entries(state.housing)) {
        if (!built) continue;
        const hasAnimals = Object.entries(state.animals).some(([speciesId, count]) => count > 0 && species[speciesId]?.housing === housingId);
        if (!hasAnimals) continue;
        const stored = state.feedTroughs[housingId] || 0;
        if (stored > 0) { state.feedTroughs[housingId] = stored - 1; fedHousing.add(housingId); record('feed_consumed', { housingId, day: state.day }); }
      }
      for (const [speciesId, count] of Object.entries(state.animals)) {
        const definition = species[speciesId];
        if (!definition || !state.housing[definition.housing] || !fedHousing.has(definition.housing)) continue;
        const interval = definition.daysPerProduct || 1;
        state.productionProgress[speciesId] = (state.productionProgress[speciesId] || 0) + 1;
        if (state.productionProgress[speciesId] < interval) continue;
        state.productionProgress[speciesId] -= interval;
        const amount = count * (definition.amountPerCycle || 1);
        state.products[definition.productId] = (state.products[definition.productId] || 0) + amount;
        produced.push({ speciesId, productId: definition.productId, amount, day: state.day });
      }
    }
    if (produced.length) record('products_produced', produced);
    return { day: state.day, produced, inventory: getProductInventory() };
  }
  function collectProducts(productId, amount) {
    if (typeof productId !== 'string' || !productId || !positiveInt(amount) || (state.products[productId] || 0) < amount) throw new AnimalError('NOT_ENOUGH_PRODUCTS', '生産物の在庫が足りません。');
    state.products[productId] -= amount;
    record('products_collected', { productId, amount });
    return getProductInventory();
  }
  function transferProductsToCooking(cooking, requests) {
    if (!cooking || typeof cooking.addIngredients !== 'function') throw new AnimalError('COOKING_REQUIRED', '料理・加工システムとの接続が必要です。');
    if (!Array.isArray(requests) || requests.length === 0) throw new AnimalError('INVALID_TRANSFER', '受け渡す生産物を指定してください。');
    const totals = new Map();
    for (const req of requests) {
      if (!req || typeof req.productId !== 'string' || !positiveInt(req.amount)) throw new AnimalError('INVALID_TRANSFER', '受け渡し数量が正しくありません。');
      totals.set(req.productId, (totals.get(req.productId) || 0) + req.amount);
    }
    for (const [id, amount] of totals) if ((state.products[id] || 0) < amount) throw new AnimalError('NOT_ENOUGH_PRODUCTS', `${id} の在庫が足りません。`);
    // 複数品目を一括で受け入れ、途中失敗による片側だけの在庫更新を防ぐ。
    if (typeof cooking.addIngredientsBatch === 'function') {
      cooking.addIngredientsBatch([...totals].map(([itemId, amount]) => ({ itemId, amount })));
    } else if (totals.size === 1) {
      const [id, amount] = [...totals][0];
      cooking.addIngredients(id, amount);
    } else {
      throw new AnimalError('ATOMIC_TRANSFER_UNAVAILABLE', '複数品目の安全な受け渡しに対応した料理システムが必要です。');
    }
    for (const [id, amount] of totals) state.products[id] -= amount;
    record('products_transferred_to_cooking', [...totals].map(([productId, amount]) => ({ productId, amount })));
    return { transferred: [...totals].map(([productId, amount]) => ({ productId, amount })), inventory: getProductInventory() };
  }
  function getStateForSave() { return { schema: 'pokapoka-animal-save', version: 1, state: getState() }; }
  function loadState(save) {
    if (!save || save.schema !== 'pokapoka-animal-save' || save.version !== 1 || !save.state) throw new AnimalError('INVALID_SAVE', '動物データを読み込めません。');
    const s = save.state;
    for (const key of ['animals', 'products', 'housing']) {
      if (!s[key] || typeof s[key] !== 'object' || Array.isArray(s[key])) throw new AnimalError('INVALID_SAVE', '動物データの形式が不正です。');
    }
    for (const key of ['animals', 'products']) if (Object.values(s[key]).some(v => !Number.isInteger(v) || v < 0)) throw new AnimalError('INVALID_SAVE', '在庫数が不正です。');
    state.housing = clone(s.housing); if (state.housing.barn) { state.housing.cow_barn = true; state.housing.sheep_barn = true; delete state.housing.barn; } state.animals = clone(s.animals); state.products = clone(s.products);
    state.productionProgress = clone(s.productionProgress || {}); state.feedTroughs = clone(s.feedTroughs || {});
    state.day = Number.isInteger(s.day) && s.day >= 0 ? s.day : 0; state.log = Array.isArray(s.log) ? clone(s.log) : [];
    return getState();
  }
  return { buildHousing, addAnimals, removeAnimals, addFeed, loadFeedFromFarm, canAddAnimals, getAnimalHousingOverview, advanceDay, collectProducts, transferProductsToCooking, getHousing, getAnimalInventory, getProductInventory, getState, getStateForSave, loadState };
}
