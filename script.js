const SAMPLE_ORIGINAL = {
  "user": {
    "id": 1042,
    "name": "Morgan Lee",
    "email": "morgan@example.com",
    "active": true,
    "roles": ["editor", "reviewer"],
    "profile": {
      "city": "Austin",
      "timezone": "America/Chicago"
    }
  },
  "settings": {
    "theme": "dark",
    "notifications": true
  },
  "lastLogin": null
};

const SAMPLE_MODIFIED = {
  "user": {
    "id": 1042,
    "name": "Morgan Lee",
    "email": "morgan.lee@example.com",
    "active": true,
    "roles": ["editor", "admin"],
    "profile": {
      "city": "Denver",
      "timezone": "America/Denver",
      "language": "en"
    }
  },
  "settings": {
    "theme": "system",
    "notifications": false,
    "compactMode": true
  },
  "createdAt": "2026-04-12T09:30:00Z"
};

const elements = {
  original: document.getElementById('original-json'),
  modified: document.getElementById('modified-json'),
  originalValidation: document.getElementById('original-validation'),
  modifiedValidation: document.getElementById('modified-validation'),
  originalMessage: document.getElementById('original-message'),
  modifiedMessage: document.getElementById('modified-message'),
  compareButton: document.getElementById('compare-button'),
  resetButton: document.getElementById('reset-button'),
  comparisonStatus: document.getElementById('comparison-status'),
  addedCount: document.getElementById('added-count'),
  removedCount: document.getElementById('removed-count'),
  changedCount: document.getElementById('changed-count'),
  unchangedCount: document.getElementById('unchanged-count'),
  diffTotal: document.getElementById('diff-total'),
  diffList: document.getElementById('diff-list'),
  diffFilter: document.getElementById('diff-filter'),
  diffSearch: document.getElementById('diff-search'),
  copyDiffButton: document.getElementById('copy-diff-button'),
  inspectorContent: document.getElementById('inspector-content'),
  copySchemaButton: document.getElementById('copy-schema-button'),
  toast: document.getElementById('toast')
};

const state = {
  diffs: [],
  counts: { added: 0, removed: 0, changed: 0, unchanged: 0 },
  parsed: { original: null, modified: null },
  valid: { original: false, modified: false },
  inspected: 'original',
  schema: null,
  hasCompared: false,
  toastTimer: null
};

function getEditor(name) {
  return elements[name];
}

