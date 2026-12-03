#!/bin/bash
# Checks the Meta WhatsApp connection for the ordering bot, and subscribes each
# WhatsApp Business Account the token can manage to the app, so real customer
# messages reach the webhook (not only Meta's "Test" button).
#
# Run in Terminal:  bash meta-check.sh
# It asks for the access token without showing it. Nothing is saved.

V=v21.0
G="https://graph.facebook.com/$V"
read -r -s -p "Paste your WhatsApp access token (it stays hidden) and press Enter: " T
echo
if [ -z "$T" ]; then echo "No token entered."; exit 1; fi

json() { python3 -c "import sys,json; d=json.load(sys.stdin); $1" 2>/dev/null; }

echo
echo "1) Checking the token..."
DBG=$(curl -s -m 20 "$G/debug_token?input_token=$T&access_token=$T")
VALID=$(echo "$DBG" | json "print(d.get('data',{}).get('is_valid'))")
if [ "$VALID" != "True" ]; then
  echo "   The token is not valid: $(echo "$DBG" | json "print(d.get('data',{}).get('error',{}).get('message') or d.get('error',{}).get('message'))")"
  echo "   Generate a new one in Meta (Step 1. Try it out > Generate access token) and run this again."
  exit 1
fi
echo "   Token is valid. Expires: $(echo "$DBG" | json "import datetime; e=d['data'].get('expires_at',0); print('never' if not e else datetime.datetime.fromtimestamp(e))")"

WABAS=$(echo "$DBG" | json "print(' '.join(sorted({i for s in d['data'].get('granular_scopes',[]) if s.get('scope') in ('whatsapp_business_management','whatsapp_business_messaging') for i in s.get('target_ids',[])})))")
if [ -z "$WABAS" ]; then
  # Temporary tokens often don't name the account: look through the user's business portfolios.
  for B in $(curl -s -m 20 -H "Authorization: Bearer $T" "$G/me/businesses?fields=id" | json "print(' '.join(b['id'] for b in d.get('data',[])))"); do
    for E in owned_whatsapp_business_accounts client_whatsapp_business_accounts; do
      WABAS="$WABAS $(curl -s -m 20 -H "Authorization: Bearer $T" "$G/$B/$E?fields=id" | json "print(' '.join(w['id'] for w in d.get('data',[])))")"
    done
  done
  WABAS=$(echo $WABAS)
fi
if [ -z "$WABAS" ]; then
  echo "   Couldn't find the WhatsApp Business Account automatically."
  echo "   Find its ID in business.facebook.com/settings > Accounts > WhatsApp accounts (the ID under the name),"
  echo "   (The waba_id or business_id number from the WhatsApp Manager address bar both work.)"
  read -r -p "   Paste it here and press Enter: " IN
  IN=$(echo "$IN" | tr -cd '0-9')
  if [ -z "$IN" ]; then echo "   No ID entered."; exit 1; fi
  # Is it a WhatsApp Business Account? If not, treat it as a business portfolio and list its accounts.
  KIND=$(curl -s -m 20 -H "Authorization: Bearer $T" "$G/$IN?fields=id,name,message_template_namespace" | json "print('waba' if 'message_template_namespace' in d else ('error: '+d['error'].get('message','')) if 'error' in d else 'other')")
  if [ "$KIND" = "waba" ]; then
    WABAS=$IN
  else
    for E in owned_whatsapp_business_accounts client_whatsapp_business_accounts; do
      R=$(curl -s -m 20 -H "Authorization: Bearer $T" "$G/$IN/$E?fields=id,name")
      WABAS="$WABAS $(echo "$R" | json "print(' '.join(w['id'] for w in d.get('data',[])))")"
      ERR=$(echo "$R" | json "print(d.get('error',{}).get('message',''))")
    done
    WABAS=$(echo $WABAS)
    if [ -z "$WABAS" ]; then
      echo "   $IN is not a WhatsApp Business Account, and no WhatsApp accounts could be listed from it."
      [ -n "$ERR" ] && echo "   Meta said: $ERR"
      echo "   Open WhatsApp Manager and copy the number after waba_id= in the address bar, then run this again."
      exit 1
    fi
    echo "   Found WhatsApp Business Account(s) in that portfolio: $WABAS"
  fi
fi

for W in $WABAS; do
  echo
  echo "2) WhatsApp Business Account $W"
  echo "   Phone numbers on this account:"
  curl -s -m 20 -H "Authorization: Bearer $T" "$G/$W/phone_numbers?fields=id,display_phone_number,verified_name" | json "
for p in d.get('data',[]): print('     -', p.get('display_phone_number'), ' phone number ID:', p.get('id'), ' name:', p.get('verified_name'))
if 'error' in d: print('     (could not list:', d['error'].get('message'), ')')"
  echo "   Apps subscribed before: $(curl -s -m 20 -H "Authorization: Bearer $T" "$G/$W/subscribed_apps" | json "print(', '.join(a.get('whatsapp_business_api_data',{}).get('name','?') for a in d.get('data',[])) or 'none')")"
  echo "   Subscribing this account to the app..."
  RES=$(curl -s -m 20 -X POST "$G/$W/subscribed_apps" -H "Authorization: Bearer $T")
  if echo "$RES" | grep -q '"success":true'; then echo "   Done: real messages will now reach the webhook."
  else echo "   Did not work: $(echo "$RES" | json "print(d.get('error',{}).get('message'))")"; fi
  echo "   Apps subscribed now: $(curl -s -m 20 -H "Authorization: Bearer $T" "$G/$W/subscribed_apps" | json "print(', '.join(a.get('whatsapp_business_api_data',{}).get('name','?') for a in d.get('data',[])) or 'none')")"
done
echo
echo "Next: send 'hi' from your phone (a number on the Recipient list) to the test number."
