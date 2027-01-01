/** ぽかぽか牧場ライフ：料理・加工システム（農業モジュールとは独立） */
export class CookingError extends Error {
  constructor(code, message) { super(message); this.name = 'CookingError'; this.code = code; }
}

const DEFAULT_RECIPES = [
  { id: 'turnip_soup', name: 'かぶのスープ', category: '料理', produce: [{ cropId: 'turnip', amount: 2 }], ingredients: [], seasonNote: 'あたたかい定番料理', effects: { stamina: 18 }, output: 1 },
  { id: 'tomato_salad', name: 'トマトサラダ', category: '料理', produce: [{ cropId: 'tomato', amount: 2 }], ingredients: [], effects: { stamina: 12 }, output: 1 },
  { id: 'corn_bread', name: 'とうもろこしパン', category: '料理', produce: [{ cropId: 'corn', amount: 1 }], ingredients: [{ itemId: 'egg', amount: 1 }], effects: { stamina: 22 }, output: 1 },
  { id: 'sweet_potato_roast', name: '焼きいも', category: '料理', produce: [{ cropId: 'sweet_potato', amount: 2 }], ingredients: [], effects: { stamina: 20 }, output: 1 },
  { id: 'spinach_omelet', name: 'ほうれん草オムレツ', category: '料理', produce: [{ cropId: 'spinach', amount: 1 }], ingredients: [{ itemId: 'egg', amount: 2 }], effects: { stamina: 26 }, output: 1 },
  { id: 'rice_ball', name: 'おにぎり', category: '料理', produce: [{ cropId: 'rice', amount: 2 }], ingredients: [], effects: { stamina: 16 }, output: 1 },
  { id: 'milk_cheese', name: 'チーズ', category: '加工品', machine: 'milk_processor', produce: [], ingredients: [{ itemId: 'milk', amount: 2 }], effects: { stamina: 14 }, output: 1 },
  { id: 'mayonnaise', name: 'マヨネーズ', category: '加工品', machine: 'egg_processor', produce: [], ingredients: [{ itemId: 'egg', amount: 2 }], output: 1 },
  { id: 'butter', name: 'バター', category: '加工品', machine: 'milk_processor', produce: [], ingredients: [{ itemId: 'milk', amount: 2 }], output: 1 },
  { id: 'yogurt', name: 'ヨーグルト', category: '加工品', machine: 'milk_processor', produce: [], ingredients: [{ itemId: 'milk', amount: 2 }], output: 1 },
  { id: 'dried_fruit', name: 'ドライフルーツ', category: '加工品', machine: 'dehydrator', produce: [], ingredients: [{ itemId: 'fruit', amount: 2 }], output: 1 },
  { id: 'dried_sweet_potato', name: '干しいも', category: '加工品', machine: 'dehydrator', produce: [{ cropId: 'sweet_potato', amount: 2 }], ingredients: [], output: 1 },
  { id: 'fruit_jam', name: 'ジャム', category: '加工品', machine: 'preserve_maker', produce: [], ingredients: [{ itemId: 'fruit', amount: 3 }], output: 1 },
  { id: 'tomato_sauce', name: 'トマトソース', category: '加工品', machine: 'preserve_maker', produce: [{ cropId: 'tomato', amount: 3 }], ingredients: [], output: 1 },
  { id: 'pickles', name: 'ピクルス', category: '加工品', machine: 'preserve_maker', produce: [{ cropId: 'cucumber', amount: 3 }], ingredients: [], output: 1 },
  { id: 'magic_jam', name: '魔法のジャム', category: '魔法加工品', requiresMagicProcessing: true, produce: [], ingredients: [{ itemId: 'magic_fruit', amount: 2 }], effects: { stamina: 35 }, output: 1 },
  { id: 'magic_herb_extract', name: '魔法薬草エキス', category: '魔法加工品', requiresMagicProcessing: true, produce: [], ingredients: [{ itemId: 'magic_herb', amount: 2 }], effects: { stamina: 25 }, output: 1 }
];