function typeOfValue(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

function formatPath(parent, key, isArrayIndex = false) {
  if (isArrayIndex) return `${parent}[${key}]`;
  if (/^[A-Za-z_$][\w$]*$/.test(String(key))) return `${parent}.${key}`;
  return `${parent}[${JSON.stringify(String(key))}]`;
}

function parseErrorDetails(error, source) {
  const message = error && error.message ? error.message : 'Invalid JSON syntax.';
  let position = null;
  let line = null;
  let column = null;

  const positionMatch = message.match(/(?:position|at)\s+(\d+)/i);
  if (positionMatch) {
    position = Number(positionMatch[1]);
  } else {
    const lineMatch = message.match(/line\s+(\d+)\s+column\s+(\d+)/i);
    if (lineMatch) {
      line = Number(lineMatch[1]);
      column = Number(lineMatch[2]);
    }
  }

  if (position !== null) {
    const safePosition = Math.max(0, Math.min(position, source.length));
    const before = source.slice(0, safePosition);
    line = before.split('\n').length;
    const lastNewline = before.lastIndexOf('\n');
    column = safePosition - lastNewline;
  }

  if (line !== null && column !== null) {
    return `Syntax error at line ${line}, column ${column}: ${message}`;
  }
  return `Invalid JSON: ${message}`;
}

function parseEditor(name, announce = true) {
  const source = getEditor(name).value;
  const badge = elements[`${name}Validation`];
  const message = elements[`${name}Message`];

  if (!source.trim()) {
    state.valid[name] = false;
    state.parsed[name] = null;
    badge.textContent = 'Empty';
    badge.className = 'validation-badge validation-invalid';
    message.textContent = 'Add a JSON document to continue.';
    message.className = 'editor-message error';
    return { valid: false, empty: true };
  }

  try {
    const parsed = JSON.parse(source);
    state.parsed[name] = parsed;
    state.valid[name] = true;
    badge.textContent = 'Valid JSON';
    badge.className = 'validation-badge validation-valid';
    message.textContent = 'Syntax is valid';
    message.className = 'editor-message success';
    return { valid: true, value: parsed };
  } catch (error) {
    state.parsed[name] = null;
    state.valid[name] = false;
    const details = parseErrorDetails(error, source);
    badge.textContent = 'Invalid JSON';
    badge.className = 'validation-badge validation-invalid';
    message.textContent = details;
    message.className = 'editor-message error';
    if (announce) showToast(`${name === 'original' ? 'Original' : 'Modified'} JSON has a syntax error.`);
    return { valid: false, error: details };
  }
}

function markEditorDirty(name) {
  const badge = elements[`${name}Validation`];
  const message = elements[`${name}Message`];
  badge.textContent = 'Not checked';
  badge.className = 'validation-badge validation-idle';
  message.textContent = 'Document changed — compare again to refresh results.';
  message.className = 'editor-message';
  state.valid[name] = false;
  state.parsed[name] = null;
  state.hasCompared = false;
  elements.comparisonStatus.textContent = 'Documents changed · run comparison again';
  elements.copyDiffButton.disabled = true;
  elements.copySchemaButton.disabled = true;
}

function deepEqual(left, right) {
  if (Object.is(left, right)) return true;
  if (typeOfValue(left) !== typeOfValue(right)) return false;
  if (left === null || right === null) return left === right;
  if (typeof left !== 'object') return false;
  if (Array.isArray(left)) {
    return left.length === right.length && left.every((item, index) => deepEqual(item, right[index]));
  }
  const leftKeys = Object.keys(left);
  const rightKeys = Object.keys(right);
  return leftKeys.length === rightKeys.length && leftKeys.every((key) =>
    Object.prototype.hasOwnProperty.call(right, key) && deepEqual(left[key], right[key])
  );
}

function addDiff(kind, path, oldValue, newValue) {
  state.diffs.push({ kind, path, oldValue, newValue });
  state.counts[kind] += 1;
}

function compareValues(original, modified, path = '$') {
  const originalType = typeOfValue(original);
  const modifiedType = typeOfValue(modified);

  if (originalType !== modifiedType) {
    addDiff('changed', path, original, modified);
    return;
  }

  if (originalType === 'object') {
    const originalKeys = Object.keys(original);
    const modifiedKeys = Object.keys(modified);
    const modifiedKeySet = new Set(modifiedKeys);

    for (const key of originalKeys) {
      const childPath = formatPath(path, key);
      if (!modifiedKeySet.has(key)) {
        addDiff('removed', childPath, original[key], undefined);
      } else {
        compareValues(original[key], modified[key], childPath);
      }
    }

    const originalKeySet = new Set(originalKeys);
    for (const key of modifiedKeys) {
      if (!originalKeySet.has(key)) {
        addDiff('added', formatPath(path, key), undefined, modified[key]);
      }
    }

    if (originalKeys.length === 0 && modifiedKeys.length === 0) state.counts.unchanged += 1;
    return;
  }

  if (originalType === 'array') {
    const sharedLength = Math.min(original.length, modified.length);
    for (let index = 0; index < sharedLength; index += 1) {
      compareValues(original[index], modified[index], formatPath(path, index, true));
    }
    for (let index = sharedLength; index < original.length; index += 1) {
      addDiff('removed', formatPath(path, index, true), original[index], undefined);
    }
    for (let index = sharedLength; index < modified.length; index += 1) {
      addDiff('added', formatPath(path, index, true), undefined, modified[index]);
    }
    if (original.length === 0 && modified.length === 0) state.counts.unchanged += 1;
    return;
  }

  if (Object.is(original, modified)) {
    state.counts.unchanged += 1;
  } else {
    addDiff('changed', path, original, modified);
  }
}

function compareDocuments() {
  const originalResult = parseEditor('original', false);
  const modifiedResult = parseEditor('modified', false);

  if (!originalResult.valid || !modifiedResult.valid) {
    state.diffs = [];
    state.counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
    renderCounts();
    elements.comparisonStatus.textContent = 'Comparison unavailable · fix JSON errors';
    elements.diffTotal.textContent = '0 items';
    elements.diffList.replaceChildren(createEmptyState('Cannot compare invalid JSON', 'Fix the syntax issue shown below the editor, then compare again.'));
    elements.copyDiffButton.disabled = true;
    elements.copySchemaButton.disabled = true;
    renderInspectorMessage('A valid document is required to create a structure report.');
    return;
  }

  state.diffs = [];
  state.counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  compareValues(originalResult.value, modifiedResult.value);
  state.hasCompared = true;
  state.parsed.original = originalResult.value;
  state.parsed.modified = modifiedResult.value;

  renderCounts();
  renderDiffs();
  elements.comparisonStatus.textContent = state.diffs.length === 0
    ? 'Documents are identical'
    : `Compared successfully · ${state.diffs.length} change${state.diffs.length === 1 ? '' : 's'}`;
  elements.copyDiffButton.disabled = false;
  elements.copySchemaButton.disabled = false;
  renderInspector(state.inspected);
  showToast(state.diffs.length === 0 ? 'No differences found.' : `Comparison complete: ${state.diffs.length} change(s) found.`);
}

function renderCounts() {
  elements.addedCount.textContent = state.counts.added;
  elements.removedCount.textContent = state.counts.removed;
  elements.changedCount.textContent = state.counts.changed;
  elements.unchangedCount.textContent = state.counts.unchanged;
}

function createEmptyState(title, description) {
  const wrapper = document.createElement('div');
  wrapper.className = 'empty-state';
  const icon = document.createElement('span');
  icon.className = 'empty-icon';
  icon.setAttribute('aria-hidden', 'true');
  icon.textContent = '⇄';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const paragraph = document.createElement('p');
  paragraph.textContent = description;
  wrapper.append(icon, strong, paragraph);
  return wrapper;
}

function formatValue(value) {
  if (value === undefined) return '(not present)';
  const serialized = JSON.stringify(value, null, 2);
  return serialized === undefined ? String(value) : serialized;
}

function createDiffItem(diff) {
  const item = document.createElement('article');
  item.className = 'diff-item';

  const kind = document.createElement('span');
  kind.className = `diff-kind ${diff.kind}`;
  kind.textContent = diff.kind;

  const main = document.createElement('div');
  main.className = 'diff-main';
  const path = document.createElement('code');
  path.className = 'diff-path';
  path.textContent = diff.path;
  main.append(path);

  const values = document.createElement('div');
  values.className = 'diff-values';

  if (diff.kind === 'changed') {
    values.append(createValueBlock('Original', diff.oldValue, 'old'), createValueBlock('Modified', diff.newValue, 'new'));
  } else if (diff.kind === 'added') {
    values.append(createValueBlock('Added value', diff.newValue, 'new single'));
  } else {
    values.append(createValueBlock('Removed value', diff.oldValue, 'old single'));
  }

  main.append(values);
  item.append(kind, main);
  return item;
}

function createValueBlock(label, value, className) {
  const block = document.createElement('div');
  block.className = `diff-value ${className}`;
  const heading = document.createElement('span');
  heading.className = 'diff-value-label';
  heading.textContent = label;
  const pre = document.createElement('pre');
  pre.textContent = formatValue(value);
  block.append(heading, pre);
  return block;
}

function renderDiffs() {
  const filter = elements.diffFilter.value;
  const query = elements.diffSearch.value.trim().toLowerCase();
  const filtered = state.diffs.filter((diff) => {
    const matchesFilter = filter === 'all' || diff.kind === filter;
    const searchable = `${diff.path} ${formatValue(diff.oldValue)} ${formatValue(diff.newValue)}`.toLowerCase();
    return matchesFilter && (!query || searchable.includes(query));
  });

  elements.diffTotal.textContent = `${filtered.length} item${filtered.length === 1 ? '' : 's'}`;
  elements.diffList.replaceChildren();
  if (filtered.length === 0) {
    const title = state.diffs.length === 0 ? 'No differences found' : 'No matching changes';
    const description = state.diffs.length === 0
      ? 'The two documents contain the same values and structure.'
      : 'Try another filter or search term.';
    elements.diffList.append(createEmptyState(title, description));
    return;
  }
  const fragment = document.createDocumentFragment();
  filtered.forEach((diff) => fragment.append(createDiffItem(diff)));
  elements.diffList.append(fragment);
}

function collectFields(value, path = '$', rows = [], depth = 0) {
  rows.push({ path, type: typeOfValue(value), depth, required: false });
  if (value && typeof value === 'object') {
    if (Array.isArray(value)) {
      value.forEach((item, index) => collectFields(item, formatPath(path, index, true), rows, depth + 1));
    } else {
      Object.keys(value).forEach((key) => {
        const childPath = formatPath(path, key);
        rows.push({ path: childPath, type: typeOfValue(value[key]), depth: depth + 1, required: true });
        collectDescendants(value[key], childPath, rows, depth + 2);
      });
    }
  }
  return rows;
}

function collectDescendants(value, path, rows, depth) {
  if (value && typeof value === 'object') {
    if (Array.isArray(value)) {
      value.forEach((item, index) => {
        const childPath = formatPath(path, index, true);
        rows.push({ path: childPath, type: typeOfValue(item), depth, required: false });
        collectDescendants(item, childPath, rows, depth + 1);
      });
    } else {
      Object.keys(value).forEach((key) => {
        const childPath = formatPath(path, key);
        rows.push({ path: childPath, type: typeOfValue(value[key]), depth, required: true });
        collectDescendants(value[key], childPath, rows, depth + 1);
      });
    }
  }
}

function buildSchema(value, title = 'Inferred JSON Schema') {
  function infer(node) {
    const type = typeOfValue(node);
    if (type === 'object') {
      const properties = Object.create(null);
      const keys = Object.keys(node);
      keys.forEach((key) => { properties[key] = infer(node[key]); });
      const result = { type: 'object' };
      if (keys.length) result.required = keys;
      result.properties = properties;
      return result;
    }
    if (type === 'array') {
      const schema = { type: 'array' };
      if (node.length === 0) {
        schema.items = {};
      } else {
        const candidates = [];
        const seen = new Set();
        node.forEach((item) => {
          const itemSchema = infer(item);
          const signature = JSON.stringify(itemSchema);
          if (!seen.has(signature)) {
            seen.add(signature);
            candidates.push(itemSchema);
          }
        });
        schema.items = candidates.length === 1 ? candidates[0] : { anyOf: candidates };
      }
      return schema;
    }
    return { type };
  }

  return {
    $schema: 'https://json-schema.org/draft/2020-12/schema',
    title,
    ...infer(value)
  };
}

function countStructure(value) {
  const counts = { fields: 0, objects: 0, arrays: 0, required: 0 };
  function visit(node, isField = false) {
    if (isField) counts.fields += 1;
    if (Array.isArray(node)) {
      counts.arrays += 1;
      node.forEach((item) => visit(item, true));
    } else if (node && typeof node === 'object') {
      counts.objects += 1;
      const keys = Object.keys(node);
      counts.required += keys.length;
      keys.forEach((key) => visit(node[key], true));
    }
  }
  visit(value);
  return counts;
}

function createOverviewCard(label, value) {
  const card = document.createElement('div');
  card.className = 'overview-card';
  const title = document.createElement('span');
  title.textContent = label;
  const number = document.createElement('strong');
  number.textContent = value;
  card.append(title, number);
  return card;
}

function renderInspectorMessage(message) {
  const wrapper = document.createElement('div');
  wrapper.className = 'inspector-placeholder';
  const icon = document.createElement('span');
  icon.className = 'empty-icon';
  icon.textContent = '⌘';
  icon.setAttribute('aria-hidden', 'true');
  const strong = document.createElement('strong');
  strong.textContent = 'Structure report unavailable';
  const paragraph = document.createElement('p');
  paragraph.textContent = message;
  wrapper.append(icon, strong, paragraph);
  elements.inspectorContent.replaceChildren(wrapper);
}

function renderInspector(name) {
  const value = state.parsed[name];
  if (!state.valid[name] || value === null && getEditor(name).value.trim() === '') {
    renderInspectorMessage('Validate the selected document to create its paths and inferred schema.');
    return;
  }

  const fields = collectFields(value);
  const counts = countStructure(value);
  const schema = buildSchema(value, name === 'original' ? 'Original JSON schema' : 'Modified JSON schema');
  state.schema = schema;

  const overview = document.createElement('div');
  overview.className = 'inspector-overview';
  overview.append(
    createOverviewCard('Field paths', fields.length - 1),
    createOverviewCard('Objects', counts.objects),
    createOverviewCard('Arrays', counts.arrays),
    createOverviewCard('Required · observed', counts.required)
  );

  const fieldsPanel = document.createElement('section');
  fieldsPanel.className = 'inspector-panel';
  const fieldsHeader = document.createElement('div');
  fieldsHeader.className = 'inspector-panel-heading';
  const fieldsTitle = document.createElement('h3');
  fieldsTitle.textContent = 'Field paths';
  const fieldsMeta = document.createElement('span');
  fieldsMeta.className = 'panel-meta';
  fieldsMeta.textContent = `${fields.length} nodes`;
  fieldsHeader.append(fieldsTitle, fieldsMeta);

  const tableWrap = document.createElement('div');
  tableWrap.className = 'table-wrap';
  const table = document.createElement('table');
  table.className = 'field-table';
  const thead = document.createElement('thead');
  const headerRow = document.createElement('tr');
  ['Path', 'Type', 'Presence'].forEach((heading) => {
    const th = document.createElement('th');
    th.textContent = heading;
    headerRow.append(th);
  });
  thead.append(headerRow);
  const tbody = document.createElement('tbody');

  fields.forEach((field) => {
    const row = document.createElement('tr');
    const pathCell = document.createElement('td');
    const pathCode = document.createElement('code');
    pathCode.className = 'field-path';
    pathCode.style.paddingLeft = `${Math.min(field.depth, 7) * 10}px`;
    pathCode.textContent = field.path;
    pathCell.append(pathCode);

    const typeCell = document.createElement('td');
    const type = document.createElement('span');
    type.className = 'type-pill';
    type.textContent = field.type;
    typeCell.append(type);

    const statusCell = document.createElement('td');
    const status = document.createElement('span');
    status.className = field.required ? 'required-pill' : 'present-pill';
    status.textContent = field.required ? 'Required*' : (field.path === '$' ? 'Root' : 'Present');
    statusCell.append(status);

    row.append(pathCell, typeCell, statusCell);
    tbody.append(row);
  });
  table.append(thead, tbody);
  tableWrap.append(table);
  fieldsPanel.append(fieldsHeader, tableWrap);

  const schemaPanel = document.createElement('section');
  schemaPanel.className = 'inspector-panel schema-panel';
  const schemaHeader = document.createElement('div');
  schemaHeader.className = 'inspector-panel-heading';
  const schemaTitle = document.createElement('h3');
  schemaTitle.textContent = 'Inferred JSON Schema';
  const schemaMeta = document.createElement('span');
  schemaMeta.className = 'panel-meta';
  schemaMeta.textContent = 'Draft 2020-12';
  schemaHeader.append(schemaTitle, schemaMeta);
  const schemaPre = document.createElement('pre');
  schemaPre.textContent = JSON.stringify(schema, null, 2);
  const note = document.createElement('p');
  note.className = 'schema-note';
  note.textContent = 'Required fields reflect keys present in this document. Optionality cannot be inferred from a single JSON example.';
  schemaPanel.append(schemaHeader, schemaPre, note);

  elements.inspectorContent.replaceChildren(overview, fieldsPanel, schemaPanel);
  elements.copySchemaButton.disabled = false;
}

function setInspectorSelection(name) {
  state.inspected = name;
  document.querySelectorAll('[data-inspect]').forEach((button) => {
    const active = button.dataset.inspect === name;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  });
  if (state.valid[name]) renderInspector(name);
  else renderInspectorMessage('Validate the selected document to create its paths and inferred schema.');
}

function showToast(message) {
  elements.toast.textContent = message;
  elements.toast.classList.add('is-visible');
  window.clearTimeout(state.toastTimer);
  state.toastTimer = window.setTimeout(() => elements.toast.classList.remove('is-visible'), 2300);
}

async function copyText(text, successMessage) {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
    } else {
      const temporary = document.createElement('textarea');
      temporary.value = text;
      temporary.setAttribute('readonly', '');
      temporary.style.position = 'fixed';
      temporary.style.opacity = '0';
      document.body.append(temporary);
      temporary.select();
      const copied = document.execCommand('copy');
      temporary.remove();
      if (!copied) throw new Error('Clipboard access is unavailable.');
    }
    showToast(successMessage);
  } catch (error) {
    showToast('Could not copy to clipboard. Select and copy the text manually.');
  }
}

