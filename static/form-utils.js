/*
 * Form utilities for Architecture Flow Diagram.
 *
 * Depends on form-constants.js (must be loaded first):
 *   NODE_TYPES, STATE_FLAGS, TIERS, CLASSIFICATIONS, PII_CLASS_TAGS,
 *   AUTH_N_OPTS, CMDB_ROOT, PROTOCOLS, PATTERNS, COUPLINGS, ENCRYPTIONS,
 *   FLOW_DIRS, NET_CTRL, COMPLIANCE
 *
 * Depends on globals defined in the inline script in index.html:
 *   esc(), apiFetch(), loadAll(), selectNode(), showEdgeDetail(),
 *   refreshDiagram(), showBanner(), hideBanner(), showConfirm(),
 *   clearDetail(), loadNodeDetail(), activeNodeId (read/write),
 *   allComponents, allFlows, graphData,
 *   _reattachTimer, _reattachExportPending,
 *   sendXmlToDrawio(), buildDiagramXml()
 */

/* -------------------------------------------------------
   Node form (create / edit)
------------------------------------------------------- */
function openNewNodeForm() {
  renderNodeForm(null);
}
function openEditNodeForm(node) {
  if (node && !node.editable) {
    renderCmdbStateForm(node);
    return;
  }
  renderNodeForm(node);
}

function renderCmdbStateForm(node) {
  document.getElementById('detail-title').textContent = `Edit: ${node.name}`;
  document.getElementById('detail-edit-btn').style.display = 'none';
  document.getElementById('detail-body').innerHTML = `
    <form id="node-form" onsubmit="submitCmdbStateForm(event, '${node.node_id}')">
      <p style="margin:0 0 12px;font-size:13px;color:#555">
        This component is CMDB-managed. Only <strong>State</strong> can be changed here.
      </p>
      ${fieldSelect('state_flag', 'State', STATE_FLAGS, node?.state_flag || 'existing')}
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">Save</button>
        <button type="button" class="btn" onclick="cancelForm()">Cancel</button>
      </div>
    </form>`;
}

async function submitCmdbStateForm(e, nodeId) {
  e.preventDefault();
  const form = e.target;
  const data = { state_flag: form.querySelector('[name=state_flag]').value };
  try {
    await apiFetch(`/api/components/${nodeId}`, { method: 'PATCH', body: JSON.stringify(data) });
    await loadAll();
    loadNodeDetail(nodeId);
    hideBanner();
  } catch (err) {
    showBanner(err.message);
  }
}

function renderNodeForm(node) {
  const isNew = !node;
  document.getElementById('detail-title').textContent = isNew ? 'New Component' : `Edit: ${node.name}`;
  document.getElementById('detail-edit-btn').style.display = 'none';

  document.getElementById('detail-body').innerHTML = `
    <form id="node-form" onsubmit="submitNodeForm(event, ${isNew ? 'null' : `'${node.node_id}'`})">
      ${fieldText('name', 'Name', node?.name, true)}
      ${fieldSelect('node_type', 'Type', NODE_TYPES, node?.node_type, true)}
      ${fieldText('platform', 'Platform', node?.platform)}
      ${fieldText('team', 'Team', node?.team)}
      ${fieldSelect('tier', 'Tier', TIERS, node?.tier)}
      ${fieldSelect('classification', 'Classification', CLASSIFICATIONS, node?.classification)}
      ${fieldPiiClassification('pii_classification', 'PII / PCI', node?.pii_classification)}
      ${fieldSelect('auth_n', 'Auth (auth_n)', AUTH_N_OPTS, node?.auth_n)}
      ${fieldSelect('state_flag', 'State', STATE_FLAGS, node?.state_flag || 'existing')}
      ${fieldText('slo_ms', 'SLO (ms)', node?.slo_ms, false, 'number')}
      ${fieldText('cmdb_code', 'CMDB Code', node?.cmdb_code)}
      ${fieldTextarea('description', 'Description', node?.description)}
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${isNew ? 'Create' : 'Save'}</button>
        <button type="button" class="btn" onclick="cancelForm()">Cancel</button>
        ${!isNew ? `<button type="button" class="btn" style="margin-left:auto"
            onclick="removeNodeFromDiagram('${node.node_id}')">Remove from diagram</button>` : ''}
        ${!isNew && node.editable ? `<button type="button" class="btn btn-danger"
            onclick="deleteNode('${node.node_id}')">Delete from database</button>` : ''}
      </div>
    </form>`;
}

