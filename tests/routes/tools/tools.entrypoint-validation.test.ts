import { describe, expect, it } from 'vitest';
import { validateCallableEntryPoint } from '../../../src/routes/tools';

describe('validateCallableEntryPoint helper', () => {
  it('accepts valid function default exports', () => {
    expect(validateCallableEntryPoint('export default function run() {}').isValid).toBe(true);
    expect(validateCallableEntryPoint('export default async function(p) { return p; }').isValid).toBe(true);
    expect(validateCallableEntryPoint('export default (params) => { return 1; }').isValid).toBe(true);
    expect(validateCallableEntryPoint('export default async () => 42').isValid).toBe(true);
    expect(validateCallableEntryPoint('const runner = (p) => p;\nexport default runner;').isValid).toBe(true);
    expect(validateCallableEntryPoint('function runner(p) { return p; }\nexport default runner;').isValid).toBe(true);
    expect(validateCallableEntryPoint('function runner(p) { return p; }\nexport { runner as default };').isValid).toBe(true);
    expect(validateCallableEntryPoint('const runner = async (p) => p;\nexport { runner as default };').isValid).toBe(true);
  });

  it('rejects non-function default exports', () => {
    expect(validateCallableEntryPoint('export default 42;').isValid).toBe(false);
    expect(validateCallableEntryPoint('export default "string";').isValid).toBe(false);
    expect(validateCallableEntryPoint('export default true;').isValid).toBe(false);
    expect(validateCallableEntryPoint('export default { foo: "bar" };').isValid).toBe(false);
    expect(validateCallableEntryPoint('export default [1, 2, 3];').isValid).toBe(false);
    expect(validateCallableEntryPoint('const num = 42;\nexport default num;').isValid).toBe(false);
    expect(validateCallableEntryPoint('const num = 42;\nexport { num as default };').isValid).toBe(false);
  });
});
