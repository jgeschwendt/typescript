// A statechart drawn twice from one xstate config in docs/data: the structure as a tree on the left, the states as
// nested boxes on the right. Opening or closing a state in either does it in both; hovering one lights it in both.
import { load } from './library.js';

const { CSS, document } = globalThis;

const GLYPHS = new Map([
  ['final', '◎'],
  ['parallel', '∥'],
]);

/**
`config` and its states as a tree of nodes: name, dotted path, kind, initial child, transitions and children.
*/
const nodeOf = (config, name, path) => {
  const kind = config.type ?? (config.states ? 'compound' : 'atomic');
  return {
    children: Object.entries(config.states ?? {}).map(([key, child]) =>
      nodeOf(child, key, `${path}.${key}`),
    ),
    initial: config.initial,
    kind,
    name,
    on: Object.entries(config.on ?? {}).map(([event, target]) => ({
      event,
      targets: [target].flat().map((one) => one || '·'),
    })),
    path,
  };
};

const element = (tag, classes, text) => {
  const made = document.createElement(tag);
  made.setAttribute('class', classes);
  if (text !== undefined) {
    made.textContent = text;
  }
  return made;
};

/**
A state's title row: the open/close chevron when it has children, the start mark when it is its parent's initial, its kind's glyph and its name.
*/
const titleOf = (node, initial) => {
  const row = element('div', 'sc-title');
  row.dataset.path = node.path;
  if (node.children.length > 0) {
    const chevron = element('button', 'sc-chevron');
    chevron.type = 'button';
    chevron.setAttribute('aria-expanded', 'true');
    chevron.setAttribute('aria-label', `${node.name}: open or close`);
    row.append(chevron);
  }
  if (initial) {
    row.append(element('span', 'sc-start', '↳'));
  }
  const glyph = GLYPHS.get(node.kind);
  if (glyph) {
    row.append(element('span', 'sc-glyph', glyph));
  }
  row.append(element('span', 'sc-name', node.name));
  return row;
};

/**
A state's transitions, one line each: `event → target`, several targets when guards pick.
*/
const transitionsOf = (node, lead) => {
  const list = element('ul', 'sc-on');
  for (const { event, targets } of node.on) {
    const line = element('li', '', `${lead}${event} → ${targets.join(' | ')}`);
    list.append(line);
  }
  return list;
};

const treeOf = (node, initial) => {
  const item = element('li', 'sc-item');
  item.dataset.path = node.path;
  item.append(titleOf(node, initial), transitionsOf(node, 'on '));
  if (node.children.length > 0) {
    const list = element('ul', 'sc-tree');
    for (const child of node.children) {
      list.append(treeOf(child, child.name === node.initial));
    }
    item.append(list);
  }
  return item;
};

/**
A state as a box: a parallel state's children are its regions, drawn dashed; a leaf lists its transitions under it.
*/
const boxOf = (node, initial, region) => {
  const box = element('section', `sc-box sc-${node.kind}${region ? ' sc-region' : ''}`);
  box.dataset.path = node.path;
  box.append(titleOf(node, initial));
  const body = element('div', 'sc-body');
  for (const child of node.children) {
    body.append(boxOf(child, child.name === node.initial, node.kind === 'parallel'));
  }
  box.append(body, transitionsOf(node, '↳ '));
  return box;
};

/**
Every `[data-path]` mark for `path`, in both views.
*/
const marks = (root, path, inner = '') =>
  root.querySelectorAll(`[data-path="${CSS.escape(path)}"]${inner}`);

const wire = (root) => {
  root.addEventListener('click', ({ target }) => {
    const chevron = target.closest('.sc-chevron');
    if (!chevron) {
      return;
    }
    const { path } = chevron.parentElement.dataset;
    const isOpen = chevron.getAttribute('aria-expanded') !== 'true';
    for (const mark of marks(root, path)) {
      mark.classList.toggle('is-closed', !isOpen);
    }
    for (const button of marks(root, path, ' > .sc-chevron')) {
      button.setAttribute('aria-expanded', String(isOpen));
    }
  });
  const light = (on) => (event) => {
    const title = event.target.closest('.sc-title');
    if (title) {
      for (const mark of marks(root, title.dataset.path)) {
        mark.classList.toggle('is-lit', on);
      }
    }
  };
  root.addEventListener('pointerover', light(true));
  root.addEventListener('pointerout', light(false));
};

const roots = [...document.querySelectorAll('[data-statechart]')];
const configs = await Promise.all(roots.map((root) => load(root.dataset.statechart)));
for (const [index, root] of roots.entries()) {
  const config = configs[index];
  const machine = nodeOf(config, config.id, config.id);
  const tree = element('ul', 'sc-tree sc-structure');
  tree.setAttribute('aria-label', `${config.id} structure`);
  tree.append(treeOf(machine, false));
  const canvas = element('div', 'sc-canvas');
  canvas.append(boxOf(machine, false, false));
  root.replaceChildren(tree, canvas);
  wire(root);
}
