using Teikem.Domain.Sales;
using Xunit;
using A = Teikem.Domain.Sales.SalesAuthRules;

namespace Teikem.Tests;

/// <summary>
/// Lote 258 — reglas puras de la autorización de ventas con vencido: caducidad (48 h por omisión, 1 a 720), notas, tope POR AUTORIZACIÓN (sin tope = sin límite; igual
/// al tope pasa), promesa de pago (fecha y monto obligatorios, vigencia, cobertura con lo usado, estado) y destinatarios sin repetir usuarios ni correos.
/// </summary>
public class SalesAuthRulesTests
{
    [Fact]
    public void Expiry_hours_default_to_48_and_go_from_1_to_720()
    {
        var at = new DateTime(2026, 12, 8, 10, 0, 0, DateTimeKind.Utc);
        Assert.Equal(at.AddHours(48), A.ExpiresAt(at, 48));
        Assert.Equal(at.AddHours(72), A.ExpiresAt(at, 72));
        Assert.Equal(at.AddHours(48), A.ExpiresAt(at, 0));   // fuera de rango = las de omisión
        Assert.True(A.ValidExpiryHours(1) && A.ValidExpiryHours(720));
        Assert.False(A.ValidExpiryHours(0) || A.ValidExpiryHours(721));
        Assert.False(A.IsExpired(at.AddHours(48), at.AddHours(47.9)));
        Assert.True(A.IsExpired(at.AddHours(48), at.AddHours(48)));
        Assert.Equal(48, new Teikem.Domain.Tenancy.Tenant().AuthRequestExpiryHours);
    }

    [Fact]
    public void Notes_are_trimmed_optional_and_up_to_500_characters()
    {
        Assert.Equal((null, null), A.NormalizeNote("   "));
        Assert.Equal(("paga el viernes", null), A.NormalizeNote("  paga el viernes "));
        Assert.Equal((null, A.NoteTooLongMessage), A.NormalizeNote(new string('x', 501)));
        Assert.Equal((new string('x', 500), null), A.NormalizeNote(new string('x', 500)));
    }

    [Theory]
    [InlineData(null, true)]
    [InlineData("", true)]
    [InlineData("pending", true)]
    [InlineData("WITHDRAWN", true)]
    [InlineData("OTRO", false)]
    public void The_queue_status_is_validated(string? raw, bool valid) => Assert.Equal(valid, A.ParseStatus(raw).Valid);

    [Fact]
    public void The_limit_is_per_authorization_and_no_limit_means_unlimited()
    {
        Assert.False(A.ExceedsLimit(1_000_000m, null));   // sin tope = sin límite
        Assert.False(A.ExceedsLimit(100m, 100m));          // igual al tope pasa
        Assert.True(A.ExceedsLimit(100.01m, 100m));
        Assert.Equal("El total de la orden (200.00) pasa de su tope de autorización (100.00). Pídale a alguien con un tope mayor.", A.OrderLimitMessage(200m, 100m));
        Assert.Equal("El total de la promesa (500.00) pasa de su tope de autorización (100.00). Pídale a alguien con un tope mayor.", A.PromiseLimitMessage(500m, 100m));
    }

    [Theory]
    [InlineData("0", false)]
    [InlineData("-1", false)]
    [InlineData("0.01", true)]
    [InlineData("10.555", false)]
    [InlineData("100000000", true)]
    [InlineData("100000000.01", false)]
    public void Amounts_are_positive_with_two_decimals(string raw, bool valid)
        => Assert.Equal(valid, A.ValidAmount(decimal.Parse(raw, System.Globalization.CultureInfo.InvariantCulture)));

    [Fact]
    public void A_promise_needs_a_date_and_an_amount()
    {
        var today = new DateOnly(2026, 12, 8);
        Assert.Equal(A.PromiseDateRequiredMessage, A.PromiseDateError(null, today));
        Assert.Equal(A.PromiseDatePastMessage, A.PromiseDateError(today.AddDays(-1), today));
        Assert.Null(A.PromiseDateError(today, today));
        Assert.Null(A.PromiseDateError(today.AddDays(365), today));
        Assert.Equal(A.PromiseDateTooFarMessage, A.PromiseDateError(today.AddDays(366), today));
        Assert.Equal(A.PromiseAmountRequiredMessage, A.PromiseAmountError(null));
        Assert.Equal(A.PromiseAmountInvalidMessage, A.PromiseAmountError(0m));
        Assert.Null(A.PromiseAmountError(250m));
    }

