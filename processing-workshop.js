/** ぽかぽか牧場ライフ：クラフト作業場・加工工程管理（独立モジュール） */
export class WorkshopError extends Error {
  constructor(code, message) { super(message); this.name = 'WorkshopError'; this.code = code; }
}
const clone = value => structuredClone(value);
const positiveInt = n => Number.isInteger(n) && n > 0;

export function createProcessingWorkshop(options = {}) {
  const durations = { milk_cheese: 2, mayonnaise: 1, butter: 2, yogurt: 2, dried_fruit: 2, dried_sweet_potato: 2, fruit_jam: 3, tomato_sauce: 2, pickles: 2, magic_jam: 3, magic_herb_extract: 2, ...(options.durations || {}) };
  const state = {
    version: 1,
    workshopBuilt: Boolean(options.workshopBuilt),
    installedMachines: clone(options.installedMachines || {}),
    jobs: clone(options.jobs || []),
    nextJobId: Number.isInteger(options.nextJobId) && options.nextJobId > 0 ? options.nextJobId : 1,
    day: Number.isInteger(options.day) && options.day >= 0 ? options.day : 0,
    log: []
  };
  const record = (type, data) => state.log.push({ type, data: clone(data), day: state.day });
  const getState = () => clone(state);
  function setWorkshopBuilt(built = true) { state.workshopBuilt = Boolean(built); record('workshop_build_state_changed', { built: state.workshopBuilt }); return state.workshopBuilt; }
  function getMachineCatalog(cooking) {
    if (!cooking || typeof cooking.getProcessingMachineCatalog !== 'function') throw new WorkshopError('COOKING_REQUIRED', '料理・加工システムとの接続が必要です。');
    const machines = cooking.getProcessingMachineCatalog().map(m => ({ ...m, installed: Boolean(state.installedMachines[m.id]), usable: Boolean(state.workshopBuilt && m.unlocked && state.installedMachines[m.id]) }));
    const magicLearned = Boolean(cooking.getState().magicProcessingLearned);
    machines.push({ id: 'magic_processing_station', name: '魔法加工台', unlocked: magicLearned, questId: 'dark_mage_processing_lesson', installed: Boolean(state.installedMachines.magic_processing_station), usable: Boolean(state.workshopBuilt && magicLearned && state.installedMachines.magic_processing_station) });
    return machines;
  }
  function installMachine(machineId, cooking) {
    if (!state.workshopBuilt) throw new WorkshopError('WORKSHOP_NOT_BUILT', '先にクラフト作業場を建築してください。');
    const machine = getMachineCatalog(cooking).find(m => m.id === machineId);
    if (!machine) throw new WorkshopError('UNKNOWN_MACHINE', '加工設備が見つかりません。');
    if (!machine.unlocked) throw new WorkshopError('MACHINE_LOCKED', '特別な依頼を達成すると加工設備が解放されます。');
    if (machine.installed) return { alreadyInstalled: true, machines: getMachineCatalog(cooking) };
    state.installedMachines[machineId] = true;
    record('machine_installed', { machineId });
    return { alreadyInstalled: false, machines: getMachineCatalog(cooking) };
  }
  function removeMachine(machineId, cooking) {
    if (state.jobs.some(j => j.machineId === machineId && j.status === 'processing')) throw new WorkshopError('MACHINE_BUSY', '加工中の設備は取り外せません。');
    if (!state.installedMachines[machineId]) return getMachineCatalog(cooking);
    delete state.installedMachines[machineId]; record('machine_removed', { machineId }); return getMachineCatalog(cooking);
  }
  function getRecipeDuration(recipeId) { const n = durations[recipeId] ?? 1; if (!positiveInt(n)) throw new WorkshopError('INVALID_DURATION', '加工日数は1日以上にしてください。'); return n; }
  function startProcessing(recipeId, cooking, farm) {
    if (!state.workshopBuilt) throw new WorkshopError('WORKSHOP_NOT_BUILT', '先にクラフト作業場を建築してください。');
    if (!cooking || typeof cooking.getRecipeCatalog !== 'function' || typeof cooking.consumeRecipeMaterials !== 'function') throw new WorkshopError('COOKING_REQUIRED', '加工予約に必要な料理システムAPIがありません。');
    const recipe = cooking.getRecipeCatalog().find(r => r.id === recipeId);
    if (!recipe) throw new WorkshopError('UNKNOWN_RECIPE', 'レシピが見つかりません。');
    const machineId = recipe.machine || (recipe.requiresMagicProcessing ? 'magic_processing_station' : null);
    if (machineId && !state.installedMachines[machineId]) throw new WorkshopError('MACHINE_NOT_INSTALLED', '必要な加工設備を作業場に設置してください。');
    if (machineId && recipe.requiresMagicProcessing && !cooking.getState().magicProcessingLearned) throw new WorkshopError('MAGIC_PROCESSING_NOT_LEARNED', '闇系の魔法使いから魔法加工術を習う必要があります。');
    if (machineId && recipe.machine && !getMachineCatalog(cooking).some(m => m.id === machineId && m.usable)) throw new WorkshopError('MACHINE_NOT_USABLE', '加工設備が解放・設置されていません。');
    if (machineId && state.jobs.some(j => j.machineId === machineId && j.status === 'processing')) throw new WorkshopError('MACHINE_BUSY', 'この加工設備は現在使用中です。');
    const reserved = cooking.consumeRecipeMaterials(recipeId, farm);
    const job = { id: state.nextJobId++, recipeId, recipeName: recipe.name, machineId, output: reserved.output, durationDays: getRecipeDuration(recipeId), remainingDays: getRecipeDuration(recipeId), status: 'processing', startedDay: state.day, completedDay: null };
    state.jobs.push(job); record('processing_started', job); return clone(job);
  }
  function advanceDay(days = 1) {
    if (!positiveInt(days)) throw new WorkshopError('INVALID_DAYS', '日数は1日以上にしてください。');
    const completed = [];
    for (let i = 0; i < days; i++) {
      state.day++;
      for (const job of state.jobs) if (job.status === 'processing') {
        job.remainingDays = Math.max(0, job.remainingDays - 1);
        if (job.remainingDays === 0) { job.status = 'ready'; job.completedDay = state.day; completed.push(clone(job)); }
      }
    }
    if (completed.length) record('processing_completed', completed);
    return { day: state.day, completed, jobs: getJobs() };
  }
  function getJobs() { return clone(state.jobs); }
  function collectCompleted(jobId, cooking) {
    const job = state.jobs.find(j => j.id === jobId);
    if (!job) throw new WorkshopError('UNKNOWN_JOB', '加工依頼が見つかりません。');
    if (job.status !== 'ready') throw new WorkshopError('NOT_READY', '加工はまだ完了していません。');
    if (!cooking || typeof cooking.addCraftedOutput !== 'function') throw new WorkshopError('COOKING_REQUIRED', '完成品を受け取る料理システムとの接続が必要です。');
    cooking.addCraftedOutput(job.recipeId, job.output);
    job.status = 'collected'; job.collectedDay = state.day;
    record('processing_collected', { jobId, recipeId: job.recipeId, output: job.output });
    return { job: clone(job), inventory: cooking.getDishInventory() };
  }
  function connectAnimalHousing(animalSystem, housingId) {
    if (!animalSystem || typeof animalSystem.buildHousing !== 'function') throw new WorkshopError('ANIMAL_REQUIRED', '動物システムとの接続が必要です。');
    return animalSystem.buildHousing(housingId);
  }
  function transferAnimalProducts(animalSystem, cooking, requests) {
    if (!animalSystem || typeof animalSystem.transferProductsToCooking !== 'function') throw new WorkshopError('ANIMAL_REQUIRED', '動物システムとの接続が必要です。');
    return animalSystem.transferProductsToCooking(cooking, requests);
  }
  function getStateForSave() { return { schema: 'pokapoka-processing-workshop-save', version: 1, state: getState() }; }
  function loadState(save) {
    if (!save || save.schema !== 'pokapoka-processing-workshop-save' || save.version !== 1 || !save.state || !Array.isArray(save.state.jobs) || !save.state.installedMachines || typeof save.state.installedMachines !== 'object') throw new WorkshopError('INVALID_SAVE', '作業場データを読み込めません。');
    const s = save.state;
    if (s.jobs.some(j => !Number.isInteger(j.id) || !['processing', 'ready', 'collected'].includes(j.status) || !positiveInt(j.output) || !Number.isInteger(j.remainingDays) || j.remainingDays < 0)) throw new WorkshopError('INVALID_SAVE', '加工依頼データが不正です。');
    state.workshopBuilt = Boolean(s.workshopBuilt); state.installedMachines = clone(s.installedMachines); state.jobs = clone(s.jobs); state.nextJobId = Number.isInteger(s.nextJobId) && s.nextJobId > 0 ? s.nextJobId : 1; state.day = Number.isInteger(s.day) && s.day >= 0 ? s.day : 0; state.log = Array.isArray(s.log) ? clone(s.log) : [];
    return getState();
  }
  return { setWorkshopBuilt, getMachineCatalog, installMachine, removeMachine, startProcessing, advanceDay, getJobs, collectCompleted, connectAnimalHousing, transferAnimalProducts, getState, getStateForSave, loadState };
}
