# Deploy (free): frontend on Vercel, backend on Render (Docker)
Vercel cannot hold WebSocket servers, so the Spring Boot backend runs on a separate host. Only two settings connect them:
`VITE_WS_URL` (frontend, Vercel) and `ALLOWED_ORIGINS` (backend, Render). To change host later, redeploy the Dockerfile elsewhere and update `VITE_WS_URL`.
1. Put the project on GitHub (private repo is fine).
2. Render: New > Blueprint (uses render.yaml) or New > Web Service > Docker, plan Free. Note your URL, e.g. https://strangers-backend.onrender.com
3. Vercel: Add New Project > import the repo. Set **Root Directory = frontend**. Add env var `VITE_WS_URL=wss://<your-render-host>/ws`. Deploy.
4. Render > Environment: set `ALLOWED_ORIGINS=https://<your-project>.vercel.app` (comma-separate extra domains). Save (it redeploys).
5. Open the Vercel URL in two tabs/devices and test everything.
Notes: Render free sleeps when idle (first connection can take about a minute) and has 512 MB RAM, so it is for testing, not 1,000+ users.
Country: backend reads the CF-IPCountry header (when behind a proxy that sets it) or a free GeoLite2 file via GEOIP_DB. If neither exists, no flag is shown.
