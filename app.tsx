
const { useState, useEffect, useRef } = React;

// ============================================================
// Constantes de jeu (valeurs compressées pour la maquette)
// ============================================================

type ResKey = "bois" | "pierre" | "ble" | "fer" | "lingotFer";

const RES: Record<ResKey, { label: string; color: string }> = {
  bois: { label: "Bois", color: "#a3702f" },
  pierre: { label: "Pierre", color: "#9aa3ad" },
  ble: { label: "Blé", color: "#d9b53c" },
  fer: { label: "Fer", color: "#8fa3b8" },
  lingotFer: { label: "Lingot de fer", color: "#b8c8d8" },
};

const PREMIUM_RATE: Record<ResKey, number> = {
  bois: 0.005, pierre: 0.005, ble: 0.005, fer: 0.05, lingotFer: 0.5,
};

// Récolte lente (voulue) : unités par heure de jeu, sans bonus.
const GATHER_RATE: Record<ResKey, number> = {
  bois: 20, pierre: 15, ble: 25, fer: 5, lingotFer: 0,
};

// XP gagnée par unité récoltée (le fer fait monter plus vite)
const XP_PER_UNIT: Record<ResKey, number> = {
  bois: 1, pierre: 1, ble: 1, fer: 2, lingotFer: 0,
};
const XP_PER_LEVEL = 20;      // palier simple pour la maquette
const MAX_SKILL = 10;         // niveau max (bonus +4% par niveau)
const SKILL_BONUS = 0.04;     // +4% de vitesse par niveau

type NodeKind = "bois" | "pierre" | "ble" | "fer";

type ResourceNode = {
  id: string; label: string; kind: NodeKind; x: number; y: number;
  stock: number; maxStock: number; icon: string; regen: number;
};

// Génération déterministe : essaims de petits gisements (une forêt = plein d'arbres)
function genNodes(): ResourceNode[] {
  let seed = 42;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const nodes: ResourceNode[] = [];
  const meta: Record<NodeKind, { label: string; icon: string; min: number; max: number }> = {
    bois: { label: "Arbre", icon: "🌲", min: 8, max: 14 },
    pierre: { label: "Rocher de pierre", icon: "🪨", min: 10, max: 16 },
    fer: { label: "Filon de fer", icon: "⚙️", min: 8, max: 12 },
    ble: { label: "Blé", icon: "🌾", min: 10, max: 14 },
  };
  const cluster = (kind: NodeKind, cx: number, cy: number, r: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * r;
      const stock = meta[kind].min + Math.floor(rnd() * (meta[kind].max - meta[kind].min));
      nodes.push({
        id: `${kind}-${nodes.length}`, label: meta[kind].label, kind,
        x: Math.max(1, Math.min(159, cx + Math.cos(a) * rr)),
        y: Math.max(1, Math.min(159, cy + Math.sin(a) * rr * 0.9)),
        stock, maxStock: stock, icon: meta[kind].icon, regen: 0,
      });
    }
  };
  // Forêts (ouest, sud, bosquet nord)
  cluster("bois", 24, 48, 21, 26);
  cluster("bois", 45, 134, 14, 12);
  cluster("bois", 77, 16, 11, 10);
  // Montagne nord-est : pierre
  cluster("pierre", 128, 22, 11, 8);
  cluster("pierre", 147, 48, 8, 6);
  // Montagne : veines de fer (profondes)
  cluster("fer", 152, 16, 6, 4);
  cluster("fer", 118, 45, 5, 3);
  // Un filon isolé au sud-ouest, loin de tout
  cluster("fer", 13, 144, 3, 2);
  return nodes;
}

// Plusieurs autels des marchands, dans des directions opposées :
// partir vers un autel ressemble à partir récolter du même côté.
const ALTARS = [
  { id: "a1", x: 154, y: 106 },
  { id: "a2", x: 6, y: 70 },
  { id: "a3", x: 70, y: 154 },
];

const TOWN = { x: 80, y: 80 };
const FORGE = { x: 90, y: 91 };
const GOB_SPAWN = { x: 163, y: 48 }; // depuis la montagne

// Parcelles constructibles autour du village (cadrillages en pointillés sur la carte).
const PARCEL_SPOTS = [
  { x: 68, y: 70 }, { x: 80, y: 66 }, { x: 92, y: 70 }, { x: 102, y: 80 },
  { x: 64, y: 80 }, { x: 96, y: 64 }, { x: 60, y: 92 }, { x: 104, y: 96 },
  { x: 72, y: 96 }, { x: 84, y: 100 }, { x: 56, y: 72 }, { x: 92, y: 100 },
];

// Terrain : montagne (nord-est) et rivière (traverse le sud)
const MOUNTAIN_PATH = "M 105 0 L 141 0 L 161 13 L 163 54 L 146 77 L 122 64 L 105 29 Z";
const RIVER_PATH = "M -4 90 C 24 96, 40 109, 64 112 C 88 115, 99 99, 122 106 C 141 112, 150 125, 164 128";

const CARRY_CAP = 10;   // ce que le personnage porte sur lui
const CHEST_CAP = 120;  // coffre personnel, à la mairie
const SPEED_WALK = 16;      // unités / heure de jeu (carte 160 : traverser prend ~10 h de jeu)
const ENERGY_WORK = 15;     // /h en récolte
const ENERGY_TRAVEL = 6;    // /h en déplacement
const ENERGY_REST = 25;     // /h au repos
const WAVE_WARN = 1440 + 14 * 60;   // jour 2, 14h00
const WAVE_START = 1440 + 20 * 60;  // jour 2, 20h00
const VICTORY_AT = 3 * 1440;        // fin du jour 3
const MAYOR_PAY_PER_DAY = 5;
const VICTORY_BONUS_MAYOR = 50;
const VICTORY_BONUS_VILLAGER = 10;
const PICTO_TTL = 1440;
const CHAT_COOLDOWN = 60;
const REVEAL_RADIUS = 13;
const LOCAL_SIGHT = 15; // on ne voit les gisements et autels qu'autour de son personnage (aucune icône sur la carte)

type BuildingId = "champ" | "atelier1" | "atelier2" | "maison";

const BUILDINGS: Record<BuildingId, { label: string; icon: string; need: Record<string, number>; buildMin: number; gain: string }> = {
  champ: { label: "Champ de blé", icon: "🌾", need: { bois: 60, ble: 20 }, buildMin: 240, gain: "Nourriture renouvelable (20 blé = semences)" },
  atelier1: { label: "Atelier de bûcheron (niv. 1)", icon: "🪓", need: { bois: 100, pierre: 40 }, buildMin: 120, gain: "+25% de récolte de bois" },
  atelier2: { label: "Atelier de bûcheron (niv. 2)", icon: "🪓", need: { bois: 220, pierre: 120 }, buildMin: 240, gain: "+55% de récolte de bois (remplace le niv. 1)" },
  maison: { label: "Maison", icon: "🏠", need: { bois: 30, pierre: 10 }, buildMin: 90, gain: "+5 habitants : le village grandit" },
};

type CraftRecipe = "gourdin" | "lingotFer" | "epeeFer";

const CRAFTS: Record<CraftRecipe, { label: string; cost: Partial<Record<ResKey, number>>; minutes: number; desc: string }> = {
  gourdin: { label: "Gourdin", cost: { bois: 3 }, minutes: 15, desc: "Dégâts x1,8" },
  lingotFer: { label: "Lingot de fer", cost: { fer: 3 }, minutes: 40, desc: "" },
  epeeFer: { label: "Épée en fer", cost: { lingotFer: 4 }, minutes: 75, desc: "Dégâts x4,5" },
};

// ============================================================
// Types et état initial
// ============================================================

type Task =
  | { kind: "idle" }
  | { kind: "goto"; x: number; y: number; label: string }
  | { kind: "gotoPath"; pts: { x: number; y: number }[]; label: string }
  | { kind: "gather"; nodeId: string }
  | { kind: "rest" }
  | { kind: "craft"; recipe: CraftRecipe; endsAt: number }
  | { kind: "fight"; goblinId: string };

type Inv = Record<ResKey, number>;

type Goblin = { id: string; x: number; y: number; hp: number };
type Picto = { id: number; x: number; y: number; icon: string; expiresAt: number };
type ChatMsg = { id: number; from: "villageois" | "maire" | "systeme"; text: string; at: number };

type Engine = {
  clock: number;
  speed: number;
  villager: {
    x: number; y: number; hp: number; energy: number;
    inv: Inv;            // porté sur soi (CARRY_CAP)
    chest: Inv;          // coffre personnel, à la mairie (CHEST_CAP)
    xp: Record<ResKey, number>; // compétence de récolte par ressource
    task: Task; weapon: 0 | 1 | 2; // 0 poings, 1 gourdin, 2 épée en fer
    premiumLocked: number; downUntil: number; status: string;
  };
  mayor: {
    x: number; y: number; hp: number; carried: Inv;
    premiumLocked: number; paidDays: number; status: string; dest: { x: number; y: number } | null;
  };
  nodes: ResourceNode[];
  clan: Inv;
  atelierLevel: number;
  directive: null | { bld: BuildingId; parcel: number; endsAt: number };
  parcels: { x: number; y: number; built: BuildingId | null }[];
  pictos: Picto[];
  chat: ChatMsg[];
  lastVillagerMsg: number;
  goblins: Goblin[];
  waveState: "none" | "warned" | "active" | "repulsed";
  revealed: Set<string>;
  log: { id: number; text: string; at: number }[];
  endState: null | { result: "victory" | "defeat"; reason: string };
  nextId: number;
};

const zeroInv = (): Inv => ({ bois: 0, pierre: 0, ble: 0, fer: 0, lingotFer: 0 });
const invTotal = (inv: Inv) => Object.values(inv).reduce((a, b) => a + b, 0);
const skillLevel = (xp: number) => Math.min(MAX_SKILL, Math.floor(xp / XP_PER_LEVEL));

