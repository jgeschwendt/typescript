const oxfmtrc = new URL('oxfmtrc.json', import.meta.url);

// oxfmtrc.json holds the opinions, repo-local keys stay in the consumer
// oxfmt has no `extends`: shallow merge, consumer keys win, fresh object per call
const defineConfig = (config = {}) => ({
  ...JSON.parse(String(process.getBuiltinModule('node:fs').readFileSync(oxfmtrc))),
  ...config,
});

export { defineConfig };
