import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { keycloakify } from "keycloakify/vite-plugin";

// https://vitejs.dev/config/
export default defineConfig({
    plugins: [
        react(),
        // Compiles src/login/main.css, which imports the portals' design tokens
        // (src/theme/tokens.css of BDI Core's core-ui package) instead of keeping a copy of them.
        tailwindcss(),
        keycloakify({
            // Two login themes in one jar (ADR-00033): the Participant Realm keeps the original
            // name, the Admin Realm selects "asr-admin". Template.tsx tells them apart by
            // kcContext.themeName, so a demo shows at a glance which portal is signing in.
            themeName: ["keycloakify-starter", "asr-admin"],
            accountThemeImplementation: "none",
            keycloakVersion: "26.8.2"
        })
    ]
});