function newEngine(): Engine {
  const revealed = new Set<string>();
  // Le village est connu dès le départ (mairie, forge)
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    if (Math.hypot(i * 10 + 5 - TOWN.x, j * 10 + 5 - TOWN.y) < 18) revealed.add(`${i},${j}`);
  }
  const clan = zeroInv();
  clan.ble = 20; // semences de départ, pour le futur champ
  return {
    clock: 8 * 60,
    speed: 4,
    villager: {
      x: TOWN.x, y: TOWN.y - 4, hp: 100, energy: 100,
      inv: zeroInv(), chest: zeroInv(),
      xp: { bois: 0, pierre: 0, ble: 0, fer: 0, lingotFer: 0 },
      task: { kind: "idle" }, weapon: 0,
      premiumLocked: 0, downUntil: 0, status: "Prêt. Touchez la carte pour marcher, puis ACTION.",
    },
    mayor: {
      x: TOWN.x, y: TOWN.y + 4, hp: 250, carried: zeroInv(),
      premiumLocked: 0, paidDays: 0, status: "À la mairie.", dest: null,
    },
    nodes: genNodes(),
    clan,
    atelierLevel: 0,
    directive: null,
    parcels: PARCEL_SPOTS.map((p) => ({ x: p.x, y: p.y, built: null as BuildingId | null })),
    pictos: [],
    chat: [{
      id: 1, from: "systeme", at: 8 * 60,
      text: "Bienvenue ! Vous ne portez que 10 ressources : récoltez, revenez à la mairie, déposez au coffre perso ou au coffre de clan (anonyme). La montagne (nord-est) cache la pierre et le fer. Le maire construit sur les parcelles libres. La horde attaquera le jour 2 à 20h00.",
    }],
    lastVillagerMsg: -9999,
    goblins: [],
    waveState: "none",
    revealed,
    log: [],
    endState: null,
    nextId: 2,
  };
}

// ============================================================
// Helpers
// ============================================================

const dist = (ax: number, ay: number, bx: number, by: number) => Math.hypot(ax - bx, ay - by);
const dayOf = (clock: number) => Math.floor(clock / 1440) + 1;
const hourOf = (clock: number) => Math.floor((clock % 1440) / 60);
const clockLabel = (clock: number) => `Jour ${dayOf(clock)}, ${String(hourOf(clock)).padStart(2, "0")}h00`;
const tileKey = (x: number, y: number) => `${Math.floor(x / 10)},${Math.floor(y / 10)}`;
const dpsOf = (w: 0 | 1 | 2) => (w === 0 ? 10 : w === 1 ? 18 : 45);
const skillRate = (kind: NodeKind, xp: number, e: Engine) => {
  const base = kind === "bois" ? GATHER_RATE.bois * (e.atelierLevel === 0 ? 1 : e.atelierLevel === 1 ? 1.25 : 1.55) : GATHER_RATE[kind];
  return base * (1 + skillLevel(e.villager.xp[kind as ResKey]) * SKILL_BONUS);
};

function taskLabel(t: Task, e: Engine): string {
  switch (t.kind) {
    case "idle": return "Inactif";
    case "goto": return `En route : ${t.label}`;
    case "gotoPath": return `En route : ${t.label}`;
    case "gather": {
      const n = e.nodes.find((n) => n.id === t.nodeId);
      return n ? `Récolte : ${n.label}` : "Récolte";
    }
    case "rest": return "Repos (mairie)";
    case "craft": return `Fabrication : ${CRAFTS[t.recipe].label}`;
    case "fight": return "Combat !";
  }
}

function pushLog(e: Engine, text: string) {
  e.log.unshift({ id: e.nextId++, text, at: e.clock });
  e.log = e.log.slice(0, 30);
}
function pushChat(e: Engine, from: ChatMsg["from"], text: string) {
  e.chat.push({ id: e.nextId++, from, text, at: e.clock });
}
function invValue(inv: Inv) {
  return (Object.keys(RES) as ResKey[]).reduce((s, k) => s + inv[k] * PREMIUM_RATE[k], 0);
}

// ============================================================
// Moteur de simulation
// ============================================================

function tick(e: Engine, dtMin: number) {
  if (e.endState) return;
  e.clock += dtMin;
  const v = e.villager;
  const m = e.mayor;

  // Salaire du maire : 5 premium par jour survécu
  const day = dayOf(e.clock);
  if (day > m.paidDays) {
    m.paidDays = day;
    m.premiumLocked += MAYOR_PAY_PER_DAY;
    if (day >= 2) pushLog(e, `Le maire encaisse son salaire du jour ${day - 1} (+${MAYOR_PAY_PER_DAY} premium bloquées).`);
  }

  // Repousse des champs
  for (const n of e.nodes) {
    if (n.regen > 0 && n.stock < n.maxStock) n.stock = Math.round(Math.min(n.maxStock, n.stock + (n.regen / 60) * dtMin) * 1000) / 1000;
  }

  // Vagues
  if (e.waveState === "none" && e.clock >= WAVE_WARN) {
    e.waveState = "warned";
    pushLog(e, "⚠️ Une horde de gobelins attaquera le village à 20h00 ! Préparez-vous.");
    pushChat(e, "systeme", "⚠️ Attaque de gobelins à 20h00. Le villageois doit se préparer (arme conseillée).");
  }
  if (e.waveState === "warned" && e.clock >= WAVE_START) {
    e.waveState = "active";
    e.goblins = [0, 1, 2].map((i) => ({ id: `g${i}`, x: GOB_SPAWN.x, y: GOB_SPAWN.y + i * 3, hp: 35 }));
    pushLog(e, "🧟 Les gobelins attaquent depuis la montagne !");
  }

  if (e.clock >= VICTORY_AT) {
    e.endState = { result: "victory", reason: "Le village a survécu jusqu'à la fin du jour 3." };
    return;
  }

  e.pictos = e.pictos.filter((p) => p.expiresAt > e.clock);

  if (v.hp <= 0) {
    if (v.downUntil === 0) v.downUntil = e.clock + 360;
    v.status = "À terre ! Retour à la mairie dans un moment...";
    if (e.clock >= v.downUntil) {
      v.hp = 50; v.downUntil = 0; v.x = TOWN.x; v.y = TOWN.y - 4;
      v.task = { kind: "idle" }; v.status = "De retour, blessé.";
    }
  } else {
    stepVillager(e, dtMin);
  }

  stepMayor(e, dtMin);

  if (e.waveState === "active") stepGoblins(e, dtMin);
}

function moveToward(pos: { x: number; y: number }, tx: number, ty: number, dtMin: number, speed = SPEED_WALK): boolean {
  const d = dist(pos.x, pos.y, tx, ty);
  if (d < 2) return true;
  const step = (speed / 60) * dtMin;
  if (step >= d) { pos.x = tx; pos.y = ty; return true; }
  pos.x += ((tx - pos.x) / d) * step;
  pos.y += ((ty - pos.y) / d) * step;
  return false;
}

function stepVillager(e: Engine, dtMin: number) {
  const v = e.villager;
  const t = v.task;

  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    if (dist(v.x, v.y, i * 10 + 5, j * 10 + 5) < REVEAL_RADIUS) e.revealed.add(`${i},${j}`);
  }

  if (t.kind === "idle") { if (!isSticky(v.status)) v.status = "Inactif. Touchez la carte, puis ACTION."; return; }

  if (t.kind === "rest") {
    if (dist(v.x, v.y, TOWN.x, TOWN.y) > 3) {
      moveToward(v, TOWN.x, TOWN.y, dtMin);
      v.energy = Math.max(0, v.energy - (ENERGY_TRAVEL / 60) * dtMin);
      v.status = "Retour à la mairie...";
    } else {
      v.energy = Math.min(100, v.energy + (ENERGY_REST / 60) * dtMin);
      v.hp = Math.min(100, v.hp + (8 / 60) * dtMin);
      v.status = "Repos à la mairie (énergie et santé remontent).";
    }
    return;
  }

  if (t.kind === "craft") {
    if (e.clock >= t.endsAt) {
      if (t.recipe === "gourdin") { v.weapon = Math.max(v.weapon, 1) as 0 | 1 | 2; v.status = "Gourdin prêt ! (dégâts x1,8)"; }
      else if (t.recipe === "lingotFer") { v.inv.lingotFer += 1; v.status = "Lingot de fer prêt."; }
      else { v.weapon = 2; v.status = "Épée en fer forgée ! (dégâts x4,5)"; }
      if (t.recipe !== "lingotFer") pushLog(e, `${CRAFTS[t.recipe].label} a été fabriqué(e).`);
      v.task = { kind: "idle" };
    } else {
      v.status = `Fabrication (${CRAFTS[t.recipe].label})... ${Math.max(0, Math.ceil(t.endsAt - e.clock))} min de jeu restantes.`;
    }
    return;
  }

  if (t.kind === "gotoPath") {
    const wp = t.pts[0];
    if (!wp) { v.task = { kind: "idle" }; v.status = "Arrivé."; return; }
    const arrived = moveToward(v, wp.x, wp.y, dtMin);
    v.energy = Math.max(0, v.energy - (ENERGY_TRAVEL / 60) * dtMin);
    if (arrived) {
      const rest = t.pts.slice(1);
      if (rest.length === 0) { v.task = { kind: "idle" }; v.status = "Arrivé."; }
      else v.task = { kind: "gotoPath", pts: rest, label: t.label };
    } else {
      v.status = `En route : ${t.label}`;
    }
    return;
  }

  let tx = 0, ty = 0, label = "";
  if (t.kind === "goto") { tx = t.x; ty = t.y; label = t.label; }
  if (t.kind === "gather") {
    const n = e.nodes.find((n) => n.id === t.nodeId);
    if (!n) { v.task = { kind: "idle" }; return; }
    tx = n.x; ty = n.y; label = n.label;
  }
  if (t.kind === "fight") {
    const g = e.goblins.find((g) => g.id === t.goblinId);
    if (!g || g.hp <= 0) { v.task = { kind: "idle" }; v.status = "Cible perdue."; return; }
    tx = g.x; ty = g.y; label = "Gobelin";
  }

  const needMove = t.kind !== "gather" || dist(v.x, v.y, tx, ty) > 4;
  if (needMove) {
    const arrived = moveToward(v, tx, ty, dtMin);
    v.energy = Math.max(0, v.energy - (ENERGY_TRAVEL / 60) * dtMin);

    if (t.kind === "fight") {
      const g = e.goblins.find((g) => g.id === (t as any).goblinId)!;
      if (dist(v.x, v.y, g.x, g.y) < 5) {
        g.hp -= (dpsOf(v.weapon) / 60) * dtMin;
        v.hp -= (6 / 60) * dtMin;
        v.status = "Combat au corps à corps !";
        if (g.hp <= 0) {
          e.goblins = e.goblins.filter((x) => x.id !== g.id);
          v.task = { kind: "idle" };
          v.status = "Gobelin vaincu !";
          pushLog(e, "Un gobelin a été vaincu par le villageois.");
          if (e.goblins.length === 0 && e.waveState === "active") {
            e.waveState = "repulsed";
            pushLog(e, "🎉 La horde a été repoussée ! Le village est sauf... pour cette fois.");
          }
        }
        if (v.energy <= 0) { v.task = { kind: "idle" }; v.status = "Épuisé en plein combat !"; }
        return;
      }
    }
    if (!arrived) { v.status = `En route : ${label}`; return; }
    if (t.kind === "goto" || t.kind === "fight") { v.task = { kind: "idle" }; v.status = "Arrivé."; return; }
  }

  if (t.kind === "gather") {
    const n = e.nodes.find((n) => n.id === t.nodeId)!;
    if (n.stock <= 0.5) {
      v.task = { kind: "idle" };
      v.status = `${n.label} épuisé ! Passez au suivant.`;
      return;
    }
    if (v.energy < 10) { v.task = { kind: "idle" }; v.status = "Épuisé ! Il faut se reposer."; return; }
    if (invTotal(v.inv) >= CARRY_CAP) {
      v.task = { kind: "idle" };
      v.status = "Inventaire PLEIN (10) ! Retournez à la mairie déposer.";
      return;
    }
    const rate = skillRate(n.kind, v.xp[n.kind], e);
    const gain = (rate / 60) * dtMin;
    const space = CARRY_CAP - invTotal(v.inv);
    let applied = Math.min(gain, space, n.stock);
    if (space - applied < 1e-6) applied = space; // pas de poussière de virgule flottante : le sac se remplit à 10 pile
    v.inv[n.kind] = Math.round((v.inv[n.kind] + applied) * 1000) / 1000;
    n.stock = Math.round((n.stock - applied) * 1000) / 1000;
    v.xp[n.kind] += applied * XP_PER_UNIT[n.kind];
    v.energy = Math.max(0, v.energy - (ENERGY_WORK / 60) * dtMin);
    v.status = `Récolte de ${RES[n.kind].label.toLowerCase()} (${Math.floor(n.stock)} restants ici)`;
    if (n.stock <= 0.5) {
      n.stock = 0;
      v.task = { kind: "idle" };
      v.status = `${n.label} épuisé ! Passez au prochain arbre ou rocher.`;
    } else if (invTotal(v.inv) >= CARRY_CAP) {
      v.task = { kind: "idle" };
      v.status = "Inventaire PLEIN (10) ! Retournez à la mairie déposer.";
    } else if (v.energy <= 0) {
      v.task = { kind: "idle" };
      v.status = "Épuisé ! Il faut se reposer.";
    }
  }
}

