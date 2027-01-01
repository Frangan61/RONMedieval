
const { useState, useEffect, useRef } = React;

// ============================================================
// Constantes de jeu (valeurs compressées pour la maquette)
// ============================================================

type ResKey = "bois" | "pierre" | "ble" | "fer" | "lingotFer";

const RES: Record<ResKey, { label: string; color: string }> = {
  bois: { label: "Bois", color: "#a3702f" },
  pierre: { label: "Pierre", color: "#9aa3ad" },
  ble: { label: "Pain", color: "#d9b53c" },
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

// Génération déterministe : essaims de petits gisements (une forêt = plein d'arbres).
// Carte étoffée : les ressources couvrent tout le territoire (forêts à l'ouest, au
// nord, à l'est et au sud, montagne de pierre au nord-est et affleurements
// ailleurs, veines de fer profondes, provisions de pain). RIEN ne repousse : quand
// une zone est épuisée, il faut aller plus loin — et les gisements lointains
// sont plus riches (stock multiplié par la distance à la mairie).
function genNodes(): ResourceNode[] {
  let seed = 42;
  const rnd = () => { seed = (seed * 9301 + 49297) % 233280; return seed / 233280; };
  const nodes: ResourceNode[] = [];
  const meta: Record<NodeKind, { label: string; icon: string; min: number; max: number }> = {
    bois: { label: "Arbre", icon: "🌲", min: 14, max: 26 },
    pierre: { label: "Rocher de pierre", icon: "🪨", min: 16, max: 28 },
    fer: { label: "Filon de fer", icon: "⚙️", min: 12, max: 20 },
    ble: { label: "Blé sauvage", icon: "🌾", min: 14, max: 24 }, // récolté puis porté comme pain
  };
  const cluster = (kind: NodeKind, cx: number, cy: number, r: number, count: number) => {
    for (let i = 0; i < count; i++) {
      const a = rnd() * Math.PI * 2;
      const rr = Math.sqrt(rnd()) * r;
      const x = Math.max(1, Math.min(479, cx + Math.cos(a) * rr));
      const y = Math.max(1, Math.min(479, cy + Math.sin(a) * rr * 0.9));
      if (Math.hypot(x - TOWN.x, y - TOWN.y) < 44) continue; // abords de la mairie dégagés
      const far = 1 + Math.hypot(x - TOWN.x, y - TOWN.y) / 320; // plus loin = plus riche
      const stock = Math.round((meta[kind].min + Math.floor(rnd() * (meta[kind].max - meta[kind].min))) * far);
      nodes.push({
        id: `${kind}-${nodes.length}`, label: meta[kind].label, kind, x, y,
        stock, maxStock: stock, icon: meta[kind].icon, regen: 0, // aucune repousse
      });
    }
  };
  // Forêts : ouest et sud (historiques), plus est, sud-est, nord-ouest, bosquets proches
  cluster("bois", 72, 144, 63, 64);
  cluster("bois", 135, 402, 42, 30);
  cluster("bois", 231, 48, 33, 24);
  cluster("bois", 420, 300, 40, 28);
  cluster("bois", 380, 440, 36, 22);
  cluster("bois", 40, 30, 30, 14);
  cluster("bois", 250, 430, 30, 14);
  cluster("bois", 300, 180, 22, 10);
  cluster("bois", 150, 260, 26, 12);
  cluster("bois", 50, 260, 20, 8);
  cluster("bois", 350, 210, 16, 6);
  // Montagne nord-est : pierre ; affleurements rocheux ailleurs
  // Chaque ressource existe en 3 couronnes : proche du village, intermédiaire, lointaine.
  cluster("pierre", 315, 170, 14, 6); // proche (~100 de la mairie)
  cluster("pierre", 384, 66, 33, 20);
  cluster("pierre", 441, 144, 24, 15);
  cluster("pierre", 330, 380, 26, 14);
  cluster("pierre", 60, 330, 22, 10);
  cluster("pierre", 200, 90, 18, 8);
  cluster("pierre", 470, 240, 20, 10);
  cluster("pierre", 150, 30, 18, 8);
  // Fer : veines profondes de la montagne + filons isolés
  cluster("fer", 295, 190, 9, 3); // petit filon proche du village (~75 de la mairie)
  cluster("fer", 456, 48, 18, 10);
  cluster("fer", 354, 135, 15, 8);
  cluster("fer", 39, 432, 9, 5);
  cluster("fer", 460, 330, 14, 6);
  cluster("fer", 250, 460, 14, 5);
  cluster("fer", 480, 470, 12, 5);
  // Blés sauvages (portés comme pain) : nourriture immédiate, avant (et avec) le champ du village
  cluster("ble", 110, 80, 22, 10);
  cluster("ble", 300, 340, 22, 10);
  cluster("ble", 70, 460, 16, 6);
  cluster("ble", 210, 330, 16, 6);
  return nodes;
}

// Trois autels des marchands à des distances croissantes de la mairie :
// un proche du village, un à mi-distance, un au plus loin (conversion en premium).
const ALTARS = [
  { id: "a1", x: 165, y: 200 },  // proche (~85 de la mairie)
  { id: "a2", x: 330, y: 355 },  // à mi-distance (~145)
  { id: "a3", x: 462, y: 318 },  // au plus loin (~235)
];

const TOWN = { x: 240, y: 240 };
// La forge n'est plus fixe : c'est un bâtiment que le maire construit, puis
// dans lequel il débloque les recettes une par une (voir UNLOCK_COST).
// Campements gobelins : chaque vague installe 3 camps dans des zones connues
// (montagne nord-est, mais aussi pourtour de la carte selon les vagues).
const CAMP_ZONES = [
  { x: 452, y: 96 }, { x: 478, y: 152 }, { x: 414, y: 148 },
  { x: 60, y: 60 }, { x: 30, y: 390 }, { x: 450, y: 420 },
  { x: 240, y: 18 }, { x: 18, y: 120 },
];

// Zone du village : cercle de 14 cases de diamètre (rayon 70) autour de la mairie.
// Les bâtiments "villageois" doivent y être placés ; d'autres peuvent sortir de l'enceinte.
const VILLAGE_R = 70;
const INSIDE_VILLAGE: Set<string> = new Set(["maison", "champ", "taverne1", "taverne2", "forge"]);

// Muraille : cercle autour du village, 4 portes (nord, est, sud, ouest).
const GATE_HALF_DEG = 5; // demi-largeur d'une porte, en degrés d'arc
function arcPath(a1Deg: number, a2Deg: number): string {
  const D = Math.PI / 180;
  const p = (a: number) => ({ x: TOWN.x + VILLAGE_R * Math.cos(a), y: TOWN.y + VILLAGE_R * Math.sin(a) });
  const s = p(a1Deg * D), e = p(a2Deg * D);
  return `M ${s.x.toFixed(1)} ${s.y.toFixed(1)} A ${VILLAGE_R} ${VILLAGE_R} 0 0 1 ${e.x.toFixed(1)} ${e.y.toFixed(1)}`;
}
const WALL_ARCS = [
  arcPath(-90 + GATE_HALF_DEG, -GATE_HALF_DEG),   // nord-est, entre les portes N et E
  arcPath(GATE_HALF_DEG, 90 - GATE_HALF_DEG),     // sud-est, entre les portes E et S
  arcPath(90 + GATE_HALF_DEG, 180 - GATE_HALF_DEG), // sud-ouest, entre les portes S et O
  arcPath(180 + GATE_HALF_DEG, 270 - GATE_HALF_DEG), // nord-ouest, entre les portes O et N
];

// 4 tronçons de muraille DISTINCTS (nord-est, sud-est, sud-ouest, nord-ouest),
// chacun constructible, réparable et améliorable séparément. Les portes
// (N, E, S, O) sont les seuls passages pour les habitants ; la horde peut
// aussi casser un tronçon pour entrer.
type WallSegId = "NE" | "SE" | "SO" | "NO";
const WALL_SEGS: { id: WallSegId; name: string; icon: string; mid: number }[] = [
  { id: "NE", name: "Nord-Est", icon: "↗️", mid: -45 },
  { id: "SE", name: "Sud-Est", icon: "↘️", mid: 45 },
  { id: "SO", name: "Sud-Ouest", icon: "↙️", mid: 135 },
  { id: "NO", name: "Nord-Ouest", icon: "↖️", mid: -135 },
];
const WALL_ARC_INDEX: Record<WallSegId, number> = { NE: 0, SE: 1, SO: 2, NO: 3 };
const WALL_MAX_HP = [150, 300];  // points de structure par niveau de tronçon
const WALL_UPG_NEED: Partial<Record<ResKey, number>> = { pierre: 120, bois: 30 }; // renfort niveau 2
const WALL_UPG_MIN = 180;        // durée du renfort (minutes de jeu)
const GOB_WALL_DPS = 2;          // dégâts d'un gobelin sur un tronçon, par minute de jeu
const GATE_DEGS = [-90, 0, 90, 180]; // portes N, E, S, O
function wallSegOfAngle(deg: number): WallSegId {
  if (deg >= -90 && deg < 0) return "NE";
  if (deg >= 0 && deg < 90) return "SE";
  if (deg >= 90) return "SO";
  return "NO";
}
function atGate(deg: number): boolean {
  return GATE_DEGS.some((g) => {
    let d = Math.abs(deg - g) % 360;
    if (d > 180) d = 360 - d;
    return d < GATE_HALF_DEG;
  });
}
function gatePoint(deg: number): { x: number; y: number } {
  const D = Math.PI / 180;
  return { x: TOWN.x + VILLAGE_R * Math.cos(deg * D), y: TOWN.y + VILLAGE_R * Math.sin(deg * D) };
}
function wallSegLabel(id: WallSegId): string { return WALL_SEGS.find((s) => s.id === id)?.name ?? id; }

// Tours de guet : 4 emplacements PRÉDÉFINIS par tronçon (2 aux extrémités,
// côté portes, et 2 répartis équitablement sur l'arc). Une tour tire des
// flèches sur les gobelins pendant l'attaque ; le maire la construit puis la
// renforce (portée, dégâts, cadence). Indices : [niv1, niv2, niv3].
const TOWER_RANGE = [45, 60, 75];        // portée de tir (unités de carte)
const TOWER_DMG = [8, 14, 22];           // dégâts par flèche
const TOWER_INTERVAL = [5, 3.5, 2.5];    // minutes de jeu entre deux flèches
const TOWER_NEED: Partial<Record<ResKey, number>>[] = [
  { bois: 60, pierre: 40 },   // construire (niv. 1)
  { bois: 60, pierre: 80 },   // renforcer (niv. 2)
  { bois: 120, pierre: 140 }, // renforcer (niv. 3)
];
const TOWER_MIN = [120, 180, 240];       // durées de chantier (minutes de jeu)
const TOWER_FRACTIONS = [0, 1 / 3, 2 / 3, 1];
const TOWER_SLOTS: { id: string; seg: WallSegId; angle: number; name: string }[] = (() => {
  const ranges: Record<WallSegId, [number, number, string, string]> = {
    NE: [-90, 0, "N", "E"],
    SE: [0, 90, "E", "S"],
    SO: [90, 180, "S", "O"],
    NO: [-180, -90, "O", "N"],
  };
  const out: { id: string; seg: WallSegId; angle: number; name: string }[] = [];
  for (const seg of WALL_SEGS) {
    const [ga, gb, na, nb] = ranges[seg.id];
    const a1 = ga + GATE_HALF_DEG, a2 = gb - GATE_HALF_DEG;
    TOWER_FRACTIONS.forEach((f, i) => {
      out.push({
        id: `${seg.id}-${i}`, seg: seg.id, angle: a1 + (a2 - a1) * f,
        name: i === 0 ? `côté porte ${na}` : i === 3 ? `côté porte ${nb}` : i === 1 ? "tiers d'arc" : "deux tiers d'arc",
      });
    });
  }
  return out;
})();
function slotPoint(slot: { angle: number }): { x: number; y: number } { return gatePoint(slot.angle); }
function towerSlotLabel(id: string): string {
  const s = TOWER_SLOTS.find((x) => x.id === id);
  return s ? `Tour ${s.seg} · ${s.name}` : "Tour de guet";
}

// Terrain : montagne (nord-est) et rivière (traverse le sud)
// Formes du terrain (servent à classifier les cases : voir TERRAIN plus bas).
// Montagne : polygone nord-est. Rivière : 3 courbes de Bézier traversant le sud.

const CARRY_CAP = 10;   // ce que le personnage porte sur lui
const CHEST_CAP = 120;  // coffre personnel, à la mairie
const SPEED_WALK = 24;      // unités / heure de jeu (carte 480 : traverser prend ~20 h de jeu)
const RAID_SPEED = 60;      // éclaireurs voleurs : très rapides (ils dépassent le villageois qui marche)
const ENERGY_WORK = 15;     // /h en récolte
const ENERGY_TRAVEL = 1.5;  // /h en déplacement : très économe, traverser toute la carte (~40 h aller-retour) coûte ~60 énergie
const REST_RATE_TOWN = 0.0093;   // mairie : gratuit mais TRÈS lent (~3 h réelles à x1 pour 100 énergie)
const REST_RATE_TAVERNE = [0, 1.2, 2]; // énergie regagnée / min selon le niveau de taverne (0 = pas de taverne)
const REST_BLE_PER_ENERGY = 0.1; // repos à la taverne : 1 pain par 10 points d'énergie (mairie gratuite)
const EAT_ENERGY = 20;      // manger un pain de son inventaire redonne 20 d'énergie
// Champ du village : aucune repousse automatique. Quand il est épuisé, le maire
// paie un ressemage avec le coffre de clan pour le remplir à nouveau.
const FIELD_RESEED_COST = 20;    // pains payés par le coffre de clan
const FIELD_RESEED_MIN = 45;     // durée du ressemage (moins qu'un chantier)
// Vagues récurrentes : la première le jour 2 (annonce à 14h, attaque à 20h),
// puis une vague tous les 3 jours, de plus en plus nombreuse et coriace.
const WAVE_FIRST_DAY = 2;
const WAVE_EVERY_DAYS = 3;
const WAVE_WARN_H = 14;
const WAVE_START_H = 20;
// Tribut : avant une attaque, le maire peut payer pour que la vague fasse demi-tour.
// Le prix grimpe à chaque vague : c'est un report, pas une solution.
const TRIBUTE_BASE = { ble: 20, pierre: 15 };
const TRIBUTE_STEP = { ble: 15, pierre: 10 };
function tributeCost(n: number) {
  return { ble: TRIBUTE_BASE.ble + TRIBUTE_STEP.ble * n, pierre: TRIBUTE_BASE.pierre + TRIBUTE_STEP.pierre * n };
}

// ============================================================
// Donjons : ils « sortent de terre » à des dates fixes (annoncés au chat),
// salles de monstres + boss, puis s'enfoncent au bout de 4 jours.
// Le boss garde un équipement UNIQUE (effet permanent, un seul exemplaire).
// ============================================================
const DUNGEON_ROOMS = 3;
const DUNGEON_MOB_HP = [30, 45, 60];
const DUNGEON_BOSS_HP = 140;
const DUNGEON_MOB_DPS = 5;   // dégâts/heure infligés au villageois (salles)
const DUNGEON_BOSS_DPS = 11; // dégâts/heure infligés par le boss
const DUNGEON_DURATION_MIN = 4 * 1440;
const DUNGEON_DEFS = [
  { minDay: 4, maxDay: 8, name: "Tertre des Ombres", boss: "Chef de guerre Gobz", x: 120, y: 90, loot: "crocRoi", desc: "Une butte moussue s'est soulevée : une entrée béante descend sous terre." },
  { minDay: 11, maxDay: 15, name: "Crypte Oubliée", boss: "Nécromant Grib", x: 400, y: 400, loot: "bottes", desc: "Une crypte ancienne a jailli du sol ; l'air glacial en sort en souffles." },
  { minDay: 18, maxDay: 22, name: "Antre du Ver de Pierre", boss: "Ver de Pierre ancien", x: 70, y: 380, loot: "sac", desc: "Le sol s'est fendu : un tunnel gigantesque plonge vers des galeries." },
];
const ARTIFACTS: Record<string, { icon: string; label: string; desc: string }> = {
  crocRoi: { icon: "🗡️", label: "Croc du Roi gobelin", desc: "Dégâts x7 au lieu de x4,5 (remplace l'épée en fer)" },
  bottes: { icon: "🥾", label: "Bottes du coureur", desc: "La marche coûte moitié moins d'énergie" },
  sac: { icon: "🧳", label: "Sac sans fond", desc: "Portage +6 (16 au lieu de 10)" },
};
type Dungeon = {
  idx: number; x: number; y: number;
  spawnedAt: number; expiresAt: number;
  progress: number; // salles vaincues ; DUNGEON_ROOMS = au boss ; DUNGEON_ROOMS+1 = boss vaincu
  roomHp: number; bossHp: number; lootTaken: boolean;
};
// Événements quotidiens : un tirage à 8h00 change la journée.
const DAY_EVENTS: { id: string; label: string; desc: string; weight: number }[] = [
  { id: "calme", label: "☀️ Journée calme", desc: "Rien à signaler aujourd'hui.", weight: 3 },
  { id: "pluie", label: "🌧️ Pluie", desc: "Récolte deux fois plus lente aujourd'hui.", weight: 2 },
  { id: "fertile", label: "🌾 Journée fertile", desc: "Récolte 50% plus rapide aujourd'hui.", weight: 2 },
  { id: "marche", label: "🛒 Marché exceptionnel", desc: "Les conversions aux autels rapportent double aujourd'hui.", weight: 1 },
  { id: "tournee", label: "🍺 Tournée générale", desc: "La taverne est gratuite aujourd'hui.", weight: 1 },
];
function rollDayEvent(): string {
  const total = DAY_EVENTS.reduce((a, ev) => a + ev.weight, 0);
  let r = Math.random() * total;
  for (const ev of DAY_EVENTS) { r -= ev.weight; if (r < 0) return ev.id; }
  return "calme";
}
const VICTORY_AT = 30 * 1440;       // une partie parfaite dure un mois
function waveIndexAt(clock: number): number {
  const day = Math.floor(clock / 1440) + 1;
  if (day < WAVE_FIRST_DAY) return -1;
  return Math.floor((day - WAVE_FIRST_DAY) / WAVE_EVERY_DAYS);
}
function campsForWave(n: number) {
  return [0, 1, 2].map((i) => {
    const z = CAMP_ZONES[(n * 2 + i) % CAMP_ZONES.length];
    return { id: `z${i}`, x: z.x, y: z.y };
  });
}
function campSize(n: number, ci: number): number { return [3, 2, 2][ci] + n; }
const MAYOR_PAY_PER_DAY = 5;
const VICTORY_BONUS_MAYOR = 50;
const VICTORY_BONUS_VILLAGER = 10;
const PICTO_TTL = 1440;
const CHAT_COOLDOWN = 60;
const REVEAL_RADIUS = 13;
// ===== TEST (à retirer avant la mise en production) : le maire voit toute la
// carte et tous les gisements, sans exploration. Passez à false pour retrouver
// le brouillard normal. Le villageois, lui, explore toujours case par case. =====
const TEST_MAYOR_SEES_ALL = true;
const LOCAL_SIGHT = 20; // on ne voit les gisements et autels qu'autour de son personnage (aucune icône sur la carte)

type BuildingId = "champ" | "atelier1" | "atelier2" | "maison" | "taverne1" | "taverne2" | "forge"
  | "murailleNE" | "murailleSE" | "murailleSO" | "murailleNO";

const BUILDINGS: Record<BuildingId, { label: string; icon: string; need: Record<string, number>; buildMin: number; gain: string }> = {
  champ: { label: "Champ de blé", icon: "🌾", need: { bois: 60, ble: 20 }, buildMin: 240, gain: "Nourriture (pain) : 150 pains, puis le maire le resseme pour 20 pains (45 min)" },
  atelier1: { label: "Atelier de bûcheron (niv. 1)", icon: "🪓", need: { bois: 100, pierre: 40 }, buildMin: 120, gain: "+25% de récolte de bois" },
  atelier2: { label: "Atelier de bûcheron (niv. 2)", icon: "🪓", need: { bois: 220, pierre: 120 }, buildMin: 240, gain: "+55% de récolte de bois (remplace le niv. 1)" },
  maison: { label: "Maison", icon: "🏠", need: { bois: 30, pierre: 10 }, buildMin: 90, gain: "+5 habitants : le village grandit" },
  taverne1: { label: "Taverne (niv. 1)", icon: "🍺", need: { bois: 80, pierre: 30 }, buildMin: 180, gain: "Repos à la taverne : ~2× plus d'énergie qu'à la mairie" },
  taverne2: { label: "Taverne (niv. 2)", icon: "🍺", need: { bois: 160, pierre: 80 }, buildMin: 240, gain: "Repos à la taverne : ~4× plus d'énergie qu'à la mairie" },
  murailleNE: { label: "Muraille Nord-Est", icon: "🧱", need: { pierre: 80, bois: 15 }, buildMin: 120, gain: "Bloque le passage : on ne traverse que par les portes (N, E, S, O). Les gobelins peuvent casser le tronçon ; le maire le répare ou le renforce" },
  murailleSE: { label: "Muraille Sud-Est", icon: "🧱", need: { pierre: 80, bois: 15 }, buildMin: 120, gain: "Bloque le passage : on ne traverse que par les portes (N, E, S, O). Les gobelins peuvent casser le tronçon ; le maire le répare ou le renforce" },
  murailleSO: { label: "Muraille Sud-Ouest", icon: "🧱", need: { pierre: 80, bois: 15 }, buildMin: 120, gain: "Bloque le passage : on ne traverse que par les portes (N, E, S, O). Les gobelins peuvent casser le tronçon ; le maire le répare ou le renforce" },
  murailleNO: { label: "Muraille Nord-Ouest", icon: "🧱", need: { pierre: 80, bois: 15 }, buildMin: 120, gain: "Bloque le passage : on ne traverse que par les portes (N, E, S, O). Les gobelins peuvent casser le tronçon ; le maire le répare ou le renforce" },
  forge: { label: "Forge", icon: "🔨", need: { bois: 60, pierre: 80 }, buildMin: 180, gain: "Permet de forger : le maire y débloque ensuite les recettes, une par une" },
};

// Déblocage des recettes : le maire paie avec le coffre de clan, une fois la forge construite.
const UNLOCK_COST: Record<CraftRecipe, Partial<Record<ResKey, number>>> = {
  gourdin: { bois: 15 },
  lingotFer: { pierre: 30 },
  epeeFer: { pierre: 50, fer: 5 },
};

// La recherche d'une recette prend du temps en plus de son coût : le maire
// lance la recherche, elle s'achève plus tard (et débloque la recette).
const RESEARCH_MIN: Record<CraftRecipe, number> = { gourdin: 60, lingotFer: 120, epeeFer: 240 };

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
  | { kind: "fight"; goblinId: string }
  | { kind: "fightRaid"; raidId: string }
  | { kind: "dungeonFight" };

type Inv = Record<ResKey, number>;

type Goblin = { id: string; x: number; y: number; hp: number };
// Éclaireurs gobelins : entre les vagues, ils tentent de voler le coffre de clan.
type Raider = {
  id: string; x: number; y: number; hp: number;
  phase: "aller" | "vol" | "fuite" | "gone";
  homeX: number; homeY: number;    // point de fuite (bord de la carte)
  stealUntil: number;
  loot: { k: ResKey; q: number }[]; // butin rendu si l'éclaireur est intercepté
};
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
    premiumLocked: number; downUntil: number; downSince: number; buffPower: number; buffGuard: number; lastHitAt: number; status: string;
  };
  mayor: {
    x: number; y: number; hp: number;
    premiumLocked: number; paidDays: number; status: string;
  };
  nodes: ResourceNode[];
  clan: Inv;
  atelierLevel: number;
  taverneLevel: number;
  fieldReseedAt: number; // ressemage du champ en cours (fin en minutes de jeu ; 0 = aucun)
  directive: null | { bld?: BuildingId; towerSlot?: string; towerLvl?: number; x: number; y: number; endsAt: number; upg?: boolean };
  builds: { bld: BuildingId; x: number; y: number; hp?: number; lvl?: number }[];
  towers: { slot: string; lvl: number; lastShotAt: number; targetId: string | null }[];
  research: null | { recipe: CraftRecipe; endsAt: number };
  plan: BuildingId[];
  order: null | { text: string; at: number };
  unlocked: CraftRecipe[];
  pictos: Picto[];
  chat: ChatMsg[];
  lastVillagerMsg: number;
  goblins: Goblin[];
  raiders: Raider[];
  raidDay: number;      // dernier jour où un raid d'éclaireurs a été tiré
  dungeon: Dungeon | null; // donjon actuellement sorti de terre (null = aucun)
  dungeonIdx: number;      // nombre de donjons déjà apparus
  dungeonAt: number;       // heure de jeu d'apparition du prochain donjon (jour tiré au hasard dans sa fenêtre)
  artifacts: string[];     // équipements uniques obtenus (ids dans ARTIFACTS)
  dayEventId: string;   // événement du jour (id dans DAY_EVENTS)
  dayEventDay: number;  // jour de l'événement courant
  camps: { id: string; x: number; y: number }[];
  waveIdx: number;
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
  // Le village est connu dès le départ (mairie, forge, alentours)
  for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) {
    if (Math.hypot(i * 10 + 5 - TOWN.x, j * 10 + 5 - TOWN.y) < 32) revealed.add(`${i},${j}`);
  }

  const clan = zeroInv();
  clan.ble = 20; // semences de départ, pour le futur champ
  // ===== TEST (à retirer avant la mise en production) : 500 de chaque ressource =====
  (Object.keys(RES) as ResKey[]).forEach((k) => { clan[k] += 500; });
  const testChest = zeroInv();
  (Object.keys(RES) as ResKey[]).forEach((k) => { testChest[k] += 500; });
  // ===== FIN TEST =====
  return {
    clock: 8 * 60,
    speed: 4,
    villager: {
      x: TOWN.x, y: TOWN.y - 4, hp: 100, energy: 100,
      inv: zeroInv(), chest: testChest, // TEST : coffre perso prérempli (à retirer)
      xp: { bois: 0, pierre: 0, ble: 0, fer: 0, lingotFer: 0 },
      task: { kind: "idle" }, weapon: 0,
      premiumLocked: 0, downUntil: 0, downSince: 0, buffPower: 0, buffGuard: 0, lastHitAt: -99, status: "Prêt. Touchez la carte pour marcher, puis ACTION.",
    },
    mayor: {
      x: TOWN.x, y: TOWN.y + 4, hp: 250,
      premiumLocked: 0, paidDays: 0, status: "À la mairie : il dirige, construit et finance.",
    },
    nodes: genNodes(),
    clan,
    atelierLevel: 0,
    taverneLevel: 0,
    fieldReseedAt: 0,
    directive: null,
    builds: [],
    towers: [],
    research: null,
    plan: [],
    order: null,
    unlocked: [],
    pictos: [],
    chat: [{
      id: 1, from: "systeme", at: 8 * 60,
      text: "Bienvenue ! Vous ne portez que 10 ressources : récoltez, revenez à la mairie, déposez au coffre perso ou au coffre de clan (anonyme, jamais repris). La montagne (nord-est) cache la pierre et le fer. Le maire construit librement dans l'enceinte du village (maisons, champ, taverne, forge) ou un peu plus loin (atelier), peut bâtir la muraille en 4 tronçons (passage uniquement par les portes N, E, S, O ; les gobelins peuvent les casser, le maire les répare et y construit des tours de guet), et lance la recherche des recettes de forge (coût + temps) une par une. Objectif : tenir 30 jours. La horde attaquera le jour 2 à 20h00, puis toutes les 3 jours, de plus en plus forte. Rien ne repousse : ni les gisements, ni le champ (le maire peut le ressemer pour 20 pains quand il est épuisé). Se reposer à la mairie est gratuit mais très lent (~3 h réelles à x1) ; la taverne est bien plus rapide mais coûte du pain (1 pain pour 10 énergie). Marcher coûte très peu d'énergie ; mangez un pain (bouton 🍞, même en marchant) pour +20 énergie. Les zones épuisées : partez chercher plus loin (les gisements lointains sont plus riches). Des donjons sortent parfois de terre : leur boss garde un équipement unique.",
    }],
    lastVillagerMsg: -9999,
    goblins: [],
    raiders: [],
    raidDay: 1,
    dungeon: null,
    dungeonIdx: 0,
    dungeonAt: (3 + Math.floor(Math.random() * 5)) * 1440 + 8 * 60, // 1er donjon : un jour entre le 4 et le 8, à 8h00
    artifacts: [],
    dayEventId: "calme",
    dayEventDay: 1,
    camps: [],
    waveIdx: -1,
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
// Équipements uniques (donjons) : effets permanents une fois obtenus.
const attackDps = (e: Engine) => {
  const base = e.villager.weapon === 2 && e.artifacts.includes("crocRoi") ? 70 : dpsOf(e.villager.weapon);
  return base * (e.villager.buffPower > e.clock ? 3 : 1); // Coup puissant : dégâts x3
};
const guardMul = (e: Engine) => (e.villager.buffGuard > e.clock ? 0.5 : 1); // Parade : dégâts subis ÷2
const carryCap = (e: Engine) => CARRY_CAP + (e.artifacts.includes("sac") ? 6 : 0);
const travelDrain = (e: Engine) => (ENERGY_TRAVEL / 60) * (e.artifacts.includes("bottes") ? 0.5 : 1);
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
    case "fightRaid": return "Poursuite d'un éclaireur !";
    case "dungeonFight": return "Exploration du donjon !";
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

  // Aucune repousse automatique, même pour le champ. Quand le maire a lancé
  // un ressemage, le champ se remplit à la fin du délai.
  if (e.fieldReseedAt > 0 && e.clock >= e.fieldReseedAt) {
    const champ = e.builds.find((b) => b.bld === "champ");
    const n = champ ? e.nodes.find((n) => n.kind === "ble" && n.x === champ.x && n.y === champ.y) : null;
    if (n) n.stock = n.maxStock;
    e.fieldReseedAt = 0;
    pushLog(e, "🌱 Le champ ressemé est à nouveau plein : la récolte peut reprendre.");
  }

  // Événement du jour : tiré à 8h00 (le jour 1 reste calme).
  const dayNow = Math.floor(e.clock / 1440) + 1;
  if (e.dayEventDay < dayNow && e.clock % 1440 >= 8 * 60) {
    e.dayEventDay = dayNow;
    e.dayEventId = rollDayEvent();
    const ev = DAY_EVENTS.find((ev) => ev.id === e.dayEventId)!;
    pushLog(e, `${ev.label} : ${ev.desc}`);
    pushChat(e, "systeme", `📅 Jour ${dayNow} — ${ev.label} : ${ev.desc}`);
  }

  // Éclaireurs gobelins : hors attaque, ils surgissent du bord de la carte et
  // tentent de voler le coffre de clan. Le villageois peut les intercepter.
  if (e.waveState !== "active" && e.raidDay < dayNow && e.clock % 1440 >= 9 * 60) {
    e.raidDay = dayNow;
    if (Math.random() < 0.65) {
      const edge = Math.floor(Math.random() * 4);
      const off = 8 + Math.random() * 30;
      const hx = edge === 0 ? off : edge === 1 ? 480 - off : edge === 2 ? 240 + (Math.random() * 160 - 80) : off;
      const hy = edge === 0 ? 8 + Math.random() * 40 : edge === 1 ? 240 + (Math.random() * 160 - 80) : edge === 2 ? 8 + Math.random() * 30 : 480 - off;
      const count = Math.random() < 0.35 ? 2 : 1;
      for (let i = 0; i < count; i++) {
        e.raiders.push({
          id: `r${dayNow}-${i}`, x: Math.max(4, Math.min(476, hx + i * 5)), y: Math.max(4, Math.min(476, hy + i * 3)),
          hp: 22, phase: "aller", homeX: hx, homeY: hy, stealUntil: 0, loot: [],
        });
      }
      pushLog(e, "👺 Des éclaireurs gobelins rôdent autour du village !");
      pushChat(e, "systeme", "👺 Des éclaireurs gobelins ont été repérés : ils vont tenter de voler le coffre de clan ! Touchez-les pour les intercepter avant qu'ils ne s'enfuient avec le butin.");
    }
  }
  for (const r of e.raiders) {
    if (r.phase === "aller") {
      moveToward(r, TOWN.x, TOWN.y, dtMin, RAID_SPEED);
      if (dist(r.x, r.y, TOWN.x, TOWN.y) < 6) { r.phase = "vol"; r.stealUntil = e.clock + 45; }
    } else if (r.phase === "vol") {
      if (e.clock >= r.stealUntil) {
        let toSteal = 4 + Math.floor(Math.random() * 7);
        for (const k of ["bois", "pierre", "ble", "fer", "lingotFer"] as ResKey[]) {
          const q = Math.min(Math.floor(e.clan[k]), toSteal);
          if (q > 0) { e.clan[k] -= q; r.loot.push({ k, q }); toSteal -= q; }
          if (toSteal <= 0) break;
        }
        r.phase = "fuite";
        pushLog(e, r.loot.length > 0 ? `😤 Un éclaireur s'enfuit avec ${r.loot.reduce((a, l) => a + l.q, 0)} ressources volées !` : "L'éclaireur repart les mains vides (coffre vide)...");
      }
    } else if (r.phase === "fuite") {
      if (moveToward(r, r.homeX, r.homeY, dtMin, RAID_SPEED)) r.phase = "gone";
    }
  }
  e.raiders = e.raiders.filter((r) => r.phase !== "gone");

  // Donjons : ils sortent de terre à une heure tirée au hasard dans une fenêtre de
  // jours (en SILENCE : aucune annonce, c'est aux joueurs de le chercher et de le
  // trouver sur la carte), puis s'enfoncent au bout de 4 jours. Aucune icône ne
  // les trahit : on ne les voit qu'en s'approchant (ou quand le maire les marque
  // d'un pictogramme).
  if (e.dungeonIdx < DUNGEON_DEFS.length && !e.dungeon && e.clock >= e.dungeonAt) {
    const def = DUNGEON_DEFS[e.dungeonIdx];
    e.dungeon = { idx: e.dungeonIdx, x: def.x, y: def.y, spawnedAt: e.clock, expiresAt: e.clock + DUNGEON_DURATION_MIN, progress: 0, roomHp: 0, bossHp: 0, lootTaken: false };
    e.dungeonIdx++;
    const nd = DUNGEON_DEFS[e.dungeonIdx];
    e.dungeonAt = nd ? (nd.minDay - 1 + Math.floor(Math.random() * (nd.maxDay - nd.minDay + 1))) * 1440 + 8 * 60 : Infinity;
  }
  if (e.dungeon && e.clock >= e.dungeon.expiresAt) {
    pushLog(e, `🕳️ Le donjon ${DUNGEON_DEFS[e.dungeon.idx].name} s'est refermé sans être exploré...`);
    e.dungeon = null;
  }

  // Vagues récurrentes : jour 2 puis toutes les 3 jours, de plus en plus fortes.
  const wn = waveIndexAt(e.clock);
  if (wn >= 0) {
    const waveDay = WAVE_FIRST_DAY + wn * WAVE_EVERY_DAYS;
    const warnAt = (waveDay - 1) * 1440 + WAVE_WARN_H * 60;
    const startAt = (waveDay - 1) * 1440 + WAVE_START_H * 60;
    if (e.waveState === "none" && e.waveIdx < wn && e.clock >= warnAt && e.clock < startAt) {
      e.waveIdx = wn;
      e.camps = campsForWave(wn);
      e.waveState = "warned";
      pushLog(e, `⚠️ Des campements gobelins sont apparus ! Vague ${wn + 1} : attaque à 20h00.`);
      pushChat(e, "systeme", `⚠️ Des campements gobelins sont apparus sur la carte : la vague ${wn + 1} attaquera à 20h00. Elles reviennent toutes les ${WAVE_EVERY_DAYS} jours, de plus en plus fortes. Préparez-vous (arme et tours conseillées).`);
    }
    if (e.waveState === "warned" && e.waveIdx === wn && e.clock >= startAt) {
      e.waveState = "active";
      e.goblins = e.camps.flatMap((c, ci) =>
        Array.from({ length: campSize(wn, ci) }, (_, i) => ({ id: `g${wn}-${ci}-${i}`, x: c.x, y: c.y + i * 3, hp: 35 + wn * 8 }))
      );
      pushLog(e, `🧟 La vague ${wn + 1} quitte ses campements et descend sur le village !`);
    }
  }

  if (e.clock >= VICTORY_AT) {
    e.endState = { result: "victory", reason: "Le village a survécu un mois entier (jusqu'à la fin du jour 30)." };
    return;
  }

  e.pictos = e.pictos.filter((p) => p.expiresAt > e.clock);

  // Recherche de recettes : le déblocage s'achève ici (coût payé au lancement).
  if (e.research && e.clock >= e.research.endsAt) {
    const r = e.research.recipe;
    e.unlocked.push(r);
    e.research = null;
    pushLog(e, `🔬 Recherche achevée à la forge : ${CRAFTS[r].label}.`);
    pushChat(e, "systeme", `🔬 Recette débloquée : ${CRAFTS[r].label}. Le villageois peut la forger.`);
  }

  if (v.hp <= 0.8) {
    // Le villageois s'effondre : seul le maire peut lancer sa relève (1 h de jeu).
    if (v.downSince === 0) {
      v.downSince = e.clock;
      v.task = { kind: "idle" };
      v.status = "À terre ! Le maire doit cliquer sur vous pour lancer la relève (1 h de jeu).";
      pushLog(e, "🩸 Le villageois s'est effondré : le maire doit le relever !");
      pushChat(e, "systeme", "🩸 Le villageois est à terre ! Le maire doit cliquer sur lui sur la carte pour lancer sa relève (1 h de jeu). Il se relèvera avec 50 PV, puis regagnera santé et énergie à la mairie.");
    }
    if (v.downUntil > 0) {
      v.status = `Le maire vous relève... ${Math.max(0, Math.ceil(v.downUntil - e.clock))} min de jeu restantes.`;
      if (e.clock >= v.downUntil) {
        v.hp = 50; v.downUntil = 0; v.downSince = 0;
        v.task = { kind: "idle" }; v.status = "Relevé ! Retournez à la mairie pour récupérer (santé + énergie).";
        pushLog(e, "🩹 Le villageois est de nouveau sur pied (50 PV).");
      }
    }
  } else {
    if (v.downSince !== 0) { v.downSince = 0; v.downUntil = 0; }
    stepVillager(e, dtMin);
  }

  stepMayor(e, dtMin);

  if (e.waveState === "active") { stepTowers(e); stepGoblins(e, dtMin); }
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

// Franchissement de la muraille : renvoie le point où le segment traverse un
// tronçon INTACT (hors portes), ou null si le passage est libre.
function wallCrossPoint(e: Engine, ax: number, ay: number, bx: number, by: number): { x: number; y: number; seg: WallSegId } | null {
  const d = dist(ax, ay, bx, by);
  if (d < 0.5) return null;
  const steps = Math.max(2, Math.ceil(d / 1.5));
  let prevR = dist(ax, ay, TOWN.x, TOWN.y) - VILLAGE_R;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const px = ax + (bx - ax) * t, py = ay + (by - ay) * t;
    const r = dist(px, py, TOWN.x, TOWN.y) - VILLAGE_R;
    if ((prevR < 0 && r >= 0) || (prevR > 0 && r <= 0)) {
      const ang = (Math.atan2(py - TOWN.y, px - TOWN.x) * 180) / Math.PI;
      if (!atGate(ang)) {
        const seg = wallSegOfAngle(ang);
        const b = e.builds.find((x) => x.bld === `muraille${seg}`);
        if (b && (b.hp ?? WALL_MAX_HP[(b.lvl ?? 1) - 1]) > 0) return { x: px, y: py, seg };
      }
    }
    prevR = r;
  }
  return null;
}