function createDiffSummary() {
  const lines = [
    'JSON Difference Report',
    `Added: ${state.counts.added}`,
    `Removed: ${state.counts.removed}`,
    `Modified: ${state.counts.changed}`,
    `Unchanged: ${state.counts.unchanged}`,
    ''
  ];
  if (state.diffs.length === 0) {
    lines.push('No differences found.');
  } else {
    state.diffs.forEach((diff) => {
      lines.push(`[${diff.kind.toUpperCase()}] ${diff.path}`);
      if (diff.kind !== 'added') lines.push(`  Original: ${formatValue(diff.oldValue)}`);
      if (diff.kind !== 'removed') lines.push(`  Modified: ${formatValue(diff.newValue)}`);
    });
  }
  return lines.join('\n');
}

function applyEditorAction(action, name) {
  const editor = getEditor(name);
  if (action === 'clear') {
    editor.value = '';
    markEditorDirty(name);
    elements[`${name}Validation`].textContent = 'Empty';
    elements[`${name}Validation`].className = 'validation-badge validation-invalid';
    elements[`${name}Message`].textContent = 'Add a JSON document to continue.';
    elements[`${name}Message`].className = 'editor-message error';
    showToast(`${name === 'original' ? 'Original' : 'Modified'} editor cleared.`);
    return;
  }

  if (action === 'sample') {
    editor.value = JSON.stringify(name === 'original' ? SAMPLE_ORIGINAL : SAMPLE_MODIFIED, null, 2);
    markEditorDirty(name);
    parseEditor(name, false);
    showToast(`${name === 'original' ? 'Original' : 'Modified'} sample loaded.`);
    return;
  }

  if (action === 'format' || action === 'minify') {
    try {
      const parsed = JSON.parse(editor.value);
      editor.value = JSON.stringify(parsed, null, action === 'format' ? 2 : 0);
      markEditorDirty(name);
      parseEditor(name, false);
      showToast(action === 'format' ? 'JSON formatted.' : 'JSON minified.');
    } catch (error) {
      const details = parseErrorDetails(error, editor.value);
      elements[`${name}Message`].textContent = details;
      elements[`${name}Message`].className = 'editor-message error';
      elements[`${name}Validation`].textContent = 'Invalid JSON';
      elements[`${name}Validation`].className = 'validation-badge validation-invalid';
      showToast('Cannot format invalid JSON. Fix the syntax first.');
    }
  }
}

