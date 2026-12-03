/*
  The WhatsApp ordering conversation for one store and one customer.

  Customer types a list -> the cart is built -> Place order -> delivery or pickup
  -> address (saved for next time) -> payment choice -> order confirmed and shown
  on that store's dashboard. Uses WhatsApp reply buttons (max 3, 20 chars) and
  list messages (max 10 rows, 24-char titles), and accepts carts sent from the
  WhatsApp catalog (product IDs must match the store's product codes).

  converse(ctx, msg, s, c)
    ctx: { cat, storeName, send(payload), parseText(text), placeOrder(order),
           understand(text, { history, cart }) -> Claude's reading of the message (optional),
           flagQuestion(text, answer) -> saves a question the store must answer (optional),
           catalogId -> the store's WhatsApp catalog, when connected (optional),
           imageUrl(product) -> the product photo's address, for previews (optional) }
    Catalog messages carry _alt (a plain list or text, for channels without catalogs, like the
    Twilio sandbox) and _cards (product details, for the Store Desk test chat).
    s:   the chat state { cart, step, said, mode, lastAt, lang, history }   (changed in place)
    Replies are written in English; the server translates them into s.lang before sending.
    Replies Claude wrote in the customer's language are marked _native and left as they are.
    c:   the customer { name, address, lastOrder }           (changed in place)
*/
'use strict';

const { inr } = require('../shared/store-core.js');

const cut = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };
const ADDRESS_ASK = 'Please send your full delivery address: house or flat number, street and area.';