const STICKY = ["Inventaire", "Épuisé", "épuisé", "Ressources", "Conversion", "Prêt", "Chantier", "Déposé", "Coffre", "Trop loin"];

// Exploration progressive : on ne se déplace qu'à travers les cases connues,
// plus AU PLUS une case de frontière au-delà. Un clic loin dans l'inconnu est
// refusé ; chaque clic n'étend le monde connu que d'une seule case.
const GRID = 16;
const tileKeyI = (i: number, j: number) => `${i},${j}`;
const inGrid = (i: number, j: number) => i >= 0 && i < GRID && j >= 0 && j < GRID;

function findPath(revealed: Set<string>, sx: number, sy: number, tx: number, ty: number): { x: number; y: number }[] | null {
  const si = Math.floor(sx / 10), sj = Math.floor(sy / 10);
  const gi = Math.floor(tx / 10), gj = Math.floor(ty / 10);
  const knownOrFrontier = (i: number, j: number) =>
    revealed.has(tileKeyI(i, j)) ||
    revealed.has(tileKeyI(i - 1, j)) || revealed.has(tileKeyI(i + 1, j)) ||
    revealed.has(tileKeyI(i, j - 1)) || revealed.has(tileKeyI(i, j + 1));
  if (!inGrid(gi, gj) || !knownOrFrontier(gi, gj)) return null;
  const prev = new Map<string, string>();
  const startKey = tileKeyI(si, sj);
  const seen = new Set([startKey]);
  const queue: [number, number][] = [[si, sj]];
  while (queue.length) {
    const [i, j] = queue.shift()!;
    if (i === gi && j === gj) {
      const path: { x: number; y: number }[] = [];
      let k: string | undefined = tileKeyI(i, j);
      while (k) {
        const ci = k.indexOf(",");
        const a = Number(k.slice(0, ci)), b = Number(k.slice(ci + 1));
        path.push({ x: a * 10 + 5, y: b * 10 + 5 });
        k = prev.get(k);
      }
      return path.reverse();
    }
    for (const d of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const ni = i + d[0], nj = j + d[1];
      const nk = tileKeyI(ni, nj);
      if (seen.has(nk) || !inGrid(ni, nj) || !knownOrFrontier(ni, nj)) continue;
      seen.add(nk);
      prev.set(nk, tileKeyI(i, j));
      queue.push([ni, nj]);
    }
  }
  return null;
}
const isSticky = (s: string) => STICKY.some((p) => s.startsWith(p));

// Adoucissement du chemin (string pulling) : le BFS passe de centre de case en
// centre de case, ce qui donne des trajets en zigzag. On saute donc tous les
// points intermédiaires qu'un segment droit peut traverser en restant dans les
// cases connues, et on vise le point exact du clic.
function lineClear(revealed: Set<string>, ax: number, ay: number, bx: number, by: number, endSlack: number): boolean {
  const d = dist(ax, ay, bx, by);
  if (d <= 0.5) return true;
  const steps = Math.max(2, Math.ceil(d / 2));
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    if (d - t * d <= endSlack) return true; // la fin du segment peut déborder d'une case (clic en frontière)
    if (!revealed.has(tileKey(ax + (bx - ax) * t, ay + (by - ay) * t))) return false;
  }
  return true;
}

function smoothPath(revealed: Set<string>, sx: number, sy: number, target: { x: number; y: number }, path: { x: number; y: number }[]): { x: number; y: number }[] {
  const pts = path.slice(1).map((p) => ({ x: p.x, y: p.y }));
  pts.push({ x: target.x, y: target.y });
  const last = pts.length - 1;
  const out: { x: number; y: number }[] = [];
  let cx = sx, cy = sy, i = 0;
  while (i < last) {
    let next = i;
    for (let j = last; j > i; j--) {
      if (lineClear(revealed, cx, cy, pts[j].x, pts[j].y, j === last ? 11 : 0)) { next = j; break; }
    }
    out.push(pts[next]);
    cx = pts[next].x; cy = pts[next].y;
    i = next + 1;
  }
  const lastOut = out.length ? out[out.length - 1] : { x: sx, y: sy };
  if (dist(lastOut.x, lastOut.y, target.x, target.y) > 0.5) out.push(pts[last]);
  return out;
}

function stepMayor(e: Engine, dtMin: number) {
  const m = e.mayor;
  // Le maire explore aussi : même brouillard que le villageois sur sa vue principale.
  for (let i = 0; i < 16; i++) for (let j = 0; j < 16; j++) {
    if (dist(m.x, m.y, i * 10 + 5, j * 10 + 5) < REVEAL_RADIUS) e.revealed.add(`${i},${j}`);
  }
  if (m.dest) {
    if (moveToward(m, m.dest.x, m.dest.y, dtMin)) {
      m.status = ALTARS.some((a) => dist(m.x, m.y, a.x, a.y) < 5) ? "À un autel des marchands." : "Arrivé.";
      m.dest = null;
    } else {
      m.status = "En promenade...";
    }
  }
  if (e.directive && e.clock >= e.directive.endsAt) {
    const def = BUILDINGS[e.directive.bld];
    const p = e.parcels[e.directive.parcel];
    p.built = e.directive.bld;
    if (e.directive.bld === "champ") {
      e.nodes.push({ id: `champ-${e.nextId++}`, label: "Champ du village", kind: "ble", x: p.x, y: p.y, stock: 150, maxStock: 150, icon: "🌾", regen: 8 });
      pushLog(e, "🌱 Le champ de blé du village est planté ! Il repousse en continu.");
    } else if (e.directive.bld === "atelier1") {
      e.atelierLevel = 1;
      pushLog(e, `🏗️ ${def.label} terminé ! ${def.gain}.`);
    } else if (e.directive.bld === "atelier2") {
      e.atelierLevel = 2;
      pushLog(e, `🏗️ ${def.label} terminé ! ${def.gain}.`);
    } else {
      pushLog(e, `🏠 Une nouvelle maison est achevée ! ${def.gain}.`);
    }
    e.directive = null;
  }
}

function stepGoblins(e: Engine, dtMin: number) {
  const v = e.villager;
  for (const g of e.goblins) {
    if (v.hp > 0 && dist(g.x, g.y, v.x, v.y) < 5) {
      v.hp -= (6 / 60) * dtMin;
      continue;
    }
    if (dist(g.x, g.y, TOWN.x, TOWN.y) > 4) {
      moveToward(g, TOWN.x, TOWN.y, dtMin * 0.3);
    } else {
      e.mayor.hp -= (12 / 60) * dtMin;
      e.mayor.status = "⚠️ Sous attaque à la mairie !";
      if (e.mayor.hp <= 0) {
        e.endState = { result: "defeat", reason: "Les gobelins ont atteint la mairie et tué le maire. Fin de la partie." };
      }
    }
  }
}

// ============================================================
// Action contextuelle : que peut-on faire ICI ?
// ============================================================

type CtxAction =
  | { kind: "none"; label: string }
  | { kind: "gather"; nodeId: string; label: string }
  | { kind: "depositMenu"; label: string }
  | { kind: "rest"; label: string }
  | { kind: "craft"; recipe: CraftRecipe; label: string }
  | { kind: "convert"; label: string };

