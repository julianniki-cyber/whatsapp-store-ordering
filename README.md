# WhatsApp Store Ordering

AI ordering over WhatsApp for many stores, run by one super admin.

- **You (super admin)** create stores in **Store Desk**, give each store owner a login, and connect each store's WhatsApp number.
- **Each store owner** logs in to Store Desk to add their products, prices and stock, see their orders, pack them and move them along.
- **Each store's WhatsApp bot** uses that store's own products and store information. Customers write in any language (Hindi, Hinglish, Tamil, Kannada, Bengali, English…); Claude reads it and the bot answers in the same language, including its cart messages and buttons. It builds the cart and takes them through delivery or pickup, address and payment choice, and answers questions (hours, delivery area, charges) from the store's fact sheet. The order appears on that store's dashboard, and the customer gets a WhatsApp message when the store marks it packed, out for delivery or ready.

| Page | Address | Who |
| --- | --- | --- |
| Store Desk | `/app/` | Super admin and store owners (login) |
| Demo | `/` (index.html) | Anyone: a sample store with a pretend WhatsApp chat, for showing the idea |

## Folder structure

```
whatsapp-store-ordering/
├── index.html, js/app.js   public demo (sample store)
├── app/                    Store Desk: login, super admin, store dashboard
├── css/styles.css          shared styles
├── js/config.js            address of the ordering server
├── shared/store-core.js    catalog + built-in message matcher (page and server), sample products
├── server/
│   ├── server.js           HTTP API, WhatsApp webhook, logins
│   ├── bot.js              the WhatsApp ordering conversation
│   ├── ai-parse.js         reads shopping messages with Claude
│   ├── db.js               Postgres tables
│   └── auth.js             passwords and login sessions
└── render.yaml             Render blueprint: server + Postgres
```

## Store Desk

**Super admin** (log in with `SUPER_ADMIN_EMAIL` / `SUPER_ADMIN_PASSWORD`):
- **Add a store**: name, phone shown to customers, WhatsApp phone number ID, owner's name and login email. Leave the password empty to have one made. Optionally start the store with sample grocery products. The login details appear once, with a copy button, to send to the owner.
- **Open** any store's dashboard, **Edit** its details, give the owner a **New password**, or **Pause** a store (owner logged out, bot stops answering, data kept).

**Store owner**:
- **Questions**: what the bot couldn't answer from the store information, complaints and requests to talk to someone. Reply from the dashboard; the reply goes out from the store's WhatsApp number.
- **Store info**: the fact sheet the bot answers from (hours, delivery area, charges, minimum order, payment, returns). Empty lines are never guessed: the bot says the store will reply and the question lands on the Questions tab.
- **Orders**: new WhatsApp orders appear within 15 seconds. Tick items while packing, then mark the order packed, out for delivery / ready for pickup, delivered, or cancel it. Each step messages the customer.
- **Products**: add, edit, delete, switch in or out of stock, or import a CSV (download the template). "Words customers use" (Hindi names, spellings) helps the bot understand messages.
- **Test the bot**: a WhatsApp-style chat running the store's real bot with its products, without WhatsApp. Test orders are marked Test.
- **Design** (off unless `DESIGN_ENABLED=1` is set on the server): describe an image ("Diwali offer: 10% off dry fruits till Sunday") and Claude designs it as a square post, WhatsApp status, A4 counter poster or wide banner, in any language, optionally with the store's product photos and a WhatsApp QR code. Edit it in words, download a PNG, use it as a product photo, and copy the suggested message to send with it.
- **Settings**: store details and change password.

## Run it on your computer

1. `cd server`, then `npm install`, then `npm start`. With no `DATABASE_URL` it uses a temporary in-memory database and prints a local super admin login.
2. Open the folder with VS Code **Live Server** and go to `/app/`. On `localhost` the pages find the server at `http://localhost:8787`.
3. Optional: put `ANTHROPIC_API_KEY` in `server/.env` (copy `.env.example`) so Claude reads messages. Without it the built-in matcher is used: English and Hindi words in English letters, orders only, replies in English, no answers to questions.

## Put it online

**Pages (GitHub Pages):** `https://julianniki-cyber.github.io/whatsapp-store-ordering/app/` (Store Desk) and `/` (demo), served from `main`.

**Server and database (Render):**

