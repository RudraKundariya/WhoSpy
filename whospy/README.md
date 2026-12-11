# WhoSpy (online)

## 1. Firebase (console.firebase.google.com)
1. Create a project.
2. Build > Realtime Database > Create database. Pick Singapore (closest to India), start in locked mode.
3. In the database's **Rules** tab, replace everything with the contents of `database.rules.json`, then Publish.
4. Build > Authentication > Get started > Sign-in method > turn on **Anonymous**.
5. Project settings > Your apps > Web (</>) > register. Copy the `firebaseConfig`.

## 2. config.js
Replace the placeholder object with yours. Keep the word `export` in front of `const`.
Make sure it has a `databaseURL` line (copy it from the Realtime Database page if missing).

## 3. Vercel
You need Node.js installed. Open a terminal in this folder and run:

    npx vercel --prod

Log in when asked and accept the default answers. No build command is needed.
Or push this folder to GitHub and import it at vercel.com (Framework preset: Other).

## 4. Play
Open your Vercel link, create a room, and invite friends. Test with 3 phones or
3 different browsers first (tabs of one browser count as the same player).

## Good to know
- The host's phone runs the game. If the host closes it, play pauses until they reopen the link.
- The host's phone holds all the roles, so a host who digs into browser tools could peek.
- A tied vote, or everyone skipping, removes nobody and starts a new round.
