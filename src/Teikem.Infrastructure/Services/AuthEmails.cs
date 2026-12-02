using System.Net;
using Teikem.Domain.Common;
using Teikem.Domain.Security;

namespace Teikem.Infrastructure.Services;

/// <summary>
/// Mensajes bilingües F2 (docs/plan-mensajes-bilingues.md §6.2-1): asunto y cuerpo de los correos de autenticación en español y en inglés, con el
/// mismo contenido, los mismos enlaces y las mismas vigencias (patrón de <see cref="TrustedNetworkService.BuildEmail"/>). Un correo sale entero en un
/// solo idioma; cuál, lo decide quien lo manda con <c>ILanguageResolver.ForAuthEmailAsync</c> (la persona lo pidió para sí misma → el idioma de su
/// petición; lo disparó otra → el del destinatario). La invitación al portal vive en <c>InvitationEmail</c>. Funciones puras, públicas para probarlas sin correo.
/// </summary>
public static class AuthEmails
{
    /// <summary>¿El código de idioma es inglés? Cualquier otro valor (o ninguno) es español, el idioma por omisión.</summary>
    public static bool IsEnglish(string? lang) => PreferredLanguageRules.Normalize(lang) == PreferredLanguageRules.English;

    private static string H(string? s) => WebUtility.HtmlEncode(s ?? string.Empty);

    private static string Utc(DateTime utc) => utc.ToUniversalTime().ToString("yyyy-MM-dd HH:mm") + " UTC";

    /// <summary>« Ana» o vacío: el nombre va pegado al saludo («Hola Ana:» / «Hello Ana,»).</summary>
    private static string NameSuffix(string? fullName) => string.IsNullOrWhiteSpace(fullName) ? string.Empty : " " + H(fullName.Trim());

    /// <summary>Primer ingreso, paso 1: el código de 6 dígitos para verificar el correo (lo pide la propia persona).</summary>
    public static (string Subject, string Html) VerificationCode(bool english, string? fullName, string code)
    {
        if (english)
            return ("Your Teikem verification code", $"""
                <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px">
                  <h2 style="color:#0B2C66">Verify your email</h2>
                  <p>Hello{NameSuffix(fullName)},</p>
                  <p>Your Teikem verification code is:</p>
                  <p style="font-size:28px;font-weight:bold;letter-spacing:6px">{H(code)}</p>
                  <p>It expires in a few minutes. If you are not signing in to Teikem, ignore this email.</p>
                </div>
                """);
        return ("Su código de verificación de Teikem", $"""
            <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px">
              <h2 style="color:#0B2C66">Verifique su correo</h2>
              <p>Hola{NameSuffix(fullName)}:</p>
              <p>Su código de verificación de Teikem es:</p>
              <p style="font-size:28px;font-weight:bold;letter-spacing:6px">{H(code)}</p>
              <p>Vence en unos minutos. Si usted no está entrando a Teikem, ignore este correo.</p>
            </div>
            """);
    }

    /// <summary>Un administrador reinició la verificación en dos pasos de la persona (lo dispara otra persona: va en el idioma del destinatario).</summary>
    public static (string Subject, string Html) MfaReset(bool english, string? companyName)
    {
        if (english)
            return ("Your Teikem two-step verification was reset", $"""
                <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px">
                  <h2 style="color:#0B2C66">Your two-step verification was reset</h2>
                  <p>An administrator of {(string.IsNullOrWhiteSpace(companyName) ? "your company" : H(companyName))} reset the two-step verification of your Teikem account.</p>
                  <p>The next time you sign in, set it up again with your authenticator app.</p>
                  <p>If you did not ask for this, tell your administrator right away.</p>
                </div>
                """);
        return ("Su verificación en dos pasos de Teikem fue reiniciada", $"""
            <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px">
              <h2 style="color:#0B2C66">Su verificación en dos pasos fue reiniciada</h2>
              <p>Un administrador de {(string.IsNullOrWhiteSpace(companyName) ? "su compañía" : H(companyName))} reinició la verificación en dos pasos de su cuenta de Teikem.</p>
              <p>La próxima vez que entre, configúrela de nuevo con su app de autenticación.</p>
              <p>Si usted no lo pidió, avise de inmediato a su administrador.</p>
            </div>
            """);
    }

    /// <summary>La cuenta se bloqueó unos minutos por intentos fallidos (lo provoca quien intenta entrar: va en el idioma de esa petición).</summary>
    public static (string Subject, string Html) Lockout(bool english, string? greetingName, int minutes, string? ipAddress)
    {
        var hasIp = !string.IsNullOrWhiteSpace(ipAddress);
        if (english)
        {
            var span = minutes == 1 ? "1 minute" : $"{minutes} minutes";
            return ("Your account was temporarily locked",
                $"<p>Hello {H(greetingName)},</p>"
                + $"<p>Your account was locked for <b>{span}</b> because there were several failed attempts to sign in with your password"
                + (hasIp ? $" (from the address {H(ipAddress)})" : "") + ".</p>"
                + "<p>If it was you, wait that long and try again. If it was not you, change your password as soon as you can: someone may be trying passwords on your account.</p>");
        }
        var when = minutes == 1 ? "1 minuto" : $"{minutes} minutos";
        return ("Su cuenta se bloqueó temporalmente",
            $"<p>Hola {H(greetingName)},</p>"
            + $"<p>Su cuenta se bloqueó por <b>{when}</b> porque hubo varios intentos fallidos de entrar con su contraseña"
            + (hasIp ? $" (desde la dirección {H(ipAddress)})" : "") + ".</p>"
            + "<p>Si fue usted, espere ese tiempo y vuelva a intentar. Si no fue usted, cambie su contraseña en cuanto pueda: alguien puede estar probando contraseñas en su cuenta.</p>");
    }

