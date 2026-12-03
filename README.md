# Mao online (web in Catalan)

## Run it on your computer
1. Install Node.js 18 or newer (https://nodejs.org).
2. In this folder run: `node server.js`
3. Open http://localhost:3000. For more players, use other tabs with different names.

## Put it online (Render)
1. Create a GitHub repository and upload the contents of this folder.
2. On https://render.com choose New > Web Service and pick the repository.
3. Build command: `npm install`. Start command: `node server.js`. Instance type: Free.
4. Share the address with your friends.

## Files
- `server.js`: rules of the table, rooms, undo, and what each player can see
- `public/index.html`: page structure and Catalan text
- `public/app.js`: screen drawing, drag and drop (some Catalan text too)
- `public/cards.js`: card drawings
- `public/style.css`: look

## Easy changes
`START_CARDS` and `KEEP_CARDS` are at the top of `server.js`.

## Good to know
- Games live in memory: a server restart or sleep erases them.
- To get your seat back, use the same browser, room code and name.