function resetWorkspace() {
  elements.original.value = JSON.stringify(SAMPLE_ORIGINAL, null, 2);
  elements.modified.value = JSON.stringify(SAMPLE_MODIFIED, null, 2);
  parseEditor('original', false);
  parseEditor('modified', false);
  state.diffs = [];
  state.counts = { added: 0, removed: 0, changed: 0, unchanged: 0 };
  state.hasCompared = false;
  renderCounts();
  elements.diffTotal.textContent = '0 items';
  elements.comparisonStatus.textContent = 'Waiting for comparison';
  elements.diffList.replaceChildren(createEmptyState('No comparison yet', 'Select Compare documents to create a fresh change report.'));
  elements.diffFilter.value = 'all';
  elements.diffSearch.value = '';
  elements.copyDiffButton.disabled = true;
  setInspectorSelection('original');
  showToast('Workspace reset to the sample documents.');
}

// Wire editor actions and comparison controls.
document.addEventListener('click', (event) => {
  const actionButton = event.target.closest('[data-action]');
  if (actionButton) {
    const action = actionButton.dataset.action;
    const target = actionButton.dataset.target;
    if (action === 'copy-json') {
      const result = parseEditor(target, false);
      if (!result.valid) {
        showToast('Fix the JSON syntax before copying formatted JSON.');
        return;
      }
      copyText(JSON.stringify(result.value, null, 2), 'Formatted JSON copied.');
    } else {
      applyEditorAction(action, target);
    }
    return;
  }

  const inspectButton = event.target.closest('[data-inspect]');
  if (inspectButton) setInspectorSelection(inspectButton.dataset.inspect);
});

