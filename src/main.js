import "./style.css";р
import { World3D } from "./world/World3D.js";
import {
  BUILDINGS, RESOURCE_NAMES, createInitialState, migrateState, applyCommand,
  runProductionCycle, populationCapacity, assignedResidents, freeResidents, makeSnapshot
} from "./game/state.js";
import { FirebaseRooms } from "./net/firebase.js";

const $ = selector => document.querySelector(selector);
const STORAGE_KEY = "gamiestrag-world-city-v3";
let state = createInitialState();
let selectedBuildingId = null;
let buildType = null;
let network = null;
let world = null;
let economyTimer = null;
let applyingRemote = false;

function loadGame() {
  try {
    const savedText = localStorage.getItem(STORAGE_KEY) || localStorage.getItem("gamiestrag-save");
    if (savedText) {
      const raw = JSON.parse(savedText);
      if (raw.schemaVersion === 3 && Array.isArray(raw.buildings)) {
        return { ...createInitialState(), ...raw };
      }
      return migrateState(raw);
    }
  } catch (error) {
    console.warn("Save could not be loaded:", error);
  }
  return createInitialState();
}
state = loadGame();

function saveGame() {
  const serializable = {
    schemaVersion: 3, wood: state.wood, stone: state.stone, food: state.food, gold: state.gold,
    military: state.military, defense: state.defense, territory: state.territory,
    buildings: state.buildings, troops: state.troops
  };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(serializable));
  addEvent("Игра сохранена на этом устройстве.");
}

function addEvent(message) {
  state.events.unshift({ id: `${Date.now()}-${Math.random()}`, message });
  state.events = state.events.slice(0, 8);
  renderEvents();
}

function renderEvents() {
  $("#eventList").innerHTML = state.events.map(event => `<div class="event">${escapeHtml(event.message)}</div>`).join("");
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  })[char]);
}

function renderBuildButtons() {
  $("#buildList").innerHTML = Object.entries(BUILDINGS).map(([type, definition]) => {
    const cost = Object.entries(definition.cost).map(([resource, amount]) =>
      `${RESOURCE_NAMES[resource]}: ${amount}`).join(" · ");
    return `<button class="build-button" data-building="${type}">
      <span class="build-letter">${definition.letter}</span>
      <span><b>${definition.name}</b><small>${cost}</small></span><i>＋</i>
    </button>`;
  }).join("");

  document.querySelectorAll("[data-building]").forEach(button => {
    button.addEventListener("click", () => {
      buildType = button.dataset.building;
      world.setBuildMode(buildType);
      $("#viewSubtitle").textContent = `Режим строительства: ${BUILDINGS[buildType].name}. Приблизься к карте и выбери участок.`;
      document.querySelectorAll("[data-building]").forEach(item => item.classList.toggle("active", item === button));
      addEvent(`Выбрано строительство: ${BUILDINGS[buildType].name}.`);
    });
  });
}

function renderProduction() {
  const production = [
    ["Еда", "farm", "food"], ["Золото", "factory", "gold"],
    ["Подготовка", "barracks", "military"], ["Оборона", "fort", "defense"]
  ];
  $("#productionList").innerHTML = production.map(([label, type, resource]) => {
    const workers = state.buildings.filter(b => b.type === type).reduce((sum, b) => sum + (b.workers || 0), 0);
    return `<div class="production-row"><span>${label}</span><b>+${workers} / цикл</b></div>`;
  }).join("");
}

function renderPopulation() {
  const total = populationCapacity(state);
  const assigned = assignedResidents(state);
  const free = freeResidents(state);
  $("#populationCount").textContent = `${total} чел.`;
  $("#populationBar").style.width = `${total ? Math.min(100, assigned / total * 100) : 0}%`;
  $("#freePopulation").textContent = total
    ? `Свободно жителей: ${free} · занято: ${assigned}`
    : "Построй первый дом: он даст +2 жителя.";
}

