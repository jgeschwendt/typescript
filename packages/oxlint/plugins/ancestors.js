const { dirname } = process.getBuiltinModule('node:path');

/**
`directory` and every directory above it, nearest first
@param {string} directory
@returns {string[]}
*/
const ancestors = (directory) =>
  dirname(directory) === directory ? [directory] : [directory, ...ancestors(dirname(directory))];

export { ancestors };
