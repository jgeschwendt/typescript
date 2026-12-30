import { programOf } from './program.js';
import './typescript6.js';

const { parse } = process.getBuiltinModule('node:path');

const eslint = await import('eslint');
const { parseForESLint } = await import('@typescript-eslint/parser');

/** the file last parsed: oxlint runs every rule on one file before it opens the next */
const last = { filename: '', source: undefined, text: '' };

const sourceOf = ({ filename, sourceCode: { text } }) => {
  if (last.filename !== filename || last.text !== text) {
    const { services, ...parsed } = parseForESLint(text, {
      comment: true,
      filePath: filename,
      loc: true,
      programs: [programOf(filename, text)],
      range: true,
      tokens: true,
    });
    const source = new eslint.SourceCode({ ...parsed, parserServices: services, text });
    Object.assign(last, { filename, source, text });
  }
  return last.source;
};

const edit = (fix) => fix && ((fixer) => fixer.replaceTextRange(fix.range, fix.text));

/** a rule that needs types runs in ESLint itself, on TypeScript 6's: oxlint hands a JS rule a tree without them; any other rule is returned as is */
const typed = (rule) =>
  rule.meta?.docs?.requiresTypeChecking
    ? {
        ...rule,
        create: (context) => ({
          Program() {
            const linter = new eslint.Linter({ cwd: parse(context.filename).root });
            const messages = linter.verify(
              sourceOf(context),
              {
                files: ['**'],
                linterOptions: { noInlineConfig: true, reportUnusedDisableDirectives: 'off' },
                plugins: { typed: { rules: { rule } } },
                rules: { 'typed/rule': ['error', ...context.options] },
              },
              context.filename,
            );
            for (const found of messages) {
              context.report({
                fix: edit(found.fix),
                loc: {
                  end: { column: found.endColumn - 1, line: found.endLine },
                  start: { column: found.column - 1, line: found.line },
                },
                message: found.message,
                suggest: found.suggestions?.map(({ desc, fix }) => ({ desc, fix: edit(fix) })),
              });
            }
          },
        }),
      }
    : rule;

export { typed };
