export const BUILDINGS = {
  house: {
    name: "Дом", letter: "Д", cost: { wood: 50 }, capacity: 0,
    population: 2, output: null, description: "Даёт +2 жителя."
  },
  farm: {
    name: "Ферма", letter: "Ф", cost: { wood: 40 }, capacity: 3,
    population: 0, output: "food", outputName: "Еда", description: "Каждый работник производит 1 еду за цикл."
  },
  barracks: {
    name: "Казармы", letter: "К", cost: { wood: 80, stone: 40 }, capacity: 3,
    population: 0, output: "military", outputName: "Подготовка", description: "Работники готовят военное снабжение."
  },
  factory: {
    name: "Завод", letter: "З", cost: { wood: 120, stone: 100 }, capacity: 3,
    population: 0, output: "gold", outputName: "Золото", description: "Каждый работник производит 1 золото за цикл."
  },
  fort: {
    name: "Укрепление", letter: "У", cost: { wood: 60, stone: 80 }, capacity: 2,
    population: 0, output: "defense", outputName: "Оборона", description: "Работники укрепляют оборону поселения."
  }
};

export const RESOURCE_NAMES = {
  wood: "Дерево", stone: "Камень", food: "Еда", gold: "Золото",
  military: "Военное снабжение", defense: "Оборона"
};

export function createInitialState() {
  return {
    schemaVersion: 3,
    wood: 220, stone: 160, food: 120, gold: 100,
    military: 0, defense: 0, territory: 1,
    buildings: [], troops: [], events: [],
    roomCode: null, isHost: false
  };
}

export function migrateState(raw) {
  const clean = createInitialState();
  if (!raw || typeof raw !== "object") return clean;
  for (const key of ["wood", "stone", "food", "gold", "military", "defense", "territory"]) {
    if (Number.isFinite(raw[key])) clean[key] = raw[key];
  }
  // Old prototypes used different mesh coordinates and had no worker system.
  // Keep the resources, but start a clean city so old placeholder buildings do not break the new map.
  clean.events.push({ id: "migration", message: "Новый город готов к основанию. Старые ресурсы сохранены." });
  return clean;
}

export function populationCapacity(state) {
  return state.buildings.reduce((sum, b) => sum + (BUILDINGS[b.type]?.population ?? 0), 0);
}

export function assignedResidents(state, exceptId = null) {
  return state.buildings.reduce((sum, b) => {
    if (b.id === exceptId) return sum;
    return sum + Math.max(0, Number(b.workers) || 0);
  }, 0);
}

export function freeResidents(state, exceptId = null) {
  return Math.max(0, populationCapacity(state) - assignedResidents(state, exceptId));
}

export function getBuildingDefinition(type) {
  return BUILDINGS[type] ?? null;
}

function addEvent(state, message) {
  state.events.unshift({ id: `${Date.now()}-${Math.random()}`, message });
  state.events = state.events.slice(0, 8);
}

export function applyCommand(state, command) {
  if (!command || typeof command !== "object") return { ok: false, message: "Пустая команда." };

  if (command.type === "build") {
    const def = BUILDINGS[command.buildingType];
    const x = Number(command.x);
    const z = Number(command.z);
    if (!def || !Number.isFinite(x) || !Number.isFinite(z)) return { ok: false, message: "Некорректное место строительства." };
    if (Math.abs(x) > 68 || Math.abs(z) > 68) return { ok: false, message: "За пределами доступной области." };
    if (state.buildings.some(b => Math.hypot(b.x - x, b.z - z) < 7)) return { ok: false, message: "Здесь уже занято. Выбери другое место." };
    for (const [resource, amount] of Object.entries(def.cost)) {
      if ((state[resource] ?? 0) < amount) return { ok: false, message: `Недостаточно ресурса: ${RESOURCE_NAMES[resource]}.` };
    }
    for (const [resource, amount] of Object.entries(def.cost)) state[resource] -= amount;
    const id = command.buildingId || `building-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    state.buildings.push({ id, type: command.buildingType, x, z, workers: 0, level: 1 });
    addEvent(state, `Построено здание: ${def.name}.`);
    if (def.population) addEvent(state, `Население увеличено на ${def.population}: появились новые жители.`);
    return { ok: true, message: `Построено: ${def.name}.`, buildingId: id };
  }

  if (command.type === "assignWorkers") {
    const building = state.buildings.find(b => b.id === command.buildingId);
    if (!building) return { ok: false, message: "Здание не найдено." };
    const def = BUILDINGS[building.type];
    if (!def || def.capacity <= 0) return { ok: false, message: "В этом здании нельзя назначать работников." };
    const count = Math.max(0, Math.min(def.capacity, Math.floor(Number(command.count) || 0)));
    if (count > freeResidents(state, building.id)) return { ok: false, message: "Не хватает свободных жителей. Построй дополнительные дома." };
    building.workers = count;
    addEvent(state, `В здании «${def.name}» назначено работников: ${count}.`);
    return { ok: true, message: `Назначено работников: ${count}.` };
  }

  if (command.type === "recruit") {
    if (!state.buildings.some(b => b.type === "barracks")) return { ok: false, message: "Сначала построй казармы." };
    if (state.gold < 40 || state.food < 20) return { ok: false, message: "Не хватает золота или еды." };
    state.gold -= 40;
    state.food -= 20;
    state.troops.push({ id: `unit-${Date.now()}-${Math.random()}`, x: 4 + state.troops.length * 2, z: 7, type: "infantry", health: 100 });
    addEvent(state, "Подготовлен новый отряд пехоты.");
    return { ok: true, message: "Отряд пехоты готов." };
  }

  if (command.type === "explore") {
    state.territory += 1;
    state.wood += 15;
    state.stone += 10;
    addEvent(state, "Разведчики открыли новый сектор: +15 дерева, +10 камня.");
    return { ok: true, message: "Новый сектор открыт." };
  }

  return { ok: false, message: "Неизвестная команда." };
}

export function runProductionCycle(state) {
  const produced = { food: 0, gold: 0, military: 0, defense: 0 };
  for (const building of state.buildings) {
    const workers = Math.max(0, Number(building.workers) || 0);
    const def = BUILDINGS[building.type];
    if (!def?.output || workers === 0) continue;
    state[def.output] += workers;
    produced[def.output] += workers;
  }
  // Food upkeep is modest so the first farms matter, without instantly starving a small town.
  const upkeep = Math.ceil(populationCapacity(state) / 6);
  state.food = Math.max(0, state.food - upkeep);
  return { ...produced, upkeep };
}

export function makeSnapshot(state) {
  return {
    schemaVersion: 3,
    wood: state.wood, stone: state.stone, food: state.food, gold: state.gold,
    military: state.military, defense: state.defense, territory: state.territory,
    buildings: state.buildings, troops: state.troops,
    updatedAt: Date.now()
  };
}
