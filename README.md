# WhatsApp Store Ordering

AI ordering over WhatsApp for a departmental store.

- **Web demo** (`index.html`): on the left, a customer's WhatsApp chat. They type a shopping list in English, Hindi or Hinglish, and the assistant builds the cart. On the right, the store owner's dashboard, with orders, packing lists, status updates and stock.
- **Ordering server** (`server/`): the real thing. Customers message the store's WhatsApp number, Claude reads their list, and the bot takes them through cart, delivery or pickup, address and payment choice. Orders appear on the dashboard; when the owner marks an order packed or out for delivery, the customer gets a WhatsApp message.

The store, products, prices and sample orders are sample data. Products live in `shared/store-core.js`.

## Folder structure

```
whatsapp-store-ordering/
├── index.html            web demo and owner dashboard
├── css/styles.css
├── js/
│   ├── config.js         address of the ordering server
│   └── app.js            chat demo and dashboard
├── shared/store-core.js  product catalog and built-in message matcher (used by the page and the server)
├── server/
│   ├── server.js         HTTP server: /parse, /webhook, /orders, /products, /health
│   ├── bot.js            the WhatsApp ordering conversation
│   ├── ai-parse.js       reads shopping messages with Claude
│   └── .env.example      settings
└── render.yaml           one-click hosting on Render
```

## How it works

| Piece | What it does |
| --- | --- |
| Message reading | Claude maps "2 kilo cheeni, ek darjan ande, doodh" to products and pack counts, asks when an item is ambiguous ("Which milk?"), and offers a substitute when something is out of stock. If the AI is unavailable, the built-in matcher in `shared/store-core.js` takes over. |
| WhatsApp bot | Reply buttons (max 3) and list messages (max 10 rows) as WhatsApp allows. Accepts carts sent from the WhatsApp catalog when product IDs in Meta Commerce Manager match the IDs in `store-core.js`. Remembers each customer's address and last order ("same as last time"). |
| Payments | Cash on delivery, UPI on delivery, or pay at store. Paying inside WhatsApp needs a Razorpay/PayU account and is a later step. |
| Dashboard | Enter the server key in the dashboard to see real orders (refreshed every 15 seconds), tick items while packing, move orders along (the customer is messaged), and switch products in or out of stock for the bot. |

## Run it on your computer

1. Open this folder in VS Code and open `index.html` with **Live Server**. The demo works on its own with the built-in matcher.
2. For Claude AI and the bot: `cd server`, copy `.env.example` to `.env`, add `ANTHROPIC_API_KEY` (console.anthropic.com > API keys), then `npm install` and `npm start`. The page on `localhost` finds the server at `http://localhost:8787` automatically.

With `DRY_RUN=1` (or no WhatsApp keys) the bot prints its replies in the terminal instead of sending them.

## Put it online

**Website (GitHub Pages):** served from the `main` branch of this repo at `https://julianniki-cyber.github.io/whatsapp-store-ordering/`.

**Server (Render, free plan):**

1. Render > **New > Blueprint** > pick this repo. `render.yaml` sets everything up.
2. Render asks for `ANTHROPIC_API_KEY` and `ADMIN_KEY` (the dashboard's server key; choose a long password).
3. If Render gives the service a different address than `https://store-ordering-bot.onrender.com`, put that address in `js/config.js` and push.

The free plan sleeps after 15 idle minutes (the first message after that takes up to a minute) and **loses saved orders when it restarts**. For a real store, use a paid plan with a persistent disk mounted at `server/data`, or a small VPS.

Visitors to the web demo get 40 AI messages an hour (`PARSE_LIMIT_PER_HOUR`).

## Connect the store's WhatsApp number

1. In Meta for Developers, create an app with **WhatsApp**, add the store's number, and create a permanent access token (System user in Business Settings).
2. On Render > Environment, add `WA_TOKEN`, `WA_PHONE_NUMBER_ID`, `WA_VERIFY_TOKEN` (any secret phrase), `WA_APP_SECRET` (Meta app > Settings > Basic), and set `DRY_RUN` to `0`.
3. In Meta > WhatsApp > Configuration > Webhook: callback URL `https://YOUR-SERVER/webhook`, verify token the same phrase, then subscribe to **messages**.
4. Message the number "hi" and then a shopping list.

Notes:
- A number connected to the Cloud API can't stay on the regular WhatsApp app at the same time. Use a separate number for ordering.
- Free-form replies work within 24 hours of the customer's last message. Status updates after that need an approved template message (Meta charges for these); the dashboard shows when the window has closed and reports a failed send.
- AI cost is per message read; check current Claude API pricing. The model is set by `AI_MODEL`.

## Next steps

1. Payments inside WhatsApp (Razorpay or PayU with WhatsApp Pay).
2. Product catalog in Meta Commerce Manager with pictures, using the IDs in `store-core.js`.
3. Voice notes: download the audio, transcribe it (for example Sarvam AI for Indian languages), then read it like text.
4. POS sync: GoFrugal or Zoho POS API, a Tally connector, or CSV import.
5. A database (for example Postgres) in place of the JSON files in `server/data`.
