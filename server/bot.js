/*
  The WhatsApp ordering conversation, one customer at a time.

  Customer types a list -> the cart is built -> Place order -> delivery or pickup
  -> address (saved for next time) -> payment choice -> order confirmed and shown
  on the owner's dashboard. Uses WhatsApp reply buttons (max 3, 20 chars) and
  list messages (max 10 rows, 24-char titles), and accepts carts sent from the
  WhatsApp catalog.
*/
'use strict';

const cut = (s, n) => { s = String(s); return s.length > n ? s.slice(0, n - 1) + '…' : s; };

module.exports = function createBot({ core, parseText, db, send, placeOrder, storeName, log }) {
  const { byId, has, inr } = core;

  /* ---------- message builders (WhatsApp Cloud API payloads) ---------- */
  const text = (to, body) => send({ messaging_product: 'whatsapp', to, type: 'text', text: { body: cut(body, 4096), preview_url: false } });
  const buttons = (to, body, btns, footer) => send({
    messaging_product: 'whatsapp', to, type: 'interactive',
    interactive: {
      type: 'button',
      body: { text: cut(body, 1024) },
      ...(footer ? { footer: { text: cut(footer, 60) } } : {}),
      action: { buttons: btns.slice(0, 3).map((b) => ({ type: 'reply', reply: { id: b.id, title: cut(b.title, 20) } })) }
    }
  });
  const list = (to, body, button, title, rows) => send({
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

  /* ---------- per-customer state ---------- */
  function session(phone) {
    const s = db.sessions[phone] || (db.sessions[phone] = { cart: [], step: null, said: [], mode: null });
    return s;
  }
  function customer(phone, name) {
    const c = db.customers[phone] || (db.customers[phone] = { name: '', address: '', lastOrder: null });
    if (name) c.name = name;
    return c;
  }
  const cartTotal = (cart) => cart.reduce((t, c) => t + c.qty * byId[c.id].price, 0);
  function addCart(s, id, q) {
    if (!has(byId, id)) return;
    const c = s.cart.find((x) => x.id === id);
    if (c) c.qty = Math.min(99, c.qty + q); else s.cart.push({ id, qty: Math.min(99, q) });
  }
  function setQty(s, id, d) {
    const c = s.cart.find((x) => x.id === id);
    if (!c) return;
    c.qty = Math.min(99, c.qty + d);
    if (c.qty <= 0) s.cart = s.cart.filter((x) => x !== c);
  }

  /* ---------- replies ---------- */
  async function cartMsg(to, s, note) {
    const pre = note ? note + '\n\n' : '';
    if (!s.cart.length) return text(to, pre + 'Your cart is empty. Type your list, for example "2 kg sugar, 1 dozen eggs, bread".');
    let lines = s.cart.map((c) => { const p = byId[c.id]; return `${c.qty} × ${p.name} ${p.label} — ${inr(p.price * c.qty)}`; });
    if (lines.length > 25) lines = lines.slice(0, 25).concat(`…and ${lines.length - 25} more`);
    return buttons(to, pre + '*Your cart*\n' + lines.join('\n') + `\n\n*Total: ${inr(cartTotal(s.cart))}*`,
      [{ id: 'checkout', title: 'Place order' }, { id: 'edit', title: 'Edit cart' }, { id: 'more', title: 'Add more' }],
      'Type more items, or "remove maggi"');
  }

  async function apply(to, s, r) {
    r.add.forEach((a) => addCart(s, a.p.id, a.qty));
    for (const a of r.ask) {
      await list(to, `Which *${a.said}* would you like?`, 'Choose', cut(a.said, 24),
        a.options.map((o) => ({ id: `pick:${o.p.id}:${o.qty}`, title: o.p.name, description: `${o.qty} × ${o.p.label} · ${inr(o.p.price * o.qty)}` })));
    }
    for (const o of r.oos) {
      if (o.sub) {
        await buttons(to, `*${o.p.name} ${o.p.label}* is out of stock today.\n\nWould you like *${o.sub.name} ${o.sub.label}* (${inr(o.sub.price)}) instead?`,
          [{ id: `sub:${o.sub.id}:${o.subQty}`, title: 'Yes, add it' }, { id: 'nosub', title: 'No thanks' }]);
      } else {
        await text(to, `Sorry, *${o.p.name} ${o.p.label}* is out of stock today.`);
      }
    }
    if (r.unknown.length) await text(to, `I couldn't find ${r.unknown.map((u) => '"' + u + '"').join(', ')}. Try another name or brand.`);
    if (r.add.length) await cartMsg(to, s, `Added ${r.add.length} item${r.add.length > 1 ? 's' : ''}.`);
    else if (!r.ask.length && !r.oos.length && !r.unknown.length) await text(to, 'I didn\'t catch any products there. Try something like "2 kg sugar, 1 dozen eggs".');
  }

  async function checkout(to, s) {
    if (!s.cart.length) return text(to, 'Your cart is empty. Send me your list first.');
    s.step = null;
    return buttons(to, `${s.cart.length} item${s.cart.length > 1 ? 's' : ''} · *${inr(cartTotal(s.cart))}*\nHow would you like to get your order?`,
      [{ id: 'mode:Delivery', title: 'Home delivery' }, { id: 'mode:Pickup', title: 'Store pickup' }]);
  }

  async function askPay(to, s, c) {
    if (s.mode === 'Pickup') {
      return buttons(to, 'We\'ll message you when your order is ready to collect. You pay at the store.', [{ id: 'pay:store', title: 'Confirm order' }, { id: 'edit', title: 'Edit cart' }]);
    }
    return buttons(to, `Delivering to:\n${c.address}\n\nHow would you like to pay?`,
      [{ id: 'pay:cod', title: 'Cash on delivery' }, { id: 'pay:upi', title: 'UPI on delivery' }]);
  }

  async function place(to, s, c, pay) {
    if (!s.cart.length) return text(to, 'Your cart is empty now, so there is nothing to place.');
    const mode = s.mode || 'Pickup';
    const order = placeOrder({
      phone: to, cust: c.name || 'WhatsApp customer', addr: mode === 'Delivery' ? c.address : '',
      items: s.cart.map((x) => ({ id: x.id, qty: x.qty, price: byId[x.id].price })),
      mode, pay, said: s.said.slice(-10)
    });
    c.lastOrder = s.cart.map((x) => ({ id: x.id, qty: x.qty }));
    s.cart = []; s.said = []; s.step = null; s.mode = null;
    return text(to, `*Order #${order.no} confirmed.*\n${order.items.length} item${order.items.length > 1 ? 's' : ''} · ${inr(cartTotal(order.items))}\n${mode === 'Delivery' ? 'Home delivery' : 'Store pickup'} · ${pay}\n\nWe'll message you here when it's packed. Thank you for ordering from ${storeName}!`);
  }

  /* ---------- typed messages ---------- */
  async function onText(to, s, c, raw) {
    const body = raw.trim();
    const t = body.toLowerCase();
    if (s.step === 'address') {
      if (body.length < 8) return text(to, 'Please send your full delivery address: house or flat number, street and area.');
      c.address = cut(body, 300); s.step = null;
      return askPay(to, s, c);
    }
    if (/^(hi+|hello|hey|namaste|namaskar)\b/.test(t) && t.length < 25) {
      return text(to, `Namaste${c.name ? ' ' + c.name.split(' ')[0] : ''}! I'm the ordering assistant for *${storeName}*.\n\nType your list the way you'd say it at the counter, in English or Hindi words. For example: "2 kg sugar, 5kg aata, 1 dozen eggs".`);
    }
    if (/^(cart|show cart|my cart|view cart)$/.test(t)) return cartMsg(to, s);
    if (/^(clear|empty|cancel)( (the |my )?cart)?$/.test(t)) { s.cart = []; s.step = null; return cartMsg(to, s, 'Cart cleared.'); }
    if (/^(checkout|place order|done|that'?s all|bas|confirm)$/.test(t)) return checkout(to, s);
    if (/(same as last|last time|usual|repeat|wahi)/.test(t)) {
      if (!c.lastOrder || !c.lastOrder.length) return text(to, 'I couldn\'t find an earlier order. Send me your list.');
      c.lastOrder.forEach((i) => { if (has(byId, i.id) && byId[i.id].stock) addCart(s, i.id, i.qty); });
      return cartMsg(to, s, 'Added everything from your last order that is in stock.');
    }
    const m = t.match(/^(remove|delete|hatao|hata do)\s+(.+)/);
    if (m) {
      const r = core.local(m[2]);
      const ids = [...r.add.map((a) => a.p.id), ...r.ask.flatMap((a) => a.options.map((o) => o.p.id)), ...r.oos.map((o) => o.p.id)];
      const before = s.cart.length;
      s.cart = s.cart.filter((x) => !ids.includes(x.id));
      return cartMsg(to, s, s.cart.length < before ? 'Removed.' : 'That wasn\'t in your cart.');
    }
    s.said.push(cut(body, 600));
    if (s.said.length > 10) s.said = s.said.slice(-10);
    return apply(to, s, await parseText(body));
  }

  /* ---------- button and list taps ---------- */
  async function onTap(to, s, c, id) {
    const [kind, a, b] = String(id).split(':');
    if (kind === 'checkout') return checkout(to, s);
    if (kind === 'more') return text(to, 'Type more items, for example "1 kg tomato, bread".');
    if (kind === 'nosub') return text(to, 'Okay, no problem.');
    if (kind === 'pick' || kind === 'sub') { addCart(s, a, Math.max(1, +b || 1)); return cartMsg(to, s, `Added ${has(byId, a) ? byId[a].name : 'it'}.`); }
    if (kind === 'edit') {
      if (!s.cart.length) return cartMsg(to, s);
      return list(to, 'Which item do you want to change?' + (s.cart.length > 10 ? '\n\nThis list shows 10 items. For others, type e.g. "remove sugar".' : ''), 'Choose item', 'Your cart',
        s.cart.map((x) => ({ id: `item:${x.id}`, title: byId[x.id].name, description: `${x.qty} × ${byId[x.id].label} · ${inr(byId[x.id].price * x.qty)}` })));
    }
    if (kind === 'item') {
      const x = s.cart.find((y) => y.id === a);
      if (!x) return cartMsg(to, s);
      return buttons(to, `*${byId[a].name} ${byId[a].label}*\nYou have ${x.qty} in your cart.`,
        [{ id: `inc:${a}`, title: 'Add one' }, { id: `dec:${a}`, title: 'Remove one' }, { id: `del:${a}`, title: 'Remove item' }]);
    }
    if (kind === 'inc') { setQty(s, a, 1); return cartMsg(to, s, 'Updated.'); }
    if (kind === 'dec') { setQty(s, a, -1); return cartMsg(to, s, 'Updated.'); }
    if (kind === 'del') { setQty(s, a, -999); return cartMsg(to, s, 'Removed.'); }
    if (kind === 'mode') {
      if (!s.cart.length) return cartMsg(to, s);
      s.mode = a === 'Delivery' ? 'Delivery' : 'Pickup';
      if (s.mode === 'Pickup') return askPay(to, s, c);
      if (c.address) return buttons(to, `Deliver to this address?\n\n${c.address}`, [{ id: 'addr:same', title: 'Yes, deliver here' }, { id: 'addr:new', title: 'New address' }]);
      s.step = 'address';
      return text(to, 'Please send your full delivery address: house or flat number, street and area.');
    }
    if (kind === 'addr') {
      if (a === 'new' || !c.address) { s.step = 'address'; return text(to, 'Please send the new delivery address.'); }
      return askPay(to, s, c);
    }
    if (kind === 'pay') {
      const pay = a === 'cod' ? 'Cash on delivery' : a === 'upi' ? 'UPI on delivery' : 'Pay at store';
      return place(to, s, c, pay);
    }
    return text(to, 'Sorry, that option has expired. Type your list or "cart" to see your cart.');
  }

  /* ---------- entry point: one incoming WhatsApp message ---------- */
  async function handle(msg, profileName) {
    const to = msg.from;
    const s = session(to);
    const c = customer(to, profileName);
    c.lastMsgAt = new Date().toISOString();
    // An unfinished address question expires after a day.
    if (s.step && s.lastAt && Date.now() - Date.parse(s.lastAt) > 24 * 3600 * 1000) s.step = null;
    s.lastAt = c.lastMsgAt;
    try {
      if (msg.type === 'text') await onText(to, s, c, msg.text.body || '');
      else if (msg.type === 'interactive') {
        const r = msg.interactive.button_reply || msg.interactive.list_reply || {};
        await onTap(to, s, c, r.id || '');
      } else if (msg.type === 'button') await onText(to, s, c, msg.button.text || '');
      else if (msg.type === 'order') {
        let n = 0;
        for (const it of (msg.order && msg.order.product_items) || []) {
          if (has(byId, it.product_retailer_id)) { addCart(s, it.product_retailer_id, Math.max(1, +it.quantity || 1)); n++; }
        }
        s.said.push(`[Sent ${n} items from the WhatsApp catalog]`);
        await cartMsg(to, s, n ? 'Got the items from your catalog cart.' : 'I couldn\'t match those catalog items. Please type your list.');
      } else {
        await text(to, 'I can read typed messages here. Please type your shopping list, for example "2 kg sugar, bread".');
      }
    } finally {
      db.save();
    }
  }

  // Message sent to the customer when the owner moves an order along.
  function statusText(order) {
    const paid = /^Paid/.test(order.pay);
    return {
      'Packed': `Your order #${order.no} is packed.`,
      'Out for delivery': `Order #${order.no} is on its way. ` + (paid ? 'Already paid, nothing to pay on arrival.' : `Please keep ${inr(cartTotal(order.items))} ready (${order.pay.toLowerCase()}).`),
      'Ready for pickup': `Order #${order.no} is ready to collect at ${storeName}.`,
      'Delivered': `Order #${order.no} delivered. Thank you for shopping with ${storeName}!`,
      'Picked up': `Thanks for collecting order #${order.no}!`,
      'Cancelled': `Order #${order.no} has been cancelled. Message us here if you have questions.`
    }[order.status] || '';
  }

  return { handle, statusText, text };
};