async function converse(ctx, msg, s, c) {
  const { cat, storeName, send } = ctx;
  const { byId, has } = cat;
  const to = msg.from;

  /* ---------- recent conversation, for Claude ---------- */
  s.history = Array.isArray(s.history) ? s.history : [];
  const remember = (role, t) => { s.history.push({ role, text: cut(String(t).replace(/\s+/g, ' '), 300) }); if (s.history.length > 8) s.history = s.history.slice(-8); };

  /* ---------- message builders (WhatsApp Cloud API payloads) ---------- */
  const text = (body, native) => { remember('bot', body); return send({ messaging_product: 'whatsapp', to, type: 'text', text: { body: cut(body, 4096), preview_url: false }, ...(native ? { _native: true } : {}) }); };
  const buttons = (body, btns, footer) => { remember('bot', body); return send({
    messaging_product: 'whatsapp', to, type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: cut(body, 1024) },
      ...(footer ? { footer: { text: cut(footer, 60) } } : {}),
      action: { buttons: btns.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: cut(b.title, 20) } })) }
    }
  }); };
  const listPayload = (body, button, title, rows) => ({
    messaging_product: 'whatsapp', to, type: 'interactive',
    interactive: {
      type: 'list',
      body: { text: cut(body, 1024) },
      action: {
        button: cut(button, 20),
        sections: [{ title: cut(title, 24), rows: rows.slice(0, 10).map((r) => ({ id: r.id, title: cut(r.title, 24), ...(r.description ? { description: cut(r.description, 72) } : {}) })) }]
      }
    }
  });
  const list = (body, button, title, rows) => { remember('bot', body); return send(listPayload(body, button, title, rows)); };

  /* ---------- WhatsApp catalog (products with photos, once the store's catalog is connected) ---------- */
  const inCatalog = (p) => Boolean(ctx.catalogId) && p.img > 0;
  const card = (p) => ({ id: p.id, name: p.name, label: p.label, price: p.price, stock: p.stock, image: ctx.imageUrl ? ctx.imageUrl(p) : '' });
  // "View catalog" button: the customer browses, adds items with + / -, and sends the cart.
  function catalogMsg(body, altBody) {
    const shown = cat.P.filter((p) => p.stock && inCatalog(p));
    if (!shown.length) return altBody ? text(altBody) : null;
    remember('bot', body);
    return send({
      messaging_product: 'whatsapp', to, type: 'interactive',
      interactive: { type: 'catalog_message', body: { text: cut(body, 1024) }, action: { name: 'catalog_message', parameters: { thumbnail_product_retailer_id: shown[0].id } } },
      _alt: { messaging_product: 'whatsapp', to, type: 'text', text: { body: cut(altBody || body, 1024) } },
      _cards: shown.slice(0, 80).map(card)
    });
  }
  // A few products as cards with photos (for "Which milk?").
  function productList(header, body, sectionTitle, products, alt) {
    remember('bot', header);
    return send({
      messaging_product: 'whatsapp', to, type: 'interactive',
      interactive: {
        type: 'product_list',
        header: { type: 'text', text: cut(header, 60) },
        body: { text: cut(body, 1024) },
        action: { catalog_id: ctx.catalogId, sections: [{ title: cut(sectionTitle, 24), product_items: products.slice(0, 30).map((p) => ({ product_retailer_id: p.id })) }] }
      },
      _alt: alt,
      _cards: products.slice(0, 30).map(card)
    });
  }

  /* ---------- cart ---------- */
  // Products can be deleted or repriced while a cart is open: keep only known ones.
  s.cart = (s.cart || []).filter((x) => has(byId, x.id));
  s.said = s.said || [];
  const cartTotal = () => s.cart.reduce((t, x) => t + x.qty * byId[x.id].price, 0);
  function addCart(id, q) {
    if (!has(byId, id)) return;
    const x = s.cart.find((y) => y.id === id);
    if (x) x.qty = Math.min(99, x.qty + q); else s.cart.push({ id, qty: Math.min(99, q) });
  }
  function setQty(id, d) {
    const x = s.cart.find((y) => y.id === id);
    if (!x) return;
    x.qty = Math.min(99, x.qty + d);
    if (x.qty <= 0) s.cart = s.cart.filter((y) => y !== x);
  }

  /* ---------- replies ---------- */
  async function cartMsg(note) {
    const pre = note ? note + '\n\n' : '';
    if (!s.cart.length) return text(pre + 'Your cart is empty. Type your list, for example "2 kg sugar, 1 dozen eggs, bread".');
    let lines = s.cart.map((x) => { const p = byId[x.id]; return `${x.qty} × ${p.name} ${p.label} — ${inr(p.price * x.qty)}`; });
    if (lines.length > 25) lines = lines.slice(0, 25).concat(`…and ${lines.length - 25} more`);
    return buttons(pre + '*Your cart*\n' + lines.join('\n') + `\n\n*Total: ${inr(cartTotal())}*`,
      [{ id: 'checkout', title: 'Place order' }, { id: 'edit', title: 'Edit cart' }, { id: 'more', title: 'Add more' }],
      'Type more items, or "remove maggi"');
  }

  async function apply(r, quiet) {
    r.add.forEach((a) => addCart(a.p.id, a.qty));
    for (const a of r.ask) {
      const rows = a.options.map((o) => ({ id: `pick:${o.p.id}:${o.qty}`, title: o.p.name, description: `${o.qty} × ${o.p.label} · ${inr(o.p.price * o.qty)}` }));
      if (a.options.every((o) => inCatalog(o.p))) {
        await productList(`Which ${a.said} would you like?`, 'Tap a product, add it to your cart, then tap Send.', a.said,
          a.options.map((o) => o.p), listPayload(`Which *${a.said}* would you like?`, 'Choose', cut(a.said, 24), rows));
      } else {
        await list(`Which *${a.said}* would you like?`, 'Choose', cut(a.said, 24), rows);
      }
    }
    for (const o of r.oos) {
      if (o.sub) {
        await buttons(`*${o.p.name} ${o.p.label}* is out of stock today.\n\nWould you like *${o.sub.name} ${o.sub.label}* (${inr(o.sub.price)}) instead?`,
          [{ id: `sub:${o.sub.id}:${o.subQty}`, title: 'Yes, add it' }, { id: 'nosub', title: 'No thanks' }]);
      } else {
        await text(`Sorry, *${o.p.name} ${o.p.label}* is out of stock today.`);
      }
    }
    if (r.unknown.length) await text(`I couldn't find ${r.unknown.map((u) => '"' + u + '"').join(', ')}. Try another name or brand.`);
    if (r.add.length) await cartMsg(`Added ${r.add.length} item${r.add.length > 1 ? 's' : ''}.`);
    else if (!quiet && !r.ask.length && !r.oos.length && !r.unknown.length) await text('I didn\'t catch any products there. Try something like "2 kg sugar, 1 dozen eggs".');
  }
  const hasItems = (r) => r.add.length || r.ask.length || r.oos.length || r.unknown.length;
  const cartLine = () => s.cart.map((x) => `${x.qty} × ${byId[x.id].name} ${byId[x.id].label}`).join(', ');
  function repeatLast() {
    let n = 0;
    (c.lastOrder || []).forEach((i) => { if (has(byId, i.id) && byId[i.id].stock) { addCart(i.id, i.qty); n++; } });
    if (!c.lastOrder || !c.lastOrder.length) return text('I couldn\'t find an earlier order. Send me your list.');
    return cartMsg(n ? 'Added everything from your last order that is in stock.' : 'None of the items from your last order are in stock right now.');
  }

  async function checkout() {
    if (!s.cart.length) return text('Your cart is empty. Send me your list first.');
    s.step = null;
    return buttons(`${s.cart.length} item${s.cart.length > 1 ? 's' : ''} · *${inr(cartTotal())}*\nHow would you like to get your order?`,
      [{ id: 'mode:Delivery', title: 'Home delivery' }, { id: 'mode:Pickup', title: 'Store pickup' }]);
  }

  async function askPay() {
    if (s.mode === 'Pickup') {
      return buttons('We\'ll message you when your order is ready to collect. You pay at the store.', [{ id: 'pay:store', title: 'Confirm order' }, { id: 'edit', title: 'Edit cart' }]);
    }
    return buttons(`Delivering to:\n${c.address}\n\nHow would you like to pay?`,
      [{ id: 'pay:cod', title: 'Cash on delivery' }, { id: 'pay:upi', title: 'UPI on delivery' }]);
  }

  async function place(pay) {
    if (!s.cart.length) return text('Your cart is empty now, so there is nothing to place.');
    const mode = s.mode || 'Pickup';
    const items = s.cart.map((x) => ({ id: x.id, name: byId[x.id].name, label: byId[x.id].label, qty: x.qty, price: byId[x.id].price }));
    const total = cartTotal();
    const order = await ctx.placeOrder({ phone: to, cust: c.name || 'WhatsApp customer', addr: mode === 'Delivery' ? c.address : '', items, mode, pay, said: s.said.slice(-10) });
    c.lastOrder = s.cart.map((x) => ({ id: x.id, qty: x.qty }));
    s.cart = []; s.said = []; s.step = null; s.mode = null;
    return text(`*Order #${order.no} confirmed.*\n${items.length} item${items.length > 1 ? 's' : ''} · ${inr(total)}\n${mode === 'Delivery' ? 'Home delivery' : 'Store pickup'} · ${pay}\n\nWe'll message you here when it's packed. Thank you for ordering from ${storeName}!`);
  }

  /* ---------- typed messages ---------- */
  async function onText(raw) {
    const body = String(raw).trim();
    const t = body.toLowerCase();
    if (!body) return;
    if (s.step === 'address') {
      if (body.length < 8) return text(ADDRESS_ASK);
      c.address = cut(body, 300); s.step = null;
      return askPay();
    }
    remember('user', body);
    if (/^(cart|show cart|my cart|view cart)$/.test(t)) return cartMsg();
    if (/^(clear|empty|cancel)( (the |my )?cart)?$/.test(t)) { s.cart = []; s.step = null; return cartMsg('Cart cleared.'); }
    if (/^(checkout|place order|done|that'?s all|bas|confirm)$/.test(t)) return checkout();

    // Claude reads the message in any language: order, cart action, or a question for the store.
    let u = null;
    if (ctx.understand) {
      try { u = await ctx.understand(body, { history: s.history.slice(0, -1), cart: cartLine() }); } catch (e) { u = null; }
    }
    if (u) {
      s.lang = u.language;
      let acted = false;
      if (u.answer) { await text(u.answer, true); acted = true; }
      // First message of a conversation: offer the catalog too.
      if (u.answer && !hasItems(u.order) && s.history.filter((h) => h.role === 'user').length <= 1) await catalogMsg('Browse our products, add what you need and tap Send. Or just type your list here.');
      if (u.handoff && ctx.flagQuestion) await ctx.flagQuestion(body, u.answer);
      if (u.remove.length) {
        const before = s.cart.length;
        s.cart = s.cart.filter((x) => !u.remove.includes(x.id));
        await cartMsg(s.cart.length < before ? 'Removed.' : 'That wasn\'t in your cart.'); acted = true;
      }
      if (u.repeatLast) { await repeatLast(); acted = true; }
      if (hasItems(u.order)) {
        s.said.push(cut(body, 600)); if (s.said.length > 10) s.said = s.said.slice(-10);
        await apply(u.order, true); acted = true;
      }
      if (u.showCart && !u.order.add.length && !u.remove.length && !u.repeatLast) { await cartMsg(); acted = true; }
      if (u.checkout) { await checkout(); acted = true; }
      if (!acted) await text('Sorry, I didn\'t understand that. Type your shopping list, for example "2 kg sugar, 1 dozen eggs", or ask me about the store.');
      return;
    }

    // Without Claude: the built-in matcher (English and Hindi words in English letters).
    if (/^(hi+|hello|hey|namaste|namaskar|vanakkam)\b/.test(t) && t.length < 25) {
      await text(`Namaste${c.name ? ' ' + c.name.split(' ')[0] : ''}! I'm the ordering assistant for *${storeName}*.\n\nType your list the way you'd say it at the counter, in English or Hindi words. For example: "2 kg sugar, 5kg aata, 1 dozen eggs".`);
      return catalogMsg('Or browse our products, add what you need and tap Send.');
    }
    if (/(same as last|last time|usual|repeat|wahi)/.test(t)) return repeatLast();
    const m = t.match(/^(remove|delete|hatao|hata do)\s+(.+)/);
    if (m) {
      const r = cat.local(m[2]);
      const ids = [...r.add.map((a) => a.p.id), ...r.ask.flatMap((a) => a.options.map((o) => o.p.id)), ...r.oos.map((o) => o.p.id)];
      const before = s.cart.length;
      s.cart = s.cart.filter((x) => !ids.includes(x.id));
      return cartMsg(s.cart.length < before ? 'Removed.' : 'That wasn\'t in your cart.');
    }
    s.said.push(cut(body, 600));
    if (s.said.length > 10) s.said = s.said.slice(-10);
    return apply(await ctx.parseText(body));
  }

  /* ---------- button and list taps ---------- */
  async function onTap(id, title) {
    remember('user', `[tapped ${title || id}]`);
    const [kind, a, b] = String(id).split(':');
    if (kind === 'checkout') return checkout();
    if (kind === 'more') return catalogMsg('Browse our products and add more, then tap Send. Or type more items here.', 'Type more items, for example "1 kg tomato, bread".');
    if (kind === 'nosub') return text('Okay, no problem.');
    if (kind === 'pick' || kind === 'sub') {
      if (!has(byId, a) || !byId[a].stock) return text('Sorry, that item is no longer available.');
      addCart(a, Math.max(1, +b || 1));
      return cartMsg(`Added ${byId[a].name}.`);
    }
    if (kind === 'edit') {
      if (!s.cart.length) return cartMsg();
      return list('Which item do you want to change?' + (s.cart.length > 10 ? '\n\nThis list shows 10 items. For others, type e.g. "remove sugar".' : ''), 'Choose item', 'Your cart',
        s.cart.map((x) => ({ id: `item:${x.id}`, title: byId[x.id].name, description: `${x.qty} × ${byId[x.id].label} · ${inr(byId[x.id].price * x.qty)}` })));
    }
    if (kind === 'item') {
      const x = s.cart.find((y) => y.id === a);
      if (!x) return cartMsg();
      return buttons(`*${byId[a].name} ${byId[a].label}*\nYou have ${x.qty} in your cart.`,
        [{ id: `inc:${a}`, title: 'Add one' }, { id: `dec:${a}`, title: 'Remove one' }, { id: `del:${a}`, title: 'Remove item' }]);
    }
    if (kind === 'inc') { setQty(a, 1); return cartMsg('Updated.'); }
    if (kind === 'dec') { setQty(a, -1); return cartMsg('Updated.'); }
    if (kind === 'del') { setQty(a, -999); return cartMsg('Removed.'); }
    if (kind === 'mode') {
      if (!s.cart.length) return cartMsg();
      s.mode = a === 'Delivery' ? 'Delivery' : 'Pickup';
      if (s.mode === 'Pickup') return askPay();
      if (c.address) return buttons(`Deliver to this address?\n\n${c.address}`, [{ id: 'addr:same', title: 'Yes, deliver here' }, { id: 'addr:new', title: 'New address' }]);
      s.step = 'address';
      return text(ADDRESS_ASK);
    }
    if (kind === 'addr') {
      if (a === 'new' || !c.address) { s.step = 'address'; return text('Please send the new delivery address.'); }
      return askPay();
    }
    if (kind === 'pay') {
      if (s.mode === 'Delivery' && !c.address) { s.step = 'address'; return text(ADDRESS_ASK); }
      return place(a === 'cod' ? 'Cash on delivery' : a === 'upi' ? 'UPI on delivery' : 'Pay at store');
    }
    return text('Sorry, that option has expired. Type your list, or "cart" to see your cart.');
  }

  // An unfinished address question expires after a day.
  if (s.step && s.lastAt && Date.now() - Date.parse(s.lastAt) > 864e5) s.step = null;
  s.lastAt = new Date().toISOString();

  if (msg.type === 'text') return onText((msg.text && msg.text.body) || '');
  if (msg.type === 'button') return onText((msg.button && msg.button.text) || '');
  if (msg.type === 'interactive') {
    const r = msg.interactive.button_reply || msg.interactive.list_reply || {};
    return onTap(r.id || '', r.title);
  }
  if (msg.type === 'order') {
    let n = 0;
    for (const it of (msg.order && msg.order.product_items) || []) {
      if (has(byId, it.product_retailer_id) && byId[it.product_retailer_id].stock) { addCart(it.product_retailer_id, Math.max(1, +it.quantity || 1)); n++; }
    }
    s.said.push(`[Sent ${n} items from the WhatsApp catalog]`);
    return cartMsg(n ? 'Got the items from your catalog cart.' : 'I couldn\'t match those catalog items. Please type your list.');
  }
  return text('I can read typed messages here. Please type your shopping list, for example "2 kg sugar, bread".');
}

// Message sent to the customer when the store moves an order along.
function statusText(storeName, order) {
  const total = (order.items || []).reduce((t, i) => t + i.qty * i.price, 0);
  return {
    'Packed': `Your order #${order.no} is packed.`,
    'Out for delivery': `Order #${order.no} is on its way. Please keep ${inr(total)} ready (${String(order.pay).toLowerCase()}).`,
    'Ready for pickup': `Order #${order.no} is ready to collect at ${storeName}.`,
    'Delivered': `Order #${order.no} delivered. Thank you for shopping with ${storeName}!`,
    'Picked up': `Thanks for collecting order #${order.no}!`,
    'Cancelled': `Order #${order.no} has been cancelled. Message us here if you have questions.`
  }[order.status] || '';
}

module.exports = { converse, statusText };
