const css = `
:host {
  all: initial;
  --accent: var(--hud-accent, #8fb3e8);
  --bg: var(--hud-bg, #07080a);
  --danger: var(--hud-danger, #e5484d);
  --fg: var(--hud-fg, #c9ccd1);
  --line: var(--hud-line, #1d2025);
  --muted: var(--hud-muted, #6b7079);
  color: var(--fg);
  font: 12px/1.5 var(--hud-font, ui-sans-serif, system-ui, sans-serif);
  left: 0;
  position: absolute;
  top: 0;
  z-index: 2147483647;
}
[hidden] { display: none !important; }
button, textarea { background: none; border: 0; color: inherit; font: inherit; padding: 0; }
button { cursor: pointer; }
#pins { inset: 0; overflow: clip; pointer-events: none; position: fixed; }
#pins button {
  align-items: center;
  background: var(--accent);
  border: 1px solid var(--bg);
  border-radius: 10px;
  box-shadow: 0 1px 4px rgb(0 0 0 / 0.5);
  box-sizing: border-box;
  color: var(--bg);
  cursor: grab;
  display: flex;
  height: 20px;
  justify-content: center;
  min-width: 20px;
  padding: 0 5px;
  pointer-events: auto;
  position: absolute;
  transform: translate(-50%, -50%);
}
#pins svg { fill: currentColor; flex: none; }
#pins [data-status="resolved"] { opacity: 0.35; padding: 0; }
#pins [data-on="true"] { outline: 1px solid var(--accent); outline-offset: 2px; }
#pins [data-drag="true"] { cursor: grabbing; pointer-events: none; }
#pins [data-draft="true"] { background: var(--bg); border-color: var(--accent); color: var(--accent); pointer-events: none; }
#pins [data-frame] { border: 1px dashed var(--accent); bottom: 50%; box-sizing: border-box; pointer-events: none; position: absolute; right: 50%; }
#pins [data-unread="true"]::after { background: var(--bg); border: 2px solid var(--accent); border-radius: 50%; content: ""; height: 6px; position: absolute; right: -3px; top: -3px; width: 6px; }
textarea[data-failed="true"] { border-color: var(--danger); }
#box {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border: 1px solid var(--accent);
  pointer-events: none;
  position: fixed;
}
#compose, aside { background: var(--bg); border: 1px solid var(--line); box-sizing: border-box; position: fixed; }
#compose { border-radius: 6px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.5); padding: 8px; width: 260px; }
aside { border-width: 0 0 0 1px; bottom: 0; overflow: auto; right: 0; top: 0; width: 320px; }
aside > header { align-items: center; background: var(--bg); border-bottom: 1px solid var(--line); color: var(--muted); display: flex; gap: 8px; padding: 10px 12px; position: sticky; top: 0; z-index: 1; }
aside > header > span { flex: 1; }
#filter { position: relative; }
#filter > button, #link > button, #pip > button { display: block; padding: 2px; }
#link > button[aria-pressed="true"] { background: color-mix(in srgb, var(--accent) 18%, transparent); color: var(--accent); }
[role="menu"] { background: var(--bg); border: 1px solid var(--line); border-radius: 6px; box-shadow: 0 4px 16px rgb(0 0 0 / 0.5); box-sizing: border-box; color: var(--fg); display: block; min-width: 160px; padding: 4px 0; position: absolute; right: 0; top: 100%; z-index: 2; }
[role="menu"] button, [role="menu"] label { align-items: center; display: flex; font-size: 12px; gap: 8px; justify-content: space-between; margin: 0; padding: 4px 12px; text-align: left; width: 100%; box-sizing: border-box; }
[role="menu"] label { cursor: pointer; justify-content: flex-start; }
[role="menu"] hr { border: 0; border-top: 1px solid var(--line); margin: 4px 0; }
[role="menu"] button:hover, [role="menu"] label:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); }
[role="menu"] input { accent-color: var(--accent); margin: 0; }
[role="menu"] [role="menuitem"] { justify-content: flex-start; }
[role="menu"] [data-danger="true"], [role="menu"] [data-danger="true"]:hover { color: var(--danger); }
[data-menu="actions"] { position: relative; }
section article { margin-bottom: 6px; }
section article > div { align-items: center; display: flex; gap: 4px; margin-bottom: 4px; }
section article > div > b { margin: 0; }
section article > div > time { color: var(--muted); flex: 1; }
section article > div button { align-items: center; border-radius: 4px; display: flex; font-size: 14px; height: 24px; justify-content: center; margin: 0; width: 24px; }
section article > div button:hover { background: color-mix(in srgb, var(--accent) 10%, transparent); }
section article p { margin: 0; }
:focus-visible { outline: 1px solid var(--accent); }
section { border-bottom: 1px solid var(--line); cursor: pointer; padding: 10px 12px; }
section[data-on="true"] { box-shadow: inset 2px 0 var(--accent); cursor: auto; }
section[data-status="resolved"] { opacity: 0.5; }
section header { color: var(--muted); margin-bottom: 6px; }
section a { display: block; margin-bottom: 6px; }
#compose img, section img { border: 1px solid var(--line); border-radius: 4px; box-sizing: border-box; display: block; margin-bottom: 6px; }
#compose img { height: 124px; object-fit: contain; width: 100%; }
section img { max-width: 100%; }
p { margin: 0 0 6px; white-space: pre-wrap; }
b { color: var(--muted); font-weight: 400; margin-right: 6px; }
textarea { border: 1px solid var(--line); border-radius: 4px; box-sizing: border-box; cursor: text; display: block; outline: 0; padding: 6px; resize: vertical; width: 100%; }
textarea:focus { border-color: var(--accent); }
section button, small { color: var(--muted); display: block; font-size: 11px; margin-top: 4px; }
section div { display: flex; flex-wrap: wrap; gap: 0 12px; }
section > p > svg { animation: spin 1s linear infinite; margin-right: 4px; vertical-align: -2px; }
@keyframes spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { section > p > svg { animation: none; } }
button:hover { color: var(--fg); }
`;

export { css };
