# Sidebar Live Interaction Certification

The ordinary interaction gate is split into two intentionally separate parts.

`npm run audit:ui-interactions` is deterministic and browser-independent. It verifies the source, template, focus, recovery, permission-safe dock, Calendar restore, response-surface, and World-workflow contracts without opening another browser.

The authoritative live pass uses the already-connected Foundry sidebar clients:

1. Connect one client as Gamemaster and one as Player2.
2. Set both to the required certification viewport before testing responsive behavior.
3. Verify identity and permissions before any state-changing scenario.
4. Exercise normal pointer and keyboard selection, focus restoration, dock/hotbar controls, Calendar close/reopen, response recovery, and submit-once behavior.
5. Exercise the current feature-specific GM and Player workflows in both themes where required.
6. Stop at the first product defect, correct it, add regression coverage, rebuild, and repeat the affected scenario.
7. Record the pre-reload rendered fingerprint for each client.
8. Reload both clients only after all other scenarios and repository gates pass.
9. Confirm each client exactly matches its own pre-reload fingerprint and that shared permission-filtered state agrees.
10. Confirm no new Witch Iron console error, duplicate record, or unauthorized control appears.

`npm run audit:ui-interactions:standalone` retains the older isolated Chrome evidence collector for an explicitly requested evidence package. It creates its own GM and Player sessions and therefore must run without other certification clients competing for those identities. It is optional for ordinary sidebar certification and is not run by the default repository gate.
