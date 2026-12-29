# MMK Enterprises — account migration handoff

Checkpoint: 2026-12-29. The storefront project is already in this repository; this handoff does not alter production code, deployments or data.

## Current source

- Website: https://mmkenterprises.in
- Repository: https://github.com/mmkhyd48-png/Mmk
- Main checkpoint: `74bfa9e2b790a94bc3bae3b611872343abb60292`.
- README describes the architectural electrical storefront, 3D showroom, switch plate configurator, role-based store manager and A4 Quotation Studio. Current package.json specifies Vinext-related tooling, Next/React, Three, Drizzle, Netlify and Wrangler; read the actual code and README for build details. README's reported tests are historical, not proof of a new run.
- Preserve existing site functionality and brand appearance. Keep production main/deployment unchanged unless authorized.

## Mobile application goal

Create or refine a polished Android APK for MMK Enterprises and investigate iOS support. The previously referenced app repository is https://github.com/LuciferMorningStar733/mmk-enterprises (the connected GitHub account has read-only access; do not claim a write). Reconnect an account with authorization to make changes there, and inspect actual build status before making claims.

The maintainer wants an in-app AI assistant that can work locally without dependence on a ChatGPT subscription, and prefers free development/build workflows. Verify local model capability and hardware requirements before selecting an architecture. Keep credentials and live store/customer data out of public Git history.

## Other owner projects

- [Aura MP](https://github.com/mmkhyd48-png/Aura-mp/tree/native/gameplay-controller) — mobile gameplay and multiplayer development, with verified IPA and source checkpoint.
- [JARVIS assistant continuity](https://github.com/mmkhyd48-png/Aura-mp/blob/native/gameplay-controller/JARVIS_TRANSFER.md).
- [Creative project continuity](https://github.com/mmkhyd48-png/Aura-mp/blob/native/gameplay-controller/CREATIVE_PROJECT_HANDOFF.md).

Account migration cannot automatically transfer deploy credentials, environment variables, databases, cloud connections or private files. Reconnect those via authorized access when needed. No secrets or customer records are included in this handoff.