    [Fact]
    public void A_promise_covers_an_order_while_current_and_within_its_amount()
    {
        var today = new DateOnly(2026, 12, 8);
        Assert.True(A.Covers(true, null, today, 100m, 30m, today, 70m));          // justo el monto
        Assert.False(A.Covers(true, null, today, 100m, 30m, today, 70.01m));      // pasa del monto
        Assert.False(A.Covers(true, null, today.AddDays(-1), 100m, 0m, today, 1m));   // venció
        Assert.False(A.Covers(true, DateTime.UtcNow, today.AddDays(5), 100m, 0m, today, 1m));   // revocada
        Assert.False(A.Covers(false, null, today.AddDays(5), 100m, 0m, today, 1m));   // dada de baja
        Assert.Equal(0m, A.Remaining(100m, 120m));
        Assert.Equal(SalesAuthCodes.PromiseActive, A.PromiseStatus(null, null, today, today));
        Assert.Equal(SalesAuthCodes.PromiseExpired, A.PromiseStatus(null, null, today.AddDays(-1), today));
        Assert.Equal(SalesAuthCodes.PromiseRevoked, A.PromiseStatus(DateTime.UtcNow, today, today.AddDays(3), today));
        // cerrada (al reemplazarla) cuando ya había vencido: sigue siendo vencida
        Assert.Equal(SalesAuthCodes.PromiseExpired, A.PromiseStatus(DateTime.UtcNow, today, today.AddDays(-2), today));
    }

    [Fact]
    public void The_history_comments_and_the_limit_message_have_their_english_version()
    {
        var l = new Teikem.Infrastructure.Localization.MessageLocalizer();
        string F(string format, params object[] args) => string.Format(System.Globalization.CultureInfo.InvariantCulture, format, args);
        Assert.Equal("Overdue authorized by Luis (requested by Ana; overdue 500.00, the oldest invoice is 40 days past due) — paga el viernes",
            l.Localize(F(A.ApprovedCommentWithNoteFormat, "Luis", "Ana", "500.00", "40", "paga el viernes"), "en"));
        Assert.Equal("Authorized by the payment promise from Luis (until 2026-12-13; used 40.00 of 100.00)",
            l.Localize(F(A.PromiseCommentFormat, "Luis", "2026-12-13", "40.00", "100.00"), "en"));
        Assert.Equal("The order total (200.00) exceeds your authorization limit (100.00). Ask someone with a higher limit.", l.Localize(A.OrderLimitMessage(200m, 100m), "en"));
        // el del Lote 257 no se confunde con el de la solicitud autorizada
        Assert.Equal("Overdue authorized by Luis (overdue 500.00, the oldest invoice is 40 days past due)",
            l.Localize(F(ReceivableRules.OverrideCommentFormat, "Luis", "500.00", "40"), "en"));
    }

    [Fact]
    public void Recipients_do_not_repeat_users_nor_emails()
    {
        var list = A.DistinctRecipients(new[]
        {
            new SalesAuthRecipient(1, "ana@x.com"),
            new SalesAuthRecipient(2, "luis@x.com"),
            new SalesAuthRecipient(1, "ana@x.com"),         // el mismo usuario en los dos grupos
            new SalesAuthRecipient(3, "  ANA@X.COM "),      // otro usuario con el mismo correo (mayúsculas y espacios)
            new SalesAuthRecipient(4, null),                 // sin correo: solo campana
            new SalesAuthRecipient(5, ""),
        });
        Assert.Equal(new[] { 1, 2, 4, 5 }, list.Select(r => r.UserId));
        Assert.Equal("ana@x.com", A.EmailKey(" Ana@X.com "));
        Assert.Null(A.EmailKey("  "));
    }
}
