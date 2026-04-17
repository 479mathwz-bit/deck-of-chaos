# CAH Online Multiplayer

This is a simple real-time online multiplayer version of your spreadsheet-based party card game.

## Features
- Room codes for private games
- 3+ players
- Host controls for hand size and winning score
- Automatic judge rotation
- Pick 1 and Pick 2 prompts supported
- Score tracking
- Built from your uploaded deck

## Run locally
1. Install Node.js 18+.
2. In a terminal, go into this folder.
3. Run:
   npm install
   npm start
4. Open http://localhost:3000 in your browser.
5. Share that address or deploy the app online.

## Quick deploy options
- Render
- Railway
- Fly.io
- Replit
- A tiny VPS with Node installed

## Notes
- Game rooms are stored in server memory, so restarting the server clears active games.
- The deck was generated from your workbook with 3+ blank prompts removed.
