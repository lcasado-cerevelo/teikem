using Teikem.Domain.Sales;
using Teikem.Domain.Security;
using Xunit;
using M = Teikem.Domain.Sales.SalesSubmitReauthModes;
using O = Teikem.Domain.Sales.SalesSubmitAuthOutcome;
using R = Teikem.Domain.Sales.SalesSubmitReauthRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 261 — reglas puras de la confirmación del envío del pedido: el modo de la compañía (ALWAYS | WINDOW | TRUSTED_NETWORK), la decisión para un envío (matriz completa de
/// modo × método × sesión verificada × MFA inscrito × red de confianza), lo que se pide para el próximo envío (submit-auth) y la elegibilidad compartida con el inicio de sesión.
/// </summary>
public sealed class SalesSubmitReauthRulesTests
{
    [Theory]
    [InlineData("ALWAYS", M.Always)]
    [InlineData(" window ", M.Window)]
    [InlineData("trusted_network", M.TrustedNetwork)]
    [InlineData("TRUSTED NETWORK", null)]
    [InlineData("NEVER", null)]
    [InlineData("", null)]
    [InlineData(null, null)]
    public void The_mode_is_parsed_strictly(string? text, string? expected) => Assert.Equal(expected, R.ParseMode(text));

    [Fact]
    public void An_unknown_stored_mode_counts_as_always_and_the_messages_are_exact()
    {
        Assert.Equal(M.Always, R.Normalize(null));
        Assert.Equal(M.Always, R.Normalize("RARO"));
        Assert.Equal(M.Window, R.Normalize("WINDOW"));
        Assert.Equal("El modo de confirmación del envío debe ser ALWAYS, WINDOW o TRUSTED_NETWORK.", R.ModeInvalid);
        Assert.Equal("La compañía no permite confirmar el envío con la verificación de la sesión.", R.SessionNotAllowed);
        Assert.Equal(new[] { "BIOMETRIC", "PASSWORD", "SESSION" }, SalesSubmitAuth.All);
        Assert.Equal((SalesSubmitAuth.Session, (string?)null), SalesOrderExtraRules.ParseSubmitAuth(" session "));
    }

    public static IEnumerable<object[]> Matrix()
    {
        foreach (var mode in M.All)
        foreach (var method in SalesSubmitAuth.All)
        foreach (var verified in new[] { false, true })
        foreach (var mfa in new[] { false, true })
        foreach (var trusted in new[] { false, true })
            yield return new object[] { mode, method, verified, mfa, trusted };
    }

    /// <summary>La matriz completa contra la tabla escrita a mano en el diseño del lote (no contra el mismo código).</summary>
    [Theory]
    [MemberData(nameof(Matrix))]
    public void The_decision_for_every_combination(string mode, string method, bool verified, bool mfa, bool trusted)
    {
        O expected;
        if (method == SalesSubmitAuth.Session)
            expected = mode != M.Window ? O.SessionNotAllowed : verified ? O.Accepted : O.StepUpRequired;
        else if (method == SalesSubmitAuth.Biometric)
            expected = verified ? O.Accepted : O.StepUpRequired;   // la huella exige la verificación reciente en cualquier modo (Lote 223)
        else
            expected = mode == M.TrustedNetwork && mfa && trusted ? O.PasswordOnly : O.PasswordAndMfa;   // solo la red de confianza en su modo salta el código
        Assert.Equal(expected, R.Decide(mode, method, verified, mfa, trusted));
    }

    [Theory]
    // modo, sesión verificada, MFA, red → contraseña, código, salta MFA, huella, SESSION
    [InlineData(M.Always, false, true, false, true, true, false, false, false)]
    [InlineData(M.Always, true, true, true, true, true, false, true, false)]          // ALWAYS: verificada o no, contraseña y MFA; la red no cuenta
    [InlineData(M.Always, false, false, false, true, false, false, false, false)]     // sin MFA inscrito, solo la contraseña (como siempre)
    [InlineData(M.Window, false, true, false, true, true, false, false, false)]       // WINDOW, primer envío: contraseña y MFA
    [InlineData(M.Window, true, true, false, false, false, false, true, true)]        // WINDOW, dentro de la ventana: nada (SESSION)
    [InlineData(M.Window, true, true, true, false, false, false, true, true)]
    [InlineData(M.TrustedNetwork, false, true, true, true, false, true, false, false)] // desde la red: solo la contraseña
    [InlineData(M.TrustedNetwork, true, true, false, true, true, false, true, false)]  // fuera de la red: contraseña y MFA (la huella sí, con la verificación)
    [InlineData(M.TrustedNetwork, false, false, true, true, false, false, false, false)] // sin MFA no hay código que saltar
    public void What_to_ask_for_the_next_submission(string mode, bool verified, bool mfa, bool trusted,
        bool password, bool code, bool skips, bool biometric, bool session)
        => Assert.Equal(new SalesSubmitAuthPlan(password, code, skips, biometric, session), R.Plan(mode, verified, mfa, trusted));

    /// <summary>
    /// Lote 271 (pedido de Luis) — con el MFA apagado en la compañía y la membresía (mfaRequired = false), PASSWORD pide solo la contraseña aunque la persona tenga TOTP;
    /// sin TOTP, como siempre (PasswordAndMfa renueva la verificación); SESSION y BIOMETRIC no cambian. La matriz entera contra la regla escrita a mano.
    /// </summary>
    [Theory]
    [MemberData(nameof(Matrix))]
    public void With_the_mfa_off_in_the_company_the_password_goes_alone(string mode, string method, bool verified, bool mfa, bool trusted)
    {
        var expected = method == SalesSubmitAuth.Password
            ? (mfa ? O.PasswordOnly : O.PasswordAndMfa)
            : R.Decide(mode, method, verified, mfa, trusted);
        Assert.Equal(expected, R.Decide(mode, method, verified, mfa, trusted, mfaRequired: false));
        Assert.Equal(R.Decide(mode, method, verified, mfa, trusted), R.Decide(mode, method, verified, mfa, trusted, mfaRequired: true));   // exigido: igual que antes
        var plan = R.Plan(mode, verified, mfa, trusted, mfaRequired: false);
        Assert.False(plan.RequiresMfaCode);
        Assert.Equal(R.Plan(mode, verified, mfa, trusted) with { RequiresMfaCode = false }, plan);
    }

    [Theory]
    // MFA confirmado, exigido → ¿se salta por la política?
    [InlineData(true, false, true)]
    [InlineData(true, true, false)]
    [InlineData(false, false, false)]   // sin TOTP no hay código que saltar
    [InlineData(false, true, false)]
    public void The_policy_skip_only_with_a_confirmed_totp(bool mfa, bool required, bool expected) => Assert.Equal(expected, R.SkipsMfaByPolicy(mfa, required));

    [Fact]
    public void The_verification_window_and_the_latest_verification()
    {
        var at = new DateTime(2026, 12, 9, 12, 0, 0, DateTimeKind.Utc);
        Assert.Equal(at.AddMinutes(15), R.VerifiedUntil(at, 15));
        Assert.Equal(at.AddMinutes(30), R.VerifiedUntil(at, 0));
        Assert.Null(R.VerifiedUntil(null, 30));
        Assert.Equal(at, R.Latest(at, at.AddMinutes(-5)));
        Assert.Equal(at, R.Latest(at.AddMinutes(-5), at));
        Assert.Equal(at, R.Latest(null, at));
        Assert.Equal(at, R.Latest(at, null));
        Assert.Null(R.Latest(null, null));
    }

    [Theory]
    // MFA confirmado, administrador de plataforma, «siempre MFA», app con MFA exigido → ¿la red puede saltar el código?
    [InlineData(true, false, false, false, true)]
    [InlineData(false, false, false, false, false)]   // sin MFA inscrito: se le exige inscribirlo
    [InlineData(true, true, false, false, false)]     // administrador de plataforma
    [InlineData(true, false, true, false, false)]     // marca individual «siempre MFA»
    [InlineData(true, false, false, true, false)]     // app móvil con alguna compañía que exige MFA
    public void The_trusted_network_eligibility_is_the_same_as_the_login(bool mfa, bool platform, bool always, bool driver, bool expected)
        => Assert.Equal(expected, TrustedNetworkRules.MfaSkipEligible(mfa, platform, always, driver));
}
