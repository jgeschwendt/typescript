import { mount } from './index.js';
import { link } from './link.js';

// `served` marks a host a hud server injected or marked: without it the threads are the browser's alone
const host = document.querySelector('hud-link-old');
// `shell` marks the server's shell document: the page goes in a frame the layer outlives, made here so its only load is the page's
const frame = host?.hasAttribute('shell') === true ? document.createElement('iframe') : undefined;
link(mount({ frame, host, served: host?.hasAttribute('server') === true }), host, frame);
if (frame) {
  frame.src = location.href;
  host?.before(frame);
}
