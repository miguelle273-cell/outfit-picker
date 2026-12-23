import { TYPES, COLOURS, newId, demo, normalise, filterItems, saveItem, removeItem, nameTaken, saveCat, removeCat, wear, autoName, isDemo, removeDemo, lost, intact, tidyName } from './logic.js';
import { openPhoto, finishPhoto, putPhotos, getPhoto, photoUrl, tidyPhotos, countPhotos, blobToText, textToBlob } from './photo.js';

const KEY = 'outfit-picker';
const $ = id => document.getElementById(id);
const SLOTS = { top: 'Tops', bottom: 'Bottoms' };

// Text always goes in through textContent, so names can never become markup.
function h(tag, props = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) k.includes('-') ? e.setAttribute(k, v) : (e[k] = v);
  e.append(...kids);
  return e;
}

/* ---------- state ---------- */
let unreadable = '';   // set when saved data could not be read
let trusted = false;   // real saved data was read
let asideFailed = false; // …and could not be set aside either
let unsure = false;    // storage couldn't be opened, so a real wardrobe may still be in there
const readSaved = () => { try { return localStorage.getItem(KEY); } catch { return localStorage.getItem(KEY); } }; // one retry
// Damaged data is kept aside, and a newer copy never replaces an older one.
const asides = () => Object.keys(localStorage).filter(k => k.startsWith(KEY + '-unreadable'));
function setAside(raw) {
  const have = asides();
  if (!have.some(k => localStorage.getItem(k) === raw)) localStorage.setItem(KEY + '-unreadable' + (have.length ? '-' + newId() : ''), raw);
}
function load() {
  let raw = null;
  trusted = unsure = false;
  try { raw = readSaved(); } catch {
    unsure = true;
    unreadable = 'Your wardrobe couldn’t be opened, so these are demo clothes. Close the app and open it again.';
    return demo();
  }
  if (raw === null) return demo();
  try {
    const data = JSON.parse(raw), clean = normalise(data);
    if (clean) {
      const gone = lost(data, clean);
      if (!gone) { trusted = true; return clean; }
      // Some records are damaged: carry on without them, but keep a copy and leave all photos alone.
      unreadable = `Damaged entries left out: ${gone}. Restore a backup from Worn to get them back.`;
      try { setAside(raw); } catch { asideFailed = true; }
      return clean;
    }
  } catch { /* handled below */ }
  // Unreadable data is set aside, never silently overwritten.
  if (raw) {
    unreadable = 'Your saved wardrobe couldn’t be read, so these are demo clothes. Restore a backup from Worn.';
    try { setAside(raw); } catch { asideFailed = true; }
  }
  return demo();
}

let state = load();
let view = 'pick';
let catalogCat = '';
let editing = null;
const pick = { cat: '', top: { colour: '', type: '', id: '' }, bottom: { colour: '', type: '', id: '' } };

function commit(next, message, undo = false) {
  const before = state;
  if (unsure) { // never save demo clothes over a wardrobe that just couldn't be opened
    let raw;
    try { raw = readSaved(); } catch { toast('Couldn’t save. This device’s storage can’t be opened.'); return false; }
    unsure = false;
    if (raw !== null) {
      state = load();
      for (const d of document.querySelectorAll('dialog[open]')) d.close();
      render();
      toast('Your wardrobe is back. That change wasn’t saved, so make it again.');
      return false;
    }
  }
  if (asideFailed && !confirm('Your old wardrobe couldn’t be fully read. Saving now replaces it for good. Continue?')) return false;
  asideFailed = false;
  try { localStorage.setItem(KEY, JSON.stringify(next)); } catch {
    toast('Couldn’t save. This device’s storage may be full or turned off.');
    return false;
  }
  state = next;
  dropReady(); // a waiting backup is now out of date
  render();
  toast(message, undo ? () => {
    if (state !== next) return toast('Your wardrobe changed since then, so that can’t be undone.');
    if (commit(before, 'Undone')) focusOn();
  } : null);
  return true;
}