function contextAction(e: Engine): CtxAction {
  const v = e.villager;
  let best: CtxAction = { kind: "none", label: "Rien à faire ici — marchez d'abord" };
  let bestD = 6.5;
  for (const n of e.nodes) {
    if (n.stock <= 0.5) continue;
    const d = dist(v.x, v.y, n.x, n.y);
    if (d < bestD) {
      bestD = d;
      best = { kind: "gather", nodeId: n.id, label: `Récolter : ${RES[n.kind].label} (${Math.floor(n.stock)})` };
    }
  }
  // Forge
  if (dist(v.x, v.y, FORGE.x, FORGE.y) < 5 && dist(v.x, v.y, FORGE.x, FORGE.y) < bestD) {
    const canCraft: CraftRecipe[] = [];
    if (v.weapon === 0 && v.inv.bois >= 3) canCraft.push("gourdin");
    else if (v.weapon === 1 && v.inv.lingotFer >= 4) canCraft.push("epeeFer");
    if (v.inv.fer >= 3) canCraft.push("lingotFer");
    if (canCraft.length > 0) {
      bestD = dist(v.x, v.y, FORGE.x, FORGE.y);
      best = { kind: "craft", recipe: canCraft[0], label: `Fabriquer : ${CRAFTS[canCraft[0]].label}` };
    }
  }
  // Mairie : menu de dépôt (perso / clan), ou repos si vide
  if (dist(v.x, v.y, TOWN.x, TOWN.y) < 5 && dist(v.x, v.y, TOWN.x, TOWN.y) < bestD) {
    if (invTotal(v.inv) > 0) {
      bestD = dist(v.x, v.y, TOWN.x, TOWN.y);
      best = { kind: "depositMenu", label: `Déposer (${Math.floor(invTotal(v.inv))}) : choix dans Perso` };
    } else {
      bestD = dist(v.x, v.y, TOWN.x, TOWN.y);
      best = { kind: "rest", label: "Se reposer à la mairie" };
    }
  }
  // Autels
  for (const a of ALTARS) {
    if (dist(v.x, v.y, a.x, a.y) < 5 && dist(v.x, v.y, a.x, a.y) < bestD && invTotal(v.inv) > 0) {
      bestD = dist(v.x, v.y, a.x, a.y);
      best = { kind: "convert", label: `Convertir tout (secret) : +${invValue(v.inv).toFixed(2)} 💎` };
    }
  }
  return best;
}

// ============================================================
// Composants UI
// ============================================================

function Bar({ value, max, color, label }: { value: number; max: number; color: string; label: string }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px] text-white/70">
        <span>{label}</span>
        <span>{Math.round(value)} / {max}</span>
      </div>
      <div className="h-2 w-full overflow-hidden rounded bg-white/10">
        <div className="h-full rounded transition-all" style={{ width: `${Math.max(0, Math.min(100, (value / max) * 100))}%`, background: color }} />
      </div>
    </div>
  );
}

function Card({ title, children, tone = "white" }: { title: string; children: React.ReactNode; tone?: string }) {
  const toneClass =
    tone === "amber" ? "border-amber-500/30 bg-amber-500/10"
      : tone === "fuchsia" ? "border-fuchsia-500/30 bg-fuchsia-500/10"
        : tone === "sky" ? "border-sky-500/30 bg-sky-500/10"
          : "border-white/10 bg-white/5";
  return (
    <div className={`rounded-xl border ${toneClass} p-3`}>
      <div className="mb-2 text-xs font-semibold uppercase tracking-wide text-white/60">{title}</div>
      {children}
    </div>
  );
}

// Fenêtre modale (popup) : s'ouvre par un bouton, se ferme en touchant dehors ou Fermer.
function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="absolute inset-0 z-40 flex flex-col justify-end bg-black/60" onClick={onClose}>
      <div className="max-h-[80%] overflow-y-auto rounded-t-2xl border-t border-white/20 bg-[#12160f] p-3 pb-6" onClick={(ev) => ev.stopPropagation()}>
        <div className="mb-2 flex items-center justify-between">
          <div className="text-sm font-bold">{title}</div>
          <button className="rounded-lg bg-white/10 px-3 py-1.5 text-xs active:bg-white/20" onClick={onClose}>Fermer ✕</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function MapView({ e, role, onMapClick, pendingBuild, full }: { e: Engine; role: "maire" | "villageois"; onMapClick: (x: number, y: number) => void; pendingBuild: BuildingId | null; full?: boolean }) {
  const isMayor = role === "maire";
  const viewer = isMayor ? e.mayor : e.villager;
  const near = (x: number, y: number) => dist(viewer.x, viewer.y, x, y) < LOCAL_SIGHT;
  const tiles = [];
  for (let i = 0; i < 16; i++) {
    for (let j = 0; j < 16; j++) {
      const key = `${i},${j}`;
      const revealed = full || e.revealed.has(key);
      tiles.push(
        <rect key={key} x={i * 10} y={j * 10} width={10} height={10}
          fill={revealed ? "#3b4a3a" : "#12160f"}
          stroke={revealed ? "#46584a" : "#1a2019"} strokeWidth={0.2} />,
      );
    }
  }
  const seen = (x: number, y: number) => !!full || e.revealed.has(tileKey(x, y));

  return (
    <svg
      viewBox="-4 -4 168 168" className="h-full w-full touch-manipulation"
      style={{ touchAction: "manipulation" }}
      onClick={(ev) => {
        const svg = ev.currentTarget;
        const pt = svg.createSVGPoint();
        pt.x = ev.clientX; pt.y = ev.clientY;
        const ctm = svg.getScreenCTM();
        if (!ctm) return;
        const p = pt.matrixTransform(ctm.inverse());
        onMapClick(Math.max(0, Math.min(160, p.x)), Math.max(0, Math.min(160, p.y)));
      }}
    >
      {tiles}

      {/* Terrain : montagne et rivière (visibles seulement si découvertes) */}
      <g opacity={full || e.revealed.has(tileKey(136, 32)) ? 1 : 0}>
        <path d={MOUNTAIN_PATH} fill="#6b6f76" stroke="#8b9098" strokeWidth={0.8} />
        <text x={134} y={34} textAnchor="middle" fontSize={5} fill="#d8dce2">Montagne</text>
      </g>
      <g opacity={full || e.revealed.has(tileKey(48, 108)) ? 1 : 0}>
        <path d={RIVER_PATH} fill="none" stroke="#4a7ec2" strokeWidth={4} strokeLinecap="round" />
      </g>

      <g opacity={seen(TOWN.x, TOWN.y) ? 1 : 0}>
        <rect x={TOWN.x - 7} y={TOWN.y - 7} width={14} height={14} rx={1.4} fill="#8a6d3b" stroke="#d9b53c" strokeWidth={0.8} />
        <text x={TOWN.x} y={TOWN.y + 2.4} textAnchor="middle" fontSize={7}>🏛️</text>
        <text x={TOWN.x} y={TOWN.y + 12} textAnchor="middle" fontSize={3.6} fill="#e8d9a0">Mairie</text>
      </g>

      <g opacity={seen(FORGE.x, FORGE.y) ? 1 : 0}>
        <rect x={FORGE.x - 4} y={FORGE.y - 4} width={8} height={8} rx={1} fill="#5c5148" stroke="#a3836a" strokeWidth={0.5} />
        <text x={FORGE.x} y={FORGE.y + 2} textAnchor="middle" fontSize={4.8}>🔨</text>
        <text x={FORGE.x} y={FORGE.y + 7.6} textAnchor="middle" fontSize={3} fill="#d8c8b0">Forge</text>
      </g>

      {/* Parcelles constructibles : cadrillage en pointillés si libre, bâtiment sinon */}
      {e.parcels.map((p, idx) => {
        const vis = isMayor || e.revealed.has(tileKey(p.x, p.y));
        if (!vis) return null;
        if (!p.built) {
          return (
            <g key={`p${idx}`}>
              <rect x={p.x - 4} y={p.y - 3.5} width={8} height={7} rx={0.6}
                fill={pendingBuild ? "rgba(240,192,64,0.14)" : "none"}
                stroke={pendingBuild ? "#f0c040" : "#e8d9a0"} strokeWidth={pendingBuild ? 0.7 : 0.45}
                strokeDasharray="1.4 1.1" opacity={0.85} />
              {pendingBuild && (
                <text x={p.x} y={p.y + 2} textAnchor="middle" fontSize={5} fill="#f0c040">+</text>
              )}
            </g>
          );
        }
        if (p.built === "champ") {
          return (
            <g key={`p${idx}`}>
              <rect x={p.x - 5.5} y={p.y - 4} width={11} height={8} fill="#8a6a45" stroke="#5f482c" strokeWidth={0.4} />
              {[0, 1, 2, 3].map((i) => (
                <line key={i} x1={p.x - 5.5} y1={p.y - 2.8 + i * 2} x2={p.x + 5.5} y2={p.y - 2.8 + i * 2} stroke="#a8804f" strokeWidth={0.35} />
              ))}
              <text x={p.x} y={p.y - 5} textAnchor="middle" fontSize={2.8} fill="#e8d9a0">Champ</text>
            </g>
          );
        }
        return (
          <g key={`p${idx}`}>
            <rect x={p.x - 4} y={p.y - 3.5} width={8} height={7} rx={0.8}
              fill={p.built === "maison" ? "#8a6d3b" : "#6b5a48"} stroke="#3f3626" strokeWidth={0.5} />
            <line x1={p.x - 4} y1={p.y - 1} x2={p.x + 4} y2={p.y - 1} stroke="#5f4d33" strokeWidth={0.4} />
            <text x={p.x} y={p.y + 2.6} textAnchor="middle" fontSize={4}>{BUILDINGS[p.built].icon}</text>
          </g>
        );
      })}

      {/* Gisements : visibles seulement autour du personnage (jamais d'icône sur la carte) */}
      {e.nodes.map((n) => {
        const vis = near(n.x, n.y);
        const dead = n.stock <= 0.5;
        return (
          <g key={n.id} opacity={vis ? (dead ? 0.25 : 1) : 0}>
            <text x={n.x} y={n.y + 2.2} textAnchor="middle" fontSize={n.kind === "bois" ? 5 : 5.4}>{n.icon}</text>
          </g>
        );
      })}

      {ALTARS.map((a) => (
        <g key={a.id} opacity={near(a.x, a.y) ? 1 : 0}>
          <text x={a.x} y={a.y + 3} textAnchor="middle" fontSize={7}>⛩️</text>
          <text x={a.x} y={a.y + 10} textAnchor="middle" fontSize={3.2} fill="#e0c8d8">Autel</text>
        </g>
      ))}

      {e.pictos.map((p) => (
        <g key={p.id}>
          <circle cx={p.x} cy={p.y} r={4.4} fill="none" stroke="#f0c040" strokeWidth={0.6} />
          <text x={p.x} y={p.y + 2.6} textAnchor="middle" fontSize={5}>{p.icon}</text>
        </g>
      ))}

      <g opacity={seen(e.mayor.x, e.mayor.y) ? 1 : 0}>
        <circle cx={e.mayor.x} cy={e.mayor.y} r={2.4} fill="#f0c040" stroke="#5a4a10" strokeWidth={0.5} />
        <text x={e.mayor.x} y={e.mayor.y - 4} textAnchor="middle" fontSize={3.6} fill="#f0c040">Maire</text>
      </g>

      <g opacity={isMayor || seen(e.villager.x, e.villager.y) ? 1 : 0}>
        <circle cx={e.villager.x} cy={e.villager.y} r={2.4} fill="#5ab0f0" stroke="#123a5a" strokeWidth={0.5} />
        <text x={e.villager.x} y={e.villager.y - 4} textAnchor="middle" fontSize={3.6} fill="#5ab0f0">Vous</text>
      </g>

      {e.goblins.map((g) => (
        <g key={g.id} opacity={isMayor || seen(g.x, g.y) ? 1 : 0}>
          <circle cx={g.x} cy={g.y} r={2.2} fill="#d05050" stroke="#5a2020" strokeWidth={0.5} />
          <text x={g.x} y={g.y + 1.8} textAnchor="middle" fontSize={2.6} fill="#fff">G</text>
        </g>
      ))}

    </svg>
  );
}

