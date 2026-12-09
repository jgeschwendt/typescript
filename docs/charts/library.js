// The charts' shared chrome: the data fetch, the legend and table toggle, the tooltip. Every chart mounts into a
// `.chart` root and draws into its frame; text goes in through d3's .text (textContent), never as HTML.
const { d3 } = globalThis;

const KEY_HEIGHT = 12;
const KEY_WIDTH = 24;
const TIP_GAP = 6;

/**
The legend and the table toggle in a bar on top; returns the toggle.
*/
const addBar = (top, legend) => {
  const bar = top.append('div').attr('class', 'chart-bar');
  const list = bar.append('ul').attr('class', 'chart-legend').attr('aria-label', 'legend');
  for (const { dash, label } of legend) {
    const item = list.append('li');
    item
      .append('svg')
      .attr('aria-hidden', 'true')
      .attr('class', 'chart-key')
      .attr('height', KEY_HEIGHT)
      .attr('width', KEY_WIDTH)
      .append('path')
      .attr('d', `M1,${KEY_HEIGHT / 2}H${KEY_WIDTH - 1}`)
      .attr('stroke-dasharray', dash);
    item.append('span').text(label);
  }
  return bar
    .append('button')
    .attr('aria-pressed', 'false')
    .attr('class', 'chart-toggle')
    .attr('type', 'button')
    .text('table');
};

/**
The `head` × `rows` table, as text.
*/
const addTable = (wrap, head, rows) => {
  const table = wrap.append('table');
  table
    .append('thead')
    .append('tr')
    .selectAll('th')
    .data(head)
    .join('th')
    .text((cell) => cell);
  table
    .append('tbody')
    .selectAll('tr')
    .data(rows)
    .join('tr')
    .selectAll('td')
    .data((row) => row)
    .join('td')
    .text((cell) => cell);
};

/**
The tooltip's text: a title over a list of `[key, value]` pairs.
*/
const fillTip = (tip, title, pairs) => {
  tip.selectAll('*').remove();
  tip.append('strong').text(title);
  const list = tip.append('dl');
  for (const [key, value] of pairs) {
    list.append('dt').text(key);
    list.append('dd').text(value);
  }
};

/**
Shows the tip under `element`, kept inside `root`.
*/
const placeTip = (root, tip, element) => {
  tip.node().removeAttribute('hidden');
  const box = root.getBoundingClientRect();
  const at = element.getBoundingClientRect();
  const left = Math.min(Math.max(0, at.left - box.left), box.width - tip.node().offsetWidth);
  tip.style('left', `${left}px`).style('top', `${at.bottom - box.top + TIP_GAP}px`);
};

/**
The tooltip's show(element, title, pairs).
*/
const tipShower = (root, tip) => (element, title, pairs) => {
  fillTip(tip, title, pairs);
  placeTip(root, tip, element);
};

const load = async (name) => {
  const response = await fetch(new URL(`../data/${name}`, import.meta.url));
  return response.json();
};

/**
Mount the chrome into `root`: a legend of `{ dash?, label }` line keys, the table toggle, the frame, a tooltip and the
table of `head` × `rows`; returns the frame, show(element, title, pairs) and hide().
*/
const mount = (root, { head, legend, rows }) => {
  root.replaceChildren();
  const top = d3.select(root);
  const toggle = addBar(top, legend);
  const frame = top.append('div').attr('class', 'chart-frame');
  const tip = top
    .append('div')
    .attr('class', 'chart-tip')
    .attr('hidden', '')
    .attr('role', 'tooltip');
  const wrap = top.append('div').attr('class', 'chart-table').attr('hidden', '');
  addTable(wrap, head, rows);
  const hide = () => tip.attr('hidden', '');
  toggle.on('click', () => {
    const isTable = toggle.attr('aria-pressed') !== 'true';
    toggle.attr('aria-pressed', String(isTable)).text(isTable ? 'chart' : 'table');
    frame.attr('hidden', isTable ? '' : undefined);
    wrap.attr('hidden', isTable ? undefined : '');
    hide();
  });
  return { frame, hide, show: tipShower(root, tip) };
};

// hover and focus on a selection: enter(event, datum), then leave
const hover = (selection, enter, leave) =>
  selection
    .on('pointerenter focus', (event, datum) => enter(event, datum))
    .on('pointerleave blur', leave);

export { d3, hover, load, mount };