let toastTimer;
function toast(message, undo) {
  clearTimeout(toastTimer);
  $('toast-text').textContent = message;
  $('status').textContent = message;
  $('toast-undo').hidden = !undo;
  $('toast-undo').onclick = undo || null;
  $('toast').classList.add('on');
  toastTimer = setTimeout(() => {
    if ($('toast').contains(document.activeElement)) focusOn();
    $('toast').classList.remove('on');
  }, undo ? 7000 : 3000);
}

// After a redraw, put focus on a card, or on the page title when it is gone.
function focusOn(id) {
  const card = id && [...document.querySelectorAll('#grid [data-id]')].find(b => b.dataset.id === id);
  (card || document.querySelector('section:not([hidden]) h1')).focus({ preventScroll: !card });
}

/* ---------- shared pieces ---------- */
function box(item, tag, cls) {
  const dot = h('i', { className: 'dot' });
  dot.style.background = COLOURS[item.colour];
  const e = h(tag, { className: 'box ' + cls }, h('b', {}, item.name), h('small', {}, dot, `${item.colour} · ${item.type}`));
  if (item.photo) photoUrl(item.photo).then(url => {
    if (!url) return; // picture missing: the plain box still works
    const img = h('img', { alt: '', draggable: false });
    img.onerror = () => { img.remove(); e.classList.remove('photo'); };
    img.src = url;
    e.classList.add('photo');
    e.prepend(img);
  });
  return e;
}

function chips(host, selected, onPick) {
  const left = host.scrollLeft;
  const make = (id, name) => h('button', { type: 'button', 'aria-pressed': String(id === selected), onclick: () => {
    onPick(id);
    [...host.children].find(b => b.dataset.id === id)?.focus();
  } }, name);
  host.replaceChildren(...[{ id: '', name: 'All' }, ...state.cats].map(c => {
    const b = make(c.id, c.name); b.dataset.id = c.id; return b;
  }));
  host.scrollLeft = left;
}

function options(select, names, value, anyLabel) {
  select.replaceChildren(...(anyLabel ? [new Option(anyLabel, '')] : []), ...names.map(n => new Option(n, n)));
  select.value = value;
}

/* ---------- outfit screen ---------- */
const rows = {};
for (const slot of Object.keys(SLOTS)) {
  const one = slot === 'top' ? 'top' : 'bottom';
  const colour = h('select', { id: slot + '-colour', 'aria-label': `Filter ${slot}s by colour` });
  const type = h('select', { id: slot + '-type', 'aria-label': `Filter ${slot}s by type` });
  const track = h('div', { className: 'track', tabIndex: 0, role: 'group', 'aria-label': SLOTS[slot] });
  const prev = h('button', { type: 'button', className: 'arrow prev', 'aria-label': `Previous ${one}` }, '‹');
  const next = h('button', { type: 'button', className: 'arrow next', 'aria-label': `Next ${one}` }, '›');
  const stage = h('div', { className: 'stage' });
  const said = h('p', { className: 'sr', 'aria-live': 'polite' });
  const tools = h('div', { className: 'tools' }, h('h2', {}, SLOTS[slot]), colour, type);
  // Filters sit outside the outfit, so the top and bottom touch like clothes laid out together.
  $('slot-' + slot).append(...(slot === 'top' ? [tools, stage] : [stage, tools]), said);
  const row = rows[slot] = { colour, type, track, prev, next, stage, list: [] };

  const index = () => Math.max(0, row.list.findIndex(i => i.id === pick[slot].id));
  const arrows = () => {
    prev.setAttribute('aria-disabled', String(index() === 0));
    next.setAttribute('aria-disabled', String(index() >= row.list.length - 1));
  };
  row.arrows = arrows;
  const target = () => {
    const slide = track.children[index()];
    return slide.offsetLeft - (track.clientWidth - slide.offsetWidth) / 2;
  };
  row.centre = (smooth) => {
    if (!track.children.length) return;
    glideUntil = Date.now() + 1500; // the pick is already right, so don't measure mid-slide
    track.scrollTo({ left: target(), behavior: smooth ? 'auto' : 'instant' });
    clearTimeout(timer);
    timer = setTimeout(measure, 120); // check it really got there
  };
  let timer = 0, glideUntil = 0;
  const step = d => {
    row.settle(); // finish a swipe first
    const to = row.list[index() + d];
    if (!to) return;
    pick[slot].id = to.id;
    arrows();
    said.textContent = `${to.name}, ${index() + 1} of ${row.list.length}`;
    row.centre(true);
  };
  prev.onclick = () => step(-1);
  next.onclick = () => step(1);
  track.onkeydown = e => {
    const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key];
    if (d) { e.preventDefault(); step(d); }
  };
  // A swipe settles on whichever box is nearest the centre.
  row.settle = () => { if (timer && Date.now() > glideUntil) measure(); };
  const measure = () => {
    clearTimeout(timer);
    timer = 0;
    if (!track.clientWidth || !track.children.length) return;
    if (Date.now() < glideUntil && Math.abs(track.scrollLeft - target()) > 2) {
      // Stopped short: a swipe that was still settling overrode the arrow. Go to the arrow's choice.
      track.scrollTo({ left: target(), behavior: 'instant' });
      timer = setTimeout(measure, 120);
      return;
    }
    glideUntil = 0;
    const mid = track.scrollLeft + track.clientWidth / 2;
    let best = 0, gap = Infinity;
    [...track.children].forEach((s, i) => {
      const g = Math.abs(s.offsetLeft + s.offsetWidth / 2 - mid);
      if (g < gap) { gap = g; best = i; }
    });
    if (row.list[best]) { pick[slot].id = row.list[best].id; arrows(); }
  };
  track.onscroll = () => { clearTimeout(timer); timer = setTimeout(measure, 120); };
  track.onpointerdown = track.onwheel = () => { glideUntil = 0; };
  colour.onchange = () => { pick[slot].colour = colour.value; renderSlot(slot); };
  type.onchange = () => { pick[slot].type = type.value; renderSlot(slot); };
}