1. Render > **New > Blueprint** > pick this repo. It creates the `store-ordering-bot` web service and the `store-ordering-db` Postgres database.
2. Render asks for `SUPER_ADMIN_EMAIL`, `SUPER_ADMIN_PASSWORD` (your login) and `ANTHROPIC_API_KEY`.
3. If the service address is not `https://store-ordering-bot.onrender.com`, put the real one in `js/config.js` and push.

Plans: Render's **free Postgres expires after 30 days**; move it to a paid plan (from about $7/month) before stores depend on it. The free web service sleeps after 15 idle minutes, so the first message after a quiet spell takes up to a minute; a paid instance (from about $7/month) stays awake, which matters for a WhatsApp bot.

## WhatsApp catalog (products with photos)

Customers tap **View catalog**, browse products with photos, add them with + / − and send the cart; the bot turns it into an order. Needs the Meta route (not the Twilio sandbox).

1. Store Desk > Products > Edit: add a photo to each product (resized on the device, stored in Postgres, served at `/img/<store>/<code>.jpg`). Only products with photos go to the catalog.
2. Store Desk > Products > **Set up catalog** shows the store's private feed link (`/feed/<store>/<key>.csv`).
3. Meta Commerce Manager: create a catalog, add a data feed from that link (hourly).
4. Paste the catalog ID in the same dialog; connect the catalog to the number in WhatsApp Manager > Catalog.

The bot then sends a "View catalog" message on greeting and "Add more", and shows "Which milk?" as product cards when the options have photos. Stock, price and photo changes are also pushed to the catalog right away when the token has `catalog_management`; otherwise the hourly feed brings them. Test the bot previews all of this before the catalog is connected.

## Quick demo on WhatsApp: Twilio Sandbox

No Meta app or documents needed. One sandbox number serves one store at a time.

1. Sign up free at twilio.com. Copy the **Account SID** and **Auth Token** from the Console home page.
2. Render > store-ordering-bot > Environment: add `TWILIO_ACCOUNT_SID` and `TWILIO_AUTH_TOKEN`, then save.
3. Twilio Console > Messaging > Try it out > **Send a WhatsApp message** > **Sandbox settings**: set **When a message comes in** to `https://store-ordering-bot.onrender.com/twilio/whatsapp` (method POST) and save.
4. Store Desk > Edit the demo store > WhatsApp number ID: `14155238886`.
5. On each demo phone, send the sandbox's `join <code>` message to +1 415 523 8886 once, then `hi` and a shopping list.

Buttons and lists appear as numbered choices; the customer replies with the number.

## Connect WhatsApp (one Meta app for all stores)

Once:
1. In Meta for Developers, create an app with **WhatsApp** under your Meta Business account.
2. In Business Settings > **System users**, create a system user with access to the WhatsApp account, and generate a permanent token with `whatsapp_business_messaging` and `whatsapp_business_management`.
3. On Render > Environment, add `WA_TOKEN`, `WA_VERIFY_TOKEN` (any secret phrase) and `WA_APP_SECRET` (Meta app > Settings > Basic).
4. In Meta > WhatsApp > Configuration > Webhook: callback URL `https://YOUR-SERVER/webhook`, the same verify token, and subscribe to **messages**.

For each store:
1. In WhatsApp Manager, add the store's phone number to your WhatsApp Business account and verify it (SMS or call). Set its display name to the store's name.
2. Copy its **Phone number ID** (WhatsApp > API Setup) into the store in Store Desk (Edit).
3. Message the number "hi", then a shopping list.

Notes:
- A number used by the bot can't stay on the ordinary WhatsApp or WhatsApp Business app at the same time.
- Free-form replies work within 24 hours of the customer's last message. Status updates after that need approved template messages; the dashboard shows when the window has closed.
- Meta's messaging charges and limits apply to your WhatsApp Business account. AI cost: one Claude call per customer message, plus one more to translate the bot's replies when the customer doesn't write in English. The model is set by `AI_MODEL`.
- If a WhatsApp catalog is set up in Commerce Manager, its product IDs must match the store's product codes (shown when editing a product).

## Next steps

1. Payments inside WhatsApp (Razorpay or PayU with WhatsApp Pay), per store.
2. Product photos and a WhatsApp catalog sync per store.
3. Voice notes (transcribe, then read like text).
4. More staff logins per store (packers who see orders but not prices).
5. POS sync: GoFrugal or Zoho POS API, a Tally connector, or CSV export.