// ---------- Panneaux villageois ----------

function VillagerStatCard({ e }: { e: Engine }) {
  const v = e.villager;
  const full = invTotal(v.inv) >= CARRY_CAP;
  return (
    <Card title="Villageois">
      <Bar label="Santé" value={v.hp} max={100} color="#e05a5a" />
      <div className="mt-2" />
      <Bar label="Énergie" value={v.energy} max={100} color="#5ab0f0" />
      <div className="mt-2" />
      <Bar label={`Porté sur soi (${Math.floor(invTotal(v.inv))}/${CARRY_CAP})`} value={invTotal(v.inv)} max={CARRY_CAP} color="#7ad07a" />
      <div className="mt-2" />
      <Bar label={`Coffre perso à la mairie (${Math.floor(invTotal(v.chest))}/${CHEST_CAP})`} value={invTotal(v.chest)} max={CHEST_CAP} color="#b8c878" />
      <div className="mt-2 text-xs text-white/80">{v.status}</div>
      {full && <div className="mt-1 text-xs font-semibold text-amber-400">⚠️ Inventaire plein : retournez à la mairie déposer.</div>}
    </Card>
  );
}

function VillagerChestCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  const atTown = dist(v.x, v.y, TOWN.x, TOWN.y) < 5;
  return (
    <Card title={`Coffre personnel (à la mairie) — ${Math.floor(invTotal(v.chest))}/${CHEST_CAP}`}>
      {!atTown && <div className="mb-2 text-[11px] text-white/50">Vous devez être à la mairie pour déposer ou reprendre.</div>}
      {(Object.keys(RES) as ResKey[]).map((k) => (
        <div key={k} className="flex items-center justify-between py-1 text-xs">
          <span style={{ color: RES[k].color }}>{RES[k].label}</span>
          <span className="flex items-center gap-2">
            <span>{Math.floor(v.chest[k])}</span>
            <button className="rounded bg-white/10 px-2.5 py-1.5 text-[10px] active:bg-white/20 disabled:opacity-30"
              disabled={!atTown || v.chest[k] < 1 || invTotal(v.inv) >= CARRY_CAP}
              onClick={() => act("takeChest", k)}>prendre</button>
          </span>
        </div>
      ))}
    </Card>
  );
}

function DepositCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  const atTown = dist(v.x, v.y, TOWN.x, TOWN.y) < 5;
  if (!atTown || invTotal(v.inv) === 0) return null;
  return (
    <Card title="Déposer vos ressources (mairie)" tone="sky">
      <div className="flex flex-col gap-2">
        <button className="rounded-lg bg-emerald-800/70 px-3 py-2.5 text-left text-xs active:bg-emerald-700" onClick={() => act("deposit", "clan")}>
          🏛️ Tout au coffre de clan <span className="text-white/50">(anonyme — sert aux constructions du maire)</span>
        </button>
        <button className="rounded-lg bg-amber-800/70 px-3 py-2.5 text-left text-xs active:bg-amber-700" onClick={() => act("deposit", "perso")}>
          🎒 Tout dans mon coffre personnel
        </button>
      </div>
    </Card>
  );
}

function SkillsCard({ e }: { e: Engine }) {
  const v = e.villager;
  const gatherables: ResKey[] = ["bois", "pierre", "ble", "fer"];
  return (
    <Card title="Compétences de récolte (+4% de vitesse / niveau)">
      {gatherables.map((k) => {
        const lvl = skillLevel(v.xp[k]);
        const prog = (v.xp[k] % XP_PER_LEVEL) / XP_PER_LEVEL;
        return (
          <div key={k} className="mb-2">
            <div className="flex justify-between text-[11px]">
              <span style={{ color: RES[k].color }}>{RES[k].label}</span>
              <span className="text-white/70">niv. {lvl} (+{Math.round(lvl * SKILL_BONUS * 100)}%)</span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded bg-white/10">
              <div className="h-full bg-emerald-500" style={{ width: `${prog * 100}%` }} />
            </div>
          </div>
        );
      })}
      <div className="text-[10px] text-white/40">Plus tard : équipements pour porter plus et récolter plus vite, et arbres de compétences par ressource.</div>
    </Card>
  );
}

function VillagerInvCard({ e }: { e: Engine }) {
  const v = e.villager;
  return (
    <Card title={`Sur moi (${Math.floor(invTotal(v.inv))}/${CARRY_CAP})`}>
      {(Object.keys(RES) as ResKey[]).map((k) => (
        <div key={k} className="flex justify-between py-0.5 text-xs">
          <span style={{ color: RES[k].color }}>{RES[k].label}</span>
          <span>{Math.floor(v.inv[k])}</span>
        </div>
      ))}
      <div className="mt-1 text-xs text-sky-300">Arme : {v.weapon === 0 ? "poings" : v.weapon === 1 ? "gourdin 🏏" : "épée en fer ⚔️"}</div>
      <div className="mt-2 text-xs font-semibold text-fuchsia-300">Premium bloquée (fin de partie) : {v.premiumLocked.toFixed(2)}</div>
    </Card>
  );
}

function ForgeCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  if (dist(v.x, v.y, FORGE.x, FORGE.y) >= 5) return null;
  return (
    <div className="border-t border-white/10 bg-stone-900/80 px-3 py-2">
      <div className="mb-1 text-[11px] font-semibold text-amber-200">🔨 Forge</div>
      <div className="flex flex-wrap gap-2">
        {(Object.keys(CRAFTS) as CraftRecipe[]).map((r) => {
          const c = CRAFTS[r];
          const can = (Object.keys(c.cost) as ResKey[]).every((k) => v.inv[k] >= (c.cost[k] ?? 0)) && !(r === "gourdin" && v.weapon >= 1) && !(r === "epeeFer" && v.weapon === 2);
          return (
            <button key={r} className="rounded-lg bg-stone-600/80 px-2.5 py-1.5 text-[11px] text-white active:bg-stone-500 disabled:opacity-40" disabled={!can} onClick={() => act("craft", r)}>
              {c.label} ({Object.entries(c.cost).map(([k, n]) => `${n} ${RES[k as ResKey].label.toLowerCase()}`)} · {c.minutes} min{c.desc ? ` · ${c.desc}` : ""})
            </button>
          );
        })}
      </div>
    </div>
  );
}

function AltarCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  if (!ALTARS.some((a) => dist(v.x, v.y, a.x, a.y) < 5)) return null;
  const carried = (Object.keys(RES) as ResKey[]).filter((k) => v.inv[k] >= 1);
  return (
    <div className="border-t border-white/10 bg-fuchsia-950/70 px-3 py-2">
      <div className="mb-1 text-[11px] font-semibold text-fuchsia-200">⛩️ Autel des marchands — conversion secrète</div>
      {carried.length === 0 && <div className="text-[11px] text-white/50">Votre sac est vide : rien à convertir.</div>}
      <div className="flex flex-wrap gap-2">
        {carried.map((k) => (
          <button key={k} className="rounded-lg bg-fuchsia-900/70 px-2.5 py-1.5 text-[11px] text-white active:bg-fuchsia-800" onClick={() => act("convert", k)}>
            {RES[k].label} ×{Math.floor(v.inv[k])} → +{(v.inv[k] * PREMIUM_RATE[k]).toFixed(2)} 💎
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Panneaux maire ----------

function MayorStatusCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const m = e.mayor;
  const atAltar = ALTARS.some((a) => dist(m.x, m.y, a.x, a.y) < 5);
  return (
    <Card title="Maire" tone="amber">
      <Bar label="Vie du maire (sa mort = fin de partie)" value={m.hp} max={250} color="#f0c040" />
      <div className="mt-2 text-xs text-white/80">{m.status}</div>
      <div className="mt-1 text-xs font-semibold text-fuchsia-300">Salaire accumulé (bloqué) : {m.premiumLocked.toFixed(2)} 💎</div>
      <div className="mt-1 text-[11px] text-white/50">Le maire ne peut que se promener. Les gisements et les autels ne s'affichent qu'autour de lui : à lui de marquer ses découvertes avec des pictogrammes.</div>
      {atAltar && (
        <div className="mt-2">
          <button className="w-full rounded-lg bg-fuchsia-900/60 px-3 py-2.5 text-xs text-white active:bg-fuchsia-800 disabled:opacity-40"
            disabled={invTotal(m.carried) === 0}
            onClick={() => act("mayorConvert")}>
            ⛩️ Convertir les ressources portées (secret)
          </button>
          {invTotal(m.carried) > 0 && (
            <div className="mt-1 text-[11px] text-fuchsia-300/80">Valeur portée : +{invValue(m.carried).toFixed(2)} 💎</div>
          )}
        </div>
      )}
    </Card>
  );
}

function BuildCard({ e, act, pendingBuild, cancelBuild, selectedParcel, clearParcel }: { e: Engine; act: (a: string, payload?: any) => void; pendingBuild: BuildingId | null; cancelBuild: () => void; selectedParcel: number | null; clearParcel: () => void }) {
  if (e.directive) {
    const def = BUILDINGS[e.directive.bld];
    const rest = Math.max(0, Math.ceil(e.directive.endsAt - e.clock));
    return (
      <Card title="Chantier en cours (1 maximum)">
        <div className="text-xs font-semibold">{def.icon} {def.label}</div>
        <div className="mt-1 text-xs text-white/70">Terminé à {clockLabel(e.directive.endsAt)} ({rest} min de jeu restantes).</div>
      </Card>
    );
  }
  if (pendingBuild) {
    const def = BUILDINGS[pendingBuild];
    return (
      <Card title="Placement du bâtiment" tone="amber">
        <div className="text-xs">Touchez une <b>parcelle libre</b> (cadrillage en pointillés) pour y construire : <b>{def.label}</b>.</div>
        <button className="mt-2 w-full rounded-lg bg-red-900/60 px-3 py-2 text-[11px] text-white active:bg-red-800" onClick={cancelBuild}>Annuler</button>
      </Card>
    );
  }
  if (selectedParcel != null) {
    const p = e.parcels[selectedParcel];
    if (!p || p.built) { clearParcel(); }
    else {
      const buildable = (Object.keys(BUILDINGS) as BuildingId[]).filter((id) =>
        id === "atelier1" ? e.atelierLevel === 0 : id === "atelier2" ? e.atelierLevel === 1 : true
      );
      return (
        <Card title={`Parcelle choisie (${Math.round(p.x)} ; ${Math.round(p.y)})`} tone="amber">
          <div className="mb-2 text-[11px] text-white/50">Que construire ici ? Les ressources sont prises dans le coffre de clan.</div>
          {buildable.map((id) => {
            const def = BUILDINGS[id];
            const can = (Object.keys(def.need) as ResKey[]).every((k) => e.clan[k] >= def.need[k]);
            return (
              <button key={id} disabled={!can}
                className="mb-2 w-full rounded-lg bg-emerald-800/70 px-3 py-3 text-left text-xs text-white active:bg-emerald-700 disabled:opacity-40"
                onClick={() => act("startBuild", { bld: id, parcel: selectedParcel })}>
                {def.icon} {def.label}<br />
                <span className="text-white/60">{(Object.keys(def.need) as ResKey[]).map((k) => `${def.need[k]} ${RES[k].label.toLowerCase()}`).join(" + ")} · {def.buildMin / 60} h de jeu · {def.gain}</span>
              </button>
            );
          })}
          <button className="w-full rounded-lg bg-red-900/60 px-3 py-2 text-[11px] text-white active:bg-red-800" onClick={clearParcel}>Annuler le choix de parcelle</button>
        </Card>
      );
    }
  }
  const buildable = (Object.keys(BUILDINGS) as BuildingId[]).filter((id) =>
    id === "atelier1" ? e.atelierLevel === 0 : id === "atelier2" ? e.atelierLevel === 1 : true
  );
  return (
    <Card title="Construire sur une parcelle (maire)">
      <div className="mb-2 text-[11px] text-white/50">Les ressources sont prises dans le coffre de clan. Choisissez un bâtiment, puis touchez une parcelle libre sur la carte.</div>
      {buildable.map((id) => {
        const def = BUILDINGS[id];
        const can = (Object.keys(def.need) as ResKey[]).every((k) => e.clan[k] >= def.need[k]);
        return (
          <button key={id} disabled={!can}
            className="mb-2 w-full rounded-lg bg-emerald-800/70 px-3 py-3 text-left text-xs text-white active:bg-emerald-700 disabled:opacity-40"
            onClick={() => act("chooseBuild", id)}>
            🏗️ {def.label}<br />
            <span className="text-white/60">{(Object.keys(def.need) as ResKey[]).map((k) => `${def.need[k]} ${RES[k].label.toLowerCase()}`).join(" + ")} · {def.buildMin / 60} h de jeu · {def.gain}</span>
          </button>
        );
      })}
    </Card>
  );
}

function ClanCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const m = e.mayor;
  return (
    <Card title="Coffre de clan (dépôt anonyme, retrait : maire)">
      {(Object.keys(RES) as ResKey[]).map((k) => (
        <div key={k} className="flex items-center justify-between py-1 text-xs">
          <span style={{ color: RES[k].color }}>{RES[k].label}</span>
          <span className="flex items-center gap-2">
            <span>{Math.floor(e.clan[k])}</span>
            <button className="rounded bg-white/10 px-2.5 py-1.5 text-[10px] active:bg-white/20 disabled:opacity-30"
              disabled={e.clan[k] < 1}
              onClick={() => act("withdraw", k)}>prendre</button>
          </span>
        </div>
      ))}
      {invTotal(m.carried) > 0 && (
        <div className="mt-2 border-t border-white/10 pt-2 text-xs">
          <div className="mb-1 font-semibold text-white/70">Porté par le maire</div>
          {(Object.keys(RES) as ResKey[]).filter((k) => m.carried[k] > 0).map((k) => (
            <div key={k} className="flex justify-between py-1">
              <span style={{ color: RES[k].color }}>{RES[k].label}</span>
              <span className="flex items-center gap-2">
                <span>{Math.floor(m.carried[k])}</span>
                <button className="rounded bg-white/10 px-2.5 py-1.5 text-[10px] active:bg-white/20" onClick={() => act("depositBack", k)}>rendre</button>
              </span>
            </div>
          ))}
        </div>
      )}
    </Card>
  );
}

function PictoCard({ e, picto, setPicto }: { e: Engine; picto: string | null; setPicto: (p: string | null) => void }) {
  return (
    <Card title="Pictogrammes (visibles par tous, même dans le brouillard)">
      <div className="flex gap-2">
        {["📍", "⚠️", "⛏️"].map((ic) => (
          <button key={ic}
            className={`flex-1 rounded-lg py-3 text-lg ${picto === ic ? "bg-amber-500 text-black" : "bg-white/10 active:bg-white/20"}`}
            onClick={() => setPicto(picto === ic ? null : ic)}>
            {ic}
          </button>
        ))}
      </div>
      <div className="mt-2 text-[11px] text-white/60">
        {picto ? "Touchez la carte pour placer le pictogramme." : "Choisissez un pictogramme, puis touchez la carte."}
        {e.pictos.length > 0 && ` ${e.pictos.length} en place. Ils s'effacent au bout d'un jour de jeu.`}
      </div>
    </Card>
  );
}

function ChatCard({ e, act, role }: { e: Engine; act: (a: string, payload?: any) => void; role: "maire" | "villageois" }) {
  const [msg, setMsg] = useState("");
  const canSend = role === "maire" || e.clock - e.lastVillagerMsg >= CHAT_COOLDOWN;
  const nextIn = Math.ceil(CHAT_COOLDOWN - (e.clock - e.lastVillagerMsg));
  return (
    <Card title={role === "maire" ? "Chat : le villageois vous écrit en privé" : "Chat privé avec le maire (1 message / heure de jeu)"}>
      <div className="mb-2 max-h-44 overflow-y-auto rounded-lg bg-black/30 p-2">
        {e.chat.map((c) => (
          <div key={c.id} className="mb-1 text-xs">
            <span className={
              c.from === "maire" ? "font-semibold text-amber-300"
                : c.from === "villageois" ? "font-semibold text-sky-300"
                  : "text-emerald-300"
            }>{c.from === "maire" ? "Maire (tous)" : c.from === "villageois" ? role === "maire" ? "Villageois (privé)" : "Vous (privé)" : "Info"} : </span>
            <span className="text-white/85">{c.text}</span>
          </div>
        ))}
      </div>
      <div className="flex gap-2">
        <input
          className="w-full rounded-lg bg-black/40 px-3 py-2.5 text-xs text-white outline-none ring-1 ring-white/10 focus:ring-amber-400/60"
          placeholder={canSend ? (role === "maire" ? "Message à tous les villageois..." : "Signaler une découverte au maire...") : `Disponible dans ${nextIn} min de jeu`}
          value={msg}
          disabled={!canSend}
          onChange={(ev) => setMsg(ev.target.value)}
          onKeyDown={(ev) => { if (ev.key === "Enter" && msg.trim()) { act(role === "maire" ? "mayorMsg" : "villagerMsg", msg.trim()); setMsg(""); } }}
        />
        <button className="rounded-lg bg-amber-600 px-3 py-2.5 text-xs font-semibold active:bg-amber-500 disabled:opacity-40"
          disabled={!canSend || !msg.trim()}
          onClick={() => { if (msg.trim()) { act(role === "maire" ? "mayorMsg" : "villagerMsg", msg.trim()); setMsg(""); } }}>Envoyer</button>
      </div>
    </Card>
  );
}

function LogCard({ e }: { e: Engine }) {
  return (
    <Card title="Journal public (jamais les conversions ni les dépôts)">
      {e.log.length === 0 && <div className="text-xs text-white/40">Rien à signaler.</div>}
      {e.log.map((l) => (
        <div key={l.id} className="py-0.5 text-[11px] text-white/75">
          <span className="text-white/40">[{clockLabel(l.at)}]</span> {l.text}
        </div>
      ))}
    </Card>
  );
}

function EndScreen({ e, onReset }: { e: Engine; onReset: () => void }) {
  const end = e.endState!;
  const victory = end.result === "victory";
  const mayorTotal = e.mayor.premiumLocked + (victory ? VICTORY_BONUS_MAYOR : 0);
  const villagerTotal = e.villager.premiumLocked + (victory ? VICTORY_BONUS_VILLAGER : 0);
  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/85 p-4">
      <div className="w-full max-w-md rounded-xl border border-white/15 bg-stone-900 p-5 text-white shadow-2xl">
        <h2 className={`text-2xl font-bold ${victory ? "text-emerald-400" : "text-red-400"}`}>
          {victory ? "🎉 Le village a survécu !" : "💀 Le village est tombé"}
        </h2>
        <p className="mt-2 text-sm text-white/70">{end.reason}</p>
        <div className="mt-4 rounded-lg bg-white/5 p-4 text-sm">
          <div className="font-semibold text-white/80">Versement de fin de partie</div>
          <div className="mt-2 flex justify-between"><span className="text-amber-300">Maire</span><span>{mayorTotal.toFixed(2)} 💎 {victory && "(dont bonus +50)"}</span></div>
          <div className="mt-1 flex justify-between"><span className="text-sky-300">Villageois</span><span>{villagerTotal.toFixed(2)} 💎 {victory && "(dont bonus +10)"}</span></div>
          <div className="mt-2 text-[11px] text-white/50">Les conversions secrètes restent secrètes même ici : chacun voit seulement son propre total.</div>
        </div>
        <button className="mt-4 w-full rounded-lg bg-emerald-700 px-4 py-3 font-semibold active:bg-emerald-600" onClick={onReset}>Rejouer</button>
      </div>
    </div>
  );
}

// ============================================================
// Application principale (layout mobile vertical)
// ============================================================

function App() {
  const engineRef = useRef<Engine>(newEngine());
  const [, setTick] = useState(0);
  const [role, setRole] = useState<"villageois" | "maire">("villageois");
  const [pendingPicto, setPendingPicto] = useState<string | null>(null);
  const [pendingBuild, setPendingBuild] = useState<BuildingId | null>(null);
  const [selectedParcel, setSelectedParcel] = useState<number | null>(null);
  const [started, setStarted] = useState(false);
  const [modal, setModal] = useState<string | null>(null);

  useEffect(() => {
    const iv = setInterval(() => {
      const e = engineRef.current;
      if (started && !e.endState) {
        tick(e, e.speed * 0.25); // minutes de jeu toutes les 250 ms
      }
      setTick((t) => t + 1);
    }, 250);
    return () => clearInterval(iv);
  }, [started]);

  const e = engineRef.current;
  const ctx = contextAction(e);

  const act = (a: string, payload?: any) => {
    const eng = engineRef.current;
    const v = eng.villager;
    const m = eng.mayor;
    switch (a) {
      case "action": {
        const c = contextAction(eng);
        if (c.kind === "gather") v.task = { kind: "gather", nodeId: c.nodeId };
        else if (c.kind === "depositMenu") {
          setModal("mairie");
          v.status = "Choisissez un dépôt.";
        } else if (c.kind === "rest") v.task = { kind: "rest" };
        else if (c.kind === "craft") actCraft(eng, c.recipe);
        else if (c.kind === "convert") {
          v.premiumLocked += invValue(v.inv);
          v.inv = zeroInv();
          v.status = "Conversion secrète effectuée à l'autel.";
        }
        break;
      }
      case "rest": v.task = { kind: "rest" }; break;
      case "stop": v.task = { kind: "idle" }; break;
      case "craft": actCraft(eng, payload as CraftRecipe); break;
      case "deposit": {
        const mode = payload as "perso" | "clan";
        if (mode === "perso") {
          if (invTotal(v.chest) >= CHEST_CAP) { v.status = "Coffre personnel plein !"; break; }
          (Object.keys(RES) as ResKey[]).forEach((k) => {
            const take = Math.min(Math.floor(v.inv[k]), Math.max(0, CHEST_CAP - invTotal(v.chest)));
            v.chest[k] += take; v.inv[k] -= take;
          });
          v.status = invTotal(v.inv) > 0 ? "Coffre perso plein, une partie reste sur vous !" : "Déposé dans votre coffre personnel.";
        } else {
          (Object.keys(RES) as ResKey[]).forEach((k) => { eng.clan[k] += Math.floor(v.inv[k]); v.inv[k] = 0; });
          v.status = "Déposé au coffre de clan (anonyme).";
        }
        break;
      }
      case "takeChest": {
        const k = payload as ResKey;
        const space = CARRY_CAP - invTotal(v.inv);
        const q = Math.min(Math.floor(v.chest[k]), space);
        if (q > 0) { v.chest[k] -= q; v.inv[k] += q; }
        break;
      }
      case "convert": {
        const k = payload as ResKey;
        const qty = Math.floor(v.inv[k]);
        if (qty > 0) {
          v.premiumLocked += qty * PREMIUM_RATE[k];
          v.inv[k] -= qty;
          v.status = "Conversion secrète effectuée à l'autel.";
        }
        break;
      }
      case "villagerMsg": {
        pushChat(eng, "villageois", payload);
        eng.lastVillagerMsg = eng.clock;
        break;
      }
      case "chooseBuild": {
        setPendingBuild(payload as BuildingId);
        setModal(null);
        break;
      }
      case "startBuild": {
        const { bld, parcel } = payload as { bld: BuildingId; parcel: number };
        if (eng.directive || !eng.parcels[parcel] || eng.parcels[parcel].built) break;
        const def = BUILDINGS[bld];
        const missing = (Object.keys(def.need) as ResKey[]).filter((k) => eng.clan[k] < def.need[k]);
        if (missing.length > 0) {
          m.status = `Il manque au coffre de clan : ${missing.map((k) => `${def.need[k] - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
          break;
        }
        (Object.keys(def.need) as ResKey[]).forEach((k) => { eng.clan[k] -= def.need[k]; });
        eng.directive = { bld, parcel, endsAt: eng.clock + def.buildMin };
        setSelectedParcel(null);
        setModal(null);
        pushChat(eng, "systeme", `🏗️ Chantier lancé : ${def.label} (${def.buildMin / 60} h de jeu).`);
        break;
      }
      case "withdraw": {
        const k = payload as ResKey;
        const q = Math.floor(eng.clan[k]);
        if (q > 0) { eng.clan[k] -= q; m.carried[k] += q; }
        break;
      }
      case "depositBack": {
        const k = payload as ResKey;
        const q = Math.floor(m.carried[k]);
        if (q > 0) { m.carried[k] -= q; eng.clan[k] += q; }
        break;
      }
      case "mayorConvert": {
        const total = invValue(m.carried);
        if (total > 0) {
          m.premiumLocked += total;
          m.carried = zeroInv();
          m.status = "Conversion secrète effectuée à l'autel.";
        }
        break;
      }
      case "mayorMsg": pushChat(eng, "maire", payload); break;
    }
  };

  const actCraft = (eng: Engine, r: CraftRecipe) => {
    const v = eng.villager;
    const c = CRAFTS[r];
    const ok = (Object.keys(c.cost) as ResKey[]).every((k) => v.inv[k] >= (c.cost[k] ?? 0));
    if (!ok) return;
    (Object.keys(c.cost) as ResKey[]).forEach((k) => { v.inv[k] -= c.cost[k] ?? 0; });
    v.task = { kind: "craft", recipe: r, endsAt: eng.clock + c.minutes };
  };

  // Le maire touche une parcelle libre : ouvre le choix de construction pour cette parcelle.
  const tapParcel = (eng: Engine, x: number, y: number): boolean => {
    const idx = eng.parcels.findIndex((p) => !p.built && dist(x, y, p.x, p.y) < 8);
    if (idx < 0) return false;
    setSelectedParcel(idx);
    setModal("ordres");
    eng.mayor.status = "Parcelle choisie : choisissez la construction.";
    return true;
  };

  // Pose le bâtiment en attente sur la parcelle libre visée (vue principale ou Carte).
  const placeBuild = (eng: Engine, x: number, y: number) => {
    if (!pendingBuild) return;
    const m = eng.mayor;
    const idx = eng.parcels.findIndex((p) => !p.built && dist(x, y, p.x, p.y) < 8);
    if (idx < 0) {
      m.status = "Aucune parcelle libre ici — visez les cadrillages en pointillés.";
      return;
    }
    const def = BUILDINGS[pendingBuild];
    const missing = (Object.keys(def.need) as ResKey[]).filter((k) => eng.clan[k] < def.need[k]);
    if (missing.length > 0) {
      m.status = `Il manque au coffre de clan : ${missing.map((k) => `${def.need[k] - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
      return;
    }
    (Object.keys(def.need) as ResKey[]).forEach((k) => { eng.clan[k] -= def.need[k]; });
    eng.directive = { bld: pendingBuild, parcel: idx, endsAt: eng.clock + def.buildMin };
    setPendingBuild(null);
    pushChat(eng, "systeme", `🏗️ Chantier lancé : ${def.label} (${def.buildMin / 60} h de jeu).`);
  };

  // Clics sur la Carte du maire (vue complète) : pictogramme, construction, ou choix de parcelle.
  const carteClick = (x: number, y: number) => {
    const eng = engineRef.current;
    if (pendingBuild) { placeBuild(eng, x, y); return; }
    if (pendingPicto) {
      eng.pictos.push({ id: eng.nextId++, x, y, icon: pendingPicto, expiresAt: eng.clock + PICTO_TTL });
      setPendingPicto(null);
      pushChat(eng, "systeme", "📍 Le maire a placé un pictogramme sur la carte.");
      return;
    }
    tapParcel(eng, x, y);
  };

  const onMapClick = (x: number, y: number) => {
    const eng = engineRef.current;
    if (role === "maire") {
      const m = eng.mayor;
      if (pendingBuild) {
        placeBuild(eng, x, y);
        return;
      }
      if (pendingPicto) {
        eng.pictos.push({ id: eng.nextId++, x, y, icon: pendingPicto, expiresAt: eng.clock + PICTO_TTL });
        setPendingPicto(null);
        pushChat(eng, "systeme", "📍 Le maire a placé un pictogramme sur la carte.");
        return;
      }
      if (tapParcel(eng, x, y)) return;
      m.dest = { x, y };
      m.status = "En promenade...";
    } else {
      const v = eng.villager;
      if (v.hp <= 0) return;
      const g = eng.goblins.find((g) => dist(x, y, g.x, g.y) < 4);
      if (g) { v.task = { kind: "fight", goblinId: g.id }; return; }
      const n = eng.nodes.find((n) => dist(x, y, n.x, n.y) < 3.5 && eng.revealed.has(tileKey(n.x, n.y)));
      const target = n ? { x: n.x, y: n.y } : { x, y };
      const label = n ? n.label : "exploration";
      const raw = findPath(eng.revealed, v.x, v.y, target.x, target.y);
      if (!raw) {
        v.status = "Trop loin : zone inconnue. Explorez case par case.";
        return;
      }
      const pts = smoothPath(eng.revealed, v.x, v.y, target, raw);
      v.task = pts.length > 0 ? { kind: "gotoPath", pts, label } : { kind: "idle" };
      if (pts.length === 0) v.status = "Vous êtes déjà ici.";
    }
  };



  const switchRole = (r: "villageois" | "maire") => { setRole(r); setModal(null); setPendingBuild(null); setPendingPicto(null); setSelectedParcel(null); };

  return (
    <div className="flex h-[100dvh] justify-center bg-black">
      <div className="relative flex h-full w-full max-w-md flex-col bg-[#0e120d] text-white">
        {/* Barre supérieure */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-black/50 px-3 py-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-bold">⚔️ Ready or Not Medieval</div>
            <div className="text-[10px] text-white/60">{clockLabel(e.clock)} · Pop. {2 + e.parcels.filter((p) => p.built === "maison").length * 5} · fin du jour 3 = victoire</div>
          </div>
          <select
            className="rounded-lg bg-white/10 px-2 py-1.5 text-[11px]"
            value={e.speed}
            onChange={(ev) => { e.speed = Number(ev.target.value); }}
          >
            <option value={1}>x1</option>
            <option value={4}>x4</option>
            <option value={10}>x10</option>
          </select>
        </div>

        {/* Sélecteur de rôle (hot-seat) */}
        <div className="flex gap-1 bg-black/30 px-3 py-1.5">
          <button className={`flex-1 rounded-lg py-2 text-xs font-semibold ${role === "villageois" ? "bg-sky-600 text-white" : "bg-white/5 text-white/60"}`} onClick={() => switchRole("villageois")}>🔵 Villageois</button>
          <button className={`flex-1 rounded-lg py-2 text-xs font-semibold ${role === "maire" ? "bg-amber-600 text-white" : "bg-white/5 text-white/60"}`} onClick={() => switchRole("maire")}>🟡 Maire</button>
        </div>

        {/* Carte */}
        <div className="relative min-h-0 flex-1">
          <MapView e={e} role={role} onMapClick={onMapClick} pendingBuild={role === "maire" ? pendingBuild : null} />
          {e.waveState === "warned" && (
            <div className="absolute left-2 right-2 top-2 rounded-lg border border-red-500/60 bg-red-950/90 p-2 text-[11px] font-semibold text-red-200">
              ⚠️ Attaque de gobelins à 20h00 ! Préparez-vous.
            </div>
          )}
          {e.waveState === "active" && (
            <div className="absolute left-2 right-2 top-2 rounded-lg border border-red-500/60 bg-red-950/90 p-2 text-[11px] font-semibold text-red-100">
              🧟 La horde descend de la montagne ! Touchez les gobelins pour les intercepter.
            </div>
          )}
        </div>

        {/* Dock d'action (villageois) / consigne (maire) */}
        <div className="border-t border-white/10 bg-black/60 px-3 py-2">
          {role === "villageois" ? (
            <div className="flex items-stretch gap-2">
              <button
                className={`flex-1 rounded-xl py-4 text-sm font-bold ${ctx.kind === "none" ? "bg-white/10 text-white/40" : "bg-emerald-600 text-white active:bg-emerald-500"}`}
                onClick={() => act("action")}
              >
                {ctx.kind === "none" ? ctx.label : `▶ ${ctx.label}`}
              </button>
              <button className="rounded-xl bg-white/10 px-4 text-sm active:bg-white/20" onClick={() => act("stop")}>✋</button>
              <button className="rounded-xl bg-emerald-800/70 px-4 text-sm active:bg-emerald-700 disabled:opacity-40" disabled={dist(e.villager.x, e.villager.y, TOWN.x, TOWN.y) >= 5} onClick={() => act("rest")}>😴</button>
            </div>
          ) : (
            <div className="flex items-center justify-between px-1 py-1.5 text-[11px] text-white/60">
              <span>{pendingBuild ? "Touchez une parcelle libre pour construire" : pendingPicto ? `Touchez la carte pour placer ${pendingPicto}` : "Touchez une parcelle pointillée pour construire, ou la carte pour marcher"}</span>
              {(pendingPicto || pendingBuild) && <button className="rounded bg-white/10 px-2 py-1 text-white/80" onClick={() => { setPendingPicto(null); setPendingBuild(null); }}>annuler</button>}
            </div>
          )}
        </div>

        {/* Panneaux contextuels (forge, autel) : apparaissent quand on est à côté */}
        {role === "villageois" && <ForgeCard e={e} act={act} />}
        {role === "villageois" && <AltarCard e={e} act={act} />}

        {/* Bandeau de statut compact, toujours visible */}
        {role === "villageois" ? (
          <div className="flex items-center gap-3 border-t border-white/10 bg-black/70 px-3 py-1.5 text-[10px]">
            <span>❤️ {Math.round(e.villager.hp)}</span>
            <span>⚡ {Math.round(e.villager.energy)}</span>
            <span>🎒 {Math.floor(invTotal(e.villager.inv))}/{CARRY_CAP}</span>
            <span>💎 {e.villager.premiumLocked.toFixed(2)}</span>
          </div>
        ) : (
          <div className="flex items-center gap-3 border-t border-white/10 bg-black/70 px-3 py-1.5 text-[10px]">
            <span>❤️ maire {Math.round(e.mayor.hp)}/250</span>
            <span>💎 {e.mayor.premiumLocked.toFixed(2)}</span>
            <span className="truncate text-white/50">{e.mayor.status}</span>
          </div>
        )}

        {/* Navigation bas : boutons qui ouvrent des fenêtres (pas de scroll de page) */}
        <div className="flex border-t border-white/10 bg-[#12160f]">
          {(role === "villageois"
            ? [
              { icon: "🎒", label: "Sac", id: "sac" },
              { icon: "🏦", label: "Mairie", id: "mairie" },
              { icon: "💬", label: "Chat", id: "chat" },
            ]
            : [
              { icon: "👑", label: "Maire", id: "maire" },
              { icon: "📜", label: "Ordres", id: "ordres" },
              { icon: "🏦", label: "Coffre", id: "coffre" },
              { icon: "🗺️", label: "Carte", id: "carte" },
              { icon: "💬", label: "Chat", id: "chat" },
            ]
          ).map((b) => (
            <button key={b.id} className="flex-1 py-2 text-center active:bg-white/10" onClick={() => setModal(b.id)}>
              <div className="text-lg leading-5">{b.icon}</div>
              <div className="text-[9px] text-white/60">{b.label}</div>
            </button>
          ))}
        </div>

        {/* Fenêtres (modales) */}
        {modal === "sac" && (
          <Modal title="🎒 Sac et compétences" onClose={() => setModal(null)}>
            <div className="flex flex-col gap-3">
              <VillagerInvCard e={e} />
              <VillagerStatCard e={e} />
              <SkillsCard e={e} />
            </div>
          </Modal>
        )}
        {modal === "mairie" && (
          <Modal title="🏦 Mairie : dépôts et coffre personnel" onClose={() => setModal(null)}>
            <div className="flex flex-col gap-3">
              <DepositCard e={e} act={act} />
              <VillagerChestCard e={e} act={act} />
            </div>
          </Modal>
        )}
        {modal === "chat" && (
          <Modal title="💬 Chat" onClose={() => setModal(null)}>
            <div className="flex flex-col gap-3">
              <ChatCard e={e} act={act} role={role} />
              <LogCard e={e} />
            </div>
          </Modal>
        )}
        {modal === "maire" && (
          <Modal title="👑 Le maire" onClose={() => setModal(null)}>
            <MayorStatusCard e={e} act={act} />
          </Modal>
        )}
        {modal === "ordres" && (
          <Modal title="📜 Ordres du maire : constructions" onClose={() => setModal(null)}>
            <BuildCard e={e} act={act} pendingBuild={pendingBuild} cancelBuild={() => setPendingBuild(null)} selectedParcel={selectedParcel} clearParcel={() => setSelectedParcel(null)} />
          </Modal>
        )}
        {modal === "coffre" && (
          <Modal title="🏦 Coffre de clan" onClose={() => setModal(null)}>
            <ClanCard e={e} act={act} />
          </Modal>
        )}
        {modal === "carte" && (
          <Modal title="🗺️ Carte du maire : vue complète" onClose={() => setModal(null)}>
            <div className="aspect-square w-full overflow-hidden rounded-lg border border-white/15 bg-black/40">
              <MapView e={e} role="maire" full onMapClick={carteClick} pendingBuild={pendingBuild} />
            </div>
            <div className="mt-1 text-[11px] text-white/50">Touchez la carte pour y placer le pictogramme choisi, ou une parcelle libre pour y construire.</div>
            <div className="mt-2">
              <PictoCard e={e} picto={pendingPicto} setPicto={setPendingPicto} />
            </div>
          </Modal>
        )}

        {/* Écran d'accueil */}
        {!started && (
          <div className="absolute inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/90 p-4">
            <div className="w-full max-w-md rounded-xl border border-white/15 bg-stone-900 p-5 shadow-2xl">
              <h2 className="text-xl font-bold">Maquette mobile : 1 maire + 1 villageois</h2>
              <ul className="mt-3 space-y-2 text-sm text-white/75">
                <li>🗺️ <b>Un vrai terrain</b> : des forêts faites de dizaines d'arbres, une rivière au sud, une montagne au nord-est qui cache la pierre et le fer. Tout s'épuise arbre par arbre (seul le blé repousse).</li>
                <li>👀 <b>Aucune icône de ressource sur la carte</b> : on ne voit les gisements (et les autels) qu'autour de son personnage. C'est le maire qui marque les découvertes avec ses pictogrammes, visibles par tous.</li>
                <li>🧭 <b>Exploration case par case</b> : on ne se déplace qu'à travers les zones découvertes, plus une seule case de frontière par clic. Traverser l'inconnu est impossible ; chaque nouvelle case coûte un vrai voyage.</li>
                <li>📱 <b>Interface</b> : des boutons en bas ouvrent des fenêtres (sac, mairie, ordres, coffre, chat) — tout tient sur l'écran, sans défilement.</li>
                <li>🎒 <b>Petit inventaire</b> : 10 ressources max sur soi. Récoltez, revenez à la mairie, choisissez le dépôt : coffre personnel ou coffre de clan (anonyme, réservé aux constructions du maire).</li>
                <li>🏗️ <b>Parcelles constructibles</b> : autour de la mairie, des parcelles en pointillés attendent les bâtiments. Le maire choisit une construction dans 📜 Ordres (payée avec le coffre de clan), puis touche une parcelle : champ de blé, atelier de bûcheron, maisons qui font grossir le village (Pop.).</li>
                <li>📈 <b>Compétences</b> : chaque récolte fait monter le niveau de la ressource récoltée (+4% de vitesse par niveau).</li>
                <li>⛩️ <b>Trois autels</b> aux directions opposées, que vous découvrez en marchant : convertir vos ressources en premium y est <b>secret</b>... mais marcher vers un autel ressemble à marcher vers un gisement voisin.</li>
                <li>🟡 <b>Maire</b> : même vue que le villageois (brouillard compris), plus l'onglet 🗺️ <b>Carte</b> : la carte complète, où il place ses pictogrammes visibles de tous. Il touche une <b>parcelle en pointillés</b> (sur la carte ou la Carte) pour choisir ce qu'on y construit ; le coffre de clan finance. Il peut aussi marcher jusqu'à un autel...</li>
                <li>🧟 <b>Objectif</b> : survivre jusqu'à la fin du jour 3. La horde descend de la montagne le jour 2 à 20h00. Si le maire meurt, tout le monde perd.</li>
              </ul>
              <button className="mt-5 w-full rounded-lg bg-emerald-700 px-4 py-3 font-semibold active:bg-emerald-600" onClick={() => setStarted(true)}>
                Commencer
              </button>
            </div>
          </div>
        )}

        {e.endState && <EndScreen e={e} onReset={() => { engineRef.current = newEngine(); setStarted(false); }} />}
      </div>
    </div>
  );
}

// ============================================================
// Lancement (signalé à l'écran de chargement)
// ============================================================

if (window.__ronmStage) window.__ronmStage(95, "Lancement du village…");
ReactDOM.createRoot(document.getElementById("root")).render(React.createElement(App));
if (window.__ronmReady) window.__ronmReady();
