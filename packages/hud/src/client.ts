import { mount } from './index.js';
import { link } from './link.js';

// `served` marks a host a hud server injected or marked: without it the threads are the browser's alone
const host = document.querySelector('hud-link');
link(mount({ host, served: host?.hasAttribute('server') === true }), host);
