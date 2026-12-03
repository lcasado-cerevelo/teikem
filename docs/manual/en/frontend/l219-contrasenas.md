# L219 — Passwords: eye, Caps Lock, clear messages, branding and “Forgot your password?”

Screenshots from the Playwright check of 2026-10-25 (`web-app/e2e/lote219-contrasenas.spec.ts`, against the real API; the staff web and the client portal). Exact rules and messages: chapter [25 §7](../25-acceso-seguro.md); decisions: [lote219-decisiones.md](../../../lote219-decisiones.md).

## Staff web: Caps Lock warning and clear message
![Caps Lock](img/l219-web-mayusculas.png)
![Error](img/l219-web-error.png)
The eye (show/hide), “Caps Lock is on.” when typing with Caps Lock on, and, with a wrong password, the message that says what to check.

## Portal: logo at the top, eye, Caps Lock warning and clear message
![Portal Caps Lock](img/l219-portal-mayusculas.png)
![Portal error](img/l219-portal-error.png)
At the top the branding (the company's logo, its name if it did not upload a logo, or Teikem's); under the password, the eye inside the field and the Caps Lock warning; and “Forgot your password?”.

## Recovering the password (portal)
![Forgot](img/l219-portal-olvide.png)
![Link sent](img/l219-portal-enlace-enviado.png)
You type the email; the answer is the same whether or not the email exists (“If the email is registered, we sent you a link…”). (The “development link” only appears on a test API.)

## Choosing the new password: the link is not enough if there is two-step verification
![Asks for code](img/l219-portal-pide-codigo.png)
![Changed](img/l219-portal-cambiada.png)
Whoever has two-step verification sees the “Verification code” field and cannot save without it; with a wrong code nothing changes and the link still works; with a right one the password changes, the old one stops working and the new one works (with its code and the computer confirmed again).