function renderSlot(slot) {
  const row = rows[slot], p = pick[slot];
  row.settle();
  const owned = filterItems(state.items, { slot });
  const colours = Object.keys(COLOURS).filter(c => owned.some(i => i.colour === c));
  const types = TYPES[slot].filter(t => owned.some(i => i.type === t));
  if (!colours.includes(p.colour)) p.colour = '';
  if (!types.includes(p.type)) p.type = '';
  options(row.colour, colours, p.colour, 'Any colour');
  options(row.type, types, p.type, 'Any type');

  row.list = filterItems(owned, { cat: pick.cat, colour: p.colour, type: p.type });
  if (!row.list.length) {
    const none = !owned.length;
    row.stage.replaceChildren(h('div', { className: 'empty' },
      h('p', {}, none ? `No ${slot}s yet.` : `No ${slot}s match these filters.`),
      h('button', { type: 'button', className: 'link', onclick: () => {
        if (none) return openItem(null, slot);
        pick.cat = ''; p.colour = ''; p.type = '';
        renderPick();
        row.track.focus();
      } }, none ? `Add a ${slot}` : 'Clear filters')));
    return;
  }
  if (!row.list.some(i => i.id === p.id)) p.id = row.list[0].id;
  row.track.replaceChildren(...row.list.map(i => box(i, 'div', 'slide')));
  row.stage.replaceChildren(row.track, row.prev, row.next);
  row.arrows();
  row.centre(false);
}

function renderPick() {
  if (!state.cats.some(c => c.id === pick.cat)) pick.cat = '';
  chips($('pick-cats'), pick.cat, id => { pick.cat = id; renderPick(); });
  renderSlot('top');
  renderSlot('bottom');
}

$('wear').onclick = () => {
  for (const r of Object.values(rows)) r.settle(); // a swipe may still be moving
  const chosen = slot => rows[slot].list.find(i => i.id === pick[slot].id);
  const top = chosen('top'), bottom = chosen('bottom');
  if (!top || !bottom) return toast(`Choose a ${top ? 'bottom' : 'top'} first.`);
  const next = wear(state, top, bottom);
  if (next === state) return toast('You already saved this outfit today.', $('toast').classList.contains('on') ? $('toast-undo').onclick : null);
  commit(next, `Saved ${top.name} + ${bottom.name}`, true);
};

addEventListener('resize', () => { if (view === 'pick') for (const r of Object.values(rows)) r.centre(false); });

