export const ROW_HEIGHT = 48;
export const FIRST_COLUMN = 120;
export const COLUMN_WIDTH = 236;

const RIGHT = 1;
const LEFT = -1;

// Uma sub-ideia com a mesma cor do pai é desenhada num tom mais fraco;
// o nível conta quantas gerações seguidas carregam essa cor.
export function toneLevel(garden, id) {
  const chain = [...garden.ancestors(id), garden.get(id)].filter(Boolean);
  let level = 0;
  chain.forEach((idea, i) => {
    level = i > 0 && idea.color && idea.color === chain[i - 1].color ? level + 1 : 0;
  });
  return level;
}

// collapsed(idea, depth) diz se o ramo está recolhido: as sub-ideias dele
// não entram no mapa e o nó carrega quantas ideias ficaram escondidas.
export function layoutMindMap(garden, { singleSide = false, rootId = null, firstColumn = FIRST_COLUMN, columnWidth = COLUMN_WIDTH, collapsed = () => false } = {}) {
  const weights = new Map();
  const folded = new Set();
  const weigh = (id, depth) => {
    const children = garden.openChildrenOf(id);
    if (children.length && collapsed(garden.get(id), depth)) folded.add(id);
    const open = children.length && !folded.has(id);
    const weight = open ? children.reduce((sum, child) => sum + weigh(child.id, depth + 1), 0) : 1;
    weights.set(id, weight);
    return weight;
  };

  const roots = garden.openChildrenOf(rootId);
  roots.forEach(root => weigh(root.id, 1));

  const sides = splitBySide(roots, weights, singleSide);
  const nodes = [];
  const links = [];

  const place = (idea, depth, top, dir, parent) => {
    const weight = weights.get(idea.id);
    const shift = { x: parent.shift.x + idea.offsetX, y: parent.shift.y + idea.offsetY };
    const tint = idea.color ?? parent.tint;
    const tone = idea.color && idea.color === parent.color ? parent.tone + 1 : 0;
    nodes.push({
      id: idea.id,
      parentId: parent.id,
      title: idea.title,
      color: idea.color,
      icon: idea.icon,
      childCount: garden.openChildrenOf(idea.id).length,
      hidden: folded.has(idea.id) ? garden.openDescendantCount(idea.id) : 0,
      tint,
      tone,
      depth,
      dir,
      x: dir * (firstColumn + (depth - 1) * columnWidth) + shift.x,
      y: (top + weight / 2) * ROW_HEIGHT + shift.y
    });
    links.push({ from: parent.id, to: idea.id, dir, tint });
    if (folded.has(idea.id)) return;
    let childTop = top;
    garden.openChildrenOf(idea.id).forEach(child => {
      place(child, depth + 1, childTop, dir, { id: idea.id, shift, tint, color: idea.color, tone });
      childTop += weights.get(child.id);
    });
  };

  const focus = rootId ? garden.get(rootId) : null;
  const core = {
    id: rootId,
    shift: { x: 0, y: 0 },
    tint: focus ? inheritedTint(garden, rootId) : null,
    color: focus?.color ?? null,
    tone: focus ? toneLevel(garden, rootId) : 0
  };
  for (const { dir, ideas, total } of sides) {
    let top = -total / 2;
    ideas.forEach(root => {
      place(root, 1, top, dir, core);
      top += weights.get(root.id);
    });
  }

  return { nodes, links };
}

function inheritedTint(garden, id) {
  const chain = [...garden.ancestors(id), garden.get(id)];
  return chain.reduce((tint, idea) => idea?.color ?? tint, null);
}

function splitBySide(roots, weights, singleSide) {
  const right = { dir: RIGHT, ideas: [], total: 0 };
  const left = { dir: LEFT, ideas: [], total: 0 };
  roots.forEach(root => {
    const side = singleSide || right.total <= left.total ? right : left;
    side.ideas.push(root);
    side.total += weights.get(root.id);
  });
  return [right, left];
}

// Organizar: cada grupo de irmãos é reordenado pela altura em que está agora
// e volta para o lugar calculado pelo layout (sem deslocamentos manuais),
// então nada fica sobreposto e cada sub-ideia fica junto do seu pai.
export function organizePatches(garden, nodes) {
  const groups = new Map();
  nodes.forEach(node => groups.set(node.parentId, [...(groups.get(node.parentId) ?? []), node]));
  const patches = [];
  for (const siblings of groups.values()) {
    const positions = siblings.map(node => garden.get(node.id).position).sort((a, b) => a - b);
    [...siblings].sort((a, b) => a.y - b.y).forEach((node, i) => {
      const idea = garden.get(node.id);
      const patch = {};
      if (idea.position !== positions[i]) patch.position = positions[i];
      if (idea.offsetX) patch.offsetX = 0;
      if (idea.offsetY) patch.offsetY = 0;
      if (Object.keys(patch).length) patches.push({ id: node.id, patch });
    });
  }
  return patches;
}