elements.compareButton.addEventListener('click', compareDocuments);
elements.resetButton.addEventListener('click', resetWorkspace);
elements.diffFilter.addEventListener('change', renderDiffs);
elements.diffSearch.addEventListener('input', renderDiffs);
elements.copyDiffButton.addEventListener('click', () => {
  if (state.hasCompared) copyText(createDiffSummary(), 'Difference report copied.');
});
elements.copySchemaButton.addEventListener('click', () => {
  if (state.schema) copyText(JSON.stringify(state.schema, null, 2), 'Inferred schema copied.');
});
elements.original.addEventListener('input', () => markEditorDirty('original'));
elements.modified.addEventListener('input', () => markEditorDirty('modified'));

// Support Tab indentation inside the JSON editors.
[ elements.original, elements.modified ].forEach((editor) => {
  editor.addEventListener('keydown', (event) => {
    if (event.key === 'Tab') {
      event.preventDefault();
      const start = editor.selectionStart;
      const end = editor.selectionEnd;
      editor.setRangeText('  ', start, end, 'end');
      markEditorDirty(editor === elements.original ? 'original' : 'modified');
    }
    if ((event.ctrlKey || event.metaKey) && event.key === 'Enter') {
      event.preventDefault();
      compareDocuments();
    }
  });
});

// Load a useful example and show the initial structure reports.
resetWorkspace();