/* ---------- catalog ---------- */
function renderCatalog() {
  if (!state.cats.some(c => c.id === catalogCat)) catalogCat = '';
  chips($('cat-chips'), catalogCat, id => { catalogCat = id; renderCatalog(); });
  $('edit-cat').hidden = !catalogCat;
  $('clear-demo').hidden = !state.items.some(isDemo) || state.items.every(isDemo);
  const found = filterItems(state.items, { cat: catalogCat, query: $('search').value });
  $('count').textContent = `${found.length} ${found.length === 1 ? 'item' : 'items'}`;
  const groups = Object.keys(SLOTS).flatMap(slot => {
    const list = filterItems(found, { slot });
    if (!list.length) return [];
    return [h('h2', {}, SLOTS[slot]), h('div', { className: 'cards' }, ...list.map(i => {
      const b = box(i, 'button', '');
      b.type = 'button';
      b.dataset.id = i.id;
      b.setAttribute('aria-label', `Edit ${i.name}, ${i.colour} ${i.type}`);
      b.onclick = () => openItem(i);
      return b;
    }))];
  });
  $('grid').replaceChildren(...(groups.length ? groups : [h('p', {}, state.items.length
    ? 'Nothing here yet. Try another search, or edit the category to put clothes in it.'
    : 'No clothes yet. Use Add clothes to start.')]));
}
$('search').oninput = renderCatalog;
$('add-item').onclick = $('add-here').onclick = () => openItem(null);
$('clear-demo').onclick = () => { if (commit(removeDemo(state), 'Demo clothes removed', true)) focusOn(); };
$('new-cat').onclick = () => openCat(null);
$('edit-cat').onclick = () => openCat(state.cats.find(c => c.id === catalogCat));

function checks(host, list, chosen, emptyText) {
  host.replaceChildren(...(list.length ? list.map(x => h('label', {},
    h('input', { type: 'checkbox', value: x.id, checked: chosen.includes(x.id) }), h('span', {}, x.name))) : [h('p', {}, emptyText)]));
}
const ticked = host => [...host.querySelectorAll('input:checked')].map(i => i.value);

const NOT_SAVED = 'Couldn’t save. This device’s storage may be full or turned off.';

/* The picture being added: source is the shrunk original, blob is what will be saved. */
let shot = null, shotRun = 0, colourTouched = false, saving = false, opening = false, working = 0, resetAt = 0;

function showShot(url) {
  $('shot-img').hidden = !url;
  if (url) $('shot-img').src = url; else $('shot-img').removeAttribute('src');
  $('shot-pick').textContent = url ? 'Change photo' : 'Add photo';
  $('shot-remove').hidden = !url;
  $('shot-tools').hidden = !shot?.source;
}
function resetShot(photo = '') {
  shotRun++;
  opening = false;
  working = 0;
  $('shot-strength-wrap').hidden = false;
  if (shot?.url) URL.revokeObjectURL(shot.url);
  shot = { id: photo, source: null, blob: null, url: '' };
  $('shot-note').textContent = '';
  $('shot-cut').checked = true;
  $('shot-strength').value = 40;
  $('shot-file').value = '';
  showShot('');
}
async function workShot(source) {
  const run = working = ++shotRun;
  $('shot-note').textContent = 'Getting your photo ready…';
  try {
    await new Promise(r => setTimeout(r, 30)); // let the message show first
    if (run !== shotRun) return;
    const done = await finishPhoto(source, $('shot-cut').checked, Number($('shot-strength').value));
    if (run !== shotRun) return;
    if (shot.url) URL.revokeObjectURL(shot.url);
    shot = { id: '', source, blob: done.blob, url: URL.createObjectURL(done.blob) };
    if (!colourTouched) $('item-colour').value = done.colour;
    $('shot-note').textContent = $('shot-cut').checked && !done.cut
      ? 'Couldn’t separate the clothes from the background. Put the item in the middle, on a surface of a different colour.' : '';
    $('item-error').textContent = '';
    showShot(shot.url);
  } catch { if (run === shotRun) $('shot-note').textContent = 'That photo couldn’t be used. Try another one.'; }
  finally { if (working === run) working = 0; }
}
$('shot-pick').onclick = () => $('shot-file').click();
$('shot-file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  const run = working = ++shotRun;
  $('shot-note').textContent = 'Getting your photo ready…';
  try {
    opening = true;
    const source = await openPhoto(file).finally(() => { if (run === shotRun) opening = false; });
    if (run === shotRun) await workShot(source);
  } catch { if (run === shotRun) $('shot-note').textContent = 'That photo couldn’t be opened. Try another one.'; }
  finally { if (working === run) working = 0; }
};
$('shot-cut').onchange = () => { $('shot-strength-wrap').hidden = !$('shot-cut').checked; if (shot.source && !opening) workShot(shot.source); };
$('shot-strength').onchange = () => { if (shot.source && !opening) workShot(shot.source); };
$('shot-remove').onclick = () => { resetShot(); $('shot-pick').focus(); };
$('item-colour').onchange = () => { colourTouched = true; };
$('item-dialog').onclose = () => resetShot();

