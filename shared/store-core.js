/* WhatsApp Store Ordering: shared store core.
   build(products) makes a catalog and the built-in message matcher for one store.
   Used by the web pages (window.StoreCore) and the server (require('../shared/store-core.js')).
   SAMPLE is the demo store's product list, also offered to new stores as a starting point. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.StoreCore = factory();
})(this, function () {
  'use strict';
  // code, name, brand, size value, unit (g | ml | pc), price (₹), category, words customers use
  const SAMPLE_ROWS = [
    ['atta5', 'Aashirvaad Atta', 'Aashirvaad', 5000, 'g', 285, 'Staples', 'atta aata wheat flour gehu ashirvaad aashirwad'],
    ['atta10', 'Aashirvaad Atta', 'Aashirvaad', 10000, 'g', 545, 'Staples', 'atta aata wheat flour gehu'],
    ['sugar1', 'Sugar', 'Store brand', 1000, 'g', 48, 'Staples', 'sugar cheeni chini shakkar'],
    ['rice5', 'India Gate Basmati Rice', 'India Gate', 5000, 'g', 640, 'Staples', 'rice chawal basmati'],
    ['sonam', 'Sona Masoori Rice', 'Store brand', 1000, 'g', 62, 'Staples', 'rice chawal sona masoori'],
    ['toor', 'Tata Sampann Toor Dal', 'Tata', 1000, 'g', 172, 'Staples', 'toor tur arhar dal daal'],
    ['moong', 'Moong Dal', 'Store brand', 500, 'g', 78, 'Staples', 'moong mung dal daal'],
    ['salt', 'Tata Salt', 'Tata', 1000, 'g', 28, 'Staples', 'salt namak'],
    ['oil', 'Fortune Sunflower Oil', 'Fortune', 1000, 'ml', 155, 'Staples', 'oil tel sunflower refined'],
    ['mustard', 'Patanjali Mustard Oil', 'Patanjali', 1000, 'ml', 180, 'Staples', 'oil tel mustard sarson kachi ghani'],
    ['ghee', 'Amul Ghee', 'Amul', 1000, 'ml', 620, 'Dairy', 'ghee desi'],
    ['milk500', 'Amul Taaza Milk', 'Amul', 500, 'ml', 28, 'Dairy', 'milk doodh dudh taaza toned'],
    ['milk1', 'Amul Gold Milk', 'Amul', 1000, 'ml', 68, 'Dairy', 'milk doodh dudh gold full cream'],
    ['curd', 'Amul Masti Dahi', 'Amul', 400, 'g', 35, 'Dairy', 'curd dahi yogurt'],
    ['paneer', 'Amul Paneer', 'Amul', 200, 'g', 90, 'Dairy', 'paneer cottage cheese'],
    ['butter', 'Amul Butter', 'Amul', 100, 'g', 58, 'Dairy', 'butter makhan makkhan'],
    ['eggs', 'Farm Eggs', 'Store brand', 6, 'pc', 48, 'Dairy', 'eggs egg anda ande'],
    ['bread', 'Britannia Bread', 'Britannia', 400, 'g', 45, 'Bakery', 'bread double roti pav'],
    ['maggi1', 'Maggi Masala Noodles', 'Nestlé', 70, 'g', 14, 'Snacks', 'maggi noodles masala'],
    ['maggi4', 'Maggi Noodles 4-pack', 'Nestlé', 280, 'g', 56, 'Snacks', 'maggi noodles masala'],
    ['parleg', 'Parle-G Biscuits', 'Parle', 250, 'g', 25, 'Snacks', 'parleg parle biscuit biscuits'],
    ['goodday', 'Good Day Cashew Cookies', 'Britannia', 200, 'g', 40, 'Snacks', 'goodday good day cookies'],
    ['lays', 'Lay\'s Magic Masala', 'Lay\'s', 52, 'g', 20, 'Snacks', 'lays chips magic masala'],
    ['tea', 'Tata Tea Gold', 'Tata', 500, 'g', 290, 'Beverages', 'tea chai patti'],
    ['coffee', 'Nescafé Classic', 'Nestlé', 100, 'g', 345, 'Beverages', 'coffee nescafe'],
    ['coke', 'Coca-Cola', 'Coca-Cola', 750, 'ml', 40, 'Beverages', 'coke coca cola cold drink'],
    ['onion', 'Onion', 'Fresh', 1000, 'g', 38, 'Vegetables', 'onion onions pyaz pyaaz kanda'],
    ['potato', 'Potato', 'Fresh', 1000, 'g', 32, 'Vegetables', 'potato potatoes aloo alu batata'],
    ['tomato', 'Tomato', 'Fresh', 1000, 'g', 40, 'Vegetables', 'tomato tomatoes tamatar'],
    ['banana', 'Banana', 'Fresh', 12, 'pc', 60, 'Fruits', 'banana bananas kela'],
    ['lux', 'Lux Soap', 'Lux', 100, 'g', 38, 'Personal care', 'soap sabun lux'],
    ['dettol', 'Dettol Soap', 'Dettol', 125, 'g', 52, 'Personal care', 'soap sabun dettol'],
    ['colgate', 'Colgate Toothpaste', 'Colgate', 200, 'g', 110, 'Personal care', 'toothpaste paste colgate manjan'],
    ['shampoo', 'Clinic Plus Shampoo', 'Clinic Plus', 340, 'ml', 190, 'Personal care', 'shampoo clinic'],
    ['surf', 'Surf Excel Detergent', 'Surf Excel', 1000, 'g', 140, 'Household', 'surf excel detergent washing powder'],
    ['vim', 'Vim Dishwash Bar', 'Vim', 300, 'g', 30, 'Household', 'vim dishwash bartan'],
    ['harpic', 'Harpic Toilet Cleaner', 'Harpic', 500, 'ml', 99, 'Household', 'harpic toilet cleaner']];
  const SAMPLE_LABELS = { maggi4: '4 × 70 g' };
  const SAMPLE = SAMPLE_ROWS.map(([code, name, brand, sizeValue, sizeUnit, price, category, aliases]) => ({
    code, name, brand, sizeValue, sizeUnit, label: SAMPLE_LABELS[code] || sizeLabel(sizeValue, sizeUnit), price, category, aliases, inStock: code !== 'dettol'
  }));

  // 5000 g -> "5 kg", 500 ml -> "500 ml", 6 pc -> "6 pcs"
  function sizeLabel(v, u) {
    v = Number(v) || 1;
    const n = (x) => String(Math.round(x * 100) / 100);
    if (u === 'g') return v >= 1000 ? n(v / 1000) + ' kg' : n(v) + ' g';
    if (u === 'ml') return v >= 1000 ? n(v / 1000) + ' L' : n(v) + ' ml';
    return v === 1 ? '1 pc' : n(v) + ' pcs';
  }
  // A short, unique product code made from its name and size, e.g. "amul-gold-milk-1l".
  function makeCode(name, label, taken) {
    const base = (String(name) + ' ' + String(label || '')).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'item';
    let code = base, i = 2;
    while (taken && taken.has(code)) code = base + '-' + i++;
    return code;
  }

  const has = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const inr = (n) => '₹' + Math.round(n).toLocaleString('en-IN');

  /* ---------- matcher pieces that don't depend on the catalog ---------- */
  const NUM = { half: .5, aadha: .5, adha: .5, one: 1, ek: 1, two: 2, three: 3, teen: 3, four: 4, five: 5, paanch: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10 };
  const U = {};
  [['g', 1000, 'kg kgs kilo kilos kilogram'], ['g', 1, 'g gm gms gram grams gr'], ['ml', 1000, 'l ltr ltrs litre litres liter liters lit'], ['ml', 1, 'ml'], ['pc', 12, 'dozen dozens darjan'], ['n', 1, 'pc pcs piece pieces packet packets pack packs pkt pkts nos x bottle bottles box boxes bar bars']]
    .forEach(([d, m, w]) => w.split(' ').forEach((k) => { U[k] = [d, m]; }));
  const STOP = new Set('i want need please pls plz send give me some of the a an bhaiya bhai ji chahiye dena de do and aur also add order get bring for my to with small big large can you'.split(' '));
  function lev(a, b) { if (Math.abs(a.length - b.length) > 1) return 2; let pr = [...Array(b.length + 1).keys()]; for (let i = 1; i <= a.length; i++) { const cu = [i]; for (let j = 1; j <= b.length; j++) cu[j] = Math.min(pr[j] + 1, cu[j - 1] + 1, pr[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); pr = cu; } return pr[b.length]; }
  function tokScore(t, p) { let b = 0; for (const k of p.toks) { if (k === t) return 1; if (t.length >= 4 && k.length >= 4 && (lev(t, k) <= 1 || k.startsWith(t) || t.startsWith(k))) b = .8; } return b; }
  function chunkInfo(s) {
    const w = s.toLowerCase().replace(/(\d)([a-z])/g, '$1 $2').replace(/[^a-z0-9. ]/g, ' ').split(/\s+/).filter(Boolean);
    let amt = null, unit = null; const rest = [];
    for (const x of w) {
      if (/^\d+(\.\d+)?$/.test(x)) { if (amt == null) amt = parseFloat(x); continue; }
      if (has(NUM, x)) { if (amt == null) amt = NUM[x]; continue; }
      if (has(U, x)) { if (!unit) unit = U[x]; continue; }
      const y = x.replace(/\./g, ''); if (y && !STOP.has(y)) rest.push(y);
    }
    if (amt == null && unit && unit[1] > 1) amt = 1;
    return { said: s.trim(), amt, unit, rest };
  }
  function chunks(text) {
    const parts = String(text).split(/[,;\n+&]|\band\b|\baur\b|\bplus\b/i).flatMap((p) => p.split(/\s+(?=\d)/)).map((s) => s.trim()).filter(Boolean);
    const out = [];
    for (const p of parts) {
      const c = chunkInfo(p);
      if (!c.rest.length) { const pv = out[out.length - 1]; if (pv && pv.amt == null && c.amt != null) { pv.amt = c.amt; pv.unit = c.unit; pv.said += ' ' + c.said; } continue; }
      out.push(c);
    }
    return out;
  }
  function qtyFor(p, c) {
    if (c.amt == null) return 1;
    if (c.unit && c.unit[0] === p.su) return Math.max(1, Math.round(c.amt * c.unit[1] / p.sv));
    if (!c.unit && p.su === 'pc' && p.sv > 1 && c.amt >= p.sv) return Math.max(1, Math.round(c.amt / p.sv));
    return Math.max(1, Math.min(99, Math.round(c.amt)));
  }

  /* build(products): products as { code, name, brand, sizeValue, sizeUnit, label, price, category, aliases, inStock } */
  function build(products) {
    const P = (products || []).map((x) => {
      const su = ['g', 'ml', 'pc'].includes(x.sizeUnit) ? x.sizeUnit : 'pc';
      const sv = Number(x.sizeValue) > 0 ? Number(x.sizeValue) : 1;
      const p = {
        id: String(x.code), name: String(x.name || ''), brand: String(x.brand || ''), sv, su,
        label: String(x.label || sizeLabel(sv, su)), price: Number(x.price) || 0, cat: String(x.category || 'Other'),
        al: String(x.aliases || ''), stock: x.inStock !== false,
        img: Number(x.imageVer) || 0 // photo version; 0 = no photo (can't be shown in the WhatsApp catalog)
      };
      p.toks = [...new Set((p.al + ' ' + p.name + ' ' + p.brand).toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((t) => t.length > 1))];
      return p;
    });
    const byId = Object.fromEntries(P.map((p) => [p.id, p]));

    /* local(text) -> { add:[{p,qty}], ask:[{said,options:[{p,qty}]}], oos:[{p,qty,sub,subQty}], unknown:[said] } */
    function local(text) {
      const r = { add: [], ask: [], oos: [], unknown: [] };
      if (!P.length) { r.unknown.push(String(text).trim()); return r; }
      for (const c of chunks(text)) {
        const sc = P.map((p) => [p, c.rest.reduce((s, t) => s + tokScore(t, p), 0)]);
        const top = Math.max(...sc.map((x) => x[1]));
        if (top < .8) { r.unknown.push(c.said); continue; }
        let cands = sc.filter((x) => x[1] >= top - .001).map((x) => x[0]);
        if (cands.length > 1 && c.amt != null && c.unit && c.unit[0] !== 'n') {
          const base = c.amt * c.unit[1];
          const fit = cands.filter((p) => p.su === c.unit[0] && base >= p.sv && Math.abs(base / p.sv - Math.round(base / p.sv)) < 1e-6).sort((a, b) => b.sv - a.sv);
          if (fit.length) cands = fit.filter((p) => p.sv === fit[0].sv);
        }
        const ins = cands.filter((p) => p.stock);
        if (ins.length === 1) r.add.push({ p: ins[0], qty: qtyFor(ins[0], c) });
        else if (ins.length > 1) r.ask.push({ said: c.rest.join(' '), options: ins.slice(0, 4).map((p) => ({ p, qty: qtyFor(p, c) })) });
        else {
          const p = cands[0];
          const sub = P.find((q) => q.stock && q.cat === p.cat && q.toks.some((k) => p.toks.slice(0, 3).includes(k) || c.rest.includes(k))) || null;
          r.oos.push({ p, qty: qtyFor(p, c), sub, subQty: sub ? qtyFor(sub, c) : 1 });
        }
      }
      return r;
    }
    /* Plain ids ({add:[{id,qty}],ask:[{said,qty,options:[id]}],oos:[{id,qty,sub}],unknown:[]}) -> local()'s shape, checking ids and stock. */
    function hydrate(j) {
      const g = (id) => (has(byId, String(id)) ? byId[id] : null);
      const q = (n) => Math.min(99, Math.max(1, Math.round(+n || 1)));
      const r = { add: [], ask: [], oos: [], unknown: [] };
      for (const a of (j && j.add) || []) { const p = g(a.id); if (!p) continue; if (p.stock) r.add.push({ p, qty: q(a.qty) }); else r.oos.push({ p, qty: q(a.qty), sub: null, subQty: 1 }); }
      for (const a of (j && j.ask) || []) { const o = (a.options || []).map(g).filter((p) => p && p.stock).slice(0, 4); if (o.length === 1) r.add.push({ p: o[0], qty: q(a.qty) }); else if (o.length) r.ask.push({ said: String(a.said || 'item'), options: o.map((p) => ({ p, qty: q(a.qty) })) }); }
      for (const a of (j && j.oos) || []) { const p = g(a.id); if (!p) continue; const s = g(a.sub); r.oos.push({ p, qty: q(a.qty), sub: s && s.stock ? s : null, subQty: q(a.qty) }); }
      for (const u of (j && j.unknown) || []) if (u) r.unknown.push(String(u));
      return r;
    }
    function dehydrate(r) {
      return {
        add: r.add.map((a) => ({ id: a.p.id, qty: a.qty })),
        ask: r.ask.map((a) => ({ said: a.said, qty: a.options[0] ? a.options[0].qty : 1, options: a.options.map((o) => o.p.id) })),
        oos: r.oos.map((o) => ({ id: o.p.id, qty: o.qty, sub: o.sub ? o.sub.id : null })),
        unknown: r.unknown.slice()
      };
    }
    // One line per product, for the AI.
    const catalogText = () => P.map((p) => `${p.id}|${p.name} ${p.label}|${p.price}|${p.stock ? 'in' : 'OUT'}|${p.al}`).join('\n');
    return { P, byId, has, local, hydrate, dehydrate, catalogText };
  }

  return { SAMPLE, build, sizeLabel, makeCode, has, inr };
});
