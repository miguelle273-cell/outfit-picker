// Pure wardrobe logic: no DOM, so it can be tested in Node.
export const TYPES = {
  top: ['T-shirt', 'Blouse', 'Shirt', 'Sweater', 'Tank top', 'Jacket', 'Other'],
  bottom: ['Jeans', 'Trousers', 'Skirt', 'Shorts', 'Leggings', 'Other'],
};
export const COLOURS = {
  White: '#FFFFFF', Cream: '#F6EBD3', Pink: '#EE8FAB', Red: '#C73A4A', Orange: '#EC9550', Yellow: '#F2D35E',
  Green: '#6F9E77', Blue: '#5D8FCB', Navy: '#273556', Purple: '#9678BE', Brown: '#8A6044', Grey: '#A3A0A3', Black: '#1D1A1C',
};

// Used when the name is left blank: "White blouse", "Blue bottom".
export const autoName = ({ slot, type, colour }) =>
  `${colour} ${type === 'Other' ? slot : type === 'T-shirt' ? type : type.toLowerCase()}`;

// Only untouched demo clothes count: once edited, an item is hers.
export const isDemo = i => !i.photo && demo().items.some(d =>
  ['id', 'slot', 'name', 'type', 'colour'].every(k => d[k] === i[k]) && i.cats.every(c => d.cats.includes(c)));
export const removeDemo = s => ({ ...s, items: s.items.filter(i => !isDemo(i)) });

export const newId = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 9);

export function demo() {
  const item = (id, slot, name, type, colour, cats = []) => ({ id, slot, name, type, colour, photo: '', cats });
  return {
    v: 1,
    cats: [{ id: 'c-work', name: 'Work' }, { id: 'c-date', name: 'Date night' }],
    items: [
      item('t1', 'top', 'White blouse', 'Blouse', 'White', ['c-work', 'c-date']),
      item('t2', 'top', 'Pink sweater', 'Sweater', 'Pink', ['c-date']),
      item('t3', 'top', 'Black T-shirt', 'T-shirt', 'Black'),
      item('t4', 'top', 'Blue shirt', 'Shirt', 'Blue', ['c-work']),
      item('t5', 'top', 'Cream tank top', 'Tank top', 'Cream'),
      item('b1', 'bottom', 'Blue jeans', 'Jeans', 'Blue'),
      item('b2', 'bottom', 'Black trousers', 'Trousers', 'Black', ['c-work']),
      item('b3', 'bottom', 'Pink skirt', 'Skirt', 'Pink', ['c-date']),
      item('b4', 'bottom', 'White shorts', 'Shorts', 'White'),
    ],
    worn: [],
  };
}

export const tidyName = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max).trim() : '');
const text = tidyName;

// Returns a clean copy, or null when the data is not a wardrobe.
export function normalise(raw) {
  if (!raw || typeof raw !== 'object' || raw.v !== 1) return null;
  if (![raw.items, raw.cats, raw.worn].every(Array.isArray)) return null;
  const unique = list => { const seen = new Set(); return list.filter(x => x.id && !seen.has(x.id) && seen.add(x.id)); };
  const cats = unique(raw.cats.map(c => ({ id: text(c?.id, 60), name: text(c?.name, 24) }))).filter(c => c.name);
  const known = new Set(cats.map(c => c.id));
  const items = unique(raw.items.map(i => {
    const slot = i?.slot === 'bottom' ? 'bottom' : i?.slot === 'top' ? 'top' : '';
    return {
      id: slot && text(i.id, 60), slot, name: text(i?.name, 40),
      type: TYPES[slot]?.includes(i.type) ? i.type : 'Other',
      colour: Object.hasOwn(COLOURS, i?.colour) ? i.colour : 'White',
      photo: text(i?.photo, 60),
      cats: Array.isArray(i?.cats) ? [...new Set(i.cats)].filter(c => known.has(c)) : [],
    };
  })).filter(i => i.name);
  const part = p => ({ id: text(p?.id, 60), name: text(p?.name, 40) });
  const worn = unique(raw.worn.map(w => ({
    id: Number.isFinite(w?.at) && !Number.isNaN(new Date(w.at).getTime()) ? text(w.id, 60) : '',
    at: w?.at, top: part(w?.top), bottom: part(w?.bottom),
  }))).filter(w => w.top.name && w.bottom.name).sort((a, b) => b.at - a.at);
  return { v: 1, items, cats, worn };
}

// How many records normalise() had to leave out.
export const lost = (raw, clean) => ['items', 'cats', 'worn'].reduce((n, k) => n + raw[k].length - clean[k].length, 0);

// True when nothing had to be dropped or changed. Backups from before photos have no photo field.
export function intact(raw, clean) {
  if (lost(raw, clean)) return false;
  const match = (a, b, keys) => keys.every(k => a?.[k] === b[k]);
  const names = new Set(clean.cats.map(c => c.name.toLowerCase()));
  const worn = new Map(raw.worn.map(w => [w.id, w]));
  return names.size === clean.cats.length
    && clean.cats.every((c, n) => match(raw.cats[n], c, ['id', 'name']))
    && clean.items.every((i, n) => match(raw.items[n], i, ['id', 'slot', 'name', 'type', 'colour'])
      && Array.isArray(raw.items[n].cats) && raw.items[n].cats.length === i.cats.length)
    && clean.worn.every(w => match(worn.get(w.id)?.top, w.top, ['id', 'name']) && match(worn.get(w.id)?.bottom, w.bottom, ['id', 'name']));
}

export function filterItems(items, { slot, cat, colour, type, query } = {}) {
  const q = (query || '').trim().toLowerCase();
  return items.filter(i =>
    (!slot || i.slot === slot) && (!cat || i.cats.includes(cat)) &&
    (!colour || i.colour === colour) && (!type || i.type === type) &&
    (!q || `${i.name} ${i.type} ${i.colour}`.toLowerCase().includes(q)));
}

export const saveItem = (s, item) => ({
  ...s,
  items: s.items.some(i => i.id === item.id) ? s.items.map(i => (i.id === item.id ? item : i)) : [...s.items, item],
});

export const removeItem = (s, id) => ({ ...s, items: s.items.filter(i => i.id !== id) });

export const nameTaken = (s, name, exceptId) =>
  s.cats.some(c => c.id !== exceptId && c.name.toLowerCase() === name.trim().toLowerCase());

export function saveCat(s, cat, itemIds) {
  const chosen = new Set(itemIds);
  return {
    ...s,
    cats: s.cats.some(c => c.id === cat.id) ? s.cats.map(c => (c.id === cat.id ? cat : c)) : [...s.cats, cat],
    items: s.items.map(i => {
      const rest = i.cats.filter(c => c !== cat.id);
      return { ...i, cats: chosen.has(i.id) ? [...rest, cat.id] : rest };
    }),
  };
}

export const removeCat = (s, id) => ({
  ...s, cats: s.cats.filter(c => c.id !== id),
  items: s.items.map(i => ({ ...i, cats: i.cats.filter(c => c !== id) })),
});

// Same outfit on the same local day is only recorded once: returns the same state.
export function wear(s, top, bottom, at = Date.now()) {
  const day = new Date(at).toDateString();
  if (s.worn.some(w => w.top.id === top.id && w.bottom.id === bottom.id && new Date(w.at).toDateString() === day)) return s;
  const part = i => ({ id: i.id, name: i.name });
  return { ...s, worn: [{ id: newId(), at, top: part(top), bottom: part(bottom) }, ...s.worn] };
}
