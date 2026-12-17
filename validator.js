// Minimal draft-07 validator covering only the keywords config/config.schema.json
// actually uses (type, required, properties, items/additionalItems, enum, pattern,
// minLength, maxLength, minItems, maxItems, uniqueItems, minimum, multipleOf,
// additionalProperties: false, dependencies, $ref, allOf, not, anyOf, oneOf, const, if/then/else). Not a general-purpose JSON
// Schema engine - deliberately scoped to this one schema so the editor has no
// runtime dependency on a library like ajv.
export function validateConfig(schema, data) {
  const errors = [];
  validateNode(schema, data, '', schema, errors);
  return errors;
}

function resolveRef(ref, root) {
  const parts = ref.replace(/^#\//, '').split('/');
  return parts.reduce((node, key) => node?.[key], root);
}

function checkType(type, value) {
  switch (type) {
    case 'object':
      return typeof value === 'object' && value !== null && !Array.isArray(value);
    case 'array':
      return Array.isArray(value);
    case 'string':
      return typeof value === 'string';
    case 'number':
      return typeof value === 'number';
    case 'integer':
      return Number.isInteger(value);
    case 'boolean':
      return typeof value === 'boolean';
    default:
      return true;
  }
}

function validateNode(schema, data, path, root, errors) {
  if (schema.$ref) {
    validateNode(resolveRef(schema.$ref, root), data, path, root, errors);
    return;
  }
  if (schema.allOf) {
    // not a dead end: the node's own keywords (properties, required ...) still apply
    schema.allOf.forEach((sub) => validateNode(sub, data, path, root, errors));
  }
  if (schema.anyOf) {
    // matches when at least one alternative has no errors; says nothing about which
    const matches = schema.anyOf.some((sub) => {
      const probe = [];
      validateNode(sub, data, path, root, probe);
      return probe.length === 0;
    });
    if (!matches && data !== undefined) {
      errors.push({ path: path || '/', message: 'must match at least one of the allowed shapes' });
    }
  }
  if (schema.oneOf) {
    // matches when exactly one alternative has no errors (the login logo is a data URL or an https address)
    const matching = schema.oneOf.filter((sub) => {
      const probe = [];
      validateNode(sub, data, path, root, probe);
      return probe.length === 0;
    });
    if (matching.length !== 1 && data !== undefined) {
      errors.push({
        path: path || '/',
        message:
          matching.length === 0 ? 'must match one of the allowed shapes' : 'must match only one of the allowed shapes',
      });
    }
  }

  if (data === undefined) {
    // presence is checked by the parent via `required`, not here
    return;
  }

  // if/then/else: the `then` (or `else`) rules apply depending on whether the
  // data matches `if`. The schema uses this to require backend_url when
  // server_accounts is true. The checks below still run for the other keywords.
  if (schema.if) {
    const probe = [];
    validateNode(schema.if, data, path, root, probe);
    const branch = probe.length === 0 ? schema.then : schema.else;
    if (branch) validateNode(branch, data, path, root, errors);
  }

  // not: the data must NOT match the sub-schema (the schema uses it to forbid
  // fields that belong to another mode)
  if (schema.not) {
    const probe = [];
    validateNode(schema.not, data, path, root, probe);
    if (probe.length === 0) {
      errors.push({ path: path || '/', message: 'is not allowed with these settings' });
    }
  }

  if (schema.const !== undefined && data !== schema.const) {
    errors.push({ path: path || '/', message: `must be ${JSON.stringify(schema.const)}` });
  }

  if (schema.type && !checkType(schema.type, data)) {
    errors.push({ path: path || '/', message: `must be of type ${schema.type}` });
    return;
  }

  if (schema.enum && !schema.enum.includes(data)) {
    errors.push({ path: path || '/', message: `must be one of: ${schema.enum.join(', ')}` });
  }

  if (schema.pattern && typeof data === 'string' && !new RegExp(schema.pattern).test(data)) {
    errors.push({ path: path || '/', message: `must match pattern ${schema.pattern}` });
  }

  if (schema.minLength !== undefined && typeof data === 'string' && data.length < schema.minLength) {
    errors.push({ path: path || '/', message: `must be at least ${schema.minLength} characters` });
  }

  if (schema.maxLength !== undefined && typeof data === 'string' && data.length > schema.maxLength) {
    errors.push({ path: path || '/', message: `must be at most ${schema.maxLength} characters` });
  }

  if (schema.minItems !== undefined && Array.isArray(data) && data.length < schema.minItems) {
    errors.push({ path: path || '/', message: `must have at least ${schema.minItems} items` });
  }

  if (schema.maxItems !== undefined && Array.isArray(data) && data.length > schema.maxItems) {
    errors.push({ path: path || '/', message: `must have at most ${schema.maxItems} items` });
  }

  if (schema.uniqueItems && Array.isArray(data)) {
    const seen = new Set(data.map((item) => JSON.stringify(item)));
    if (seen.size !== data.length) {
      errors.push({ path: path || '/', message: 'must not repeat an item' });
    }
  }

  if (schema.minimum !== undefined && typeof data === 'number' && data < schema.minimum) {
    errors.push({ path: path || '/', message: `must be at least ${schema.minimum}` });
  }

  if (schema.multipleOf !== undefined && typeof data === 'number' && data % schema.multipleOf !== 0) {
    errors.push({ path: path || '/', message: `must be a multiple of ${schema.multipleOf}` });
  }

  if (schema.required && typeof data === 'object' && !Array.isArray(data)) {
    for (const key of schema.required) {
      if (!Object.prototype.hasOwnProperty.call(data, key)) {
        errors.push({ path: `${path}/${key}`, message: 'is required' });
      }
    }
  }

  if (schema.dependencies && typeof data === 'object' && !Array.isArray(data)) {
    for (const [key, deps] of Object.entries(schema.dependencies)) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        for (const dep of deps) {
          if (!Object.prototype.hasOwnProperty.call(data, dep)) {
            errors.push({ path: path || '/', message: `'${key}' is present, so '${dep}' must be too` });
          }
        }
      }
    }
  }

  if (schema.additionalProperties === false && schema.properties && checkType('object', data)) {
    for (const key of Object.keys(data)) {
      if (!Object.prototype.hasOwnProperty.call(schema.properties, key)) {
        errors.push({ path: `${path}/${key}`, message: 'is not allowed here' });
      }
    }
  }

  if (schema.properties && typeof data === 'object' && !Array.isArray(data)) {
    for (const key of Object.keys(schema.properties)) {
      if (Object.prototype.hasOwnProperty.call(data, key)) {
        validateNode(schema.properties[key], data[key], `${path}/${key}`, root, errors);
      }
    }
  }

  if (Array.isArray(data) && schema.items) {
    if (Array.isArray(schema.items)) {
      data.forEach((item, i) => {
        const itemSchema = i < schema.items.length ? schema.items[i] : schema.additionalItems;
        if (itemSchema) validateNode(itemSchema, item, `${path}/${i}`, root, errors);
      });
    } else {
      data.forEach((item, i) => validateNode(schema.items, item, `${path}/${i}`, root, errors));
    }
  }
}