const PROCESSING_MACHINES = {
  egg_processor: { name: '卵加工機', questId: 'unlock_egg_processor' },
  milk_processor: { name: 'ミルク加工機', questId: 'unlock_milk_processor' },
  dehydrator: { name: '乾燥機', questId: 'unlock_dehydrator' },
  preserve_maker: { name: '保存食メーカー', questId: 'unlock_preserve_maker' }
};
const DEFAULT_QUEST_REWARDS = Object.fromEntries(Object.entries(PROCESSING_MACHINES).map(([id, m]) => [m.questId, { unlockMachine: id }]));
DEFAULT_QUEST_REWARDS.dark_mage_processing_lesson = { learnMagicProcessing: true };
const clone = value => structuredClone(value);
const validAmount = n => Number.isInteger(n) && n > 0;

export function createCookingSystem(options = {}) {
  const recipes = new Map((options.recipes || DEFAULT_RECIPES).map(r => [r.id, clone(r)]));
  const state = {
    version: 1,
    pantry: clone(options.initialIngredients || {}),
    seasonings: clone(options.initialSeasonings || {}),
    dishes: clone(options.initialDishes || {}),
    townEnabled: Boolean(options.townEnabled),
    money: Number.isFinite(options.money) ? Math.max(0, options.money) : 0,
    log: [],
    unlockedMachines: clone(options.unlockedMachines || {}),
    magicProcessingLearned: Boolean(options.magicProcessingLearned),
    completedSpecialQuests: clone(options.completedSpecialQuests || [])
  };
  const questRewards = { ...DEFAULT_QUEST_REWARDS, ...(options.questRewards || {}) };
  const log = (type, data) => state.log.push({ type, data: clone(data) });
  const recipe = id => recipes.get(id);
  const getIngredientInventory = () => Object.entries(state.pantry).filter(([, amount]) => amount > 0).map(([itemId, amount]) => ({ itemId, amount }));
  const getDishInventory = () => Object.entries(state.dishes).filter(([, amount]) => amount > 0).map(([recipeId, amount]) => ({ recipeId, name: recipe(recipeId)?.name || recipeId, amount, category: recipe(recipeId)?.category || '料理' }));
  const getState = () => clone(state);

  function addIngredients(itemId, amount) {
    if (typeof itemId !== 'string' || !itemId || !validAmount(amount)) throw new CookingError('INVALID_AMOUNT', '材料の指定が正しくありません。');
    state.pantry[itemId] = (state.pantry[itemId] || 0) + amount;
    log('ingredient_added', { itemId, amount });
    return getIngredientInventory();
  }
  function addIngredientsBatch(items) {
    if (!Array.isArray(items) || items.length === 0) throw new CookingError('INVALID_BATCH', '材料の一覧を指定してください。');
    const totals = new Map();
    for (const item of items) {
      if (!item || typeof item.itemId !== 'string' || !item.itemId || !validAmount(item.amount)) throw new CookingError('INVALID_AMOUNT', '材料の指定が正しくありません。');
      totals.set(item.itemId, (totals.get(item.itemId) || 0) + item.amount);
    }
    for (const [itemId, amount] of totals) state.pantry[itemId] = (state.pantry[itemId] || 0) + amount;
    log('ingredients_batch_added', [...totals].map(([itemId, amount]) => ({ itemId, amount })));
    return getIngredientInventory();
  }
  function addSeasonings(itemId, amount) {
    if (typeof itemId !== 'string' || !itemId || !validAmount(amount)) throw new CookingError('INVALID_AMOUNT', '調味料の指定が正しくありません。');
    state.seasonings[itemId] = (state.seasonings[itemId] || 0) + amount;
    log('seasoning_added', { itemId, amount });
    return clone(state.seasonings);
  }
  function setTownEnabled(enabled) {
    state.townEnabled = Boolean(enabled);
    return state.townEnabled;
  }
  function getSeasoningShopCatalog() {
    if (!state.townEnabled) return [];
    return [
      { itemId: 'salt', name: '塩', price: 20 },
      { itemId: 'sugar', name: '砂糖', price: 25 },
      { itemId: 'herb_mix', name: 'ハーブミックス', price: 35 }
    ];
  }
  function buySeasoning(itemId, amount = 1) {
    if (!state.townEnabled) throw new CookingError('TOWN_NOT_AVAILABLE', '町が実装されるまでは調味料を購入できません。');
    if (!validAmount(amount)) throw new CookingError('INVALID_AMOUNT', '購入数が正しくありません。');
    const item = getSeasoningShopCatalog().find(x => x.itemId === itemId);
    if (!item) throw new CookingError('UNKNOWN_SEASONING', 'その調味料は販売されていません。');
    const total = item.price * amount;
    if (state.money < total) throw new CookingError('NOT_ENOUGH_MONEY', 'お金が足りません。');
    state.money -= total;
    state.seasonings[itemId] = (state.seasonings[itemId] || 0) + amount;
    log('seasoning_purchased', { itemId, amount, total });
    return { money: state.money, seasonings: clone(state.seasonings) };
  }
  function getProcessingMachineCatalog() {
    return Object.entries(PROCESSING_MACHINES).map(([id, machine]) => ({ id, name: machine.name, unlocked: Boolean(state.unlockedMachines[id]), questId: machine.questId }));
  }
  function completeSpecialQuest(questId) {
    if (typeof questId !== 'string' || !questId || !questRewards[questId]) throw new CookingError('UNKNOWN_QUEST_REWARD', 'この依頼には加工関連の報酬が設定されていません。');
    if (state.completedSpecialQuests.includes(questId)) return { alreadyCompleted: true, state: getState() };
    const reward = questRewards[questId];
    if (reward.unlockMachine) {
      if (!PROCESSING_MACHINES[reward.unlockMachine]) throw new CookingError('INVALID_QUEST_REWARD', '加工設備の報酬設定が不正です。');
      state.unlockedMachines[reward.unlockMachine] = true;
    }
    if (reward.learnMagicProcessing) state.magicProcessingLearned = true;
    state.completedSpecialQuests.push(questId);
    log('special_quest_reward_claimed', { questId, reward });
    return { reward: clone(reward), state: getState() };
  }
  function learnMagicProcessing(questId) {
    if (questId !== 'dark_mage_processing_lesson') throw new CookingError('QUEST_NOT_COMPLETED', '闇系の魔法使いの特別な依頼を達成する必要があります。');
    return completeSpecialQuest(questId);
  }
  function getRecipeCatalog() {
    return [...recipes.values()].map(r => ({ id: r.id, name: r.name, category: r.category, machine: r.machine || null, requiresMagicProcessing: Boolean(r.requiresMagicProcessing), unlocked: (!r.machine || Boolean(state.unlockedMachines[r.machine])) && (!r.requiresMagicProcessing || state.magicProcessingLearned), produce: clone(r.produce || []), ingredients: clone(r.ingredients || []), seasonings: clone(r.seasonings || []), output: r.output || 1, effects: clone(r.effects || {}) }));
  }
  function validateRecipeAccess(r) {
    if (r.machine && !state.unlockedMachines[r.machine]) throw new CookingError('MACHINE_LOCKED', 'この加工設備は特別な依頼を達成すると解放されます。');
    if (r.requiresMagicProcessing && !state.magicProcessingLearned) throw new CookingError('MAGIC_PROCESSING_NOT_LEARNED', '闇系の魔法使いから魔法加工術を習う必要があります。');
  }
  function consumeRecipeMaterials(recipeId, farm) {
    const r = recipe(recipeId);
    if (!r) throw new CookingError('UNKNOWN_RECIPE', 'レシピが見つかりません。');
    validateRecipeAccess(r);
    const produce = r.produce || [], ingredients = r.ingredients || [], seasonings = r.seasonings || [];
    for (const req of ingredients) {
      if (!validAmount(req.amount) || typeof req.itemId !== 'string') throw new CookingError('INVALID_RECIPE', 'レシピの材料指定が正しくありません。');
      if ((state.pantry[req.itemId] || 0) < req.amount) throw new CookingError('NOT_ENOUGH_INGREDIENTS', `${req.itemId} が足りません。`);
    }
    for (const req of seasonings) {
      if (!validAmount(req.amount) || typeof req.itemId !== 'string') throw new CookingError('INVALID_RECIPE', 'レシピの調味料指定が正しくありません。');
      if ((state.seasonings[req.itemId] || 0) < req.amount) throw new CookingError('NOT_ENOUGH_INGREDIENTS', `${req.itemId} が足りません。`);
    }
    for (const req of produce) if (!validAmount(req.amount) || typeof req.cropId !== 'string') throw new CookingError('INVALID_RECIPE', 'レシピの作物指定が正しくありません。');
    if (produce.length && (!farm || typeof farm.consumeProduce !== 'function')) throw new CookingError('FARM_REQUIRED', '作物材料を使うには農業システムとの接続が必要です。');
    if (produce.length) { try { farm.consumeProduce(clone(produce)); } catch (error) { throw new CookingError(error.code || 'FARM_INGREDIENT_ERROR', error.message || '作物材料を消費できませんでした。'); } }
    for (const req of ingredients) state.pantry[req.itemId] -= req.amount;
    for (const req of seasonings) state.seasonings[req.itemId] -= req.amount;
    log('recipe_materials_reserved', { recipeId });
    return { recipeId, output: r.output || 1 };
  }
  function addCraftedOutput(recipeId, amount) {
    if (!recipe(recipeId) || !validAmount(amount)) throw new CookingError('INVALID_OUTPUT', '完成品の指定が正しくありません。');
    state.dishes[recipeId] = (state.dishes[recipeId] || 0) + amount;
    log('crafted_output_added', { recipeId, amount });
    return getDishInventory();
  }
  function craft(recipeId, farm) {
    const reserved = consumeRecipeMaterials(recipeId, farm);
    addCraftedOutput(recipeId, reserved.output);
    return { recipeId, output: reserved.output, dishes: getDishInventory() };
  }
  function useDish(recipeId, amount = 1) {
    if (!validAmount(amount) || (state.dishes[recipeId] || 0) < amount) throw new CookingError('NOT_ENOUGH_DISHES', '料理の在庫が足りません。');
    state.dishes[recipeId] -= amount;
    const effects = clone(recipe(recipeId)?.effects || {});
    log('dish_used', { recipeId, amount });
    return { recipeId, amount, effects };
  }
  function consumeDishForGift(recipeId, amount = 1) {
    if (!validAmount(amount) || (state.dishes[recipeId] || 0) < amount) throw new CookingError('NOT_ENOUGH_DISHES', '贈り物に使う料理が足りません。');
    state.dishes[recipeId] -= amount;
    log('dish_gifted', { recipeId, amount });
    return { recipeId, amount };
  }
  function getStateForSave() { return { schema: 'pokapoka-cooking-save', version: 1, state: getState() }; }
  function loadState(save) {
    if (!save || save.schema !== 'pokapoka-cooking-save' || !save.state || ![1].includes(save.version)) throw new CookingError('INVALID_SAVE', '料理データを読み込めません。');
    for (const key of ['pantry', 'seasonings', 'dishes']) {
      if (!save.state[key] || typeof save.state[key] !== 'object' || Array.isArray(save.state[key]) || Object.values(save.state[key]).some(v => !Number.isInteger(v) || v < 0)) throw new CookingError('INVALID_SAVE', '料理データの在庫が不正です。');
    }
    for (const key of ['pantry', 'seasonings', 'dishes']) state[key] = clone(save.state[key]);
    state.unlockedMachines = save.state.unlockedMachines && typeof save.state.unlockedMachines === 'object' ? clone(save.state.unlockedMachines) : {};
    state.magicProcessingLearned = Boolean(save.state.magicProcessingLearned);
    state.completedSpecialQuests = Array.isArray(save.state.completedSpecialQuests) ? clone(save.state.completedSpecialQuests) : [];
    state.townEnabled = Boolean(save.state.townEnabled);
    state.money = Number.isFinite(save.state.money) && save.state.money >= 0 ? save.state.money : 0;
    state.log = Array.isArray(save.state.log) ? clone(save.state.log) : [];
    return getState();
  }
  return { addIngredients, addIngredientsBatch, addSeasonings, setTownEnabled, getSeasoningShopCatalog, buySeasoning, getProcessingMachineCatalog, completeSpecialQuest, learnMagicProcessing, getRecipeCatalog, consumeRecipeMaterials, addCraftedOutput, craft, useDish, consumeDishForGift, getIngredientInventory, getDishInventory, getState, getStateForSave, loadState };
}
