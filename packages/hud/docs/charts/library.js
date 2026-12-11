// The charts' shared chrome: the data fetch, the legend and the table toggle. Every chart mounts into a `.chart` root
// and draws into its frame; text goes in through d3's .text (textContent), never as HTML.
const { d3 } = globalThis;

const KEY_HEIGHT = 12;
const KEY_WIDTH = 24;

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

const load = async (name) => {
  const response = await fetch(new URL(`../data/${name}`, import.meta.url));
  return response.json();
};

/**
Mount the chrome into `root`: a legend of `{ dash?, label }` line keys, the table toggle, the frame and the table of
`head` × `rows`; returns the frame.
*/
const mount = (root, { head, legend, rows }) => {
  root.replaceChildren();
  const top = d3.select(root);
  const toggle = addBar(top, legend);
  const frame = top.append('div').attr('class', 'chart-frame');
  const wrap = top.append('div').attr('class', 'chart-table').attr('hidden', '');
  addTable(wrap, head, rows);
  toggle.on('click', () => {
    const isTable = toggle.attr('aria-pressed') !== 'true';
    toggle.attr('aria-pressed', String(isTable)).text(isTable ? 'chart' : 'table');
    frame.attr('hidden', isTable ? '' : undefined);
    wrap.attr('hidden', isTable ? undefined : '');
  });
  return frame;
};

/**
Replace the table's rows after the chart's data changed.
*/
const refill = (root, head, rows) => {
  const wrap = d3.select(root).select('.chart-table');
  wrap.selectAll('*').remove();
  addTable(wrap, head, rows);
};

export { d3, load, mount, refill };
