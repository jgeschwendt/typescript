/**
What a thread is about: the element it opens on, found again by `selector`, and described for a reader that sees only text (an agent): its `tag`, a `label` and the `heading` it sits under, when one comes before it.
*/
type Context = { heading?: string; label: string; selector: string; tag: string };

/**
The longest label, in characters: enough to recognise an element, short enough to read in a line.
*/
const labelLength = 120;

const textOf = (node: Node): string => (node.textContent ?? '').trim().replaceAll(/\s+/gu, ' ');

const isUnique = (selector: string, scope: ParentNode): boolean =>
  scope.querySelectorAll(selector).length === 1;

const nthOfType = (element: Element): string => {
  const siblings = [...(element.parentElement?.children ?? [element])].filter(
    (sibling) => sibling.localName === element.localName,
  );
  return `${element.localName}:nth-of-type(${siblings.indexOf(element) + 1})`;
};

/**
The shortest of `#id`, the tag, then tag:nth-of-type that is unique in `scope`, each ahead of `path`; with none unique, the strict step joins the path and the parent tries again.
*/
const grow = (element: Element | null, path: string, scope: ParentNode): string => {
  if (!element) {
    return path;
  }
  const join = (part: string): string => (path ? `${part} > ${path}` : part);
  const strict = join(nthOfType(element));
  const parts = [...(element.id ? [`#${CSS.escape(element.id)}`] : []), element.localName].map(
    (part) => join(part),
  );
  return (
    [...parts, strict].find((selector) => isUnique(selector, scope)) ??
    grow(element.parentElement, strict, scope)
  );
};

/**
`element`'s context: a short selector unique in its document, its tag, its alt, aria-label or opening text, and the last heading before it.
*/
const contextOf = (element: Element): Context => {
  const label =
    element.getAttribute('alt') ??
    element.getAttribute('aria-label') ??
    textOf(element).slice(0, labelLength);
  const heading = [...element.ownerDocument.querySelectorAll('h1, h2, h3, h4, h5, h6')].findLast(
    (candidate) => candidate.compareDocumentPosition(element) === Node.DOCUMENT_POSITION_FOLLOWING,
  );
  return {
    ...(heading && { heading: textOf(heading) }),
    label,
    selector: grow(element, '', element.ownerDocument),
    tag: element.localName,
  };
};

export { type Context, contextOf };
