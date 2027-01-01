/**
 * ぽかぽか牧場ライフ：日付進行の統合窓口。
 * 各システムの日付を揃え、1日の更新を同じ順序で実行する。
 * 加工開始・生産物の受け渡しは行わず、各システムの明示操作を維持する。
 */
export class GameDayError extends Error {
  constructor(code, message) { super(message); this.name = 'GameDayError'; this.code = code; }
}

export function createGameDayCoordinator({ farm, animals, workshop } = {}) {
  if (!farm || typeof farm.advanceDay !== 'function') throw new GameDayError('FARM_REQUIRED', '農業システムが必要です。');
  if (!animals || typeof animals.advanceDay !== 'function') throw new GameDayError('ANIMALS_REQUIRED', '動物システムが必要です。');
  if (!workshop || typeof workshop.advanceDay !== 'function') throw new GameDayError('WORKSHOP_REQUIRED', '作業場システムが必要です。');

  function getDays() {
    return {
      farm: farm.getState?.().day ?? null,
      animals: animals.getState?.().day ?? null,
      workshop: workshop.getState?.().day ?? null
    };
  }

  function advanceDay(nextSeason) {
    const before = getDays();
    const known = Object.values(before).filter(Number.isInteger);
    if (known.length !== 3 || new Set(known).size !== 1) {
      throw new GameDayError('DAY_DESYNC', '各システムの日付が一致していません。個別の日付更新を確認してください。');
    }
    const farmResult = farm.advanceDay(nextSeason);
    const animalResult = animals.advanceDay(1);
    const workshopResult = workshop.advanceDay(1);
    const after = getDays();
    if (new Set(Object.values(after)).size !== 1) {
      throw new GameDayError('DAY_DESYNC_AFTER_ADVANCE', '日付更新後にシステム間の日付がずれました。');
    }
    return {
      day: after.farm,
      season: farmResult.state?.season,
      farm: farmResult,
      animals: animalResult,
      workshop: workshopResult,
      days: after
    };
  }

  return { getDays, advanceDay };
}