async function submitNodeForm(e, nodeId) {
  e.preventDefault();
  const form = e.target;
  clearFormErrors(form);
  const data = collectForm(form);

  if (!data.name) return showFieldError(form, 'name', 'Required');
  if (!data.node_type) return showFieldError(form, 'node_type', 'Required');
  if (data.slo_ms !== undefined && data.slo_ms !== '' && isNaN(Number(data.slo_ms)))
    return showFieldError(form, 'slo_ms', 'Must be a number');

  if (data.slo_ms === '') data.slo_ms = null;
  else if (data.slo_ms) data.slo_ms = Number(data.slo_ms);

  try {
    const method = nodeId ? 'PUT' : 'POST';
    const url    = nodeId ? `/api/components/${nodeId}` : '/api/components';
    const saved  = await apiFetch(url, { method, body: JSON.stringify(data) });
    await loadAll();
    selectNode(saved.node_id, true);
    hideBanner();
  } catch (err) {
    showBanner(err.message);
  }
}

function deleteNode(nodeId) {
  showConfirm('Delete component?',
    'This will permanently delete the component from the database. All flows must be removed first.',
    async () => {
      try {
        await apiFetch(`/api/components/${nodeId}`, { method: 'DELETE' });
        activeNodeId = null;
        clearDetail();
        await loadAll();
        hideBanner();
      } catch (err) {
        showBanner(err.message);
      }
    });
}

function removeNodeFromDiagram(nodeId) {
  showConfirm('Remove from diagram?',
    'This only removes the component from the current diagram view. It will NOT delete it from the database. It will reappear if you reload.',
    () => {
      if (graphData) {
        graphData.components = (graphData.components || []).filter(n => n.node_id !== nodeId);
        graphData.flows = (graphData.flows || []).filter(e => e.source_id !== nodeId && e.target_id !== nodeId);
        sendXmlToDrawio(buildDiagramXml(graphData.components, graphData.flows, graphData.center));
        renderHitLayer();
      }
      if (activeNodeId === nodeId) {
        activeNodeId = null;
        clearDetail();
      }
      renderNodeList(document.getElementById('search-input').value);
    });
}

/* -------------------------------------------------------
   Interface form (create / edit)
------------------------------------------------------- */
function renderInterfaceForm(iface, componentId) {
  const isNew = !iface;
  document.getElementById('detail-title').textContent = isNew ? 'New Interface' : `Edit: ${iface.name}`;
  document.getElementById('detail-edit-btn').style.display = 'none';

  document.getElementById('detail-body').innerHTML = `
    <form id="iface-form" onsubmit="submitInterfaceForm(event, ${isNew ? 'null' : `'${iface.interface_id}'`}, '${componentId}')">
      ${fieldText('name', 'Name', iface?.name, true)}
      ${fieldSelect('direction', 'Direction', INTERFACE_DIRS, iface?.direction, true)}
      ${fieldSelect('role', 'Role', INTERFACE_ROLES, iface?.role || 'provider', true)}
      ${fieldSelectCustom('protocol', 'Protocol', PROTOCOLS, iface?.protocol)}
      ${fieldSelect('auth_n', 'Auth (auth_n)', AUTH_N_OPTS, iface?.auth_n)}
      ${fieldSelect('classification', 'Classification', CLASSIFICATIONS, iface?.classification)}
      ${fieldPiiClassification('pii_classification', 'PII / PCI', iface?.pii_classification)}
      ${fieldText('data_contract', 'Data contract', iface?.data_contract)}
      ${fieldSelect('state_flag', 'State', STATE_FLAGS, iface?.state_flag || 'existing')}
      ${fieldTextarea('description', 'Description', iface?.description)}
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${isNew ? 'Create' : 'Save'}</button>
        <button type="button" class="btn" onclick="cancelInterfaceForm('${componentId}')">Cancel</button>
        ${!isNew ? `<button type="button" class="btn btn-danger" style="margin-left:auto"
            onclick="deleteInterface('${iface.interface_id}', '${componentId}')">Delete</button>` : ''}
      </div>
    </form>`;
}

