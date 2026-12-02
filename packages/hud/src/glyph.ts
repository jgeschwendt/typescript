import { outlines } from './outlines.js';

// every outline's box, in CSS pixels
const height = 10;
// the filter icon's box and stroke
const icon = 12;
const weight = 1.5;
const svg = 'http://www.w3.org/2000/svg';

const draw = <Tag extends keyof SVGElementTagNameMap>(
  tag: Tag,
  attributes: Record<string, number | string> = {},
): SVGElementTagNameMap[Tag] => {
  const element = document.createElementNS(svg, tag);
  for (const [name, value] of Object.entries(attributes)) {
    element.setAttribute(name, String(value));
  }
  return element;
};

/**
`text` as IBM Plex Mono outlines, one path per character on a 10px box, its ink centred in an even width so a centred pin keeps it on whole pixels; characters without an outline are skipped.
*/
const glyph = (text: string): SVGSVGElement => {
  let end = 0;
  const placed = Array.from(text, (char) => outlines.get(char))
    .filter((outline) => outline !== undefined)
    .map(({ advance, path, width }) => {
      end += advance;
      return { left: end - advance, path, right: end - advance + width };
    });
  const ink = placed.at(-1)?.right ?? 0;
  const width = 2 * Math.round(ink / 2);
  const image = draw('svg', {
    'aria-hidden': 'true',
    height,
    viewBox: `0 0 ${width} ${height}`,
    width,
  });
  image.append(
    ...placed.map(({ left, path }) => {
      const element = draw('path', {
        transform: `translate(${(left + (width - ink) / 2).toFixed(2)} 0)`,
      });
      element.setAttribute('d', path);
      return element;
    }),
  );
  return image;
};

/**
A stroked icon on the 12px box, drawn in the text's colour.
*/
const stroked = (shape: string) => (): SVGSVGElement => {
  const image = draw('svg', {
    'aria-hidden': 'true',
    height: icon,
    viewBox: `0 0 ${icon} ${icon}`,
    width: icon,
  });
  const line = draw('path', {
    fill: 'none',
    stroke: 'currentColor',
    'stroke-linecap': 'round',
    'stroke-linejoin': 'round',
    'stroke-width': weight,
  });
  line.setAttribute('d', shape);
  image.append(line);
  return image;
};

/**
The filter icon: three stacked lines, each shorter than the last.
*/
const funnel = stroked('M1 3h10M3 6h6M5 9h2');
const check = stroked('M2 6.5l3 3 5-6.5');
const chain =
  'M5 7a2 2 0 0 1 0-3l1.5-1.5a2 2 0 0 1 3 3L9 6.5M7 5a2 2 0 0 1 0 3L5.5 9.5a2 2 0 0 1-3-3L3 5.5';
/**
The link toggle's icons: a chain while connected to the server, the same struck through while local only.
*/
const linked = stroked(chain);
const unlinked = stroked(`${chain}M1.5 10.5l9-9`);
const dock = stroked('M2 2h8v8H2zM9 3L5 7M5 4v3h3');
const more = stroked('M2 6h.01M6 6h.01M10 6h.01');
const pencil = stroked('M2 10l.5-2.5L8 2l2 2-5.5 5.5zM7 3l2 2');
const pop = stroked('M5 2.5H2v7.5h7.5V7M7 2h3v3M10 2L5.5 6.5');
const trash = stroked('M2 3.5h8M4.5 3.5V2h3v1.5M3 3.5l.5 6.5h5l.5-6.5');
const spinner = stroked('M6 1.5a4.5 4.5 0 1 1-4.5 4.5');

export { check, dock, funnel, glyph, linked, more, pencil, pop, spinner, trash, unlinked };
