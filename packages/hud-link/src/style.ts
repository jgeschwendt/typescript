/**
hud's own sheet, after the reset: the theme, then each component's rules. A page themes hud by the seven `--hud-*` properties, set on the element or anything above it (custom properties are the one thing the reset lets through); unset, each falls back to the dark palette here.
*/
const css = `
:host {
  --accent: var(--hud-accent, #c9a24a);
  --bg: var(--hud-bg, #15140f);
  --danger: var(--hud-danger, #d9655a);
  --fg: var(--hud-fg, #e4dfd1);
  --font: var(--hud-font, "IBM Plex Mono", ui-monospace, "SF Mono", Menlo, Consolas, monospace);
  --line: var(--hud-line, #322f26);
  --muted: var(--hud-muted, #958f7f);
}
[hidden] { display: none !important; }
:focus-visible { outline: 1px solid var(--accent); outline-offset: 1px; }
#picker, #pins { inset: 0; overflow: clip; pointer-events: none; position: fixed; z-index: 2147483647; }
#picker button, #pins button {
  align-items: center;
  background: var(--bg);
  border: 1px solid var(--muted);
  border-radius: 11px 11px 11px 2px;
  box-sizing: border-box;
  color: var(--muted);
  cursor: pointer;
  display: flex;
  height: 22px;
  justify-content: center;
  margin: 0;
  min-width: 22px;
  padding: 0 4px;
  pointer-events: auto;
  position: absolute;
  transform: translate(-50%, -50%);
}
#picker svg, #pins svg { fill: currentColor; flex: none; }
#pins [data-look="read"] { color: var(--accent); }
#pins [data-look="unread"] { background: var(--accent); border-color: var(--accent); color: var(--bg); }
#pins [data-look="resolved"] { border-style: dashed; opacity: 0.65; }
#pins [data-hovered="true"] { box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent) 40%, transparent); }
#pins [data-selected="true"] {
  background: var(--accent);
  border: 1px solid var(--accent);
  box-shadow: 0 0 0 2px var(--bg), 0 0 0 4px var(--accent);
  color: var(--bg);
  opacity: 1;
}
#pins [data-drag="true"] { cursor: grabbing; pointer-events: none; }
#pins [data-ring] { box-sizing: border-box; outline-offset: 5px; position: absolute; }
#pins [data-ring="hovered"] { outline: 1px dashed color-mix(in srgb, var(--accent) 60%, transparent); }
#pins [data-ring="selected"] { outline: 1px solid var(--accent); }
#picker button { border-color: var(--accent); color: var(--accent); cursor: default; pointer-events: none; }
#picker [data-frame], #picker [data-outline] { box-sizing: border-box; position: absolute; }
#picker [data-frame] { border: 1px dashed var(--accent); }
#picker [data-outline] {
  background: color-mix(in srgb, var(--accent) 8%, transparent);
  border: 1px solid var(--accent);
}
#compose {
  background: var(--bg);
  border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--line));
  border-radius: 4px;
  box-shadow: 0 14px 44px #0009;
  box-sizing: border-box;
  color: var(--fg);
  font: 12px/1.45 var(--font);
  padding: 10px 12px;
  pointer-events: auto;
  position: absolute;
  width: 268px;
}
#compose::before { border-top: 1px solid var(--accent); content: ""; position: absolute; top: 16px; width: 12px; }
#compose[data-side="left"]::before { right: -13px; }
#compose[data-side="none"]::before { display: none; }
#compose[data-side="right"]::before { left: -13px; }
#compose textarea {
  background: color-mix(in srgb, var(--fg) 5%, var(--bg));
  border: 1px solid var(--line);
  border-radius: 2px;
  box-sizing: border-box;
  color: var(--fg);
  display: block;
  font: 13px/1.45 var(--font);
  margin: 0 0 6px;
  min-height: 46px;
  padding: 6px 8px;
  resize: vertical;
  width: 100%;
}
#compose textarea:focus { border-color: var(--accent); outline: 0; }
#compose textarea::placeholder { color: var(--muted); }
#compose textarea[data-failed="true"] { border-color: var(--danger); }
#compose small { color: var(--muted); display: block; font-size: 11px; }
`;

export { css };