async function submitInterfaceForm(e, interfaceId, componentId) {
  e.preventDefault();
  const form = e.target;
  clearFormErrors(form);
  const data = collectForm(form);
  data.component_id = componentId;

  if (!data.name) return showFieldError(form, 'name', 'Required');
  if (!data.direction) return showFieldError(form, 'direction', 'Required');

  try {
    const method = interfaceId ? 'PUT' : 'POST';
    const url = interfaceId ? `/api/interfaces/${interfaceId}` : '/api/interfaces';
    await apiFetch(url, { method, body: JSON.stringify(data) });
    await loadAll();
    loadNodeDetail(componentId);
    hideBanner();
  } catch (err) {
    showBanner(err.message);
  }
}

function deleteInterface(interfaceId, componentId) {
  showConfirm('Delete interface?',
    'This will permanently delete this interface. All flows must be detached first.',
    async () => {
      try {
        await apiFetch(`/api/interfaces/${interfaceId}`, { method: 'DELETE' });
        await loadAll();
        if (componentId) loadNodeDetail(componentId);
        hideBanner();
      } catch (err) {
        showBanner(err.message);
      }
    });
}

function cancelInterfaceForm(componentId) {
  if (componentId) loadNodeDetail(componentId);
  else clearDetail();
}

/* -------------------------------------------------------
   Edge form (create / edit)
------------------------------------------------------- */
function openNewEdgeForm() {
  renderEdgeForm(null);
}

function openFlowManager() {
  document.getElementById('detail-title').textContent = 'Flows';
  document.getElementById('detail-edit-btn').style.display = 'none';

  const rows = [...(allFlows || [])].sort((a, b) => {
    const sa = `${a.source_name || ''} ${a.target_name || ''}`.toLowerCase();
    const sb = `${b.source_name || ''} ${b.target_name || ''}`.toLowerCase();
    return sa.localeCompare(sb);
  });

  if (!rows.length) {
    document.getElementById('detail-body').innerHTML = `
      <div class="empty-state" style="padding:16px">
        No flows yet.
        <div style="margin-top:10px">
          <button class="btn btn-primary" onclick="openNewEdgeForm()">+ Create Flow</button>
        </div>
      </div>`;
    return;
  }

  const items = rows.map(e => {
    const title = `${esc(e.source_name || e.source_id)} \u2192 ${esc(e.target_name || e.target_id)}`;
    const meta = [e.protocol, e.coupling, e.classification].filter(Boolean).map(esc).join(' · ');
    return `
      <div class="edge-card" style="cursor:default">
        <div class="edge-card-title">${title}</div>
        <div class="edge-card-meta">${meta || '—'}</div>
        <div style="margin-top:8px;display:flex;gap:8px;">
          <button type="button" class="btn btn-sm" onclick="openEditEdgeFormById('${e.edge_id}')">Edit</button>
          <button type="button" class="btn btn-sm" onclick="removeEdgeFromDiagram('${e.edge_id}')">Remove from diagram</button>
          <button type="button" class="btn btn-sm btn-danger" onclick="deleteEdge('${e.edge_id}')">Delete from database</button>
        </div>
      </div>`;
  }).join('');

  document.getElementById('detail-body').innerHTML = `
    <div style="display:flex;justify-content:flex-end;margin-bottom:10px;">
      <button class="btn btn-primary" onclick="openNewEdgeForm()">+ Create Flow</button>
    </div>
    ${items}`;
}

function openEditEdgeFormById(edgeId) {
  const edge = (allFlows || []).find(e => e.edge_id === edgeId);
  if (!edge) {
    showBanner('Flow not found. Refreshing...');
    loadAll();
    return;
  }
  renderEdgeForm(edge);
}

function openEditEdgeForm(edge) {
  renderEdgeForm(edge);
}

