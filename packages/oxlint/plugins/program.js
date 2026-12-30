import { ancestors } from './ancestors.js';

const { dirname, join } = process.getBuiltinModule('node:path');

const { default: ts } = await import('@typescript/typescript6');

/** parsed files, shared by every program whose options read them alike: the libs and @types once, not once per package */
const registry = ts.createDocumentRegistry();

const configs = new Map();
/** a tsconfig's project, then those it references; parsed once */
const read = (file) => {
  if (!configs.has(file)) {
    const {
      fileNames,
      options,
      projectReferences = [],
    } = ts.parseJsonConfigFileContent(
      ts.readConfigFile(file, ts.sys.readFile).config,
      ts.sys,
      dirname(file),
      {},
      file,
    );
    const projects = [{ fileNames, options }];
    // set before the references are read: they may name each other
    configs.set(file, projects);
    projects.push(
      ...projectReferences.flatMap((reference) => read(ts.resolveProjectReferencePath(reference))),
    );
  }
  return configs.get(file);
};

/** the project whose tsconfig includes the file, nearest first, else the file alone under the nearest one's options */
const projectOf = (filename) => {
  const projects = ancestors(dirname(filename))
    .map((directory) => join(directory, 'tsconfig.json'))
    .filter((file) => ts.sys.fileExists(file))
    .flatMap((file) => read(file));
  return (
    projects.find(({ fileNames }) => fileNames.includes(filename)) ?? {
      fileNames: [filename],
      options: projects[0]?.options,
    }
  );
};

/** the file's program, rebuilt when it holds another text than the one being linted: a fix or an editor changed it */
const programOf = (filename, text) => {
  const project = projectOf(filename);
  if (project.program?.getSourceFile(filename)?.text !== text) {
    const options = { ...project.options, noEmit: true };
    const compiler = ts.createCompilerHost(options);
    const readFile = (path) => (path === filename ? text : compiler.readFile(path));
    const getSourceFile = (path, version) => {
      const content = readFile(path);
      return content === undefined
        ? content
        : registry.acquireDocument(
            path,
            options,
            ts.ScriptSnapshot.fromString(content),
            content,
            undefined,
            version,
          );
    };
    project.program = ts.createProgram({
      host: { ...compiler, getSourceFile, readFile },
      oldProgram: project.program,
      options,
      rootNames: project.fileNames,
    });
  }
  return project.program;
};

export { programOf };
