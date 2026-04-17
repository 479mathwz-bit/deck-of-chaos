# Deploy Deck of Chaos on Render

This package is ready for Render.

## 1) Put the folder on GitHub
Create a new GitHub repository and upload all files from this folder.

## 2) Deploy on Render
1. Sign in to Render.
2. Click **New** -> **Web Service**.
3. Connect your GitHub account and choose the repo.
4. Render should detect Node automatically.
5. Use these settings if Render asks:
   - **Build Command:** `npm install`
   - **Start Command:** `npm start`
6. Click **Create Web Service**.

## 3) Open your live link
Render will give you a URL like:
`https://your-app-name.onrender.com`

Share that link with players.

## Notes
- Active rooms reset whenever the server restarts.
- Free hosting can sleep after inactivity, so the first load may take a little longer.