// Les habitants ne peuvent pas traverser la muraille : si la ligne droite
// est barrée par un tronçon, ils passent par la porte la plus pratique.
function steerAroundWall(e: Engine, pos: { x: number; y: number }, tx: number, ty: number): { x: number; y: number } {
  if (!wallCrossPoint(e, pos.x, pos.y, tx, ty)) return { x: tx, y: ty };
  let best = gatePoint(0), bestCost = Infinity;
  for (const gd of GATE_DEGS) {
    const gp = gatePoint(gd);
    const cost = dist(pos.x, pos.y, gp.x, gp.y) + dist(gp.x, gp.y, tx, ty);
    if (cost < bestCost) { bestCost = cost; best = gp; }
  }
  return best;
}

// Retire un gobelin vaincu (par le villageois ou une flèche) et déclenche la
// repousse de la horde si c'était le dernier.
function removeGoblin(e: Engine, id: string, cause: string) {
  e.goblins = e.goblins.filter((x) => x.id !== id);
  if (e.goblins.length === 0 && e.waveState === "active") {
    e.waveState = "none"; // la vague suivante reviendra dans 3 jours
    pushLog(e, `🎉 La vague a été repoussée (${cause}) ! Le village est sauf... jusqu'à la prochaine.`);
  }
}

// Libellé du chantier en cours (bâtiment ou tour de guet).
function chantierInfo(d: NonNullable<Engine["directive"]>): { icon: string; label: string } {
  if (d.towerSlot) return { icon: "🏹", label: `${towerSlotLabel(d.towerSlot)} (niv. ${d.towerLvl ?? 1})` };
  const def = BUILDINGS[d.bld as BuildingId];
  return { icon: def.icon, label: def.label };
}
function chantierBuildMin(d: NonNullable<Engine["directive"]>): number {
  return d.towerSlot ? TOWER_MIN[(d.towerLvl ?? 1) - 1] : BUILDINGS[d.bld as BuildingId].buildMin;
}