function renderEdgeForm(edge) {
  const isNew = !edge;
  document.getElementById('detail-title').textContent = isNew ? 'New Flow' : 'Edit Flow';
  document.getElementById('detail-edit-btn').style.display = 'none';

  const nodeOpts = allComponents.map(n =>
    `<option value="${n.node_id}" ${edge && n.node_id === edge.source_id ? 'selected' : ''}>${esc(n.name)}</option>`
  ).join('');
  const nodeOptsTarget = allComponents.map(n =>
    `<option value="${n.node_id}" ${edge && n.node_id === edge.target_id ? 'selected' : ''}>${esc(n.name)}</option>`
  ).join('');
  const nodeOptsInitiator = allComponents.map(n =>
    `<option value="${n.node_id}" ${edge && n.node_id === edge.process_initiator_id ? 'selected' : ''}>${esc(n.name)}</option>`
  ).join('');

  document.getElementById('detail-body').innerHTML = `
    <form id="edge-form" onsubmit="submitEdgeForm(event, ${isNew ? 'null' : `'${edge.edge_id}'`})">
      <div class="form-group">
        <label><span class="req">*</span> Source</label>
        <select name="source_id" required onchange="refreshInterfaceDropdowns()">
          <option value="">— select —</option>${nodeOpts}
        </select>
        <div class="form-error" id="err-source_id"></div>
      </div>
      <div class="form-group">
        <label>Source interface</label>
        <select name="source_interface_id" id="sel-source-iface">
          <option value="">— none (direct) —</option>
        </select>
      </div>
      <div class="form-group">
        <label><span class="req">*</span> Target</label>
        <select name="target_id" required onchange="refreshInterfaceDropdowns()">
          <option value="">— select —</option>${nodeOptsTarget}
        </select>
        <div class="form-error" id="err-target_id"></div>
      </div>
      <div class="form-group">
        <label>Target interface</label>
        <select name="target_interface_id" id="sel-target-iface">
          <option value="">— none (direct) —</option>
        </select>
      </div>
      ${fieldSelectCustom('protocol', 'Protocol', PROTOCOLS, edge?.protocol)}
      ${fieldSelect('integration_pattern', 'Integration pattern', PATTERNS, edge?.integration_pattern)}
      ${fieldSelect('coupling', 'Coupling', COUPLINGS, edge?.coupling, true)}
      ${fieldSelect('auth_n', 'Auth (auth_n)', AUTH_N_OPTS, edge?.auth_n)}
      ${fieldSelect('state_flag', 'State', STATE_FLAGS, edge?.state_flag || 'existing')}
      ${fieldSelectCustom('encryption', 'Encryption', ENCRYPTIONS, edge?.encryption)}
      ${fieldSelect('classification', 'Classification', CLASSIFICATIONS, edge?.classification)}
      ${fieldPiiClassification('pii_classification', 'PII / PCI', edge?.pii_classification)}
      ${fieldText('data_contract', 'Data contract', edge?.data_contract)}
      ${fieldSelect('process_flow_direction', 'Process flow direction', FLOW_DIRS, edge?.process_flow_direction)}
      <div class="form-group">
        <label>Process initiator component</label>
        <select name="process_initiator_id">
          <option value="">—</option>${nodeOptsInitiator}
        </select>
        <div class="form-help">Must be either the selected source or target component.</div>
        <div class="form-error" id="err-process_initiator_id"></div>
      </div>
      ${fieldSelect('data_flow_direction', 'Data flow direction', FLOW_DIRS, edge?.data_flow_direction)}
      ${fieldSelectCustom('network_control', 'Network control', NET_CTRL, edge?.network_control)}
      ${fieldSelect('compliance_tag', 'Compliance tag', COMPLIANCE, edge?.compliance_tag)}
      ${fieldText('owner_team', 'Owner team', edge?.owner_team)}
      ${fieldTextarea('description', 'Description', edge?.description)}
      <div class="form-actions">
        <button type="submit" class="btn btn-primary">${isNew ? 'Create' : 'Save'}</button>
        <button type="button" class="btn" onclick="cancelForm()">Cancel</button>
        ${!isNew ? `<button type="button" class="btn" style="margin-left:auto"
            onclick="removeEdgeFromDiagram('${edge.edge_id}')">Remove from diagram</button>` : ''}
        ${!isNew ? `<button type="button" class="btn btn-danger"
            onclick="deleteEdge('${edge.edge_id}')">Delete from database</button>` : ''}
      </div>
    </form>`;

  // Populate interface dropdowns for current source/target selection
  _refreshIfaceSelect('sel-source-iface', edge?.source_id, edge?.source_interface_id);
  _refreshIfaceSelect('sel-target-iface', edge?.target_id, edge?.target_interface_id);
}

function refreshInterfaceDropdowns() {
  const form = document.getElementById('edge-form');
  if (!form) return;
  const sourceId = form.querySelector('[name=source_id]')?.value;
  const targetId = form.querySelector('[name=target_id]')?.value;
  _refreshIfaceSelect('sel-source-iface', sourceId, null);
  _refreshIfaceSelect('sel-target-iface', targetId, null);
}

