// hud's thread machine (packages/hud/src/machines.ts), run in the page from docs/data/hud-thread.json, which a test
// pins to the machine: the thread as a chat whose bubbles carry read receipts, the state it is in, and a button per
// event, live only while the machine takes it.
import { TURNS, affect, chain, load, machine, mount } from './library.js';

const root = globalThis.document.querySelector('#thread-machine');
const data = await load('hud-thread.json');
const { byId, enter, takes } = machine(data);

// each sender's buttons, in the order a thread meets them
const SENDERS = [
  [
    'you',
    [
      ['user.reply', 'post a comment'],
      ['user.edit', 'edit my last comment'],
      ['user.read', 'read the answer'],
      ['user.resolve', 'resolve'],
    ],
  ],
  [
    'agent',
    [
      ['agent.read', 'read the comment'],
      ['agent.status', 'post a status'],
      ['agent.reply', 'answer'],
      ['agent.resolve', 'resolve'],
    ],
  ],
  [
    'either',
    [
      ['reopen', 'reopen'],
      ['delete', 'delete'],
    ],
  ],
];
const RECEIPTS = {
  agent: ['● unread', '✓ read'],
  owner: ['○ queued', '✓ read'],
};

const first = () => ({
  log: [{ by: 'owner', isRead: false, text: 'sample: the first comment' }],
  state: enter(data.initial),
});
const thread = first();

const { frame } = mount(root, {
  head: ['from', 'event', 'to', 'sent by'],
  legend: [],
  rows: data.edges.map((edge) => [edge.from, edge.event, edge.to, edge.by]),
});
const grid = frame.append('div').attr('class', 'sim');
const chat = grid
  .append('ol')
  .attr('aria-label', 'the thread')
  .attr('aria-live', 'polite')
  .attr('class', 'sim-chat');
const side = grid.append('div').attr('class', 'sim-side');
const turn = side.append('p').attr('class', 'sim-turn');
const meaning = side.append('p').attr('class', 'sim-doc');
const strip = side.append('ol').attr('aria-label', 'states').attr('class', 'sim-strip');
const controls = side.append('div').attr('class', 'sim-controls');

/**
The chat: each message as a bubble with its receipt, scrolled to the newest.
*/
const renderChat = () => {
  chat.selectAll('*').remove();
  for (const message of thread.log) {
    const item = chat.append('li').attr('class', `sim-msg is-${message.by}`);
    item.append('span').text(message.text);
    if (message.by !== 'note') {
      item
        .append('small')
        .attr('class', 'sim-receipt')
        .text(RECEIPTS[message.by][Number(message.isRead)]);
    }
  }
  chat.property('scrollTop', chat.property('scrollHeight'));
};

const render = () => {
  const { state } = thread;
  renderChat();
  turn.text(TURNS.find(([id]) => chain(state).includes(id))[1]);
  meaning.text(byId.get(state).doc);
  strip.selectAll('li').classed('is-on', (id) => chain(state).includes(id));
  const open = takes(state);
  controls.selectAll('button[data-event]').property('disabled', (event) => !open.has(event));
};

const step = (event) => {
  const edge = takes(thread.state).get(event);
  affect(thread.log, event, edge.by);
  thread.state = enter(edge.to);
  render();
};

for (const [id] of TURNS) {
  const group = strip.append('li').datum(id).attr('class', 'sim-group');
  group.append('span').text(byId.get(id).label);
  const { initial } = byId.get(id);
  if (!initial) {
    continue;
  }
  // the state a thread enters first, then the rest
  const rest = data.nodes.filter((node) => node.id.startsWith(`${id}.`) && node.id !== initial);
  group
    .append('ol')
    .selectAll('li')
    .data([initial, ...rest.map((node) => node.id)])
    .join('li')
    .text((child) => byId.get(child).label);
}
for (const [sender, buttons] of SENDERS) {
  const row = controls.append('div').attr('class', 'sim-row');
  row.append('span').attr('class', 'sim-sender').text(sender);
  for (const [event, words] of buttons) {
    row
      .append('button')
      .attr('class', `sim-button is-${sender}`)
      .datum(event)
      .attr('data-event', event)
      .attr('title', event)
      .attr('type', 'button')
      .text(words)
      .on('click', () => step(event));
  }
}
controls
  .append('button')
  .attr('class', 'sim-reset')
  .attr('type', 'button')
  .text('start over')
  .on('click', () => {
    Object.assign(thread, first());
    render();
  });
render();