function openItem(item, slot = 'top') {
  editing = item;
  colourTouched = !!item;
  resetShot(item?.photo);
  if (item?.photo) { const run = shotRun; photoUrl(item.photo).then(url => { if (url && run === shotRun) showShot(url); }); }
  $('item-another').hidden = !!item;
  $('item-title').textContent = item ? 'Edit clothes' : 'Add clothes';
  $('item-error').textContent = '';
  $('item-name').value = item?.name || '';
  $('item-slot').value = item?.slot || slot;
  options($('item-type'), TYPES[$('item-slot').value], item?.type || TYPES[$('item-slot').value][0]);
  options($('item-colour'), Object.keys(COLOURS), item?.colour || 'White');
  checks($('item-cats'), state.cats, item?.cats || (catalogCat ? [catalogCat] : []), 'No categories yet.');
  $('item-delete').hidden = !item;
  if (!$('item-dialog').open) $('item-dialog').showModal();
}
$('item-slot').onchange = () => { const t = TYPES[$('item-slot').value]; options($('item-type'), t, t[0]); };
$('item-name').oninput = () => { $('item-error').textContent = ''; };
$('item-form').onsubmit = async e => {
  e.preventDefault();
  if (saving || Date.now() - resetAt < 600) return; // the second tap of a double tap
  if (working) { $('item-error').textContent = 'Your photo is still getting ready. Try again in a moment.'; return; }
  const another = e.submitter === $('item-another');
  const item = { id: editing?.id || newId(), name: '', slot: $('item-slot').value, type: $('item-type').value, colour: $('item-colour').value, photo: shot.id, cats: ticked($('item-cats')) };
  item.name = tidyName($('item-name').value, 40) || autoName(item);
  if (shot.blob) {
    const run = shotRun;
    item.photo = newId();
    saving = true;
    try { await putPhotos([{ id: item.photo, blob: shot.blob }]); } catch {
      $('item-error').textContent = 'Couldn’t save the photo. This device’s storage may be full or turned off.';
      return;
    } finally { saving = false; }
    if (run !== shotRun || !$('item-dialog').open) return; // cancelled or changed while saving
  }
  // Put new clothes on show, with no filter hiding them.
  if (!editing) { pick.cat = ''; pick[item.slot] = { colour: '', type: '', id: item.id }; }
  if (!commit(saveItem(state, item), editing ? 'Changes saved' : 'Clothes added')) { $('item-error').textContent = NOT_SAVED; return; }
  if (another) {
    openItem(null, item.slot);
    resetAt = Date.now();
    $('item-error').textContent = '';
    $('shot-note').textContent = `${item.name} saved. Add the next one.`;
    $('item-dialog').scrollTop = 0;
    return $('shot-pick').focus();
  }
  $('item-dialog').close();
  focusOn(item.id);
};
$('item-delete').onclick = () => { $('item-dialog').close(); if (commit(removeItem(state, editing.id), `Deleted ${editing.name}`, true)) focusOn(); };