// Les tours de guet tirent toutes seules sur le gobelin le plus proche à portée.
function stepTowers(e: Engine) {
  for (const t of e.towers) {
    const slot = TOWER_SLOTS.find((s) => s.id === t.slot);
    if (!slot) continue;
    const p = slotPoint(slot);
    if (e.clock - t.lastShotAt < TOWER_INTERVAL[t.lvl - 1]) continue;
    let best: Goblin | null = null, bestD = TOWER_RANGE[t.lvl - 1];
    for (const g of e.goblins) {
      const d = dist(p.x, p.y, g.x, g.y);
      if (d < bestD) { bestD = d; best = g; }
    }
    if (best) {
      t.lastShotAt = e.clock;
      t.targetId = best.id;
      best.hp -= TOWER_DMG[t.lvl - 1];
      if (best.hp <= 0) removeGoblin(e, best.id, "flèches des tours");
    }
  }
}

function stepVillager(e: Engine, dtMin: number) {
  const v = e.villager;
  const t = v.task;
  // Énergie à 0 : épuisé. Toutes les actions continuent, mais 3× plus lentement.
  const dt = v.energy <= 0 ? dtMin / 3 : dtMin;

  for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) {
    if (dist(v.x, v.y, i * 10 + 5, j * 10 + 5) < REVEAL_RADIUS) e.revealed.add(`${i},${j}`);
  }

  if (t.kind === "idle") { if (!isSticky(v.status)) v.status = "Inactif. Touchez la carte, puis ACTION."; return; }

  if (t.kind === "rest") {
    // Repos à la taverne si le village en a une (récupération plus rapide), sinon à la mairie.
    const tavern = e.taverneLevel > 0 ? e.builds.find((b) => b.bld === "taverne1" || b.bld === "taverne2") : null;
    const tx = tavern ? tavern.x : TOWN.x;
    const ty = tavern ? tavern.y : TOWN.y;
    if (dist(v.x, v.y, tx, ty) > 4) {
      const wp = steerAroundWall(e, v, tx, ty);
      moveToward(v, wp.x, wp.y, dtMin);
      v.energy = Math.max(0, v.energy - travelDrain(e) * dtMin);
      v.status = tavern ? "En route vers la taverne pour se reposer..." : "Retour à la mairie...";
    } else {
      const rate = tavern ? REST_RATE_TAVERNE[e.taverneLevel] : REST_RATE_TOWN;
      const gain = Math.min(100 - v.energy, rate * dtMin);
      if (tavern && e.dayEventId !== "tournee") {
        // La taverne est payante : 1 pain / 10 énergie (gratuite pendant une Tournée générale). La mairie reste gratuite.
        const cost = gain * REST_BLE_PER_ENERGY;
        const dispo = v.inv.ble + v.chest.ble;
        if (gain > 0 && dispo < cost) {
          v.status = "Plus de pain pour payer la taverne ! Le repos y coûte 1 pain / 10 énergie : récoltez du pain, mangez-en (🍞), ou reposez-vous gratuitement à la mairie (très lent).";
          return;
        }
        if (cost > 0) {
          const fromInv = Math.min(v.inv.ble, cost);
          v.inv.ble -= fromInv;
          v.chest.ble -= cost - fromInv;
        }
      }
      v.energy = Math.min(100, v.energy + gain);
      v.hp = Math.min(100, v.hp + (8 / 60) * dtMin);
      v.status = tavern
        ? `Repos à la taverne (niv. ${e.taverneLevel}) : +${rate} énergie/min${e.dayEventId === "tournee" ? " (Tournée générale : gratuite !)" : " (coûte 1 pain / 10 énergie)"}.`
        : "Repos à la mairie : gratuit mais très lent (~3 h réelles à x1 pour tout récupérer). Mangez du pain (🍞) pour récupérer en route.";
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
    const arrived = moveToward(v, wp.x, wp.y, dt);
    v.energy = Math.max(0, v.energy - travelDrain(e) * dtMin);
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
  if (t.kind === "fightRaid") {
    const r = e.raiders.find((r) => r.id === t.raidId);
    if (!r || r.hp <= 0 || r.phase === "gone") { v.task = { kind: "idle" }; v.status = "L'éclaireur a disparu."; return; }
    tx = r.x; ty = r.y; label = "Éclaireur";
  }
  if (t.kind === "dungeonFight") {
    const d = e.dungeon;
    if (!d) { v.task = { kind: "idle" }; v.status = "Le donjon a disparu."; return; }
    tx = d.x; ty = d.y; label = "Donjon";
  }

  const needMove = t.kind !== "gather" || dist(v.x, v.y, tx, ty) > 4;
  if (needMove) {
    const wp = steerAroundWall(e, v, tx, ty);
    const detour = wp.x !== tx || wp.y !== ty; // passage forcé par une porte
    const arrived = moveToward(v, wp.x, wp.y, dt);
    v.energy = Math.max(0, v.energy - travelDrain(e) * dtMin);

    if (t.kind === "fight") {
      const g = e.goblins.find((g) => g.id === (t as any).goblinId)!;
      if (dist(v.x, v.y, g.x, g.y) < 5) {
        g.hp -= (attackDps(e) / 60) * dt;
        v.hp -= (6 / 60) * dtMin * guardMul(e);
        v.lastHitAt = e.clock;
        v.status = "Combat au corps à corps !";
        if (g.hp <= 0) {
          removeGoblin(e, g.id, "par le villageois");
          v.task = { kind: "idle" };
          v.status = "Gobelin vaincu !";
          pushLog(e, "Un gobelin a été vaincu par le villageois.");
        }
        if (v.energy <= 0 && !isSticky(v.status)) v.status = "Actions ralenties (énergie à 0) : combat au ralenti.";
      } else {
        v.status = `En route : ${label}`;
      }
    } else if (t.kind === "fightRaid") {
      const r = e.raiders.find((r) => r.id === (t as any).raidId)!;
      if (dist(v.x, v.y, r.x, r.y) < 5) {
        r.hp -= (attackDps(e) / 60) * dt;
        v.hp -= (4 / 60) * dtMin * guardMul(e);
        v.lastHitAt = e.clock;
        v.status = "Vous rattrapez l'éclaireur : combat !";
        if (r.hp <= 0) {
          const total = r.loot.reduce((a, l) => a + l.q, 0);
          for (const l of r.loot) e.clan[l.k] += l.q;
          e.raiders = e.raiders.filter((rr) => rr.id !== r.id);
          v.task = { kind: "idle" };
          v.status = total > 0 ? `Éclaireur intercepté : ${total} ressources récupérées !` : "Éclaireur intercepté !";
          pushLog(e, total > 0 ? `🛡️ Un éclaireur a été intercepté : le butin (${total} ressources) est rendu au coffre de clan.` : "🛡️ Un éclaireur a été intercepté par le villageois.");
        }
        if (v.energy <= 0 && !isSticky(v.status)) v.status = "Actions ralenties (énergie à 0) : combat au ralenti.";
      } else {
        v.status = "En route : éclaireur";
      }
    } else if (t.kind === "dungeonFight") {
      const d = e.dungeon!;
      const def = DUNGEON_DEFS[d.idx];
      if (dist(v.x, v.y, d.x, d.y) < 7) {
        if (d.progress > DUNGEON_ROOMS) { v.task = { kind: "idle" }; v.status = "Boss vaincu ! Fouillez le donjon."; }
        else {
          const boss = d.progress >= DUNGEON_ROOMS;
          if (boss) {
            if (d.bossHp <= 0) d.bossHp = DUNGEON_BOSS_HP;
            d.bossHp -= (attackDps(e) / 60) * dt;
            v.hp -= (DUNGEON_BOSS_DPS / 60) * dtMin * guardMul(e);
            v.lastHitAt = e.clock;
            v.status = `Combat contre ${def.boss} ! (${Math.max(0, Math.ceil(d.bossHp))} PV)`;
            if (d.bossHp <= 0) {
              d.progress = DUNGEON_ROOMS + 1;
              v.task = { kind: "idle" };
              pushLog(e, `🏆 ${def.boss} a été vaincu dans ${def.name} !`);
              pushChat(e, "systeme", `🏆 Le boss du donjon ${def.name} est vaincu ! Fouillez le donjon : un équipement UNIQUE vous attend (${ARTIFACTS[def.loot].label}).`);
              v.status = "Boss vaincu ! Fouillez le donjon.";
            }
          } else if (d.roomHp <= 0) {
            d.roomHp = DUNGEON_MOB_HP[d.progress];
            v.status = `Salle ${d.progress + 1} : un monstre surgit !`;
          } else {
            d.roomHp -= (attackDps(e) / 60) * dt;
            v.hp -= (DUNGEON_MOB_DPS / 60) * dtMin * guardMul(e);
            v.lastHitAt = e.clock;
            v.status = `Donjon : salle ${d.progress + 1}/${DUNGEON_ROOMS} — monstre ${Math.max(0, Math.ceil(d.roomHp))} PV.`;
            if (d.roomHp <= 0) {
              d.progress++;
              d.roomHp = 0;
              v.status = d.progress >= DUNGEON_ROOMS ? "Toutes les salles sont vaincues : le BOSS vous attend !" : `Salle ${d.progress} vaincue !`;
              pushLog(e, `🗡️ Salle ${d.progress}/${DUNGEON_ROOMS} nettoyée dans ${def.name}.`);
            }
          }
          if (v.energy <= 0 && !isSticky(v.status)) v.status = "Actions ralenties (énergie à 0) : combat au ralenti.";
        }
      } else {
        v.status = "En route : donjon";
      }
    } else {
      if (v.energy <= 0 && !isSticky(v.status)) v.status = "Actions ralenties (énergie à 0) : combat au ralenti.";
      return;
    }
    if (!arrived || detour) { v.status = `En route : ${label}`; return; }
    if (t.kind === "goto" || t.kind === "fight") { v.task = { kind: "idle" }; v.status = "Arrivé."; return; }
  }

  if (t.kind === "gather") {
    // Pendant une attaque (et dans un donjon), la récolte est impossible :
    // à la place, le villageois peut dépenser de l'énergie en compétences (⚔️).
    if (e.waveState === "active") {
      v.task = { kind: "idle" };
      v.status = "⚔️ Récolte impossible pendant l'attaque ! Ouvrez ⚔️ Combat pour utiliser vos compétences.";
      return;
    }
    const n = e.nodes.find((n) => n.id === t.nodeId)!;
    if (n.stock <= 0.5) {
      v.task = { kind: "idle" };
      v.status = `${n.label} épuisé ! Passez au suivant.`;
      return;
    }
    if (invTotal(v.inv) >= carryCap(e)) {
      v.task = { kind: "idle" };
      v.status = `Inventaire PLEIN (${carryCap(e)}) ! Retournez à la mairie déposer.`;
      return;
    }
    const evMod = e.dayEventId === "pluie" ? 0.5 : e.dayEventId === "fertile" ? 1.5 : 1;
    const rate = skillRate(n.kind, v.xp[n.kind], e) * evMod;
    const gain = (rate / 60) * dt;
    const space = carryCap(e) - invTotal(v.inv);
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
    } else if (invTotal(v.inv) >= carryCap(e)) {
      v.task = { kind: "idle" };
      v.status = `Inventaire PLEIN (${carryCap(e)}) ! Retournez à la mairie déposer.`;
    } else if (v.energy <= 0 && !isSticky(v.status)) {
      v.status = "Actions ralenties (énergie à 0) : repos possible à la mairie ou à la taverne.";
    }
  }
}

const STICKY = ["Inventaire", "Épuisé", "épuisé", "Ressources", "Conversion", "Prêt", "Chantier", "Déposé", "Coffre", "Trop loin"];

// Exploration progressive : on ne se déplace qu'à travers les cases connues,
// plus AU PLUS une case de frontière au-delà. Un clic loin dans l'inconnu est
// refusé ; chaque clic n'étend le monde connu que d'une seule case.
const GRID = 48;
const tileKeyI = (i: number, j: number) => `${i},${j}`;
const inGrid = (i: number, j: number) => i >= 0 && i < GRID && j >= 0 && j < GRID;