    /// <summary>«Olvidé mi contraseña»: el enlace de un solo uso para elegir una nueva (lo pide la propia persona).</summary>
    public static (string Subject, string Html) PasswordReset(bool english, string? fullName, string link, int minutes)
    {
        if (english)
            return ("Reset your Teikem password", $"""
                <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px">
                  <h2 style="color:#0B2C66">Reset your password</h2>
                  <p>Hello{NameSuffix(fullName)},</p>
                  <p>Someone asked to reset the password of your Teikem account. Use this link to choose a new one:</p>
                  <p><a href="{H(link)}" style="display:inline-block;background:#1F6FE5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Choose a new password</a></p>
                  <p>The link is valid for {minutes} minutes and can be used only once. If you did not ask for this, ignore this email: your password does not change.</p>
                </div>
                """);
        return ("Restablecer su contraseña de Teikem", $"""
            <div style="font-family:Arial,Helvetica,sans-serif;max-width:480px">
              <h2 style="color:#0B2C66">Restablecer su contraseña</h2>
              <p>Hola{NameSuffix(fullName)}:</p>
              <p>Pidieron restablecer la contraseña de su cuenta de Teikem. Use este enlace para elegir una nueva:</p>
              <p><a href="{H(link)}" style="display:inline-block;background:#1F6FE5;color:#fff;padding:12px 20px;border-radius:6px;text-decoration:none">Elegir nueva contraseña</a></p>
              <p>El enlace vale {minutes} minutos y se puede usar una sola vez. Si usted no lo pidió, ignore este correo: su contraseña no cambia.</p>
            </div>
            """);
    }

    /// <summary>
    /// El navegador en el idioma del correo: <see cref="TrustedBrowserRules.Describe"/> da «Chrome en Windows» / «Navegador» (la etiqueta que se guarda y se
    /// ve en pantalla); en inglés, «Chrome on Windows» / «Browser». Los nombres de navegador y sistema no se traducen.
    /// </summary>
    public static string BrowserLabel(string? userAgent, bool english)
    {
        var label = TrustedBrowserRules.Describe(userAgent);
        return english ? label.Replace("Navegador", "Browser").Replace(" en ", " on ") : label;
    }

    /// <summary>
    /// «Confirme esta computadora»: alguien entró con la contraseña desde una computadora que no se reconoce (lo provoca quien intenta entrar: va en el
    /// idioma de esa petición). El navegador se describe en el idioma del correo a partir del User-Agent (la etiqueta guardada está en español).
    /// </summary>
    public static (string Subject, string Html) ConfirmBrowser(bool english, string? greetingName, string? userAgent, string? ipAddress, DateTime utc, string link, int linkHours, int trustedDays)
    {
        var browser = BrowserLabel(userAgent, english);
        if (english)
            return ("Confirm this computer to sign in",
                $"<p>Hello {H(greetingName)},</p>"
                + "<p>Someone signed in with your password from a computer we do not recognize:</p>"
                + $"<ul><li>Browser: <b>{H(browser)}</b></li><li>Address: {(string.IsNullOrWhiteSpace(ipAddress) ? "unknown" : H(ipAddress))}</li><li>Date: {Utc(utc)}</li></ul>"
                + $"<p><b>If it was you</b>, confirm this computer: <a href=\"{H(link)}\">Confirm this computer</a>. The link is valid for {linkHours} hours and can be used only once. Then go back to the sign-in screen and sign in again; this computer will stay saved for {trustedDays} days without use.</p>"
                + "<p><b>If it was not you</b>, do not click: ignore this email and change your password, because someone knows it.</p>");
        return ("Confirme esta computadora para entrar",
            $"<p>Hola {H(greetingName)},</p>"
            + "<p>Alguien entró con su contraseña desde una computadora que no reconocemos:</p>"
            + $"<ul><li>Navegador: <b>{H(browser)}</b></li><li>Dirección: {(string.IsNullOrWhiteSpace(ipAddress) ? "desconocida" : H(ipAddress))}</li><li>Fecha: {Utc(utc)}</li></ul>"
            + $"<p><b>Si fue usted</b>, confirme esta computadora: <a href=\"{H(link)}\">Confirmar esta computadora</a>. El enlace vale {linkHours} horas y se usa una sola vez. Después vuelva a la pantalla de entrada e inicie sesión otra vez; esta computadora quedará guardada por {trustedDays} días sin uso.</p>"
            + "<p><b>Si no fue usted</b>, no haga clic: ignore este correo y cambie su contraseña, porque alguien la conoce.</p>");
    }
}
