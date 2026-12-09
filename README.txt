AB ARCADE - SETUP

FILES
- index.html: website structure
- style.css: design and AB watermark
- app.js: Supabase login, profiles, friends and mini-games
- supabase.sql: database tables, security policies and coin reward function
- netlify.toml: Netlify publish settings

1. SUPABASE
- Create a Supabase project.
- Open SQL Editor -> New query.
- Paste all of supabase.sql and click Run.
- Open Project Settings -> API.
- Copy Project URL and anon/public key (NOT service_role).
- In app.js replace YOUR_SUPABASE_PROJECT_URL and YOUR_SUPABASE_ANON_PUBLIC_KEY.

2. AUTH SETTINGS
- In Supabase -> Authentication -> URL Configuration, set your Netlify URL as Site URL.
- Add your Netlify URL to Redirect URLs.
- For a quick school demo, email confirmation can be turned off in Authentication settings, but keeping it on is safer. If it is on, users must confirm their email before logging in.

3. JSONBIN
- This starter saves accounts, usernames, friend requests and coins in Supabase because those need access controls and safe updates.
- Use JSONBin only for non-private public configuration such as a public game list or announcements.
- NEVER put a JSONBin secret/master key or Supabase service_role key in app.js or any browser code. A visitor can inspect it.
- If you later want JSONBin writes, put the secret in a Netlify serverless function environment variable and call that function from the browser.

4. GITHUB + NETLIFY
- Create a GitHub repository and upload all these files to its root.
- In Netlify choose Add new site -> Import an existing project and connect the repository.
- Build command: leave blank.
- Publish directory: .
- Deploy. Open the Netlify URL.

5. TEST
- Create two test accounts using two email addresses you can access.
- Search the second username from the first account and send a request.
- Log in to the second account and accept it.
- Play the mini-games to test the capped coin reward.

NOTES
- Usernames are public so players can find each other. Do not use real full names.
- This is a starter version. Coin rewards are capped server-side, but competitive multiplayer games need their own server-side game logic to prevent cheating.
- Only use the school PCs and websites in ways allowed by your school.


6. AB EXCHANGE UPGRADE
- Open Supabase Dashboard -> SQL Editor -> New query.
- Paste the NEW AB EXCHANGE upgrade section at the bottom of supabase.sql (or run the complete updated supabase.sql if you prefer).
- Click Run. This adds player inventory and secure purchase/equip functions.
- Upload the updated index.html, app.js, style.css and supabase.sql to the root of your existing GitHub repository.
- Netlify should redeploy automatically.
- Sign in, open AB EXCHANGE, and try the shop. Items can be bought only with earned AB Coins.
- Purchases and equipment are checked by Supabase; do not add service_role keys to browser files.
