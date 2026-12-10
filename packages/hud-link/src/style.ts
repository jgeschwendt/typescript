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
#frame { border: 0; display: block; height: 100%; left: 0; position: fixed; top: 0; width: 100%; }
#frame[data-rail="open"] { width: calc(100% - 380px); }
#picker, #pins { inset: 0; overflow: clip; pointer-events: none; position: fixed; z-index: 2147483646; }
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
[data-frame], [data-outline] { box-sizing: border-box; position: absolute; }
[data-frame] { border: 1px dashed var(--accent); }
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
#compose img {
  border: 1px solid var(--line);
  border-radius: 2px;
  box-sizing: border-box;
  display: block;
  height: 124px;
  margin: 0 0 6px;
  object-fit: contain;
  width: 100%;
}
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
#panel { color: var(--fg); font: 12px/1.45 var(--font); inset: 0; overflow: clip; pointer-events: none; position: fixed; z-index: 2147483647; }
#panel * { box-sizing: border-box; }
#panel button { background: none; border: 0; color: inherit; cursor: pointer; font: inherit; margin: 0; padding: 0; text-align: left; }
#panel a { color: inherit; text-decoration: none; }
#panel .sp { flex: 1; }
#panel .mut, #panel .lnk { color: var(--muted); }
#panel .lnk { text-decoration: underline dotted; text-underline-offset: 3px; }
#panel .lnk:hover { color: var(--fg); }
#panel .err { color: var(--danger); }
#panel .ico { color: var(--muted); font-size: 14px; height: 28px; text-align: center; width: 28px; }
#panel .ico:hover { color: var(--fg); }
#panel .chk { align-items: center; color: var(--muted); cursor: pointer; display: flex; gap: 5px; white-space: nowrap; }
#panel .chk input { accent-color: var(--accent); margin: 0; }
#panel .spin { animation: hud-spin 640ms steps(4) infinite; color: var(--accent); display: inline-block; font-style: normal; }
@keyframes hud-spin { to { transform: rotate(360deg); } }
@media (prefers-reduced-motion: reduce) { #panel .spin { animation: none; } }
#panel .num {
  border: 1px solid var(--muted);
  border-radius: 10px 10px 10px 2px;
  color: var(--muted);
  display: inline-grid;
  font-weight: 600;
  height: 20px;
  min-width: 20px;
  padding: 0 3px;
  place-items: center;
}
#panel .num[data-placed="false"] { border-style: dashed; }
#panel .badge { color: var(--muted); white-space: nowrap; }
#panel .badge[data-look="unread"] { background: var(--accent); border-radius: 2px; color: var(--bg); font-weight: 600; padding: 0 6px; }
#panel .badge[data-look="read"] { color: var(--accent); }
#panel .badge[data-look="work"] { color: var(--fg); }
#panel .where { color: var(--muted); min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
#panel .meta { align-items: center; color: var(--muted); display: flex; flex-wrap: wrap; gap: 2px 8px; }
#panel .meta b { color: var(--fg); font-weight: 600; }
#panel .msg { border-top: 1px dashed var(--line); padding: 8px 0; }
#panel .msg:first-child { border-top: 0; }
#panel .msg[data-author="agent"] .meta b { color: var(--accent); }
#panel .shot { border: 1px solid var(--line); border-radius: 2px; display: block; flex: none; margin: 8px 0 4px; max-width: 100%; }
#popover .shot { margin: 8px 12px 0; max-width: calc(100% - 24px); }
#panel .body { font-size: 13px; margin-top: 2px; overflow-wrap: anywhere; white-space: pre-wrap; }
#panel .ta {
  background: color-mix(in srgb, var(--fg) 5%, var(--bg));
  border: 1px solid var(--line);
  border-radius: 2px;
  color: var(--fg);
  display: block;
  font: 13px/1.45 var(--font);
  margin-bottom: 6px;
  min-height: 46px;
  padding: 6px 8px;
  resize: vertical;
  width: 100%;
}
#panel .ta:focus { border-color: var(--accent); outline: 0; }
#panel .ta::placeholder { color: var(--muted); }
#panel .ta[data-failed="true"] { border-color: var(--danger); }
#panel .send { border: 1px solid var(--accent); border-radius: 2px; color: var(--accent); padding: 2px 10px; }
#panel .send:hover { background: var(--accent); color: var(--bg); }
#panel .comp { border-top: 1px solid var(--line); flex: none; padding: 10px 12px; }
#panel .comp .err { margin-bottom: 6px; }
#rail {
  background: var(--bg);
  border-left: 1px solid var(--line);
  bottom: 0;
  display: flex;
  flex-direction: column;
  pointer-events: auto;
  position: absolute;
  right: 0;
  top: 0;
  width: 380px;
}
#rail .rbar { align-items: center; border-bottom: 1px solid var(--line); display: flex; flex: none; gap: 10px; height: 36px; padding: 0 4px 0 12px; }
#rail .rscroll { flex: 1; overflow-y: auto; overscroll-behavior: contain; }
#rail .empty { color: var(--muted); margin: 0; padding: 24px 12px; }
#rail .card { border-bottom: 1px solid var(--line); border-left: 2px solid transparent; }
#rail .card[data-hovered="true"], #rail .card[data-open="true"] { border-left-color: var(--accent); }
#rail .card[data-open="true"] { background: color-mix(in srgb, var(--accent) 6%, var(--bg)); }
#rail .card[data-look="resolved"] { opacity: 0.62; }
#rail .card[data-look="resolved"][data-open="true"] { opacity: 1; }
#rail .card[data-look="agent"] .cprev, #rail .card[data-look="work"] .cprev { opacity: 0.75; }
#rail .head { align-items: center; display: grid; gap: 4px 8px; grid-template-columns: auto auto minmax(0, 1fr) auto; padding: 9px 12px 9px 10px; width: 100%; }
#rail .cprev { -webkit-box-orient: vertical; -webkit-line-clamp: 2; color: var(--muted); display: -webkit-box; grid-column: 2 / -1; overflow: hidden; overflow-wrap: anywhere; }
#rail .cprev b { color: var(--fg); font-weight: 600; }
#rail .card[data-look="unread"] .cprev { color: var(--fg); }
#rail .rthread { padding: 0 12px 4px; }
#rail .rthread .comp { border-top: 0; padding: 10px 0; }
#rail .foot { border-top: 1px solid var(--line); display: grid; flex: none; gap: 2px; padding: 7px 12px; }
#rail .page { display: flex; gap: 8px; justify-content: space-between; }
#rail .page:hover .where { color: var(--fg); }
#panel .chip {
  background: var(--bg);
  border: 1px solid var(--line);
  border-radius: 3px;
  bottom: 12px;
  padding: 6px 10px;
  pointer-events: auto;
  position: absolute;
  right: 12px;
}
#popover {
  background: var(--bg);
  border: 1px solid color-mix(in srgb, var(--accent) 55%, var(--line));
  border-radius: 4px;
  box-shadow: 0 14px 44px #0009;
  display: flex;
  flex-direction: column;
  max-height: min(520px, calc(100vh - 24px));
  pointer-events: auto;
  position: absolute;
}
#popover[data-side="left"]::before, #popover[data-side="right"]::before { border-top: 1px solid var(--accent); content: ""; position: absolute; top: 16px; width: 12px; }
#popover[data-side="left"]::before { right: -13px; }
#popover[data-side="right"]::before { left: -13px; }
#popover .bar { align-items: center; border-bottom: 1px solid var(--line); display: flex; flex: none; gap: 8px; height: 36px; padding: 0 4px 0 10px; }
#popover .scroll { flex: 1; overflow-y: auto; overscroll-behavior: contain; padding: 2px 12px; }
#popover .note { border-bottom: 1px dashed var(--line); color: var(--muted); flex: none; padding: 6px 12px; }
@media (max-width: 700px) {
  #frame[data-rail="open"] { height: calc(100% - 42vh); width: 100%; }
  #rail { border-left: 0; border-top: 1px solid var(--line); height: 42vh; left: 0; top: auto; width: auto; }
}
`;

export { css };