function openCat(cat) {
  editing = cat;
  $('cat-title').textContent = cat ? 'Edit category' : 'New category';
  $('cat-error').textContent = '';
  $('cat-name').value = cat?.name || '';
  checks($('cat-items'), state.items, cat ? state.items.filter(i => i.cats.includes(cat.id)).map(i => i.id) : [], 'No clothes yet.');
  $('cat-delete').hidden = !cat;
  $('cat-dialog').showModal();
}
$('cat-name').oninput = () => { $('cat-error').textContent = ''; };
$('cat-form').onsubmit = e => {
  e.preventDefault();
  const name = tidyName($('cat-name').value, 24);
  const problem = !name ? 'Give the category a name.' : nameTaken(state, name, editing?.id) ? 'There’s already a category with that name.' : '';
  if (problem) { $('cat-error').textContent = problem; return $('cat-name').focus(); }
  const cat = { id: editing?.id || newId(), name };
  const before = catalogCat;
  catalogCat = cat.id;
  if (!commit(saveCat(state, cat, ticked($('cat-items'))), 'Category saved')) { catalogCat = before; $('cat-error').textContent = NOT_SAVED; return; }
  $('cat-dialog').close();
  focusOn();
};
$('cat-delete').onclick = () => { $('cat-dialog').close(); commit(removeCat(state, editing.id), `Deleted ${editing.name}. The clothes are still here.`, true); focusOn(); };
for (const b of document.querySelectorAll('[data-close]')) b.onclick = () => b.closest('dialog').close();

/* ---------- worn and backup ---------- */
const dayFormat = new Intl.DateTimeFormat(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
function renderWorn() {
  $('worn-list').replaceChildren(...(state.worn.length ? state.worn.map(w => {
    const label = `${w.top.name} + ${w.bottom.name}`;
    const has = [w.top.id, w.bottom.id].every((id, n) => state.items.some(i => i.id === id && i.slot === (n ? 'bottom' : 'top')));
    const actions = h('div', { className: 'row' });
    if (has) actions.append(h('button', { type: 'button', className: 'link', 'aria-label': `Show ${label} again`, onclick: () => {
      pick.cat = '';
      Object.assign(pick.top, { colour: '', type: '', id: w.top.id });
      Object.assign(pick.bottom, { colour: '', type: '', id: w.bottom.id });
      show('pick');
      focusOn();
    } }, 'Show again'));
    actions.append(h('button', { type: 'button', className: 'link', 'aria-label': `Remove ${label}`, onclick: () =>
      commit({ ...state, worn: state.worn.filter(x => x.id !== w.id) }, 'Removed from Worn', true) && focusOn() }, 'Remove'));
    return h('li', {}, h('time', { dateTime: new Date(w.at).toISOString() }, dayFormat.format(w.at)), h('b', {}, label), actions);
  }) : [h('li', {}, 'Nothing yet. Choose an outfit and tap Wear this.')]));
}

const EXPORT = $('export').textContent;
let ready = null; // a backup waiting for a fresh tap: phones only open the share sheet right after one
let packing = false, downloadedAt = 0;
function dropReady() { ready = null; $('export').textContent = EXPORT; }
async function shareBackup(file, snap) {
  try { await navigator.share({ files: [file] }); return true; } catch (e) {
    if (e.name === 'AbortError') return true;
    if (e.name !== 'NotAllowedError' || ready) return false;
    if (snap !== state) { toast('Your wardrobe changed. Tap Save backup again.'); return true; }
    ready = file;
    $('export').textContent = 'Share backup now';
    toast('Your backup is ready. Tap Share backup now.');
    return true;
  }
}
const download = file => {
  downloadedAt = Date.now();
  const a = h('a', { href: URL.createObjectURL(file), download: file.name });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
};
$('export').onclick = async () => {
  if (packing || Date.now() - downloadedAt < 600) return; // the second tap of a double tap
  packing = true;
  try { await backup(); } finally { packing = false; }
};
async function backup() {
  if (ready) {
    const file = ready, done = await shareBackup(file);
    dropReady();
    if (!done) download(file);
    return;
  }
  const d = new Date(), pad = n => String(n).padStart(2, '0');
  // Pictures travel inside the backup. She is told about any that can't be read.
  const snap = state, photos = {};
  let missed = 0;
  for (const i of snap.items) if (i.photo) {
    try {
      const blob = await getPhoto(i.photo);
      if (!blob?.size) throw new Error('empty');
      photos[i.photo] = await blobToText(blob);
    } catch { missed++; }
  }
  if (snap !== state) return backup(); // something changed meanwhile: start again
  if (missed && !confirm(`Photos that couldn’t be read and won’t be in this backup: ${missed}. Continue?`)) return;
  const full = { ...snap, items: snap.items.map(i => (photos[i.photo] ? i : { ...i, photo: '' })), photos };
  const file = new File([JSON.stringify(full)], `wardrobe-${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}.json`, { type: 'application/json' });
  const phone = matchMedia('(pointer: coarse)').matches;
  if (phone && navigator.canShare?.({ files: [file] }) && await shareBackup(file, snap)) return;
  download(file);
}
$('import').onclick = () => $('import-file').click();
$('import-file').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  let next = null, photos = [], skipped = 0;
  toast('Reading the backup…');
  await new Promise(r => setTimeout(r, 30));
  try {
    const raw = JSON.parse(await file.text());
    next = normalise(raw);
    // Anything dropped or changed means the file is damaged: refuse it rather than lose clothes.
    if (next && !intact(raw, next)) next = null;
    // New ids, so a restored picture can never replace one already here.
    if (next) next.items = next.items.map(i => {
      if (!i.photo) return i;
      try {
        const id = newId();
        photos.push({ id, blob: textToBlob(Object.hasOwn(raw.photos || {}, i.photo) ? raw.photos[i.photo] : '') });
        return { ...i, photo: id };
      } catch { skipped++; return { ...i, photo: '' }; }
    });
    // A photo that won't open is damaged too.
    if (next && window.createImageBitmap) for (const p of [...photos]) {
      try { (await createImageBitmap(p.blob)).close(); } catch {
        skipped++;
        photos = photos.filter(x => x !== p);
        next.items = next.items.map(i => (i.photo === p.id ? { ...i, photo: '' } : i));
      }
    }
  } catch { next = null; }
  if (!next) return toast('That file is damaged or isn’t a wardrobe backup. Nothing was changed.');
  if (!confirm(`Replace everything here (${state.items.length} clothes) with this backup (${next.items.length} clothes)?${skipped ? ` Damaged photos that will be left out: ${skipped}.` : ''}`)) return;
  try { if (photos.length) await putPhotos(photos); } catch { return toast('Couldn’t save the photos. Nothing was changed.'); }
  commit(next, 'Backup restored', true);
};