// Terrain par case : la montagne et la rivière restent visibles sur la carte
// (cases d'une couleur différente, atténuées dans le brouillard) même non découvertes.
const MOUNTAIN_VERTS: [number, number][] = [[315, 0], [423, 0], [483, 39], [489, 162], [438, 231], [366, 192], [315, 87]];
function pointInMountain(x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = MOUNTAIN_VERTS.length - 1; i < MOUNTAIN_VERTS.length; j = i++) {
    const xi = MOUNTAIN_VERTS[i][0], yi = MOUNTAIN_VERTS[i][1];
    const xj = MOUNTAIN_VERTS[j][0], yj = MOUNTAIN_VERTS[j][1];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
function cubicPt(p0: number, p1: number, p2: number, p3: number, t: number): number {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}
const RIVER_SAMPLES: { x: number; y: number }[] = (() => {
  const segs: [number, number][][] = [
    [[-12, 270], [72, 288], [120, 327], [192, 336]],
    [[192, 336], [264, 345], [297, 297], [366, 318]],
    [[366, 318], [423, 336], [450, 375], [492, 384]],
  ];
  const pts: { x: number; y: number }[] = [];
  for (const s of segs) for (let k = 0; k <= 16; k++) {
    const t = k / 16;
    pts.push({ x: cubicPt(s[0][0], s[1][0], s[2][0], s[3][0], t), y: cubicPt(s[0][1], s[1][1], s[2][1], s[3][1], t) });
  }
  return pts;
})();
type Terrain = "" | "montagne" | "riviere";
const TERRAIN: Terrain[] = (() => {
  const g: Terrain[] = [];
  for (let j = 0; j < GRID; j++) for (let i = 0; i < GRID; i++) {
    const cx = i * 10 + 5, cy = j * 10 + 5;
    g.push(pointInMountain(cx, cy) ? "montagne" : RIVER_SAMPLES.some((p) => Math.hypot(p.x - cx, p.y - cy) < 5) ? "riviere" : "");
  }
  return g;
})();
const terrainAt = (i: number, j: number): Terrain => TERRAIN[j * GRID + i] || "";
// Couleurs de terrain : exploré / brouillard. Le brouillard est uniforme :
// aucune différence de couleur ne trahit le terrain non découvert.
const TERRAIN_FILL: Record<Terrain, [string, string]> = {
  "": ["#3b4a3a", "#12160f"],
  montagne: ["#6b6f76", "#12160f"],
  riviere: ["#2f5a8f", "#12160f"],
};

function findPath(e: Engine, revealed: Set<string>, sx: number, sy: number, tx: number, ty: number): { x: number; y: number }[] | null {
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
      if (wallCrossPoint(e, i * 10 + 5, j * 10 + 5, ni * 10 + 5, nj * 10 + 5)) continue; // la muraille bloque (sauf portes)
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
function lineClear(e: Engine, revealed: Set<string>, ax: number, ay: number, bx: number, by: number, endSlack: number): boolean {
  const d = dist(ax, ay, bx, by);
  if (d <= 0.5) return true;
  const steps = Math.max(2, Math.ceil(d / 2));
  let px = ax, py = ay;
  for (let i = 1; i <= steps; i++) {
    const t = i / steps;
    const cx2 = ax + (bx - ax) * t, cy2 = ay + (by - ay) * t;
    if (d - t * d <= endSlack) return true; // la fin du segment peut déborder d'une case (clic en frontière)
    if (!revealed.has(tileKey(cx2, cy2))) return false;
    if (wallCrossPoint(e, px, py, cx2, cy2)) return false; // la muraille bloque (sauf portes)
    px = cx2; py = cy2;
  }
  return true;
}

function smoothPath(e: Engine, revealed: Set<string>, sx: number, sy: number, target: { x: number; y: number }, path: { x: number; y: number }[]): { x: number; y: number }[] {
  const pts = path.slice(1).map((p) => ({ x: p.x, y: p.y }));
  pts.push({ x: target.x, y: target.y });
  const last = pts.length - 1;
  const out: { x: number; y: number }[] = [];
  let cx = sx, cy = sy, i = 0;
  while (i < last) {
    let next = i;
    for (let j = last; j > i; j--) {
      if (lineClear(e, revealed, cx, cy, pts[j].x, pts[j].y, j === last ? 11 : 0)) { next = j; break; }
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
  for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) {
    if (dist(m.x, m.y, i * 10 + 5, j * 10 + 5) < REVEAL_RADIUS) e.revealed.add(`${i},${j}`);
  }
  // Le maire reste à la mairie : pas de déplacement.
  if (e.directive && e.clock >= e.directive.endsAt && e.directive.towerSlot) {
    // Chantier de tour de guet : construction (niv. 1) ou renfort (niv. 2-3).
    const d = e.directive;
    const t = e.towers.find((x) => x.slot === d.towerSlot);
    const lvl = d.towerLvl ?? 1;
    if (t) t.lvl = lvl;
    else e.towers.push({ slot: d.towerSlot, lvl, lastShotAt: -9999, targetId: null });
    pushLog(e, lvl === 1
      ? `🏹 ${towerSlotLabel(d.towerSlot)} est construite : elle décoche des flèches sur les gobelins à portée !`
      : `🏹 ${towerSlotLabel(d.towerSlot)} passe au niveau ${lvl} : portée, dégâts et cadence améliorés !`);
    e.directive = null;
  }
  if (e.directive && !e.directive.towerSlot && e.clock >= e.directive.endsAt) {
    const def = BUILDINGS[e.directive.bld as BuildingId];
    const b = { bld: e.directive.bld as BuildingId, x: e.directive.x, y: e.directive.y };
    if (b.bld === "champ") {
      e.builds.push(b);
      e.nodes.push({ id: `champ-${e.nextId++}`, label: "Champ du village", kind: "ble", x: b.x, y: b.y, stock: 150, maxStock: 150, icon: "🌾", regen: 0 });
      pushLog(e, "🌱 Le champ du village est planté ! Il ne repousse pas tout seul : le maire le ressera pour 20 pains quand il sera épuisé.");
    } else if (b.bld === "atelier1") {
      e.builds.push(b);
      e.atelierLevel = 1;
      pushLog(e, `🏗️ ${def.label} terminé ! ${def.gain}.`);
    } else if (b.bld === "atelier2") {
      // Amélioration : l'atelier de niv. 1 devient un atelier de niv. 2.
      const i = e.builds.findIndex((x) => x.bld === "atelier1");
      if (i >= 0) e.builds[i] = b; else e.builds.push(b);
      e.atelierLevel = 2;
      pushLog(e, `🏗️ ${def.label} terminé ! ${def.gain}.`);
    } else if (b.bld === "taverne1") {
      e.builds.push(b);
      e.taverneLevel = 1;
      pushLog(e, `🍺 ${def.label} ouverte ! ${def.gain}.`);
    } else if (b.bld === "taverne2") {
      // Amélioration : la taverne de niv. 1 devient une taverne de niv. 2.
      const i = e.builds.findIndex((x) => x.bld === "taverne1" || x.bld === "taverne2");
      if (i >= 0) e.builds[i] = b; else e.builds.push(b);
      e.taverneLevel = 2;
      pushLog(e, `🍺 ${def.label} ouverte ! ${def.gain}.`);
    } else if (b.bld.startsWith("muraille")) {
      const segId = b.bld.slice("muraille".length) as WallSegId;
      if (e.directive.upg) {
        const i = e.builds.findIndex((x) => x.bld === b.bld);
        if (i >= 0) e.builds[i] = { bld: b.bld, x: b.x, y: b.y, hp: WALL_MAX_HP[1], lvl: 2 };
        pushLog(e, `🧱 Muraille ${wallSegLabel(segId)} renforcée (niv. 2) : 300 points de structure !`);
      } else {
        e.builds.push({ bld: b.bld, x: b.x, y: b.y, hp: WALL_MAX_HP[0], lvl: 1 });
        pushLog(e, `🧱 Muraille ${wallSegLabel(segId)} achevée : passage impossible, sauf par les portes.`);
      }
    } else if (b.bld === "forge") {
      e.builds.push(b);
      pushLog(e, "🔨 La forge est construite ! Cliquez la Forge sur la carte pour débloquer les recettes.");
    } else {
      e.builds.push(b);
      pushLog(e, `🏠 Une nouvelle maison est achevée ! ${def.gain}.`);
    }
    e.directive = null;
  }
}

function stepGoblins(e: Engine, dtMin: number) {
  const v = e.villager;
  for (const g of e.goblins) {
    if (v.hp > 0.8 && dist(g.x, g.y, v.x, v.y) < 5) {
      v.hp -= (6 / 60) * dtMin * guardMul(e);
      v.lastHitAt = e.clock;
      continue;
    }
    if (dist(g.x, g.y, TOWN.x, TOWN.y) > 4) {
      // La muraille bloque la horde : les gobelins vont au tronçon qui barre
      // leur route et le cassent (sauf s'ils arrivent par une porte).
      const cross = wallCrossPoint(e, g.x, g.y, TOWN.x, TOWN.y);
      if (cross && dist(g.x, g.y, cross.x, cross.y) > 3.5) {
        moveToward(g, cross.x, cross.y, dtMin, SPEED_WALK);
      } else if (cross) {
        const b = e.builds.find((x) => x.bld === `muraille${cross.seg}`);
        if (b) {
          b.hp = (b.hp ?? WALL_MAX_HP[(b.lvl ?? 1) - 1]) - GOB_WALL_DPS * dtMin;
          if (b.hp <= 0) {
            b.hp = 0;
            pushLog(e, `💥 Brèche ! Les gobelins ont détruit la muraille ${wallSegLabel(cross.seg)}. Le maire peut la réparer.`);
          }
        } else {
          moveToward(g, TOWN.x, TOWN.y, dtMin, SPEED_WALK);
        }
      } else {
        moveToward(g, TOWN.x, TOWN.y, dtMin, SPEED_WALK);
      }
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
  | { kind: "convert"; label: string }
  | { kind: "dungeon"; label: string };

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
  // Forge (construite par le maire) : fabriquer les recettes débloquées
  const forge = e.builds.find((b) => b.bld === "forge");
  if (forge) {
    const fd = dist(v.x, v.y, forge.x, forge.y);
    if (fd < 5 && fd < bestD) {
      const canCraft: CraftRecipe[] = [];
      if (e.unlocked.includes("gourdin") && v.weapon === 0 && v.inv.bois >= 3) canCraft.push("gourdin");
      else if (e.unlocked.includes("epeeFer") && v.weapon === 1 && v.inv.lingotFer >= 4) canCraft.push("epeeFer");
      if (e.unlocked.includes("lingotFer") && v.inv.fer >= 3) canCraft.push("lingotFer");
      if (canCraft.length > 0) {
        bestD = fd;
        best = { kind: "craft", recipe: canCraft[0], label: `Fabriquer : ${CRAFTS[canCraft[0]].label}` };
      }
    }
  }
  // Mairie : menu de dépôt (perso / clan), ou repos si vide
  if (dist(v.x, v.y, TOWN.x, TOWN.y) < 5 && dist(v.x, v.y, TOWN.x, TOWN.y) < bestD) {
    if (invTotal(v.inv) > 0) {
      bestD = dist(v.x, v.y, TOWN.x, TOWN.y);
      best = { kind: "depositMenu", label: `Déposer (${Math.floor(invTotal(v.inv))}) : choix dans Perso` };
    } else {
      bestD = dist(v.x, v.y, TOWN.x, TOWN.y);
      best = { kind: "rest", label: e.taverneLevel > 0 ? "Se reposer (à la taverne, + rapide)" : "Se reposer à la mairie" };
    }
  }
  // Taverne : repos rapide si on est à côté (et s.il reste du pain pour payer)
  const tavern = e.taverneLevel > 0 ? e.builds.find((b) => b.bld === "taverne1" || b.bld === "taverne2") : null;
  if (tavern && v.inv.ble + v.chest.ble >= 1 && dist(v.x, v.y, tavern.x, tavern.y) < 5 && dist(v.x, v.y, tavern.x, tavern.y) < bestD) {
    bestD = dist(v.x, v.y, tavern.x, tavern.y);
    best = { kind: "rest", label: `Se reposer à la taverne (niv. ${e.taverneLevel})` };
  }
  // Autels
  for (const a of ALTARS) {
    if (dist(v.x, v.y, a.x, a.y) < 5 && dist(v.x, v.y, a.x, a.y) < bestD && invTotal(v.inv) > 0) {
      bestD = dist(v.x, v.y, a.x, a.y);
      best = { kind: "convert", label: `Convertir tout (secret) : +${(invValue(v.inv) * (e.dayEventId === "marche" ? 2 : 1)).toFixed(2)} 💎` };
    }
  }
  // Donjon à proximité : y entrer, affronter le boss, ou fouiller le butin
  if (e.dungeon) {
    const dd = dist(v.x, v.y, e.dungeon.x, e.dungeon.y);
    if (dd < 7 && dd < bestD) {
      bestD = dd;
      best = {
        kind: "dungeon",
        label: e.dungeon.progress > DUNGEON_ROOMS && !e.dungeon.lootTaken ? "Fouiller le donjon (équipement unique !)"
          : e.dungeon.progress >= DUNGEON_ROOMS ? "Affronter le BOSS du donjon"
          : `Entrer dans le donjon (salle ${e.dungeon.progress + 1})`,
      };
    }
  }
  return best;
}

// ============================================================
// Composants UI
// ============================================================

function Bar({ value, max, color, label, pulse }: { value: number; max: number; color: string; label: string; pulse?: boolean }) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[11px] text-white/70">
        <span>{label}</span>
        <span>{Math.round(value)} / {max}</span>
      </div>
      <div className={`h-2 w-full overflow-hidden rounded bg-white/10 ${pulse ? "animate-pulse" : ""}`}>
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
  const seeAll = TEST_MAYOR_SEES_ALL && isMayor; // TEST (à retirer) : vision totale du maire
  const viewer = isMayor ? e.mayor : e.villager;
  const near = (x: number, y: number) => dist(viewer.x, viewer.y, x, y) < LOCAL_SIGHT;
  // Caméra : fenêtre de 150 unités suivant le personnage (carte 480). La Carte du maire montre tout.
  // Le maire peut déplacer sa caméra en glissant sur la carte (bouton Recentrer) ;
  // le villageois reste toujours centré sur son personnage.
  const MAP = 480, VIEW_W = 150;
  const canPan = isMayor && !full;
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const drag = useRef({ down: false, sx: 0, sy: 0, px: 0, py: 0, moved: false });
  const panX = canPan ? pan.x : 0, panY = canPan ? pan.y : 0;
  const camX = Math.max(VIEW_W / 2, Math.min(MAP - VIEW_W / 2, viewer.x + panX));
  const camY = Math.max(VIEW_W / 2, Math.min(MAP - VIEW_W / 2, viewer.y + panY));
  const vb = full ? `0 0 ${MAP} ${MAP}` : `${camX - VIEW_W / 2} ${camY - VIEW_W / 2} ${VIEW_W} ${VIEW_W}`;
  const tiles = [];
  if (full) {
    // Vue d'ensemble : seules les cases découvertes sont dessinées, avec leur couleur de terrain.
    for (let i = 0; i < 48; i++) for (let j = 0; j < 48; j++) {
      if (!seeAll && !e.revealed.has(`${i},${j}`)) continue;
      tiles.push(<rect key={`t${i}-${j}`} x={i * 10} y={j * 10} width={10} height={10} fill={TERRAIN_FILL[terrainAt(i, j)][0]} />);
    }
  } else {
    const i0 = Math.max(0, Math.floor((camX - VIEW_W / 2) / 10) - 1);
    const i1 = Math.min(47, Math.ceil((camX + VIEW_W / 2) / 10) + 1);
    const j0 = Math.max(0, Math.floor((camY - VIEW_W / 2) / 10) - 1);
    const j1 = Math.min(47, Math.ceil((camY + VIEW_W / 2) / 10) + 1);
    for (let i = i0; i <= i1; i++) for (let j = j0; j <= j1; j++) {
      const revealed = seeAll || e.revealed.has(`${i},${j}`);
      const ter = terrainAt(i, j);
      tiles.push(
        <rect key={`t${i}-${j}`} x={i * 10} y={j * 10} width={10} height={10}
          fill={TERRAIN_FILL[ter][revealed ? 0 : 1]}
          stroke={revealed ? "#46584a" : "#1a2019"} strokeWidth={0.2} />,
      );
    }
  }
  const seen = (x: number, y: number) => seeAll || !!full || e.revealed.has(tileKey(x, y));

  return (
    <div className="relative h-full w-full">
      <svg
        viewBox={vb} className="h-full w-full"
        style={{ touchAction: canPan ? "none" : "manipulation" }}
        onPointerDown={(ev) => {
          if (!canPan) return;
          drag.current = { down: true, sx: ev.clientX, sy: ev.clientY, px: pan.x, py: pan.y, moved: false };
        }}
        onPointerMove={(ev) => {
          const d = drag.current;
          if (!d.down) return;
          const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
          if (Math.abs(dx) + Math.abs(dy) > 10) d.moved = true;
          const scale = VIEW_W / Math.max(1, ev.currentTarget.clientWidth || 1);
          const minX = VIEW_W / 2 - viewer.x, maxX = MAP - VIEW_W / 2 - viewer.x;
          const minY = VIEW_W / 2 - viewer.y, maxY = MAP - VIEW_W / 2 - viewer.y;
          setPan({ x: Math.max(minX, Math.min(maxX, d.px - dx * scale)), y: Math.max(minY, Math.min(maxY, d.py - dy * scale)) });
        }}
        onPointerUp={() => { drag.current.down = false; }}
        onPointerLeave={() => { drag.current.down = false; }}
        onPointerCancel={() => { drag.current.down = false; }}
        onClick={(ev) => {
          if (drag.current.moved) { drag.current.moved = false; return; }
          const svg = ev.currentTarget;
          const pt = svg.createSVGPoint();
          pt.x = ev.clientX; pt.y = ev.clientY;
          const ctm = svg.getScreenCTM();
          if (!ctm) return;
          const p = pt.matrixTransform(ctm.inverse());
          onMapClick(Math.max(0, Math.min(480, p.x)), Math.max(0, Math.min(480, p.y)));
        }}
      >
      {tiles}

      {/* Étiquette Montagne : seulement une fois la zone découverte (même sur la vue complète) */}
      <g opacity={seeAll || e.revealed.has(tileKey(408, 96)) ? 1 : 0}>
        <text x={402} y={102} textAnchor="middle" fontSize={7} fill="#d8dce2">Montagne</text>
      </g>

      <g opacity={seen(TOWN.x, TOWN.y) ? 1 : 0}>
        <rect x={TOWN.x - 7} y={TOWN.y - 7} width={14} height={14} rx={1.4} fill="#8a6d3b" stroke="#d9b53c" strokeWidth={0.8} />
        <text x={TOWN.x} y={TOWN.y + 2.4} textAnchor="middle" fontSize={7}>🏛️</text>
        <text x={TOWN.x} y={TOWN.y + 12} textAnchor="middle" fontSize={3.6} fill="#e8d9a0">Mairie</text>
      </g>

      {/* La forge n'est plus fixe : elle apparaît quand le maire la construit (liste des bâtiments plus bas) */}

      {/* Zone du village : cercle de 14 cases de diamètre autour de la mairie */}
      <g opacity={full || e.revealed.has(tileKey(TOWN.x, TOWN.y)) ? 1 : 0}>
        <circle cx={TOWN.x} cy={TOWN.y} r={VILLAGE_R} fill="none" stroke="#e8d9a0" strokeWidth={0.35} strokeDasharray="2 2.4" opacity={0.4} />
      </g>

      {/* Muraille : 4 tronçons distincts (NE, SE, SO, NO), portes N, E, S, O */}
      {WALL_SEGS.map((seg) => {
        const b = e.builds.find((x) => x.bld === `muraille${seg.id}`);
        if (!b) return null;
        const maxHp = WALL_MAX_HP[(b.lvl ?? 1) - 1];
        const hp = b.hp ?? maxHp;
        const dead = hp <= 0;
        const D = Math.PI / 180;
        const mx = TOWN.x + VILLAGE_R * Math.cos(seg.mid * D), my = TOWN.y + VILLAGE_R * Math.sin(seg.mid * D);
        const col = dead ? "#565b63" : hp / maxHp < 0.5 ? "#c08a40" : "#8b9098";
        return (
          <g key={`wall${seg.id}`} opacity={full || e.revealed.has(tileKey(TOWN.x, TOWN.y)) ? 1 : 0}>
            <path d={WALL_ARCS[WALL_ARC_INDEX[seg.id]]} fill="none" stroke={col}
              strokeWidth={b.lvl === 2 ? 3 : 2.2} strokeLinecap="round"
              strokeDasharray={dead ? "2 2" : undefined} opacity={dead ? 0.45 : 1} />
            <text x={mx} y={my - 0.6} textAnchor="middle" fontSize={3.6}>{dead ? "💥" : "🧱"}</text>
            <text x={mx} y={my + 4.2} textAnchor="middle" fontSize={3} fill={dead ? "#e8a0a0" : "#cfd4da"}>{seg.id}{b.lvl === 2 ? " ·2" : ""}</text>
          </g>
        );
      })}
      {[0, 90, 180, 270].map((deg) => {
        const D = Math.PI / 180;
        const gx = TOWN.x + VILLAGE_R * Math.cos(deg * D);
        const gy = TOWN.y + VILLAGE_R * Math.sin(deg * D);
        return <text key={`g${deg}`} x={gx} y={gy + 1.6} textAnchor="middle" fontSize={3.4} fill="#e8d9a0">▤</text>;
      })}

      {/* Tours de guet : emplacements prédéfinis sur les tronçons construits */}
      {WALL_SEGS.map((seg) => {
        if (!e.builds.some((x) => x.bld === `muraille${seg.id}`)) return null;
        return TOWER_SLOTS.filter((s) => s.seg === seg.id).map((s) => {
          const t = e.towers.find((x) => x.slot === s.id);
          const p = slotPoint(s);
          const shooting = t && t.targetId && e.clock - t.lastShotAt < 2 ? e.goblins.find((x) => x.id === t.targetId) : null;
          return (
            <g key={`tw${s.id}`} opacity={full || e.revealed.has(tileKey(TOWN.x, TOWN.y)) ? 1 : 0}>
              {shooting && <line x1={p.x} y1={p.y} x2={shooting.x} y2={shooting.y} stroke="#e8d9a0" strokeWidth={0.4} opacity={0.8} />}
              {t ? (
                <g>
                  <circle cx={p.x} cy={p.y} r={3.2} fill="#7a6a4a" stroke="#e8d9a0" strokeWidth={0.5} />
                  <text x={p.x} y={p.y + 1.8} textAnchor="middle" fontSize={3.2}>🏹</text>
                  <text x={p.x} y={p.y + 6.8} textAnchor="middle" fontSize={2.6} fill="#e8d9a0">niv. {t.lvl}</text>
                </g>
              ) : (
                <g opacity={0.55}>
                  <circle cx={p.x} cy={p.y} r={2.6} fill="none" stroke="#e8d9a0" strokeWidth={0.4} strokeDasharray="1 1" />
                  <text x={p.x} y={p.y + 1.6} textAnchor="middle" fontSize={2.8}>🏹</text>
                </g>
              )}
            </g>
          );
        });
      })}

      {/* Chantier en cours : cadrillage en pointillés avec avancement (visible comme un bâtiment) */}
      {e.directive && (() => {
        const d = e.directive;
        if (!full && !seeAll && !e.revealed.has(tileKey(d.x, d.y))) return null;
        const info = chantierInfo(d);
        const bm = chantierBuildMin(d);
        const done = Math.max(0, Math.min(1, (e.clock - (d.endsAt - bm)) / bm));
        return (
          <g key="site">
            <rect x={d.x - 5} y={d.y - 4.5} width={10} height={9} rx={0.8} fill="rgba(240,192,64,0.08)"
              stroke="#f0c040" strokeWidth={0.6} strokeDasharray="1.6 1.2" />
            <text x={d.x} y={d.y + 2.2} textAnchor="middle" fontSize={5} opacity={0.55}>{info.icon}</text>
            <text x={d.x} y={d.y - 6} textAnchor="middle" fontSize={2.8} fill="#f0c040">Chantier {Math.round(done * 100)} %</text>
          </g>
        );
      })()}

      {/* Bâtiments placés par le maire (construction libre) */}
      {e.builds.map((b, idx) => {
        const vis = seeAll || !!full || e.revealed.has(tileKey(b.x, b.y));
        if (!vis) return null;
        if (b.bld.startsWith("muraille")) return null; // tronçons dessinés à part (plus haut)
        if (b.bld === "champ") {
          return (
            <g key={`b${idx}`}>
              <rect x={b.x - 5.5} y={b.y - 4} width={11} height={8} fill="#8a6a45" stroke="#5f482c" strokeWidth={0.4} />
              {[0, 1, 2, 3].map((i) => (
                <line key={i} x1={b.x - 5.5} y1={b.y - 2.8 + i * 2} x2={b.x + 5.5} y2={b.y - 2.8 + i * 2} stroke="#a8804f" strokeWidth={0.35} />
              ))}
              <text x={b.x} y={b.y - 5} textAnchor="middle" fontSize={2.8} fill="#e8d9a0">Champ</text>
            </g>
          );
        }
        return (
          <g key={`b${idx}`}>
            <rect x={b.x - 4} y={b.y - 3.5} width={8} height={7} rx={0.8}
              fill={b.bld === "maison" ? "#8a6d3b" : b.bld === "taverne1" || b.bld === "taverne2" ? "#7a4a35" : "#6b5a48"} stroke="#3f3626" strokeWidth={0.5} />
            <line x1={b.x - 4} y1={b.y - 1} x2={b.x + 4} y2={b.y - 1} stroke="#5f4d33" strokeWidth={0.4} />
            <text x={b.x} y={b.y + 2.6} textAnchor="middle" fontSize={4}>{BUILDINGS[b.bld].icon}</text>
          </g>
        );
      })}

      {/* Gisements : visibles seulement autour du personnage (TEST : le maire voit tout) */}
      {e.nodes.map((n) => {
        const vis = seeAll || near(n.x, n.y);
        const dead = n.stock <= 0.5;
        return (
          <g key={n.id} opacity={vis ? (dead ? 0.25 : 1) : 0}>
            <text x={n.x} y={n.y + 2.2} textAnchor="middle" fontSize={n.kind === "bois" ? 5 : 5.4}>{n.icon}</text>
          </g>
        );
      })}

      {ALTARS.map((a) => (
        <g key={a.id} opacity={seeAll || near(a.x, a.y) ? 1 : 0}>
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

      {/* Le maire reste à la mairie : pas de marqueur de position sur la carte. */}

      <g opacity={isMayor || seen(e.villager.x, e.villager.y) ? 1 : 0}>
        {e.clock - e.villager.lastHitAt < 2 && (
          <circle cx={e.villager.x} cy={e.villager.y} r={3.2 + (e.clock % 1) * 2.4} fill="none" stroke="#e05050" strokeWidth={0.55}
            opacity={Math.max(0, 0.9 - (e.clock % 1) * 0.65)} />
        )}
        <circle cx={e.villager.x} cy={e.villager.y} r={2.4} fill="#5ab0f0" stroke="#123a5a" strokeWidth={0.5} />
        <text x={e.villager.x} y={e.villager.y - 4} textAnchor="middle" fontSize={3.6} fill="#5ab0f0">Vous</text>
      </g>

      {/* Campements gobelins de la vague en préparation : visibles par tous dès l'annonce (même dans le brouillard) */}
      {(e.waveState === "warned" || e.waveState === "active") && e.camps.map((c) => (
        <g key={c.id}>
          <circle cx={c.x} cy={c.y} r={6} fill="none" stroke="#d05050" strokeWidth={0.5} strokeDasharray="1.4 1.1" opacity={0.8} />
          <text x={c.x} y={c.y + 2.4} textAnchor="middle" fontSize={6}>⛺</text>
          <text x={c.x} y={c.y + 10} textAnchor="middle" fontSize={3} fill="#e8a0a0">Camp gobelin</text>
        </g>
      ))}

      {/* Gobelins : visibles par tous pendant l'attaque, sinon seulement de près (ou pour le maire).
          Barre de vie au-dessus dès qu'ils sont blessés. */}
      {e.goblins.map((g) => {
        const maxHp = 35 + Math.max(0, e.waveIdx) * 8;
        const hurt = g.hp < maxHp - 0.5;
        return (
          <g key={g.id} opacity={isMayor || e.waveState === "active" || seen(g.x, g.y) ? 1 : 0}>
            <circle cx={g.x} cy={g.y} r={2.2} fill="#d05050" stroke="#5a2020" strokeWidth={0.5} />
            <text x={g.x} y={g.y + 1.8} textAnchor="middle" fontSize={2.6} fill="#fff">G</text>
            {hurt && (
              <g>
                <rect x={g.x - 3} y={g.y - 5.4} width={6} height={0.9} rx={0.3} fill="#2a1414" />
                <rect x={g.x - 3} y={g.y - 5.4} width={6 * Math.max(0, g.hp / maxHp)} height={0.9} rx={0.3} fill="#e05a5a" />
              </g>
            )}
          </g>
        );
      })}

      {/* Éclaireurs gobelins : voleurs du coffre, visibles dès l'annonce du raid.
          Barre de vie au-dessus dès qu'ils sont blessés (poursuite en cours). */}
      {e.raiders.map((r) => {
        const hurt = r.hp < 22 - 0.5;
        return (
          <g key={r.id} opacity={isMayor || seen(r.x, r.y) || near(r.x, r.y) ? 1 : 0}>
            <circle cx={r.x} cy={r.y} r={2.2} fill="#c07830" stroke="#5a3010" strokeWidth={0.5} />
            <text x={r.x} y={r.y + 1.8} textAnchor="middle" fontSize={2.6} fill="#fff">{r.phase === "fuite" ? "🎒" : "👺"}</text>
            {r.phase === "fuite" && <text x={r.x} y={r.y - 3.4} textAnchor="middle" fontSize={2.6} fill="#f0c040">s'enfuit !</text>}
            {hurt && (
              <g>
                <rect x={r.x - 3} y={r.y - 5.4} width={6} height={0.9} rx={0.3} fill="#2a1a10" />
                <rect x={r.x - 3} y={r.y - 5.4} width={6 * Math.max(0, r.hp / 22)} height={0.9} rx={0.3} fill="#e09040" />
              </g>
            )}
          </g>
        );
      })}

      {/* Donjon : il n'est JAMAIS révélé par les cases découvertes — seulement en
          s'approchant (ou pour le maire en vue TEST). Une case connue ne le montre pas. */}
      {e.dungeon && (() => {
        const d = e.dungeon!;
        const def = DUNGEON_DEFS[d.idx];
        const vis = isMayor || near(d.x, d.y);
        if (!vis) return null;
        const bossDown = d.progress > DUNGEON_ROOMS;
        return (
          <g key="dungeon">
            <circle cx={d.x} cy={d.y} r={5.5} fill="#2a2438" stroke={bossDown ? "#b070e0" : "#706090"} strokeWidth={0.6} />
            <text x={d.x} y={d.y + 2.2} textAnchor="middle" fontSize={5.4}>🕳️</text>
            <text x={d.x} y={d.y + 10} textAnchor="middle" fontSize={2.8} fill="#c8b8e8">{def.name}</text>
            {bossDown && <text x={d.x} y={d.y - 6.8} textAnchor="middle" fontSize={2.6} fill="#b070e0">boss vaincu 🎁</text>}
          </g>
        );
      })()}

      </svg>
      {canPan && (
        <button
          className="absolute bottom-2 right-2 z-10 rounded-full border border-white/25 bg-black/70 px-3 py-1.5 text-xs active:bg-black/90"
          onClick={() => setPan({ x: 0, y: 0 })}
        >
          🏛️ Recentrer
        </button>
      )}
    </div>
  );
}

// ---------- Panneaux villageois ----------

function VillagerStatCard({ e }: { e: Engine }) {
  const v = e.villager;
  const full = invTotal(v.inv) >= carryCap(e);
  // Feedback de combat : la barre de santé pulse juste après un coup reçu.
  const hitRef = useRef({ hp: v.hp, at: 0 });
  if (v.hp < hitRef.current.hp - 1e-6) hitRef.current.at = Date.now();
  hitRef.current.hp = v.hp;
  const justHit = Date.now() - hitRef.current.at < 900;
  return (
    <Card title="Villageois">
      <Bar label="Santé" value={v.hp} max={100} color={justHit ? "#ff6060" : "#e05a5a"} pulse={justHit} />
      <div className="mt-2" />
      <Bar label="Énergie" value={v.energy} max={100} color="#5ab0f0" />
      <div className="mt-2" />
      <Bar label={`Porté sur soi (${Math.floor(invTotal(v.inv))}/${carryCap(e)})`} value={invTotal(v.inv)} max={carryCap(e)} color="#7ad07a" />
      {v.task.kind === "dungeonFight" && e.dungeon && (e.dungeon.roomHp > 0 || e.dungeon.bossHp > 0) && (() => {
        const d = e.dungeon!;
        const boss = d.progress >= DUNGEON_ROOMS;
        const max = boss ? DUNGEON_BOSS_HP : DUNGEON_MOB_HP[Math.min(d.progress, DUNGEON_MOB_HP.length - 1)];
        const hp = Math.max(0, boss ? d.bossHp : d.roomHp);
        return (
          <div className="mt-2">
            <Bar label={boss ? `⚔️ ${DUNGEON_DEFS[d.idx].boss}` : `⚔️ Monstre (salle ${d.progress + 1})`} value={hp} max={max} color="#b070e0" />
          </div>
        );
      })()}
      <div className="mt-2" />
      <Bar label={`Coffre perso à la mairie (${Math.floor(invTotal(v.chest))}/${CHEST_CAP})`} value={invTotal(v.chest)} max={CHEST_CAP} color="#b8c878" />
      <div className="mt-2 text-xs text-white/80">{v.status}</div>
      {full && <div className="mt-1 text-xs font-semibold text-amber-400">⚠️ Inventaire plein : retournez à la mairie déposer.</div>}
    </Card>
  );
}

function VillagerChestCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  const atTown = dist(v.x, v.y, TOWN.x, TOWN.y) < 9;
  return (
    <Card title={`Coffre personnel (à la mairie) — ${Math.floor(invTotal(v.chest))}/${CHEST_CAP}`}>
      {!atTown && <div className="mb-2 text-[11px] text-white/50">Vous devez être à la mairie pour déposer ou reprendre.</div>}
      {(Object.keys(RES) as ResKey[]).map((k) => (
        <div key={k} className="flex items-center justify-between py-1 text-xs">
          <span style={{ color: RES[k].color }}>{RES[k].label}</span>
          <span className="flex items-center gap-2">
            <span>{Math.floor(v.chest[k])}</span>
            <button className="rounded bg-white/10 px-2.5 py-1.5 text-[10px] active:bg-white/20 disabled:opacity-30"
              disabled={!atTown || v.chest[k] < 1 || invTotal(v.inv) >= carryCap(e)}
              onClick={() => act("takeChest", k)}>prendre</button>
          </span>
        </div>
      ))}
    </Card>
  );
}

function DepositCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  const atTown = dist(v.x, v.y, TOWN.x, TOWN.y) < 9;
  const empty = invTotal(v.inv) === 0;
  return (
    <Card title="Déposer vos ressources (mairie)" tone="sky">
      {!atTown && <div className="mb-2 text-[11px] text-amber-300">Approchez-vous de la mairie pour déposer.</div>}
      {atTown && empty && <div className="mb-2 text-[11px] text-white/50">Vos mains sont vides : rien à déposer pour l'instant.</div>}
      <div className="flex flex-col gap-2">
        <button className="rounded-lg bg-emerald-800/70 px-3 py-2.5 text-left text-xs active:bg-emerald-700 disabled:opacity-40" disabled={!atTown || empty} onClick={() => act("deposit", "clan")}>
          🏛️ Tout au coffre de clan <span className="text-white/50">(anonyme — finance les constructions du maire ; <b>personne ne peut le reprendre</b>)</span>
        </button>
        <button className="rounded-lg bg-amber-800/70 px-3 py-2.5 text-left text-xs active:bg-amber-700 disabled:opacity-40" disabled={!atTown || empty} onClick={() => act("deposit", "perso")}>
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
    <Card title={`Sur moi (${Math.floor(invTotal(v.inv))}/${carryCap(e)})`}>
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

function TavernCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  const tavern = e.builds.find((b) => b.bld === "taverne1" || b.bld === "taverne2");
  if (!tavern || dist(v.x, v.y, tavern.x, tavern.y) >= 5) return null;
  const rate = REST_RATE_TAVERNE[e.taverneLevel];
  return (
    <div className="border-t border-white/10 bg-amber-950/60 px-3 py-2">
      <div className="mb-1 text-[11px] font-semibold text-amber-200">🍺 Taverne (niv. {e.taverneLevel})</div>
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-white/70">Repos ici : +{rate} énergie/min (santé remontée aussi). Coûte 1 pain / 10 énergie. À la mairie : gratuit mais très lent (~3 h réelles à x1).</span>
        <button className="shrink-0 rounded-lg bg-emerald-800/80 px-3 py-2 text-[11px] text-white active:bg-emerald-700" onClick={() => act("rest")}>Se reposer</button>
      </div>
    </div>
  );
}

function VillagerBuildingCard({ e }: { e: Engine }) {
  const v = e.villager;
  const b = e.builds.find((b) => dist(v.x, v.y, b.x, b.y) < 5 && b.bld !== "forge" && b.bld !== "taverne1" && b.bld !== "taverne2");
  if (!b) return null;
  const def = BUILDINGS[b.bld];
  const extra = b.bld === "champ"
    ? (() => {
      const n = e.nodes.find((n) => n.kind === "ble" && n.x === b.x && n.y === b.y);
      return n ? ` Stock actuel : ${Math.floor(n.stock)} pains.` : "";
    })()
    : b.bld === "maison"
      ? ` Population du village : ${2 + e.builds.filter((x) => x.bld === "maison").length * 5}.`
      : b.bld.startsWith("muraille")
        ? (() => {
          const maxHp = WALL_MAX_HP[(b.lvl ?? 1) - 1];
          const hp = Math.max(0, Math.round(b.hp ?? maxHp));
          return hp <= 0
            ? " ⚠️ Ce tronçon est DÉTRUIT : brèche dans la défense, le maire doit le réparer."
            : ` Structure du tronçon : ${hp}/${maxHp}${b.lvl === 2 ? " (niv. 2)" : ""}. Les gobelins doivent le casser ou passer par les portes.`;
        })()
        : b.bld === "atelier2" || b.bld === "atelier1"
          ? ` Bonus actuel : +${e.atelierLevel === 1 ? 25 : 55} % de récolte de bois.`
          : "";
  return (
    <div className="border-t border-white/10 bg-white/5 px-3 py-2">
      <div className="text-[11px] font-semibold text-white/80">{def.icon} {def.label}</div>
      <div className="text-[11px] text-white/60">{def.gain}.{extra}</div>
    </div>
  );
}

function ForgeCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const v = e.villager;
  const forge = e.builds.find((b) => b.bld === "forge");
  if (!forge || dist(v.x, v.y, forge.x, forge.y) >= 5) return null;
  const open = (Object.keys(CRAFTS) as CraftRecipe[]).filter((r) => e.unlocked.includes(r));
  const locked = (Object.keys(CRAFTS) as CraftRecipe[]).filter((r) => !e.unlocked.includes(r));
  return (
    <div className="border-t border-white/10 bg-stone-900/80 px-3 py-2">
      <div className="mb-1 text-[11px] font-semibold text-amber-200">🔨 Forge</div>
      {e.research && <div className="mb-1 text-[11px] text-amber-300">🔬 Recherche en cours : {CRAFTS[e.research.recipe].label} ({Math.max(0, Math.ceil(e.research.endsAt - e.clock))} min de jeu restantes).</div>}
      {open.length === 0 && <div className="mb-1 text-[11px] text-white/50">Aucune recette débloquée : le maire doit les débloquer (📜 Ordres, coffre de clan).</div>}
      <div className="flex flex-wrap gap-2">
        {open.map((r) => {
          const c = CRAFTS[r];
          const can = (Object.keys(c.cost) as ResKey[]).every((k) => v.inv[k] >= (c.cost[k] ?? 0)) && !(r === "gourdin" && v.weapon >= 1) && !(r === "epeeFer" && v.weapon === 2);
          return (
            <button key={r} className="rounded-lg bg-stone-600/80 px-2.5 py-1.5 text-[11px] text-white active:bg-stone-500 disabled:opacity-40" disabled={!can} onClick={() => act("craft", r)}>
              {c.label} ({Object.entries(c.cost).map(([k, n]) => `${n} ${RES[k as ResKey].label.toLowerCase()}`)} · {c.minutes} min{c.desc ? ` · ${c.desc}` : ""})
            </button>
          );
        })}
      </div>
      {locked.length > 0 && <div className="mt-1 text-[10px] text-white/40">Recettes verrouillées : {locked.map((r) => CRAFTS[r].label).join(", ")}.</div>}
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
      {e.dayEventId === "marche" && <div className="mb-1 text-[11px] font-semibold text-amber-300">🛒 Marché exceptionnel : tout rapporte double aujourd'hui !</div>}
      {carried.length === 0 && <div className="text-[11px] text-white/50">Votre sac est vide : rien à convertir.</div>}
      <div className="flex flex-wrap gap-2">
        {carried.map((k) => (
          <button key={k} className="rounded-lg bg-fuchsia-900/70 px-2.5 py-1.5 text-[11px] text-white active:bg-fuchsia-800" onClick={() => act("convert", k)}>
            {RES[k].label} ×{Math.floor(v.inv[k])} → +{(v.inv[k] * PREMIUM_RATE[k] * (e.dayEventId === "marche" ? 2 : 1)).toFixed(2)} 💎
          </button>
        ))}
      </div>
    </div>
  );
}

// ---------- Panneaux maire ----------

function MayorStatusCard({ e }: { e: Engine }) {
  const m = e.mayor;
  return (
    <Card title="Maire" tone="amber">
      <Bar label="Vie du maire (sa mort = fin de partie)" value={m.hp} max={250} color="#f0c040" />
      <div className="mt-2 text-xs text-white/80">{m.status}</div>
      <div className="mt-1 text-xs font-semibold text-fuchsia-300">Salaire accumulé (bloqué) : {m.premiumLocked.toFixed(2)} 💎</div>
      <div className="mt-1 text-[11px] text-white/50">Le maire reste à la mairie : il dirige, construit librement autour du village (📜 Ordres, coffre de clan) et peut bâtir la muraille en 4 tronçons (NE, SE, SO, NO) : cliquez un tronçon sur la carte pour le réparer ou le renforcer. Il marque ses découvertes (et celles du villageois) avec des pictogrammes depuis l'onglet 🗺️ Carte.</div>
    </Card>
  );
}

function BuildCard({ e, act, pendingBuild, cancelBuild }: { e: Engine; act: (a: string, payload?: any) => void; pendingBuild: BuildingId | null; cancelBuild: () => void }) {
  if (e.directive) {
    const info = chantierInfo(e.directive);
    const rest = Math.max(0, Math.ceil(e.directive.endsAt - e.clock));
    return (
      <Card title="Chantier en cours (1 maximum)">
        <div className="text-xs font-semibold">{info.icon} {info.label}</div>
        <div className="mt-1 text-xs text-white/70">Terminé à {clockLabel(e.directive.endsAt)} ({rest} min de jeu restantes).</div>
      </Card>
    );
  }
  if (pendingBuild) {
    const def = BUILDINGS[pendingBuild];
    const inside = INSIDE_VILLAGE.has(pendingBuild);
    return (
      <Card title="Placement du bâtiment" tone="amber">
        <div className="text-xs">Touchez la carte pour placer : <b>{def.label}</b>.</div>
        <div className="mt-1 text-[11px] text-white/60">
          {inside
            ? "Ce bâtiment doit être dans l'enceinte du village : à l'intérieur du cercle en pointillés autour de la mairie."
            : "Ce bâtiment peut être placé même en dehors du village (pensez à le mettre près des forêts pour l'atelier)."}
        </div>
        <button className="mt-2 w-full rounded-lg bg-red-900/60 px-3 py-2 text-[11px] text-white active:bg-red-800" onClick={cancelBuild}>Annuler</button>
      </Card>
    );
  }
  const buildable = (Object.keys(BUILDINGS) as BuildingId[]).filter((id) =>
    id === "atelier1" ? e.atelierLevel === 0
      : id === "atelier2" ? e.atelierLevel === 1
        : id === "taverne1" ? e.taverneLevel === 0
          : id === "taverne2" ? e.taverneLevel === 1
            : id.startsWith("muraille") ? !e.builds.some((b) => b.bld === id)
              : true
  );
  return (
    <Card title="Construire (maire) : placement libre">
      <div className="mb-2 text-[11px] text-white/50">Les ressources sont prises dans le coffre de clan. Choisissez un bâtiment, puis touchez la carte pour le placer où vous voulez (les tronçons de muraille se lancent directement : leur place est prédéfinie). Astuce : cliquez un bâtiment déjà construit pour le gérer, un emplacement 🏹 de tour pour celle-ci, ou la muraille pour ses tronçons.</div>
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

function buildableIds(e: Engine): BuildingId[] {
  return (Object.keys(BUILDINGS) as BuildingId[]).filter((id) =>
    id === "atelier1" ? e.atelierLevel === 0
      : id === "atelier2" ? e.atelierLevel === 1
        : id === "taverne1" ? e.taverneLevel === 0
          : id === "taverne2" ? e.taverneLevel === 1
            : id.startsWith("muraille") ? !e.builds.some((b) => b.bld === id)
              : true
  );
}

function PlanCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const addable = buildableIds(e).filter((id) => !e.plan.includes(id));
  return (
    <Card title="Programme de construction (priorités du maire)">
      <div className="mb-2 text-[11px] text-white/50">Le projet n°1 s'affiche en bandeau pour le villageois : il sait ainsi quoi récolter, sans consigne détaillée.</div>
      {e.plan.length === 0 && <div className="text-xs text-white/40">Programme vide : ajoutez des projets ci-dessous.</div>}
      {e.plan.map((id, idx) => {
        const def = BUILDINGS[id];
        return (
          <div key={`${id}-${idx}`} className="mb-1 flex items-center justify-between rounded-lg bg-white/5 px-2 py-1.5 text-xs">
            <span className="font-semibold">{idx + 1}. {def.icon} {def.label}</span>
            <span className="flex gap-1">
              <button className="rounded bg-white/10 px-2 py-1 text-[10px] active:bg-white/20 disabled:opacity-30" disabled={idx === 0} onClick={() => act("planMove", { idx, dir: -1 })}>↑</button>
              <button className="rounded bg-white/10 px-2 py-1 text-[10px] active:bg-white/20 disabled:opacity-30" disabled={idx === e.plan.length - 1} onClick={() => act("planMove", { idx, dir: 1 })}>↓</button>
              <button className="rounded bg-red-900/60 px-2 py-1 text-[10px] active:bg-red-800" onClick={() => act("planRemove", idx)}>✕</button>
            </span>
          </div>
        );
      })}
      {addable.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-2">
          {addable.map((id) => (
            <button key={id} className="rounded-lg bg-white/10 px-2.5 py-2 text-[11px] active:bg-white/20" onClick={() => act("planAdd", id)}>
              + {BUILDINGS[id].icon} {BUILDINGS[id].label}
            </button>
          ))}
        </div>
      )}
    </Card>
  );
}

function SiteCard({ e }: { e: Engine }) {
  const d = e.directive!;
  const info = chantierInfo(d);
  const bm = chantierBuildMin(d);
  const done = Math.max(0, Math.min(1, (e.clock - (d.endsAt - bm)) / bm));
  const rest = Math.max(0, Math.ceil(d.endsAt - e.clock));
  const lvl = d.towerLvl ?? 1;
  return (
    <Card title="Chantier en cours" tone="amber">
      <div className="text-sm font-semibold">{info.icon} {info.label}</div>
      {d.towerSlot
        ? <div className="mt-1 text-xs text-white/70">Portée {TOWER_RANGE[lvl - 1]} · {TOWER_DMG[lvl - 1]} dégâts par flèche · une flèche toutes les {TOWER_INTERVAL[lvl - 1]} min de jeu.</div>
        : <div className="mt-1 text-xs text-white/70">{BUILDINGS[d.bld as BuildingId].gain}.</div>}
      <div className="mt-2">
        <Bar label={`Avancement (${Math.round(done * 100)} %)`} value={done * 100} max={100} color="#f0c040" />
      </div>
      <div className="mt-2 text-xs text-white/80">Terminé à {clockLabel(d.endsAt)} ({rest} min de jeu restantes).</div>
      <div className="mt-1 text-[11px] text-white/50">Financé par le coffre de clan. Un seul chantier à la fois : le suivant pourra être placé dès celui-ci achevé.</div>
    </Card>
  );
}

function BuildingCard({ e, act, idx, close }: { e: Engine; act: (a: string, payload?: any) => void; idx: number; close: () => void }) {
  const b = e.builds[idx];
  if (!b) { close(); return null; }
  const def = BUILDINGS[b.bld];
  const canDirect = !e.directive;
  const upgrade: { to: BuildingId } | null =
    b.bld === "taverne1" ? { to: "taverne2" } : b.bld === "atelier1" ? { to: "atelier2" } : null;
  const stockNode = b.bld === "champ" ? e.nodes.find((n) => n.kind === "ble" && n.x === b.x && n.y === b.y) : null;
  return (
    <Card title={`${def.icon} ${def.label}`} tone="amber">
      <div className="text-xs text-white/80">{def.gain}.</div>
      {b.bld === "champ" && stockNode && (
        <div className="mt-1 text-xs">
          Stock actuel : {Math.floor(stockNode.stock)} pains (aucune repousse : à ressemer quand c'est épuisé).
          {e.fieldReseedAt > 0 ? (
            <div className="mt-1 text-amber-300">🌾 Ressemage en cours : terminé à {clockLabel(e.fieldReseedAt)} ({Math.max(0, Math.ceil(e.fieldReseedAt - e.clock))} min).</div>
          ) : stockNode.stock <= 0.5 && (
            <button className="mt-2 w-full rounded-lg bg-emerald-800/70 px-3 py-2 text-xs text-white active:bg-emerald-700 disabled:opacity-40"
              disabled={e.clan.ble < FIELD_RESEED_COST}
              onClick={() => act("reseedField")}>
              🌾 Ressemer le champ ({FIELD_RESEED_COST} pains · {FIELD_RESEED_MIN} min)
            </button>
          )}
          {stockNode.stock <= 0.5 && e.fieldReseedAt === 0 && e.clan.ble < FIELD_RESEED_COST && (
            <div className="mt-1 text-[11px] text-red-300">Il manque {FIELD_RESEED_COST - Math.floor(e.clan.ble)} pains au coffre de clan.</div>
          )}
        </div>
      )}
      {b.bld === "maison" && <div className="mt-1 text-xs">Le village compte {2 + e.builds.filter((x) => x.bld === "maison").length * 5} habitants.</div>}

      {b.bld === "forge" && (
        <div className="mt-2">
          <div className="mb-2 text-[11px] text-white/50">Recherchez les recettes (coût en ressources ET temps de recherche, payés avec le coffre de clan). Une fois achevée, la recette devient forgeable par le villageois, sur place.</div>
          {(Object.keys(CRAFTS) as CraftRecipe[]).map((r) => {
            const c = CRAFTS[r];
            const cost = UNLOCK_COST[r];
            const done = e.unlocked.includes(r);
            const can = (Object.keys(cost) as ResKey[]).every((k) => e.clan[k] >= (cost[k] ?? 0));
            return (
              <div key={r} className="mb-1 flex items-center justify-between rounded-lg bg-white/5 px-2 py-1.5 text-xs">
                <span>
                  {c.label}
                  {!done && <span className="ml-1 text-white/50">({Object.entries(cost).map(([k, n]) => `${n} ${RES[k as ResKey].label.toLowerCase()}`).join(" + ")} · {RESEARCH_MIN[r] / 60} h de recherche)</span>}
                </span>
                {done
                  ? <span className="text-emerald-400">✓ débloquée</span>
                  : e.research?.recipe === r
                    ? <span className="text-amber-300">🔬 recherche… {Math.max(0, Math.ceil(e.research.endsAt - e.clock))} min</span>
                    : e.research
                      ? <span className="text-white/40">recherche en cours</span>
                      : <button className="rounded bg-emerald-800/70 px-2.5 py-1.5 text-[10px] text-white active:bg-emerald-700 disabled:opacity-40" disabled={!can} onClick={() => act("unlockRecipe", r)}>🔍 Rechercher</button>}
              </div>
            );
          })}
        </div>
      )}

      {upgrade && (
        <div className="mt-2">
          <button className="w-full rounded-lg bg-emerald-800/70 px-3 py-2.5 text-left text-xs text-white active:bg-emerald-700 disabled:opacity-40"
            disabled={!canDirect || (Object.keys(BUILDINGS[upgrade.to].need) as ResKey[]).some((k) => e.clan[k] < (BUILDINGS[upgrade.to].need[k] ?? 0))}
            onClick={() => act("upgradeBld", idx)}>
            ⬆️ Améliorer : {BUILDINGS[upgrade.to].label}<br />
            <span className="text-white/60">{(Object.keys(BUILDINGS[upgrade.to].need) as ResKey[]).map((k) => `${BUILDINGS[upgrade.to].need[k]} ${RES[k].label.toLowerCase()}`).join(" + ")} · {BUILDINGS[upgrade.to].buildMin / 60} h de jeu · {BUILDINGS[upgrade.to].gain}</span>
          </button>
          {!canDirect && <div className="mt-1 text-[10px] text-white/40">Un chantier est déjà en cours : attendez qu'il soit achevé.</div>}
        </div>
      )}
    </Card>
  );
}

// Panneau d'UN SEUL emplacement de tour de guet (cliqué directement sur la carte).
function TowerSlotCard({ e, act, slotId, close }: { e: Engine; act: (a: string, payload?: any) => void; slotId: string; close: () => void }) {
  const s = TOWER_SLOTS.find((x) => x.id === slotId);
  if (!s) return null;
  const seg = WALL_SEGS.find((w) => w.id === s.seg);
  const segBuilt = e.builds.some((b) => b.bld === `muraille${s.seg}`);
  const t = e.towers.find((x) => x.slot === s.id);
  const canDirect = !e.directive;
  return (
    <Card title={`🏹 Tour de guet — ${s.name}`} tone="amber">
      {!segBuilt ? (
        <div className="text-xs text-white/70">Construisez d'abord la muraille {seg ? seg.name : s.seg} : la tour ne peut pas être bâtie sans son tronçon.</div>
      ) : !t ? (
        (() => {
          const need = TOWER_NEED[0];
          const can = (Object.keys(need) as ResKey[]).every((k) => e.clan[k] >= (need[k] ?? 0));
          return (
            <div>
              <div className="mb-1 text-[11px] text-white/60">Emplacement libre, sur la muraille {seg ? seg.name : s.seg}.</div>
              <button className="w-full rounded-lg bg-emerald-800/70 px-3 py-2 text-left text-[11px] text-white active:bg-emerald-700 disabled:opacity-40"
                disabled={!canDirect || !can}
                onClick={() => act("buildTower", s.id)}>
                🏗️ Construire la tour · {Object.entries(need).map(([k, n]) => `${n} ${RES[k as ResKey].label.toLowerCase()}`).join(" + ")} · {TOWER_MIN[0] / 60} h de jeu
              </button>
              {!canDirect && <div className="mt-1 text-[10px] text-white/40">Un chantier est déjà en cours : attendez qu'il soit achevé.</div>}
            </div>
          );
        })()
      ) : (() => {
        const nextNeed = t.lvl < 3 ? TOWER_NEED[t.lvl] : null;
        const canUp = nextNeed ? (Object.keys(nextNeed) as ResKey[]).every((k) => e.clan[k] >= (nextNeed[k] ?? 0)) : false;
        return (
          <div>
            <div className="mb-1 flex items-center justify-between text-xs font-semibold">
              <span>🏹 Niveau {t.lvl}</span>
              <span className="font-normal text-white/50">portée {TOWER_RANGE[t.lvl - 1]} · {TOWER_DMG[t.lvl - 1]} dég. / {TOWER_INTERVAL[t.lvl - 1]} min</span>
            </div>
            {nextNeed ? (
              <button className="w-full rounded-lg bg-emerald-800/70 px-3 py-2 text-left text-[11px] text-white active:bg-emerald-700 disabled:opacity-40"
                disabled={!canDirect || !canUp}
                onClick={() => act("upgradeTower", s.id)}>
                ⬆️ Niv. {t.lvl + 1} : portée {TOWER_RANGE[t.lvl]} · {TOWER_DMG[t.lvl]} dég. / {TOWER_INTERVAL[t.lvl]} min · {Object.entries(nextNeed).map(([k, n]) => `${n} ${RES[k as ResKey].label.toLowerCase()}`).join(" + ")} · {TOWER_MIN[t.lvl] / 60} h de jeu
              </button>
            ) : (
              <div className="text-[11px] text-white/50">Tour au niveau maximum (3) : portée, dégâts et cadence optimaux.</div>
            )}
            {canDirect ? null : <div className="mt-1 text-[10px] text-white/40">Un chantier est déjà en cours : attendez qu'il soit achevé.</div>}
          </div>
        );
      })()}
      <div className="mt-2 text-[10px] text-white/40">Chaque emplacement se gère séparément : cliquez une autre tour sur la carte pour son propre panneau.</div>
      <button className="mt-2 w-full rounded-lg bg-white/10 px-3 py-1.5 text-[11px] active:bg-white/20" onClick={close}>Fermer</button>
    </Card>
  );
}

function WallCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const canDirect = !e.directive;
  return (
    <Card title="🧱 Murailles du village" tone="amber">
      <div className="mb-2 text-[11px] text-white/50">Quatre tronçons indépendants autour du village, percés de 4 portes (N, E, S, O). Personne ne traverse un tronçon : la horde doit le casser ou passer par une porte. Réparation payée avec le coffre de clan.</div>
      {WALL_SEGS.map((seg) => {
        const b = e.builds.find((x) => x.bld === `muraille${seg.id}`);
        if (!b) {
          const def = BUILDINGS[`muraille${seg.id}` as BuildingId];
          const can = (Object.keys(def.need) as ResKey[]).every((k) => e.clan[k] >= def.need[k]);
          return (
            <div key={seg.id} className="mb-2 rounded-lg bg-white/5 p-2">
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>{seg.icon} Muraille {seg.name}</span>
                <span className="font-normal text-white/50">non construite</span>
              </div>
              <button className="mt-1 w-full rounded-lg bg-emerald-800/70 px-3 py-2 text-left text-[11px] text-white active:bg-emerald-700 disabled:opacity-40"
                disabled={!canDirect || !can}
                onClick={() => act("buildWall", seg.id)}>
                🏗️ Construire · {(Object.keys(def.need) as ResKey[]).map((k) => `${def.need[k]} ${RES[k].label.toLowerCase()}`).join(" + ")} · {def.buildMin / 60} h de jeu
              </button>
              {!canDirect && <div className="mt-1 text-[10px] text-white/40">Un chantier est déjà en cours : attendez qu'il soit achevé.</div>}
            </div>
          );
        }
        const maxHp = WALL_MAX_HP[(b.lvl ?? 1) - 1];
        const hp = Math.max(0, b.hp ?? maxHp);
        const dead = hp <= 0;
        const repCost = Math.ceil((maxHp - hp) / 2);
        return (
          <div key={seg.id} className="mb-2 rounded-lg bg-white/5 p-2">
            <div className="flex items-center justify-between text-xs font-semibold">
              <span>{dead ? "💥" : "🧱"} Muraille {seg.name}{b.lvl === 2 ? " (niv. 2)" : ""}</span>
              <span className={dead ? "text-red-400" : "text-white/60"}>{dead ? "DÉTRUITE" : `${Math.round(hp)}/${maxHp}`}</span>
            </div>
            <div className="mt-1">
              <Bar label="Structure" value={hp} max={maxHp} color={hp / maxHp < 0.5 ? "#c08a40" : "#8b9098"} />
            </div>
            <div className="mt-2 flex gap-2">
              <button className="flex-1 rounded-lg bg-sky-800/70 px-2 py-2 text-[11px] text-white active:bg-sky-700 disabled:opacity-40"
                disabled={hp >= maxHp || e.clan.pierre < repCost}
                onClick={() => act("repairWall", seg.id)}>
                🧰 Réparer ({repCost} pierre)
              </button>
              {b.lvl !== 2 && (
                <button className="flex-1 rounded-lg bg-emerald-800/70 px-2 py-2 text-[11px] text-white active:bg-emerald-700 disabled:opacity-40"
                  disabled={!canDirect || (Object.keys(WALL_UPG_NEED) as ResKey[]).some((k) => e.clan[k] < (WALL_UPG_NEED[k] ?? 0))}
                  onClick={() => act("upgradeWall", seg.id)}>
                  ⬆️ Renfort niv. 2 (300 pts)
                </button>
              )}
            </div>
            <div className="mt-2 text-[10px] text-white/40">🏹 Tours de guet : cliquez directement un emplacement de tour sur la carte (près des portes et sur l'arc) pour la construire ou l'améliorer — chaque tour a son propre panneau.</div>
          </div>
        );
      })}
    </Card>
  );
}

function OrderCard({ e, act }: { e: Engine; act: (a: string, payload?: any) => void }) {
  const [why, setWhy] = useState("");
  const send = (order: string) => act("setOrder", why.trim() ? `${order} — ${why.trim()}` : order);
  const presets: { label: string; order: string }[] = [
    { label: "🪵 Bois", order: "Récoltez du bois" },
    { label: "🪨 Pierre", order: "Récoltez de la pierre" },
    { label: "🍞 Pain", order: "Récoltez du pain" },
    { label: "⚙️ Fer", order: "Récoltez du fer" },
    { label: "🔨 Forgez", order: "Forgez des armes" },
    { label: "🛡️ Défense", order: "Préparez-vous à l'attaque" },
    { label: "🏦 Déposez", order: "Déposez au coffre de clan" },
    { label: "😴 Repos", order: "Reposez-vous" },
  ];
  return (
    <Card title="Ordre au village (visible par tous)">
      {e.order && (
        <div className="mb-2 rounded-lg bg-amber-500/10 p-2 text-xs text-amber-200">
          Ordre en place depuis {clockLabel(e.order.at)} : {e.order.text}
          <button className="ml-2 rounded bg-white/10 px-2 py-1 text-[10px] active:bg-white/20" onClick={() => act("clearOrder")}>lever l'ordre</button>
        </div>
      )}
      <div className="mb-2 text-[11px] text-white/50">Choisissez un ordre, et dites pourquoi : le villageois le voit en bandeau et dans le chat.</div>
      <div className="flex flex-wrap gap-2">
        {presets.map((p) => (
          <button key={p.label} className="rounded-lg bg-white/10 px-2.5 py-2 text-[11px] active:bg-white/20" onClick={() => send(p.order)}>
            {p.label}
          </button>
        ))}
      </div>
      <input
        className="mt-2 w-full rounded-lg bg-black/40 px-3 py-2.5 text-xs text-white outline-none ring-1 ring-white/10 focus:ring-amber-400/60"
        placeholder="Pourquoi cet ordre ? (facultatif, ex : « il faut finir la taverne »)"
        value={why}
        onChange={(ev) => setWhy(ev.target.value)}
      />
    </Card>
  );
}

function ClanCard({ e }: { e: Engine }) {
  return (
    <Card title="Coffre de clan (dépôts anonymes — finance les constructions)">
      {(Object.keys(RES) as ResKey[]).map((k) => (
        <div key={k} className="flex justify-between py-1 text-xs">
          <span style={{ color: RES[k].color }}>{RES[k].label}</span>
          <span>{Math.floor(e.clan[k])}</span>
        </div>
      ))}
      <div className="mt-2 text-[11px] text-white/50">Dépôt uniquement : personne ne peut reprendre ces ressources. Elles servent aux constructions, réparations et recherches payées par le maire.</div>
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
  const [selectedBld, setSelectedBld] = useState<number | null>(null);
  const [pendingBuild, setPendingBuild] = useState<BuildingId | null>(null);

  const [started, setStarted] = useState(false);
  const [modal, setModal] = useState<string | null>(null);
  const [nodeSel, setNodeSel] = useState<string | null>(null); // TEST (à retirer) : gisement consulté
  const [slotSel, setSlotSel] = useState<string | null>(null); // emplacement de tour consulté

  useEffect(() => {
    const iv = setInterval(() => {
      const e = engineRef.current;
      if (started && !e.endState) {
        const hpBefore = e.villager.hp;
        tick(e, e.speed * 0.25); // minutes de jeu toutes les 250 ms
        // Feedback physique : le téléphone vibre brièvement quand le villageois encaisse un coup.
        if (e.villager.hp < hpBefore - 1e-6 && typeof navigator !== "undefined" && (navigator as any).vibrate) {
          try { (navigator as any).vibrate(60); } catch {}
        }
      }
      setTick((t) => t + 1);
    }, 250);
    return () => clearInterval(iv);
  }, [started]);

  const e = engineRef.current;
  const ctx = contextAction(e);

  // Lancement direct d'un tronçon de muraille : emplacement prédéfini, aucun clic.
  const startWall = (eng: Engine, segId: WallSegId) => {
    const bldId = `muraille${segId}` as BuildingId;
    if (eng.directive || eng.builds.some((b) => b.bld === bldId)) return;
    const def = BUILDINGS[bldId];
    const missing = (Object.keys(def.need) as ResKey[]).filter((k) => eng.clan[k] < def.need[k]);
    if (missing.length > 0) {
      eng.mayor.status = `Il manque au coffre de clan : ${missing.map((k) => `${def.need[k] - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
      return;
    }
    (Object.keys(def.need) as ResKey[]).forEach((k) => { eng.clan[k] -= def.need[k]; });
    const seg = WALL_SEGS.find((s) => s.id === segId)!;
    const D = Math.PI / 180;
    eng.directive = { bld: bldId, x: TOWN.x + VILLAGE_R * Math.cos(seg.mid * D), y: TOWN.y + VILLAGE_R * Math.sin(seg.mid * D), endsAt: eng.clock + def.buildMin };
    pushChat(eng, "systeme", `🏗️ Chantier lancé : ${def.label} (${def.buildMin / 60} h de jeu).`);
  };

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
        else if (c.kind === "dungeon") {
          const d = eng.dungeon!;
          if (d.progress > DUNGEON_ROOMS && !d.lootTaken) act("dungeonLoot");
          else act("dungeonFight");
        }
        break;
      }
      case "rest": v.task = { kind: "rest" }; break;
      case "eatBread": {
        // Manger un pain de son inventaire (possible en marchant) : +20 énergie.
        if (v.inv.ble < 1) { v.status = "Aucun pain sur vous. Récoltez des provisions de pain (🍞) et gardez-en pour la route."; break; }
        if (v.energy >= 100) { v.status = "Vous êtes en pleine forme : gardez le pain pour la route."; break; }
        v.inv.ble -= 1;
        v.energy = Math.min(100, v.energy + EAT_ENERGY);
        v.status = `Vous mangez un pain : +${EAT_ENERGY} énergie (${Math.floor(v.inv.ble)} restant(s) sur vous).`;
        break;
      }
      case "stop": v.task = { kind: "idle" }; break;
      case "reviveVillager": {
        // Le maire clique sur le villageois à terre : relève en 1 h de jeu.
        if (v.hp > 0.8) { m.status = "Le villageois est déjà debout."; break; }
        if (v.downUntil > 0) { m.status = "La relève est déjà en cours."; break; }
        v.downUntil = eng.clock + 60;
        v.status = "Le maire vous relève... 60 min de jeu restantes.";
        m.status = "🩹 Relève lancée : le villageois sera de nouveau sur pied dans 1 h de jeu (50 PV).";
        pushLog(eng, "🩹 Le maire a commencé à relever le villageois (1 h de jeu).");
        pushChat(eng, "systeme", "🩹 Le maire soigne le villageois à terre : il sera de nouveau sur pied dans 1 h de jeu (50 PV). Il regagnera ensuite santé et énergie à la mairie.");
        break;
      }
      case "skillPower": {
        // 💥 Coup puissant : dégâts x3 pendant 1 h de jeu.
        if (v.energy < 10) { v.status = "Pas assez d'énergie pour Coup puissant (10 ⚡)."; break; }
        v.energy -= 10;
        v.buffPower = eng.clock + 60;
        v.status = "💥 Coup puissant ! Vos dégâts sont triplés pendant 1 h de jeu.";
        break;
      }
      case "skillBreath": {
        // 💨 Second souffle : +15 PV immédiatement.
        if (v.energy < 15) { v.status = "Pas assez d'énergie pour Second souffle (15 ⚡)."; break; }
        if (v.hp >= 100) { v.status = "Vous êtes déjà en pleine santé."; break; }
        v.energy -= 15;
        v.hp = Math.min(100, v.hp + 15);
        v.status = `💨 Second souffle : +15 PV (${Math.round(v.hp)} PV).`;
        break;
      }
      case "skillGuard": {
        // 🛡️ Parade : dégâts subis divisés par 2 pendant 30 min de jeu.
        if (v.energy < 12) { v.status = "Pas assez d'énergie pour Parade (12 ⚡)."; break; }
        v.energy -= 12;
        v.buffGuard = eng.clock + 30;
        v.status = "🛡️ Parade ! Les dégâts subis sont divisés par 2 pendant 30 min de jeu.";
        break;
      }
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
          const before = invTotal(eng.clan);
          (Object.keys(RES) as ResKey[]).forEach((k) => { eng.clan[k] += Math.floor(v.inv[k]); v.inv[k] = 0; });
          v.status = `Déposé au coffre de clan (anonyme) : +${Math.floor(invTotal(eng.clan) - before)}. Personne ne peut le reprendre.`;
          pushLog(eng, `Un dépôt anonyme de ${Math.floor(invTotal(eng.clan) - before)} ressources a été ajouté au coffre de clan.`);
        }
        break;
      }
      case "takeChest": {
        const k = payload as ResKey;
        const space = carryCap(eng) - invTotal(v.inv);
        const q = Math.min(Math.floor(v.chest[k]), space);
        if (q > 0) { v.chest[k] -= q; v.inv[k] += q; }
        break;
      }
      case "convert": {
        const k = payload as ResKey;
        const qty = Math.floor(v.inv[k]);
        if (qty > 0) {
          const mult = eng.dayEventId === "marche" ? 2 : 1;
          v.premiumLocked += qty * PREMIUM_RATE[k] * mult;
          v.inv[k] -= qty;
          v.status = mult === 2 ? "Conversion effectuée : marché exceptionnel, double premium !" : "Conversion secrète effectuée à l'autel.";
        }
        break;
      }
      case "villagerMsg": {
        pushChat(eng, "villageois", payload);
        eng.lastVillagerMsg = eng.clock;
        break;
      }
      case "chooseBuild": {
        const id = payload as BuildingId;
        if (id.startsWith("muraille")) {
          // Emplacement prédéfini : le tronçon se lance directement, sans clic sur la carte.
          startWall(eng, id.slice("muraille".length) as WallSegId);
        } else {
          setPendingBuild(id);
          setModal(null);
        }
        break;
      }
      case "mayorMsg": pushChat(eng, "maire", payload); break;
      case "planAdd": {
        const id = payload as BuildingId;
        if (eng.plan.length < 6 && !eng.plan.includes(id)) eng.plan.push(id);
        pushChat(eng, "systeme", `📜 Programme du maire : ${eng.plan.map((b, i) => `${i + 1}. ${BUILDINGS[b].label}`).join(" · ") || "vide"}.`);
        break;
      }
      case "planMove": {
        const { idx, dir } = payload as { idx: number; dir: -1 | 1 };
        const j = idx + dir;
        if (j >= 0 && j < eng.plan.length) { const t = eng.plan[idx]; eng.plan[idx] = eng.plan[j]; eng.plan[j] = t; }
        break;
      }
      case "planRemove": {
        eng.plan.splice(payload as number, 1);
        pushChat(eng, "systeme", `📜 Programme du maire : ${eng.plan.map((b, i) => `${i + 1}. ${BUILDINGS[b].label}`).join(" · ") || "vide"}.`);
        break;
      }
      case "unlockRecipe": {
        // Recherche de recette : coût en ressources + temps de recherche.
        const r = payload as CraftRecipe;
        if (!eng.builds.some((b) => b.bld === "forge") || eng.unlocked.includes(r) || eng.research) break;
        const cost = UNLOCK_COST[r];
        const missing = (Object.keys(cost) as ResKey[]).filter((k) => eng.clan[k] < (cost[k] ?? 0));
        if (missing.length > 0) {
          m.status = `Il manque au coffre de clan pour la recherche ${CRAFTS[r].label} : ${missing.map((k) => `${(cost[k] ?? 0) - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
          break;
        }
        (Object.keys(cost) as ResKey[]).forEach((k) => { eng.clan[k] -= cost[k] ?? 0; });
        eng.research = { recipe: r, endsAt: eng.clock + RESEARCH_MIN[r] };
        pushChat(eng, "systeme", `🔬 Recherche lancée à la forge : ${CRAFTS[r].label} (${RESEARCH_MIN[r] / 60} h de jeu). La recette sera forgeable une fois achevée.`);
        break;
      }
      case "upgradeBld": {
        const idx = payload as number;
        const b = eng.builds[idx];
        if (!b || eng.directive) break;
        const next: BuildingId | null = b.bld === "taverne1" ? "taverne2" : b.bld === "atelier1" ? "atelier2" : null;
        if (!next) break;
        const def = BUILDINGS[next];
        const missing = (Object.keys(def.need) as ResKey[]).filter((k) => eng.clan[k] < def.need[k]);
        if (missing.length > 0) {
          m.status = `Il manque au coffre de clan pour l'amélioration : ${missing.map((k) => `${def.need[k] - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
          break;
        }
        (Object.keys(def.need) as ResKey[]).forEach((k) => { eng.clan[k] -= def.need[k]; });
        eng.directive = { bld: next, x: b.x, y: b.y, endsAt: eng.clock + def.buildMin };
        setSelectedBld(null);
        setModal(null);
        pushChat(eng, "systeme", `🏗️ Amélioration lancée : ${def.label} (${def.buildMin / 60} h de jeu).`);
        break;
      }
      case "setOrder": {
        eng.order = { text: payload as string, at: eng.clock };
        pushChat(eng, "maire", `📜 Ordre : ${payload}`);
        break;
      }
      case "clearOrder": eng.order = null; break;
      case "buildWall": startWall(eng, payload as WallSegId); break;
      case "buildTower": {
        const slotId = payload as string;
        const slot = TOWER_SLOTS.find((s) => s.id === slotId);
        if (!slot || eng.directive || eng.towers.some((t) => t.slot === slotId)) break;
        if (!eng.builds.some((b) => b.bld === `muraille${slot.seg}`)) break; // il faut son tronçon
        const need = TOWER_NEED[0];
        const missing = (Object.keys(need) as ResKey[]).filter((k) => eng.clan[k] < (need[k] ?? 0));
        if (missing.length > 0) {
          m.status = `Il manque au coffre de clan : ${missing.map((k) => `${(need[k] ?? 0) - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
          break;
        }
        (Object.keys(need) as ResKey[]).forEach((k) => { eng.clan[k] -= need[k] ?? 0; });
        const p = slotPoint(slot);
        eng.directive = { towerSlot: slotId, towerLvl: 1, x: p.x, y: p.y, endsAt: eng.clock + TOWER_MIN[0] };
        pushChat(eng, "systeme", `🏗️ Chantier lancé : ${towerSlotLabel(slotId)} (${TOWER_MIN[0] / 60} h de jeu).`);
        break;
      }
      case "upgradeTower": {
        const slotId = payload as string;
        const t = eng.towers.find((x) => x.slot === slotId);
        if (!t || eng.directive || t.lvl >= 3) break;
        const need = TOWER_NEED[t.lvl];
        const missing = (Object.keys(need) as ResKey[]).filter((k) => eng.clan[k] < (need[k] ?? 0));
        if (missing.length > 0) {
          m.status = `Il manque au coffre de clan : ${missing.map((k) => `${(need[k] ?? 0) - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
          break;
        }
        (Object.keys(need) as ResKey[]).forEach((k) => { eng.clan[k] -= need[k] ?? 0; });
        const slot = TOWER_SLOTS.find((s) => s.id === slotId)!;
        const p = slotPoint(slot);
        eng.directive = { towerSlot: slotId, towerLvl: t.lvl + 1, x: p.x, y: p.y, endsAt: eng.clock + TOWER_MIN[t.lvl] };
        pushChat(eng, "systeme", `🏗️ Renfort lancé : ${towerSlotLabel(slotId)} niveau ${t.lvl + 1} (${TOWER_MIN[t.lvl] / 60} h de jeu).`);
        break;
      }
      case "reseedField": {
        const champ = eng.builds.find((b) => b.bld === "champ");
        const node = champ ? eng.nodes.find((n) => n.kind === "ble" && n.x === champ.x && n.y === champ.y) : null;
        if (!champ || !node) { m.status = "Aucun champ construit."; break; }
        if (eng.fieldReseedAt > 0) { m.status = "Le ressemage est déjà en cours."; break; }
        if (node.stock > 0.5) { m.status = "Le champ n'est pas encore épuisé : inutile de le ressemer."; break; }
        if (eng.clan.ble < FIELD_RESEED_COST) { m.status = `Il manque ${FIELD_RESEED_COST - Math.floor(eng.clan.ble)} pains au coffre de clan pour ressemer le champ.`; break; }
        eng.clan.ble -= FIELD_RESEED_COST;
        eng.fieldReseedAt = eng.clock + FIELD_RESEED_MIN;
        m.status = `Ressemage lancé (20 pains) : le champ sera plein à ${clockLabel(eng.fieldReseedAt)}.`;
        pushLog(eng, `🌾 Le maire a fait ressemer le champ (${FIELD_RESEED_COST} pains du coffre de clan, ${FIELD_RESEED_MIN} min).`);
        break;
      }
      case "payTribute": {
        const n = Math.max(0, eng.waveIdx);
        const c = tributeCost(n);
        if (eng.waveState !== "warned") { m.status = "Aucune attaque à repousser par le tribut."; break; }
        if (eng.clan.ble < c.ble || eng.clan.pierre < c.pierre) { m.status = `Tribut impossible : il manque des ressources (il faut ${c.ble} pains + ${c.pierre} pierre au coffre de clan).`; break; }
        eng.clan.ble -= c.ble;
        eng.clan.pierre -= c.pierre;
        eng.waveState = "none";
        eng.camps = [];
        pushLog(eng, `💰 Le tribut a été payé (${c.ble} pains + ${c.pierre} pierre) : la vague ${n + 1} fait demi-tour.`);
        pushChat(eng, "systeme", "💰 Le maire a payé le tribut : les gobelins renoncent à attaquer aujourd'hui. Mais ils reviendront dans 3 jours, et le tribut sera plus cher.");
        break;
      }
      case "dungeonFight": {
        const d = eng.dungeon;
        if (!d) break;
        if (v.hp <= 0) break;
        if (dist(v.x, v.y, d.x, d.y) >= 7) { v.status = "Approchez-vous du donjon pour y entrer."; break; }
        v.task = { kind: "dungeonFight" };
        v.status = d.progress >= DUNGEON_ROOMS ? "Vous affrontez le boss du donjon !" : "Vous entrez dans le donjon...";
        break;
      }
      case "dungeonLeave": {
        if (v.task.kind === "dungeonFight") { v.task = { kind: "idle" }; v.status = "Vous sortez du donjon, blessé mais vivant."; }
        break;
      }
      case "dungeonLoot": {
        const d = eng.dungeon;
        if (!d || d.lootTaken || d.progress <= DUNGEON_ROOMS) break;
        if (dist(v.x, v.y, d.x, d.y) >= 7) { v.status = "Revenez au donjon pour le fouiller."; break; }
        d.lootTaken = true;
        const def = DUNGEON_DEFS[d.idx];
        if (!eng.artifacts.includes(def.loot)) eng.artifacts.push(def.loot);
        eng.clan.fer += 6;
        eng.clan.lingotFer += 2;
        v.task = { kind: "idle" };
        pushLog(eng, `🎁 Donjon pillé : ${ARTIFACTS[def.loot].label} (équipement UNIQUE) ! +6 fer et +2 lingots de fer au coffre de clan.`);
        pushChat(eng, "systeme", `🎁 Le donjon ${def.name} a été pillé : équipement unique obtenu — ${ARTIFACTS[def.loot].icon} ${ARTIFACTS[def.loot].label} (${ARTIFACTS[def.loot].desc}). Effet permanent !`);
        v.status = `Butin : ${ARTIFACTS[def.loot].label} (équipement unique, effet permanent) !`;
        eng.dungeon = null;
        pushLog(eng, "🕳️ Le donjon vidé s'effondre et disparaît à jamais.");
        break;
      }
      case "repairWall": {
        const segId = payload as WallSegId;
        const b = eng.builds.find((x) => x.bld === `muraille${segId}`);
        if (!b) break;
        const maxHp = WALL_MAX_HP[(b.lvl ?? 1) - 1];
        const hp = b.hp ?? maxHp;
        if (hp >= maxHp) break;
        const cost = Math.ceil((maxHp - hp) / 2);
        if (eng.clan.pierre < cost) {
          m.status = `Il manque ${cost - eng.clan.pierre} pierre au coffre de clan pour réparer la muraille ${wallSegLabel(segId)}.`;
          break;
        }
        eng.clan.pierre -= cost;
        b.hp = maxHp;
        pushLog(eng, `🧱 Muraille ${wallSegLabel(segId)} réparée (${cost} pierre).`);
        break;
      }
      case "upgradeWall": {
        const segId = payload as WallSegId;
        const bldId = `muraille${segId}` as BuildingId;
        const b = eng.builds.find((x) => x.bld === bldId);
        if (!b || eng.directive || (b.lvl ?? 1) !== 1) break;
        const missing = (Object.keys(WALL_UPG_NEED) as ResKey[]).filter((k) => eng.clan[k] < (WALL_UPG_NEED[k] ?? 0));
        if (missing.length > 0) {
          m.status = `Il manque au coffre de clan pour le renfort : ${missing.map((k) => `${(WALL_UPG_NEED[k] ?? 0) - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
          break;
        }
        (Object.keys(WALL_UPG_NEED) as ResKey[]).forEach((k) => { eng.clan[k] -= WALL_UPG_NEED[k] ?? 0; });
        eng.directive = { bld: bldId, x: b.x, y: b.y, endsAt: eng.clock + WALL_UPG_MIN, upg: true };
        pushChat(eng, "systeme", `🏗️ Renfort lancé : muraille ${wallSegLabel(segId)} niveau 2 (${WALL_UPG_MIN / 60} h de jeu).`);
        break;
      }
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

  // Placement libre : le maire pose le bâtiment en attente où il veut (vue principale ou Carte).
  // Règle : les bâtiments du village doivent rester dans le cercle ; d'autres peuvent sortir.
  const placeBuild = (eng: Engine, x: number, y: number) => {
    if (!pendingBuild) return;
    const m = eng.mayor;
    if (INSIDE_VILLAGE.has(pendingBuild) && dist(x, y, TOWN.x, TOWN.y) > VILLAGE_R) {
      m.status = "Ce bâtiment doit être dans l'enceinte du village : à l'intérieur du cercle en pointillés.";
      return;
    }
    const def = BUILDINGS[pendingBuild];
    const missing = (Object.keys(def.need) as ResKey[]).filter((k) => eng.clan[k] < def.need[k]);
    if (missing.length > 0) {
      m.status = `Il manque au coffre de clan : ${missing.map((k) => `${def.need[k] - eng.clan[k]} ${RES[k].label.toLowerCase()}`).join(", ")}.`;
      return;
    }
    (Object.keys(def.need) as ResKey[]).forEach((k) => { eng.clan[k] -= def.need[k]; });
    eng.directive = { bld: pendingBuild, x, y, endsAt: eng.clock + def.buildMin };
    setPendingBuild(null);
    pushChat(eng, "systeme", `🏗️ Chantier lancé : ${def.label} (${def.buildMin / 60} h de jeu).`);
  };

  // Clic sur un bâtiment construit : ouvre son panneau de gestion (les deux rôles).
  // Les tronçons de muraille sont exclus : ils ont leur propre panneau.
  const bldClick = (eng: Engine, x: number, y: number): boolean => {
    const idx = eng.builds.findIndex((b) => !b.bld.startsWith("muraille") && dist(x, y, b.x, b.y) < 8);
    if (idx < 0) return false;
    setSelectedBld(idx);
    setModal("batiment");
    return true;
  };

  // Clic près de l'anneau de la muraille : panneau des 4 tronçons (maire seulement).
  const wallClick = (x: number, y: number): boolean => Math.abs(dist(x, y, TOWN.x, TOWN.y) - VILLAGE_R) < 9;

  // Clic sur un emplacement de tour (tronçon construit) : panneau de CETTE tour uniquement.
  const slotClick = (eng: Engine, x: number, y: number): boolean => {
    const s = TOWER_SLOTS.find((sl) => eng.builds.some((b) => b.bld === `muraille${sl.seg}`) && dist(x, y, slotPoint(sl).x, slotPoint(sl).y) < 5);
    if (!s) return false;
    setSlotSel(s.id);
    setModal("tour");
    return true;
  };

  // Clics sur la Carte du maire (vue complète) : pictogramme, construction, bâtiment ou chantier.
  const carteClick = (x: number, y: number) => {
    const eng = engineRef.current;
    if (pendingBuild) { placeBuild(eng, x, y); return; }
    if (pendingPicto) {
      eng.pictos.push({ id: eng.nextId++, x, y, icon: pendingPicto, expiresAt: eng.clock + PICTO_TTL });
      setPendingPicto(null);
      pushChat(eng, "systeme", "📍 Le maire a placé un pictogramme sur la carte.");
      return;
    }
    // Chantier en cours : un clic dessus ouvre son avancement.
    // Relève du villageois à terre (cliquer dessus).
    if (eng.villager.hp <= 0.8 && dist(x, y, eng.villager.x, eng.villager.y) < 6) { act("reviveVillager"); return; }
    if (eng.directive && dist(x, y, eng.directive.x, eng.directive.y) < 8) { setModal("chantier"); return; }
    if (bldClick(eng, x, y)) return;
    if (slotClick(eng, x, y)) return; // emplacement de tour : son propre panneau
    // TEST (à retirer) : le maire peut consulter n'importe quel gisement sur la carte.
    if (TEST_MAYOR_SEES_ALL) {
      const n = eng.nodes.find((n) => dist(x, y, n.x, n.y) < 4);
      if (n) { setNodeSel(n.id); setModal("gisement"); return; }
    }
    if (eng.dungeon && dist(x, y, eng.dungeon.x, eng.dungeon.y) < 6) { setModal("donjon"); return; }
    if (wallClick(x, y)) { setModal("muraille"); return; }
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
      // Gestion réservée au maire : chantier (avancement) et bâtiments (panneau).
      // Relève du villageois à terre : un clic dessus lance le timer de 1 h.
      if (eng.villager.hp <= 0.8 && dist(x, y, eng.villager.x, eng.villager.y) < 6) { act("reviveVillager"); return; }
      if (eng.directive && dist(x, y, eng.directive.x, eng.directive.y) < 8) {
        setModal("chantier");
        return;
      }
      if (bldClick(eng, x, y)) return;
      if (slotClick(eng, x, y)) return; // emplacement de tour : son propre panneau
      if (eng.dungeon && dist(x, y, eng.dungeon.x, eng.dungeon.y) < 6) { setModal("donjon"); return; }
      if (wallClick(x, y)) { setModal("muraille"); return; }
      m.status = "Choisissez une construction dans 📜 Ordres, puis touchez la carte pour la placer.";
    } else {
      const v = eng.villager;
      if (v.hp <= 0) return;
      // Le villageois peut consulter l'avancement du chantier en cliquant dessus.
      if (eng.directive && dist(x, y, eng.directive.x, eng.directive.y) < 8) {
        setModal("chantier");
        return;
      }
      const g = eng.goblins.find((g) => dist(x, y, g.x, g.y) < 4);
      if (g) { v.task = { kind: "fight", goblinId: g.id }; return; }
      const rd = eng.raiders.find((r) => dist(x, y, r.x, r.y) < 4);
      if (rd) { v.task = { kind: "fightRaid", raidId: rd.id }; return; }
      // Donjon : on ne peut le toucher qu'une fois à proximité (il n'est jamais visible de loin)
      if (eng.dungeon && dist(x, y, eng.dungeon.x, eng.dungeon.y) < 6 && dist(eng.dungeon.x, eng.dungeon.y, v.x, v.y) < 12) { setModal("donjon"); return; }
      const n = eng.nodes.find((n) => dist(x, y, n.x, n.y) < 3.5 && eng.revealed.has(tileKey(n.x, n.y)));
      const target = n ? { x: n.x, y: n.y } : { x, y };
      const label = n ? n.label : "exploration";
      const raw = findPath(eng, eng.revealed, v.x, v.y, target.x, target.y);
      if (!raw) {
        v.status = "Trop loin : zone inconnue. Explorez case par case.";
        return;
      }
      const pts = smoothPath(eng, eng.revealed, v.x, v.y, target, raw);
      v.task = pts.length > 0 ? { kind: "gotoPath", pts, label } : { kind: "idle" };
      if (pts.length === 0) v.status = "Vous êtes déjà ici.";
    }
  };



  const switchRole = (r: "villageois" | "maire") => { setRole(r); setModal(null); setPendingBuild(null); setPendingPicto(null); setSelectedBld(null); setSlotSel(null); };

  return (
    <div className="flex h-[100dvh] justify-center bg-black">
      <div className="relative flex h-full w-full max-w-md flex-col bg-[#0e120d] text-white">
        {/* Barre supérieure */}
        <div className="flex items-center justify-between gap-2 border-b border-white/10 bg-black/50 px-3 py-2">
          <div className="min-w-0">
            <div className="truncate text-sm font-bold">⚔️ Ready or Not Medieval</div>
            <div className="text-[10px] text-white/60">{clockLabel(e.clock)} · Pop. {2 + e.builds.filter((b) => b.bld === "maison").length * 5} · à tenir jusqu'au jour 30</div>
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
          <MapView key={role} e={e} role={role} onMapClick={onMapClick} pendingBuild={role === "maire" ? pendingBuild : null} />
          <div className="pointer-events-none absolute left-2 right-2 top-2 flex flex-col gap-1">
            {e.plan.length > 0 && (() => {
              const id = e.plan[0];
              const def = BUILDINGS[id];
              const need = (Object.keys(def.need) as ResKey[]).map((k) => `${Math.min(def.need[k], Math.floor(e.clan[k]))}/${def.need[k]} ${RES[k].label.toLowerCase()}`).join(" · ");
              const next = e.plan.length > 1 ? ` (puis : ${BUILDINGS[e.plan[1]].label})` : "";
              return (
                <div className="rounded-lg border border-sky-500/60 bg-sky-950/90 p-2 text-[11px] font-semibold text-sky-200">
                  🎯 Projet du maire : {def.label} — coffre de clan : {need}{next}
                </div>
              );
            })()}
            {e.order && (
              <div className="rounded-lg border border-amber-500/60 bg-amber-950/90 p-2 text-[11px] font-semibold text-amber-200">
                📜 Ordre du maire : {e.order.text}
              </div>
            )}
            {(() => {
              const ev = DAY_EVENTS.find((ev) => ev.id === e.dayEventId);
              if (!ev || ev.id === "calme") return null;
              return (
                <div className="rounded-lg border border-sky-500/50 bg-sky-950/80 p-2 text-[11px] font-semibold text-sky-200">
                  📅 {ev.label} : {ev.desc}
                </div>
              );
            })()}
            {e.waveState === "warned" && (() => {
              const c = tributeCost(Math.max(0, e.waveIdx));
              const peutPayer = e.clan.ble >= c.ble && e.clan.pierre >= c.pierre;
              return (
                <div className="rounded-lg border border-red-500/60 bg-red-950/90 p-2 text-[11px] font-semibold text-red-200">
                  ⚠️ Attaque de gobelins à 20h00 ! Préparez-vous.
                  <div className="mt-1 font-normal text-white/70">Tribut possible : {c.ble} pains + {c.pierre} pierre, et la vague fait demi-tour (elles reviennent plus gourmandes).</div>
                  {role === "maire" && (
                    <button className="mt-1 w-full rounded-lg bg-amber-800/80 px-3 py-2 text-[11px] text-white active:bg-amber-700 disabled:opacity-40"
                      disabled={!peutPayer}
                      onClick={() => act("payTribute")}>
                      💰 Payer le tribut ({c.ble} 🍞 + {c.pierre} 🪨){!peutPayer && " — coffre de clan insuffisant"}
                    </button>
                  )}
                </div>
              );
            })()}
            {e.waveState === "active" && (
              <div className="rounded-lg border border-red-500/60 bg-red-950/90 p-2 text-[11px] font-semibold text-red-100">
                🧟 La horde descend de la montagne ! Touchez les gobelins pour les intercepter.
              </div>
            )}
          </div>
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
              <button className="rounded-xl bg-amber-800/70 px-4 text-sm active:bg-amber-700 disabled:opacity-40" disabled={e.villager.inv.ble < 1 || e.villager.energy >= 100} onClick={() => act("eatBread")}>🍞</button>
              <button className="rounded-xl bg-emerald-800/70 px-4 text-sm active:bg-emerald-700 disabled:opacity-40" disabled={dist(e.villager.x, e.villager.y, TOWN.x, TOWN.y) >= 9 && !e.builds.some((b) => (b.bld === "taverne1" || b.bld === "taverne2") && dist(e.villager.x, e.villager.y, b.x, b.y) < 5)} onClick={() => act("rest")}>😴</button>
            </div>
          ) : (
            <div className="flex items-center justify-between px-1 py-1.5 text-[11px] text-white/60">
              <span>{pendingBuild ? "Touchez la carte pour placer le bâtiment" : pendingPicto ? `Touchez la carte pour placer ${pendingPicto}` : "📜 Ordres : choisissez une construction, puis touchez la carte"}</span>
              {(pendingPicto || pendingBuild) && <button className="rounded bg-white/10 px-2 py-1 text-white/80" onClick={() => { setPendingPicto(null); setPendingBuild(null); }}>annuler</button>}
            </div>
          )}
        </div>

        {/* Panneaux contextuels (forge, autel) : apparaissent quand on est à côté */}
        {role === "villageois" && <ForgeCard e={e} act={act} />}
        {role === "villageois" && <TavernCard e={e} act={act} />}
        {role === "villageois" && <VillagerBuildingCard e={e} />}
        {role === "villageois" && <AltarCard e={e} act={act} />}

        {/* Bandeau de statut compact, toujours visible */}
        {role === "villageois" ? (
          <div className="flex items-center gap-3 border-t border-white/10 bg-black/70 px-3 py-1.5 text-[10px]">
            <span>❤️ {Math.round(e.villager.hp)}</span>
            <span>⚡ {Math.round(e.villager.energy)}</span>
            <span>🎒 {Math.floor(invTotal(e.villager.inv))}/{carryCap(e)}</span>
            <span>💎 {e.villager.premiumLocked.toFixed(2)}</span>
            {e.villager.hp <= 0.8 && <span>{e.villager.downUntil > 0 ? "🩹 relève..." : "💀 à terre"}</span>}
            {e.villager.buffPower > e.clock && <span>💥 x3</span>}
            {e.villager.buffGuard > e.clock && <span>🛡️ ÷2</span>}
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
              { icon: "⚔️", label: "Combat", id: "skills" },
              { icon: "🏦", label: "Mairie", id: "mairie" },
              { icon: "🗺️", label: "Carte", id: "carteV" },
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
        {modal === "skills" && (
          <Modal title="⚔️ Compétences (consomment de l'énergie)" onClose={() => setModal(null)}>
            <div className="flex flex-col gap-2">
              <button
                className={`rounded-lg px-4 py-2.5 text-left text-sm font-semibold active:brightness-125 ${e.villager.energy >= 10 ? "bg-red-800" : "bg-white/10 text-white/40"}`}
                disabled={e.villager.energy < 10}
                onClick={() => act("skillPower")}
              >
                💥 Coup puissant — 10 ⚡<div className="text-[11px] font-normal text-white/70">Vos dégâts sont triplés pendant 1 h de jeu.</div>
              </button>
              <button
                className={`rounded-lg px-4 py-2.5 text-left text-sm font-semibold active:brightness-125 ${e.villager.energy >= 15 ? "bg-emerald-800" : "bg-white/10 text-white/40"}`}
                disabled={e.villager.energy < 15}
                onClick={() => act("skillBreath")}
              >
                💨 Second souffle — 15 ⚡<div className="text-[11px] font-normal text-white/70">+15 PV immédiatement.</div>
              </button>
              <button
                className={`rounded-lg px-4 py-2.5 text-left text-sm font-semibold active:brightness-125 ${e.villager.energy >= 12 ? "bg-sky-800" : "bg-white/10 text-white/40"}`}
                disabled={e.villager.energy < 12}
                onClick={() => act("skillGuard")}
              >
                🛡️ Parade — 12 ⚡<div className="text-[11px] font-normal text-white/70">Dégâts subis divisés par 2 pendant 30 min de jeu.</div>
              </button>
              <div className="text-[11px] text-white/50">Pendant une attaque (et dans un donjon), la récolte est impossible : ces compétences prennent le relais. Plus tard : classes et arbres de compétences.</div>
            </div>
          </Modal>
        )}

        {modal === "sac" && (
          <Modal title="🎒 Sac et compétences" onClose={() => setModal(null)}>
            <div className="flex flex-col gap-3">
              <VillagerInvCard e={e} />
              <VillagerStatCard e={e} />
              <SkillsCard e={e} />
              {e.artifacts.length > 0 && (
                <Card title="Équipements uniques (donjons)">
                  {e.artifacts.map((a) => (
                    <div key={a} className="py-0.5 text-xs">
                      {ARTIFACTS[a].icon} <b>{ARTIFACTS[a].label}</b> — {ARTIFACTS[a].desc}
                    </div>
                  ))}
                </Card>
              )}
            </div>
          </Modal>
        )}
        {modal === "mairie" && (
          <Modal title="🏦 Mairie : dépôts et coffre personnel" onClose={() => setModal(null)}>
            <div className="flex flex-col gap-3">
              <DepositCard e={e} act={act} />
              <ClanCard e={e} />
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
            <MayorStatusCard e={e} />
          </Modal>
        )}
        {modal === "ordres" && (
          <Modal title="📜 Ordres du maire" onClose={() => setModal(null)}>
            <div className="flex flex-col gap-3">
              <PlanCard e={e} act={act} />
              <OrderCard e={e} act={act} />
              <BuildCard e={e} act={act} pendingBuild={pendingBuild} cancelBuild={() => setPendingBuild(null)} />
            </div>
          </Modal>
        )}
        {modal === "coffre" && (
          <Modal title="🏦 Coffre de clan" onClose={() => setModal(null)}>
            <ClanCard e={e} />
          </Modal>
        )}
        {modal === "chantier" && e.directive && (
          <Modal title="🏗️ Chantier en cours" onClose={() => setModal(null)}>
            <SiteCard e={e} />
          </Modal>
        )}
        {modal === "batiment" && selectedBld != null && e.builds[selectedBld] && (
          <Modal title="🏠 Bâtiment du village" onClose={() => setModal(null)}>
            <BuildingCard e={e} act={act} idx={selectedBld} close={() => { setModal(null); setSelectedBld(null); }} />
          </Modal>
        )}
        {modal === "tour" && slotSel && (
          <Modal title="🏹 Tour de guet" onClose={() => { setModal(null); setSlotSel(null); }}>
            <TowerSlotCard e={e} act={act} slotId={slotSel} close={() => { setModal(null); setSlotSel(null); }} />
          </Modal>
        )}

        {modal === "muraille" && (
          <Modal title="🧱 Murailles du village" onClose={() => setModal(null)}>
            <WallCard e={e} act={act} />
          </Modal>
        )}
        {modal === "carte" && (
          <Modal title="🗺️ Carte du maire : vue complète" onClose={() => setModal(null)}>
            <div className="aspect-square w-full overflow-hidden rounded-lg border border-white/15 bg-black/40">
              <MapView e={e} role="maire" full onMapClick={carteClick} pendingBuild={pendingBuild} />
            </div>
            <div className="mt-1 text-[11px] text-white/50">Touchez la carte pour y placer le pictogramme choisi, ou pour placer le bâtiment en attente (le village est le cercle en pointillés autour de la mairie).</div>
            <div className="mt-2">
              <PictoCard e={e} picto={pendingPicto} setPicto={setPendingPicto} />
            </div>
          </Modal>
        )}
        {modal === "carteV" && (
          <Modal title="🗺️ Carte du village" onClose={() => setModal(null)}>
            <div className="aspect-square w-full overflow-hidden rounded-lg border border-white/15 bg-black/40">
              <MapView e={e} role="villageois" full onMapClick={onMapClick} pendingBuild={null} />
            </div>
            <div className="mt-1 text-[11px] text-white/50">Les pictogrammes du maire (📍⚠️⛏️), les campements gobelins et le programme de construction y sont visibles. Touchez la carte pour envoyer le villageois à cet endroit (zones connues seulement), ou le chantier en pointillés pour voir son avancement.</div>
          </Modal>
        )}
        {/* Donjon : progression, entrée, boss et butin (tap sur le trou sur la carte) */}
        {modal === "donjon" && e.dungeon && (() => {
          const d = e.dungeon;
          const def = DUNGEON_DEFS[d.idx];
          const boss = d.progress > DUNGEON_ROOMS;
          const atD = dist(e.villager.x, e.villager.y, d.x, d.y) < 7;
          const isV = role === "villageois";
          const loot = ARTIFACTS[def.loot];
          return (
            <Modal title={`🕳️ ${def.name}`} onClose={() => setModal(null)}>
              <div className="text-sm">{def.desc}</div>
              <div className="mt-2 text-xs">Boss : <b>{def.boss}</b></div>
              {boss ? (
                d.lootTaken ? (
                  <div className="mt-2 text-sm text-emerald-400">Le donjon a été pillé.</div>
                ) : (
                  <div className="mt-2 text-sm">Le boss est vaincu ! Un équipement <b>unique</b> attend : <b>{loot.icon} {loot.label}</b> — {loot.desc}.</div>
                )
              ) : (
                <div className="mt-2 text-sm">
                  Progression : <b>{d.progress}/{DUNGEON_ROOMS}</b> salles vaincues
                  {d.roomHp > 0 ? ` — monstre de la salle ${d.progress + 1} : ${Math.max(0, Math.ceil(d.roomHp))} PV` : d.progress >= DUNGEON_ROOMS ? " — le BOSS vous attend !" : ""}.
                </div>
              )}
              {isV && boss && !d.lootTaken && (
                <button className={`mt-3 w-full rounded-lg px-4 py-2.5 font-semibold active:brightness-125 ${atD ? "bg-fuchsia-700" : "bg-white/10 text-white/40"}`} disabled={!atD} onClick={() => act("dungeonLoot")}>
                  🎁 Fouiller le donjon{atD ? "" : " (approchez-vous)"}
                </button>
              )}
              {isV && !boss && (
                <button className={`mt-3 w-full rounded-lg px-4 py-2.5 font-semibold active:brightness-125 ${atD ? "bg-violet-700" : "bg-white/10 text-white/40"}`} disabled={!atD} onClick={() => act("dungeonFight")}>
                  {atD ? (d.progress >= DUNGEON_ROOMS ? "⚔️ Affronter le boss" : d.roomHp > 0 ? "⚔️ Continuer le combat" : "⚔️ Entrer dans le donjon") : "Trop loin : approchez-vous d'abord"}
                </button>
              )}
              {isV && !boss && d.roomHp > 0 && atD && (
                <button className="mt-2 w-full rounded-lg bg-white/10 px-4 py-2 text-sm active:bg-white/20" onClick={() => act("dungeonLeave")}>
                  ↩️ Sortir du donjon (le monstre récupère)
                </button>
              )}
              {!isV && <div className="mt-2 text-[11px] text-white/50">Le maire ne combat pas : marquez le donjon d'un pictogramme (🗺️) pour guider le villageois vers l'entrée.</div>}
              <div className="mt-2 text-[11px] text-white/50">Il s'enfoncera sous terre dans {Math.max(0, Math.ceil((d.expiresAt - e.clock) / 1440))} jour(s). Aucun donjon n'est visible sur les cases déjà découvertes : il surgit de terre.</div>
            </Modal>
          );
        })()}

        {/* TEST (à retirer) : fiche d'un gisement consulté par le maire sur la carte */}
        {modal === "gisement" && (() => {
          const n = e.nodes.find((nn) => nn.id === nodeSel);
          if (!n) return null;
          const empty = n.stock <= 0.5;
          return (
            <Modal title={`${n.icon} ${n.label}`} onClose={() => setModal(null)}>
              <div className="text-sm">{n.label}</div>
              <div className="mt-1 text-sm font-semibold" style={{ color: RES[n.kind].color }}>
                {empty ? "Épuisé" : `Stock restant : ${Math.floor(n.stock)} / ${n.maxStock}`}
              </div>
              <div className="mt-1 text-[11px] text-white/50">Consultation directe sur la carte (TEST, à retirer). Le villageois, lui, doit marcher jusqu'au gisement pour le voir.</div>
            </Modal>
          );
        })()}

        {/* Écran d'accueil */}
        {!started && (
          <div className="absolute inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/90 p-4">
            <div className="w-full max-w-md rounded-xl border border-white/15 bg-stone-900 p-5 shadow-2xl">
              <h2 className="text-xl font-bold">Maquette mobile : 1 maire + 1 villageois</h2>
              <ul className="mt-3 space-y-2 text-sm text-white/75">
                <li>🗺️ <b>Un vrai terrain</b> : des forêts denses à l'ouest, au nord, à l'est et au sud, une rivière au sud, une montagne au nord-est qui cache la pierre et le fer (avec des affleurements et des filons isolés ailleurs), des provisions de pain. Chaque ressource existe en <b>3 couronnes</b> : proche du village, un peu plus loin, et au plus loin (plus riche). Tout s'épuise et <b>rien ne repousse</b> — même le champ : quand il est vide, le maire peut le <b>ressemer pour 20 pains</b> (45 min).</li>
                <li>👀 <b>Aucune icône de ressource sur la carte</b> : on ne voit les gisements (et les autels) qu'autour de son personnage. C'est le maire qui marque les découvertes avec ses pictogrammes, visibles par tous. <b>TEST (à retirer)</b> : pour la maquette, le maire voit toute la carte et tous les gisements — touchez un gisement pour lire son stock.</li>
                <li>🧭 <b>Exploration case par case</b> : on ne se déplace qu'à travers les zones découvertes, plus une seule case de frontière par clic. Traverser l'inconnu est impossible ; chaque nouvelle case coûte un vrai voyage.</li>
                <li>📱 <b>Interface</b> : des boutons en bas ouvrent des fenêtres (sac, mairie, carte pour le villageois, ordres, coffre, chat pour le maire) — tout tient sur l'écran, sans défilement.</li>
                <li>🎒 <b>Petit inventaire</b> : 10 ressources max sur soi. Récoltez, revenez à la mairie, choisissez le dépôt : coffre personnel ou coffre de clan (anonyme, réservé aux constructions du maire).</li>
                <li>🏗️ <b>Construction libre</b> : le maire choisit un bâtiment dans 📜 Ordres (payé avec le coffre de clan), puis touche la carte pour le placer où il veut. Maisons, champ et tavernes restent dans l'enceinte du village (cercle en pointillés autour de la mairie) ; l'atelier de bûcheron peut sortir des murs, près des forêts.</li>
                <li>🍞 <b>Énergie</b> : marcher coûte très peu ; récolter fatigue. Mangez un <b>pain</b> de votre inventaire (bouton 🍞, même en marchant) pour +20 énergie. Le repos à la mairie est <b>gratuit mais très lent</b> (~3 h réelles à x1 pour 100 énergie) ; une taverne (puis sa niveau 2) récupère l'énergie bien plus vite, mais <b>coûte du pain</b> (1 pain pour 10 énergie).</li>
                <li>🧱 <b>Muraille</b> : 4 tronçons indépendants (nord-est, sud-est, sud-ouest, nord-ouest) formant un cercle de 14 cases de diamètre, percé de 4 portes (nord, est, sud, ouest). Impossible de traverser un tronçon : habitants comme gobelins passent par les portes... mais la horde peut aussi casser un tronçon pour entrer. Le maire clique un tronçon (ou la carte près du mur) pour le réparer (pierre) ou le renforcer au niveau 2. Chaque tronçon offre 4 <b>emplacements prédéfinis de tours de guet</b> (2 côté portes, 2 répartis sur l'arc) : une tour décoche des flèches sur les gobelins à portée, et se renforce (portée, dégâts, cadence).</li>
                <li>😴 <b>Épuisement</b> : à énergie 0, toutes les actions continuent mais 3× plus lentement. Repos à la mairie ou à la taverne pour récupérer.</li>
                <li>💀 <b>À terre</b> : quand le villageois tombe à 0,8 PV (ou moins), il s'effondre sur place. Le <b>maire doit cliquer sur lui</b> sur la carte pour lancer la relève : <b>1 h de jeu</b> plus tard, il se relève avec 50 PV, puis regagne santé et énergie à la mairie (ou à la taverne).</li>
                <li>⚔️ <b>Compétences</b> : pendant une attaque (et dans un donjon), la récolte est impossible — à la place, le villageois peut dépenser de l'énergie en compétences : 💥 Coup puissant (dégâts x3), 💨 Second souffle (+15 PV), 🛡️ Parade (dégâts ÷2). Des classes avec arbres de compétences arriveront plus tard.</li>
                <li>📈 <b>Compétences</b> : chaque récolte fait monter le niveau de la ressource récoltée (+4% de vitesse par niveau).</li>
                <li>🔨 <b>Forge à construire</b> : il n'y a pas de forge au départ. Le maire construit la Forge, puis lance la <b>recherche</b> des recettes une par une (gourdin, lingot de fer, épée) : chaque recherche coûte des ressources ET du temps. Le villageois ne peut forger que les recettes dont la recherche est achevée, sur place à la forge.</li>
                <li>⛩️ <b>Trois autels</b> à des distances croissantes (un proche du village, un à mi-distance, un au plus loin), que vous découvrez en marchant : convertir vos ressources en premium y est <b>secret</b>... mais marcher vers un autel ressemble à marcher vers un gisement voisin.</li>
                <li>🟡 <b>Maire</b> : même vue que le villageois (brouillard compris, carte 10× plus vaste avec caméra qui suit), plus l'onglet 🗺️ <b>Carte</b> : la carte complète, où il place ses pictogrammes visibles de tous et ses constructions. Dans 📜 Ordres, il fixe son <b>programme de construction</b> (le projet n°1 s'affiche au village avec les ressources à réunir) et donne des <b>ordres</b> (avec la raison), visibles en bandeau. Il reste à la mairie ; le coffre de clan finance.</li>
                <li>🧟 <b>Objectif</b> : tenir un mois, jusqu'à la fin du jour 30. Le jour 2 à 14h00, des <b>campements gobelins</b> apparaissent sur la carte : on voit d'où la vague va arriver, elle attaque à 20h00. Puis les vagues reviennent <b>toutes les 3 jours</b>, de plus en plus nombreuses et coriaces (camps à des endroits différents). Murailles réparées, tours de guet renforcées et armes forgées sont la clé. Si le maire meurt, tout le monde perd.</li>
                <li>📅 <b>Événements quotidiens</b> : chaque matin apporte son tirage (pluie, marché exceptionnel, tournée générale, journée fertile...), annoncé dans le bandeau et le chat.</li>
                <li>👺 <b>Éclaireurs et tribut</b> : entre les vagues, des éclaireurs gobelins tentent de voler le coffre de clan — touchez-les pour les intercepter et récupérer le butin. Avant une attaque, le maire peut aussi <b>payer un tribut</b> (pains + pierre, de plus en plus cher) pour que la vague fasse demi-tour.</li>
                <li>🕳️ <b>Donjons</b> : trois fois dans le mois, un donjon <b>sort de terre</b> quelque part — un jour tiré au hasard dans une fenêtre (entre les jours 4 et 8, puis 11 et 15, puis 18 et 22), <b>sans aucune annonce</b> : à vous de le chercher et de le trouver sur la carte. Il s'enfonce au bout de 4 jours. Aucune icône ne le trahit — même sur une case déjà découverte : il faut tomber dessus en marchant, ou attendre que le maire le marque d'un pictogramme. Le villageois y affronte 3 salles de monstres puis un <b>boss</b> ; le vaincre rapporte un <b>équipement UNIQUE à effet permanent</b> (Croc du Roi x7, Bottes du coureur, Sac sans fond) et du fer.</li>
                <li>👺 <b>Éclaireurs voleurs</b> : très rapides, ils filent jusqu'à la mairie, volent le coffre de clan et repartent d'où ils viennent. Tuez-les en route (touchez-les) et le butin est rendu au village ; laissez-les fuir et les ressources sont perdues.</li>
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

// Boot (généré) :
__ronmStage(95, "Lancement du village…");
ReactDOM.createRoot(document.getElementById("root")!).render(React.createElement(App));
(window as any).__ronmReady();
