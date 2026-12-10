import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const fixture = JSON.parse(await readFile(new URL('fixtures.json', import.meta.url), 'utf8'));
const source = await readFile(new URL('plugin.js', import.meta.url), 'utf8').catch(error => {
  if (error.code !== 'ENOENT') throw error;
  return '';
});
const plugin = await import(`data:text/javascript;base64,${Buffer.from(source).toString('base64')}`);
for (const { name, hook, member, args, expected, expectedError } of fixture.cases) {
  const callback = member ? plugin[hook]?.[member] : plugin[hook];
  assert.equal(typeof callback, 'function', `${name}: missing ${hook}${member ? `.${member}` : ''}`);
  if (expectedError) {
    assert.throws(() => callback(...args), error => error.message.includes(expectedError), name);
  } else {
    assert.deepEqual(callback(...args), expected, name);
  }
}
console.log(`Passed ${fixture.cases.length} plugin fixtures`);
