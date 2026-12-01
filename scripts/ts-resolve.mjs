/**
 * Node resolve hook for running TypeScript sources with --experimental-strip-types.
 * src/ uses NodeNext-style `./foo.js` specifiers (correct for tsc and the Lambda bundle),
 * but plain Node looks for a literal foo.js. When a relative `.js` import is missing,
 * retry it as `.ts`.
 */
export async function resolve(specifier, context, nextResolve) {
  try {
    return await nextResolve(specifier, context);
  } catch (err) {
    const relative = specifier.startsWith('./') || specifier.startsWith('../');
    if (err?.code === 'ERR_MODULE_NOT_FOUND' && relative && specifier.endsWith('.js')) {
      return nextResolve(`${specifier.slice(0, -3)}.ts`, context);
    }
    throw err;
  }
}