/* ---------- navigation ---------- */
const RENDER = { pick: renderPick, catalog: renderCatalog, worn: renderWorn };
function render() { RENDER[view](); }
function show(name) {
  for (const r of Object.values(rows)) r.settle();
  view = name;
  for (const v of Object.keys(RENDER)) $('view-' + v).hidden = v !== name;
  for (const b of document.querySelectorAll('nav button')) b.dataset.view === name ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  render();
  scrollTo(0, 0);
}
for (const b of document.querySelectorAll('nav button')) b.onclick = () => show(b.dataset.view);

// Another tab changed the wardrobe: take its version.
addEventListener('storage', e => {
  if (e.key !== KEY && e.key !== null) return;
  for (const d of document.querySelectorAll('dialog[open]')) d.close();
  $('toast').classList.remove('on');
  state = load();
  dropReady();
  render();
  keepOrphans();
});
// Safari can bring back a frozen page that missed changes.
addEventListener('pageshow', e => { if (e.persisted) { state = load(); dropReady(); render(); } });

const installed = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
$('install').hidden = installed || !(/iPhone|iPad/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

show('pick');
if (unreadable) toast(unreadable);
// The clothes list is gone but photos remain: say so, and stop them being tidied away.
function keepOrphans() {
  try {
    if (unsure || localStorage.getItem(KEY) !== null) return;
    countPhotos().then(n => {
      if (!n) return;
      localStorage.setItem(KEY + '-unreadable-list', 'missing');
      toast('Your clothes list is missing, but photos are still here. Restore a backup from Worn.');
    }).catch(() => {});
  } catch { /* storage is off */ }
}
// Only tidy when the real wardrobe was read and no set-aside copy still needs its pictures.
try {
  if (trusted && !asides().length) tidyPhotos(new Set(state.items.map(i => i.photo))).catch(() => {});
  else keepOrphans();
} catch { /* storage is off: nothing to tidy */ }
navigator.storage?.persist?.().catch(() => {});
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