function renderHud() {
  for (const key of ["wood", "stone", "food", "gold", "territory"]) {
    const element = $(`#${key === "territory" ? "territoryCount" : key}`);
    if (element) element.textContent = Math.floor(state[key] || 0).toLocaleString("ru-RU");
  }
  $("#buildingCount").textContent = state.buildings.length;
  $("#troopCount").textContent = state.troops.length;
  renderPopulation();
  renderProduction();
  renderEvents();
}

function inspectBuilding(id) {
  const building = state.buildings.find(item => item.id === id);
  if (!building) return;
  selectedBuildingId = id;
  world.selectBuilding(id);
  const definition = BUILDINGS[building.type];
  $("#emptySelection").hidden = true;
  $("#buildingManager").hidden = false;
  $("#managerTitle").textContent = definition.name;
  $("#managerInfo").textContent = definition.population
    ? `Жильё: +${definition.population} жителя. Рабочие места в этом доме не назначаются.`
    : `${definition.description} Вместимость: ${definition.capacity} рабочих.`;
  $("#workerCount").max = definition.capacity;
  $("#workerCount").value = building.workers || 0;
  $("#workerCount").disabled = definition.capacity === 0;
  $("#assignWorkers").disabled = definition.capacity === 0;
  $("#managerNote").textContent = definition.population
    ? "Построй больше домов, чтобы увеличить население."
    : "Рабочие будут ходить по территории здания. Каждый производит 1 единицу за цикл.";
}

function closeInspector() {
  selectedBuildingId = null;
  $("#buildingManager").hidden = true;
  $("#emptySelection").hidden = false;
  $("#emptySelection").textContent = "Ничего не выбрано. Щёлкни по зданию в городе.";
}

function refreshWorld() {
  world.syncState(state);
  renderHud();
  if (selectedBuildingId) inspectBuilding(selectedBuildingId);
}

async function applyLocalOrNetworkCommand(command) {
  if (network?.roomCode) {
    try {
      await network.sendCommand(command);
    } catch (error) {
      addEvent(`Команда не отправлена: ${error.message}`);
    }
    return;
  }
  const result = applyCommand(state, command);
  if (!result.ok) addEvent(result.message);
  else addEvent(result.message);
  refreshWorld();
}

function handleHostCommand(command) {
  if (!network?.isHost) return;
  const result = applyCommand(state, command);
  if (!result.ok) addEvent(result.message);
  refreshWorld();
  network.publish(makeSnapshot(state)).catch(error => addEvent(`Ошибка синхронизации: ${error.message}`));
}

function handleRemoteGame(snapshot) {
  if (!snapshot || applyingRemote) return;
  applyingRemote = true;
  for (const key of ["wood", "stone", "food", "gold", "military", "defense", "territory"]) {
    if (Number.isFinite(snapshot[key])) state[key] = snapshot[key];
  }
  if (Array.isArray(snapshot.buildings)) state.buildings = snapshot.buildings;
  if (Array.isArray(snapshot.troops)) state.troops = snapshot.troops;
  refreshWorld();
  applyingRemote = false;
}

function setupNetwork() {
  try {
    network = new FirebaseRooms({
      onAuth: user => {
        if (!user) return;
        $("#commanderName").textContent = `Командир ${user.uid.slice(0, 5)}`;
        $("#connectionDot").classList.add("connected");
        $("#connectionText").textContent = "Firebase подключён";
        $("#roomStatus").textContent = "Создай комнату или введи код приглашения.";
        $("#footerStatus").textContent = "3D-мир активен · Firebase подключён";
      },
      onPlayers: players => {
        $("#playersList").textContent = players.length
          ? `Игроки в комнате: ${players.map(player => player.name).join(", ")}`
          : "Пока нет игроков.";
      },
      onGame: handleRemoteGame,
      onCommand: handleHostCommand,
      onError: error => {
        $("#roomStatus").textContent = `Firebase: ${error.message}`;
        $("#footerStatus").textContent = "Локальный режим · Firebase недоступен";
      }
    });
  } catch (error) {
    $("#roomStatus").textContent = `Firebase недоступен: ${error.message}`;
  }
}