function _refreshIfaceSelect(selectId, componentId, currentIfaceId) {
  const sel = document.getElementById(selectId);
  if (!sel) return;
  const ifaces = (allInterfaces || []).filter(i => i.component_id === componentId);
  sel.innerHTML = '<option value="">— none (direct) —</option>' +
    ifaces.map(i =>
      `<option value="${i.interface_id}" ${i.interface_id === currentIfaceId ? 'selected' : ''}>${esc(i.name)}${i.protocol ? ' (' + esc(i.protocol) + ')' : ''}</option>`
    ).join('');
}

async function submitEdgeForm(e, edgeId) {
  e.preventDefault();
  const form = e.target;
  clearFormErrors(form);
  const data = collectForm(form);

  if (!data.source_id) return showFieldError(form, 'source_id', 'Required');
  if (!data.target_id) return showFieldError(form, 'target_id', 'Required');
  if (!data.coupling)  return showFieldError(form, 'coupling',  'Required');
  if (data.process_initiator_id && data.process_initiator_id !== data.source_id && data.process_initiator_id !== data.target_id) {
    return showFieldError(form, 'process_initiator_id', 'Must match Source or Target');
  }

  try {
    const method = edgeId ? 'PUT' : 'POST';
    const url    = edgeId ? `/api/flows/${edgeId}` : '/api/flows';
    const saved  = await apiFetch(url, { method, body: JSON.stringify(data) });
    await loadAll();
    showEdgeDetail(saved.edge_id);
    await refreshDiagram();
    hideBanner();
  } catch (err) {
    showBanner(err.message);
  }
}

function removeEdgeFromDiagram(edgeId) {
  showConfirm('Remove from diagram?',
    'This only removes the flow from the current diagram view. It will NOT delete it from the database. It will reappear if you reload.',
    () => {
      if (graphData && Array.isArray(graphData.flows)) {
        graphData.flows = graphData.flows.filter(e => e.edge_id !== edgeId);
        sendXmlToDrawio(buildDiagramXml(graphData.components || [], graphData.flows, graphData.center));
        renderHitLayer();
      }
      clearDetail();
    });
}

function deleteEdge(edgeId) {
  showConfirm('Delete flow?', 'This will permanently delete this flow from the database.', async () => {
    try {
      await apiFetch(`/api/flows/${edgeId}`, { method: 'DELETE' });

      // Prevent stale export/reattach callbacks from replaying pre-delete diagram state.
      clearTimeout(_reattachTimer);
      _reattachTimer = null;
      _reattachExportPending = false;

      // Optimistic local update so the deleted flow disappears immediately.
      allFlows = (allFlows || []).filter(e => e.edge_id !== edgeId);
      if (graphData && Array.isArray(graphData.flows)) {
        graphData.flows = graphData.flows.filter(e => e.edge_id !== edgeId);
        sendXmlToDrawio(buildDiagramXml(graphData.components || [], graphData.flows, graphData.center));
      }

      clearDetail();
      await loadAll();
      hideBanner();
      openFlowManager();
    } catch (err) {
      showBanner(err.message);
    }
  });
}

/* -------------------------------------------------------
   Form helpers
------------------------------------------------------- */
function parsePiiClassification(value) {
  const raw = String(value || '').trim();
  if (!raw || raw.toLowerCase() === 'none') return new Set();

  const tokens = raw
    .split(/[,+/&|]/)
    .map(s => s.trim().toUpperCase())
    .filter(Boolean);

  const allowed = new Set(PII_CLASS_TAGS.map(s => s.toUpperCase()));
  return new Set(tokens.filter(t => allowed.has(t)));
}

function serializePiiClassification(selectedSet) {
  const ordered = PII_CLASS_TAGS.filter(tag => selectedSet.has(tag.toUpperCase()));
  return ordered.length ? ordered.join(',') : 'none';
}

function fieldPiiClassification(name, label, current) {
  const selected = parsePiiClassification(current);
  const hasPII = selected.has('PII');
  const hasPCI = selected.has('PCI');
  const hiddenValue = serializePiiClassification(selected);

  return `<div class="form-group">
    <label>${label}</label>
    <div style="display:flex;gap:12px;flex-wrap:wrap;">
      <label><input type="checkbox" id="${name}-pii" ${hasPII ? 'checked' : ''}
             onchange="syncPiiClassification('${name}')"/> PII</label>
      <label><input type="checkbox" id="${name}-pci" ${hasPCI ? 'checked' : ''}
             onchange="syncPiiClassification('${name}')"/> PCI</label>
      <label><input type="checkbox" id="${name}-none" ${(!hasPII && !hasPCI) ? 'checked' : ''}
             onchange="syncPiiClassification('${name}')"/> none</label>
    </div>
    <input type="hidden" name="${name}" id="${name}-hidden" value="${hiddenValue}"/>
    <div class="form-error" id="err-${name}"></div>
  </div>`;
}

