export function stripComments(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/(^|[^:])\/\/.*/g, '$1 ');
}

export function validateCallableEntryPoint(code: string): { isValid: boolean; error?: string } {
  const clean = stripComments(code).trim();

  // 1. Direct function default export
  if (
    /\bexport\s+default\s+(async\s+)?function\b/.test(clean) ||
    /\bexport\s+default\s+(async\s*)?\([^)]*\)\s*=>/.test(clean) ||
    /\bexport\s+default\s+(async\s*)?[a-zA-Z0-9_$]+\s*=>/.test(clean)
  ) {
    return { isValid: true };
  }

  // 2. Reject non-function default export literals
  if (
    /\bexport\s+default\s+(-?\d+(\.\d+)?|true|false|null|undefined|'[^']*'|"[^"]*"|`[^`]*`|\{|\[)/.test(clean)
  ) {
    return { isValid: false, error: 'Default export must be a callable function, received non-function literal' };
  }

  // 3. Export default identifier: export default runner;
  const defaultIdMatch = clean.match(/\bexport\s+default\s+([a-zA-Z0-9_$]+)\s*;?/);
  if (defaultIdMatch) {
    const id = defaultIdMatch[1];
    const isDeclaredAsFunction =
      new RegExp(`\\bfunction\\s+${id}\\b`).test(clean) ||
      new RegExp(`\\basync\\s+function\\s+${id}\\b`).test(clean) ||
      new RegExp(`\\b(const|let|var)\\s+${id}\\s*=\\s*(async\s+)?function\\b`).test(clean) ||
      new RegExp(`\\b(const|let|var)\\s+${id}\\s*=\\s*(async\\s*)?(\\([^)]*\\)|[a-zA-Z0-9_$]+)\\s*=>`).test(clean);

    if (isDeclaredAsFunction) {
      return { isValid: true };
    }
    return { isValid: false, error: `Default export "${id}" must be a callable function` };
  }

  // 4. Aliased export: export { runner as default }
  const aliasMatch = clean.match(/\bexport\s*\{[^}]*\b([a-zA-Z0-9_$]+)\s+as\s+default[^}]*\}/);
  if (aliasMatch) {
    const id = aliasMatch[1];
    const isDeclaredAsFunction =
      new RegExp(`\\bfunction\\s+${id}\\b`).test(clean) ||
      new RegExp(`\\basync\\s+function\\s+${id}\\b`).test(clean) ||
      new RegExp(`\\b(const|let|var)\\s+${id}\\s*=\\s*(async\s+)?function\\b`).test(clean) ||
      new RegExp(`\\b(const|let|var)\\s+${id}\\s*=\\s*(async\\s*)?(\\([^)]*\\)|[a-zA-Z0-9_$]+)\\s*=>`).test(clean);

    if (isDeclaredAsFunction) {
      return { isValid: true };
    }
    return { isValid: false, error: `Aliased default export "${id}" must be a callable function` };
  }

  // 5. Named export of run function: export function run() / export async function run()
  if (
    /\bexport\s+(async\s+)?function\s+run\b/.test(clean) ||
    /\bexport\s+(const|let|var)\s+run\s*=\s*(async\s*)?(\([^)]*\)|[a-zA-Z0-9_$]+)\s*=>/.test(clean) ||
    /\bfunction\s+run\b/.test(clean)
  ) {
    return { isValid: true };
  }

  // 6. CommonJS exports: module.exports = function / module.exports = () => ...
  if (
    /\bmodule\.exports\s*=\s*(async\s+)?function\b/.test(clean) ||
    /\bmodule\.exports\s*=\s*(async\s*)?(\([^)]*\)|[a-zA-Z0-9_$]+)\s*=>/.test(clean)
  ) {
    return { isValid: true };
  }

  return {
    isValid: false,
    error: 'Tool code must export a default entry function (e.g. "export default async function run(params)")',
  };
}

export function slugify(text: string): string {
  return text
    .toLowerCase()
    .trim()
    .replace(/[^\w\s-]/g, '')
    .replace(/[\s_-]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

export function formatToolRow(row: any, canViewCode = true) {
  const {
    current_version_number,
    current_code,
    current_schema_json,
    current_capabilities_json,
    current_code_hash,
    current_test_results_json,
    current_version_created_at,
    ...toolFields
  } = row;

  return {
    ...toolFields,
    is_owner: row.is_owner !== undefined ? Boolean(row.is_owner) : true,
    visibility: row.visibility || (row.is_public ? 'public' : 'private'),
    current_version: row.current_version_id
      ? {
          id: row.current_version_id,
          tool_id: row.id,
          version_number: current_version_number,
          code: canViewCode ? (current_code ?? null) : null,
          schema_json: current_schema_json,
          capabilities_json: current_capabilities_json,
          code_hash: current_code_hash,
          test_results_json: current_test_results_json,
          created_at: current_version_created_at,
        }
      : null,
  };
}
