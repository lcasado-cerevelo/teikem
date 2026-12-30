# Another seller's order, sending without a password on the web and the phone key (screens, Batch 278)

For staff. The rules, the API and the exact error messages are in [18 §36 — Other sellers' orders](../18-ordenes-de-venta.md#36-other-sellers-orders-the-permission-and-the-password-signature-batch-278-2026-12-30), [18 §30](../18-ordenes-de-venta.md#30-confirming-the-order-submission-always-with-the-session-window-or-from-the-preferred-network-batch-261) (sending without a password on the web) and [75 §14 — The phone key](../75-ventas-sin-conexion.md#14-the-phone-key-offline-orders-that-upload-and-are-requested-on-their-own-batch-278-2026-12-30). The screenshots use test data.

## Sales orders › another seller's order

Accounting → Sales → Orders. The notice appears at the top of the order view, of the draft window and of the guided order when the order is another seller's. It does not appear on your own orders.

| Who is looking | Notice | What they can do |
|---|---|---|
| Without `sales.editothers` (by default, the supervisor) | Gray: “This order belongs to {seller}: you can view it but not change it. Only someone allowed to edit other sellers' orders can do this.” | View. There are no edit buttons |
| With `sales.editothers` (by default, the office and the administrator), not signed | Amber: “This order belongs to {seller}. To change it, sign with your password.” and the **Sign** button | Sign and then edit |
| With the permission, already signed | Green: “This order belongs to {seller}. Signature valid until {time}” | Edit until that time |

![Another seller's draft seen by the office: the amber notice with “Sign”](img/l278-web-aviso.png)

![An already requested order of another seller: the notice and “Modify”, which asks for the signature before opening](img/l278-web-ficha.png)

![The supervisor sees the order read-only](img/l278-web-bloqueada.png)

![The green notice with the time until which the signature is valid](img/l278-web-firmada.png)

At 360 px the notice takes the full width and the **Sign** button sits below the text.

![The notice at 360 px](img/l278-web-movil-aviso.png)

## The “Sign to edit {number}” window

It opens when you press **Sign** or, by itself, on saving, requesting, modifying, cancelling, deleting or adding an addition on another seller's order without a valid signature.

1. Type your **password** (the same one you sign in to Teikem with). The field has the eye to show it and is not saved in the browser.
2. If the company requires MFA, type the **code** too.
3. Press **Sign**. The screen carries on with what you were doing; what you typed is not lost.

- The help says: “It is the password you use to sign in to Teikem. The signature lasts a few minutes, only for this order, and is recorded under your name.” The signature is valid for **15 minutes**.
- Without a password: “Sign with your password to edit another seller's order.” With the wrong password: “Incorrect password.” (it counts toward the account lockout).
- **Cancel** or the Escape key close only this window; the draft underneath stays open with what you typed.

![The signature window with the wrong-password error](img/l278-web-firma.png)

![The signature window in the dark theme (screenshot in Spanish)](img/l278-web-firma-oscuro.png)

![The signature window at 360 px](img/l278-web-movil-firma.png)

## Guided order › step 4: “Send order” without a password

Accounting → Sales → **With wizard**. Since Batch 278, **“Send order”** sends the order without opening the password window. Under the summary it says: “Send order” checks stock and credit and reserves. If the order is another seller's, the notice above appears here too.

![Step 4: there is no password window any more](img/l278-web-enviar.png)

![Step 4 of another seller's order, already signed: “Signature valid until 3:22 PM”](img/l278-web-guiado.png)

## Sales order › form: the client's signature

Accounting → Sales → **New order** (or open a draft with the form). When the client requires the name and signature of whoever authorizes the order, the form shows **“Signature of who authorizes *”**: it is drawn with the mouse or a finger and **Clear signature** redoes it. Under the box it says “The signature is required for this client.”. Without the name or the signature, **Request…** warns and does not go on.

![The form with the drawn signature](img/l278-web-clasico.png)

## System › Roles and users › user record: “Phones that sign orders”

System → Roles and users → Users → **Edit**. Requires `admin.users` and the Sales orders module.

- Each phone: its name, **Fingerprint** or **PIN**, “Since {date and time}” and the **Remove** button.
- **Remove** asks to confirm: “Orders that phone uploads offline will no longer arrive signed: the person will have to confirm them with their password or fingerprint, or register the phone again.”
- With no phones: “No registered phones.”
- Phones are not registered here: that is done from the phone.

![The user record with a registered phone](img/l278-web-telefonos.png)

![No registered phones](img/l278-web-telefonos-vacio.png)

![The block at 360 px](img/l278-web-movil-telefonos.png)

## Seller's app › registering the phone

The app offers it after signing in, with signal. It is also in **Profile → “This phone”**.

![The offer: “Register this phone to sign orders”](img/l278-app-oferta.png)

![With fingerprint: only the password](img/l278-app-registro-huella.png)

![Without fingerprint: the password and an app PIN of 4 to 6 digits](img/l278-app-registro-pin.png)

![The same screen in the dark theme](img/l278-app-registro-pin-oscuro.png)

![“Done: this phone now signs your orders.”](img/l278-app-registro-listo.png)

## Seller's app › signing on save and “Pending to send”

On tapping **“Save to send”** the app asks for the fingerprint or the app PIN. The signed order uploads and is requested on its own when there is signal.

![“Sign the order with your PIN”](img/l278-app-pin-firmar.png)

![“Wrong PIN. You have 4 attempt(s) left.”](img/l278-app-pin-incorrecto.png)

![The order already uploaded on its own: “Sent · OV-…”](img/l278-app-pendientes-enviado.png)

![An unsigned order: “Sign 1 order(s) so they upload on their own”](img/l278-app-pendientes-sin-firmar.png)

![The server did not accept the signature: the order stays “Needs confirmation” with the reason](img/l278-app-rechazo-lista.png)

![The order detail: “Confirm and send” or “Register this phone”](img/l278-app-rechazo-hoja.png)

## Seller's app › Profile › “This phone”

![Registered with fingerprint: “Remove registration”](img/l278-app-panel-huella.png)

![Registered with PIN: “Change PIN” and “Remove registration”](img/l278-app-panel-pin.png)

![Not registered: “Register this phone”](img/l278-app-panel-sin-registrar.png)

## What has not been tested

The web screenshots come from the `web-app/e2e/orden-de-otro-vendedor.spec.ts` walkthrough against a test server without email. The app ones come from a visual walkthrough in the browser with a simulated server: **the app has not been tested on a real phone yet** (the registration, the fingerprint, the secure storage and the upload with the app closed).