async function createRoom() {
  if (!network?.user) {
    addEvent("Ожидаем анонимную авторизацию Firebase.");
    return;
  }
  try {
    const code = await network.createRoom(makeSnapshot(state));
    state.isHost = true;
    $("#roomCode").value = code;
    $("#roomStatus").textContent = `Комната создана. Код для друзей: ${code}`;
    $("#footerStatus").textContent = `Комната ${code} · вы хост`;
    addEvent(`Создана сетевая комната ${code}.`);
    startEconomy();
  } catch (error) {
    addEvent(`Не удалось создать комнату: ${error.message}`);
  }
}

async function joinRoom() {
  if (!network?.user) {
    addEvent("Ожидаем анонимную авторизацию Firebase.");
    return;
  }
  try {
    const code = await network.joinRoom($("#roomCode").value);
    state.isHost = network.isHost;
    $("#roomStatus").textContent = `Подключено к комнате ${code}.`;
    $("#footerStatus").textContent = `Комната ${code} · онлайн`;
    addEvent(`Подключение к комнате ${code} выполнено.`);
    if (network.isHost) startEconomy();
  } catch (error) {
    addEvent(error.message);
  }
}

function startEconomy() {
  if (economyTimer) clearInterval(economyTimer);
  economyTimer = setInterval(() => {
    if (network?.roomCode && !network.isHost) return;
    const result = runProductionCycle(state);
    const produced = Object.entries(result)
      .filter(([key, amount]) => key !== "upkeep" && amount > 0)
      .map(([key, amount]) => `+${amount} ${RESOURCE_NAMES[key]}`)
      .join(", ");
    if (produced) addEvent(`Производство: ${produced}.`);
    refreshWorld();
    if (network?.roomCode && network.isHost) {
      network.publish(makeSnapshot(state)).catch(error => addEvent(`Сервер: ${error.message}`));
    }
  }, 12000);
}

function bindUi() {
  $("#saveButton").addEventListener("click", saveGame);
  $("#createRoom").addEventListener("click", createRoom);
  $("#joinRoom").addEventListener("click", joinRoom);
  $("#assignWorkers").addEventListener("click", () => {
    if (!selectedBuildingId) return;
    const count = Math.floor(Number($("#workerCount").value) || 0);
    applyLocalOrNetworkCommand({ type: "assignWorkers", buildingId: selectedBuildingId, count });
  });
  $("#recruitButton").addEventListener("click", () => applyLocalOrNetworkCommand({ type: "recruit" }));
  $("#exploreButton").addEventListener("click", () => applyLocalOrNetworkCommand({ type: "explore" }));
  $("#globalView").addEventListener("click", () => world.showGlobalView());
  $("#cityView").addEventListener("click", () => world.showCityView());
}

function onWorldGround(point) {
  if (!buildType) {
    $("#viewSubtitle").textContent = "Поволжье · свободная территория. Выбери здание для строительства.";
    return;
  }
  const type = buildType;
  buildType = null;
  world.setBuildMode(null);
  document.querySelectorAll("[data-building]").forEach(button => button.classList.remove("active"));
  $("#viewSubtitle").textContent = "Поволжье · город развивается с нуля";
  applyLocalOrNetworkCommand({ type: "build", buildingType: type, x: point.x, z: point.z });
}

function bootstrap() {
  renderBuildButtons();
  bindUi();
  world = new World3D($("#worldCanvas"), {
    onBuildingClick: inspectBuilding,
    onGroundClick: onWorldGround,
    onGlobeClick: () => {
      $("#viewTitle").textContent = "ГЛОБУС МИРА";
      $("#viewSubtitle").textContent = "Отдаляй и приближай камеру, чтобы перейти от глобуса к Поволжью.";
    }
  });
  world.syncState(state);
  renderHud();
  setupNetwork();
  startEconomy();
  $("#footerStatus").textContent = "3D-мир активен · город можно строить";
  if (state.events.length === 0) addEvent("Ты прибыл в Поволжье. Здесь пока нет ни одного здания.");
}

bootstrap();
window.addEventListener("beforeunload", () => {
  if (economyTimer) clearInterval(economyTimer);
  network?.destroy();
  world?.destroy();
});
