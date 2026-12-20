# Strangers (local build)
Needs: JDK 21, Maven (IntelliJ bundles it), Node.js LTS.
## Run in development (two terminals)
1. `mvn spring-boot:run`   (server on http://localhost:8080)
2. `cd frontend && npm install && npm run dev`  then open http://localhost:5173 in two browser tabs.
## Single-app build
`cd frontend && npm run build` (writes into src/main/resources/static), then `mvn spring-boot:run` and open http://localhost:8080
## Settings
Server limits: src/main/resources/application.properties. App name and Twitter/X link: top of frontend/src/App.jsx.