function syncPiiClassification(name) {
  const pii = document.getElementById(`${name}-pii`);
  const pci = document.getElementById(`${name}-pci`);
  const none = document.getElementById(`${name}-none`);
  const hidden = document.getElementById(`${name}-hidden`);
  if (!pii || !pci || !none || !hidden) return;

  if (none.checked) {
    pii.checked = false;
    pci.checked = false;
  } else if (pii.checked || pci.checked) {
    none.checked = false;
  } else {
    none.checked = true;
  }

  const selected = new Set();
  if (pii.checked) selected.add('PII');
  if (pci.checked) selected.add('PCI');
  hidden.value = serializePiiClassification(selected);
}

function fieldText(name, label, value = '', required = false, type = 'text') {
  const v = value != null ? esc(String(value)) : '';
  const r = required ? '<span class="req">*</span> ' : '';
  return `<div class="form-group">
    <label>${r}${label}</label>
    <input type="${type}" name="${name}" value="${v}" ${required ? 'required' : ''}/>
    <div class="form-error" id="err-${name}"></div>
  </div>`;
}

function fieldTextarea(name, label, value = '') {
  const v = value != null ? esc(String(value)) : '';
  return `<div class="form-group">
    <label>${label}</label>
    <textarea name="${name}">${v}</textarea>
  </div>`;
}

function fieldSelect(name, label, options, current, required = false) {
  const r = required ? '<span class="req">*</span> ' : '';
  const opts = options.map(o =>
    `<option value="${o}" ${o === current ? 'selected' : ''}>${o}</option>`
  ).join('');
  return `<div class="form-group">
    <label>${r}${label}</label>
    <select name="${name}" ${required ? 'required' : ''}>
      ${required ? '' : '<option value="">—</option>'}
      ${opts}
    </select>
    <div class="form-error" id="err-${name}"></div>
  </div>`;
}

// Select with a "custom…" option revealing a text input
function fieldSelectCustom(name, label, options, current) {
  const isCustom = current && !options.includes(current);
  const opts = options.map(o =>
    `<option value="${o}" ${o === current ? 'selected' : ''}>${o}</option>`
  ).join('');
  return `<div class="form-group">
    <label>${label}</label>
    <select name="${name}_select" onchange="toggleCustom(this,'${name}')">
      <option value="">—</option>
      ${opts}
      <option value="__custom__" ${isCustom ? 'selected' : ''}>custom…</option>
    </select>
    <input type="text" name="${name}" class="custom-input ${isCustom ? 'show' : ''}"
           placeholder="Enter value…" value="${isCustom ? esc(current) : ''}"
           id="custom-${name}" />
  </div>`;
}

function toggleCustom(sel, name) {
  const inp = document.getElementById('custom-' + name);
  if (sel.value === '__custom__') {
    inp.classList.add('show');
    inp.focus();
  } else {
    inp.classList.remove('show');
    inp.value = sel.value === '' ? '' : sel.value;
    // Keep hidden input in sync — just reuse the visible select value
  }
}

function collectForm(form) {
  const fd = new FormData(form);
  const data = {};
  // Process custom-select fields: if _select = __custom__, use the text input
  const processed = new Set();
  for (const [k, v] of fd.entries()) {
    if (k.endsWith('_select')) {
      const base = k.slice(0, -7);
      processed.add(base);
      if (v === '__custom__') {
        data[base] = fd.get(base) || '';
      } else {
        data[base] = v || null;
      }
    } else if (!processed.has(k)) {
      data[k] = v || null;
    }
  }
  // Convert empty strings to null for optional fields
  for (const k of Object.keys(data)) {
    if (data[k] === '') data[k] = null;
  }
  return data;
}

function showFieldError(form, name, msg) {
  const el = form.querySelector('#err-' + name);
  if (el) { el.textContent = msg; el.classList.add('show'); }
}
function clearFormErrors(form) {
  form.querySelectorAll('.form-error').forEach(el => {
    el.textContent = ''; el.classList.remove('show');
  });
}

function cancelForm() {
  if (activeNodeId) loadNodeDetail(activeNodeId);
  else clearDetail();
}
