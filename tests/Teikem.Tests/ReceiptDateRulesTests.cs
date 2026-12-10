using Teikem.Domain.Common;
using Teikem.Domain.Wms;
using Xunit;

namespace Teikem.Tests;

/// <summary>
/// Lote 269 — reglas puras de la fecha del documento del recibo (ReceiptDateRules) y de la orden de compra (PurchaseOrderRules): futura 400, tope de 365 días 400,
/// límite de la compañía con y sin permiso 422 (medido desde el día de captura recortado a 7 días), instante efectivo 23:59:59 de America/Puerto_Rico, hoy = ahora,
/// corrida viva que cubre el día y los mensajes exactos que citan el manual y la FAQ.
/// </summary>
public sealed class ReceiptDateRulesTests
{
    private static readonly TimeZoneInfo Pr = LocalDay.DefaultZone;
    // 2026-12-10 15:00 UTC = 11:00 en Puerto Rico
    private static readonly DateTime Now = new(2026, 12, 10, 15, 0, 0, DateTimeKind.Utc);
    private static readonly DateOnly Today = new(2026, 12, 10);

    [Fact]
    public void Future_is_400_with_today_in_the_message()
    {
        var e = ReceiptDateRules.Validate(Today.AddDays(1), Today, Today, 7, canBackdate: true);
        Assert.NotNull(e);
        Assert.False(e!.Unprocessable);
        Assert.Equal("La fecha de recepción no puede ser posterior a hoy (2026-12-10).", e.Message);
    }

    [Fact]
    public void More_than_365_days_is_400_even_with_the_permission()
    {
        Assert.Null(ReceiptDateRules.Validate(Today.AddDays(-365), Today, Today, 7, canBackdate: true));
        var e = ReceiptDateRules.Validate(Today.AddDays(-366), Today, Today, 7, canBackdate: true);
        Assert.Equal(new ReceiptDateError(ReceiptDateRules.TooOld, false), e);
        Assert.Equal("La fecha de recepción no puede ser de hace más de 365 días.", ReceiptDateRules.TooOld);
    }

    [Fact]
    public void Beyond_the_company_limit_is_422_without_the_permission_and_passes_with_it()
    {
        Assert.Null(ReceiptDateRules.Validate(Today.AddDays(-7), Today, Today, 7, canBackdate: false));
        var e = ReceiptDateRules.Validate(Today.AddDays(-8), Today, Today, 7, canBackdate: false);
        Assert.NotNull(e);
        Assert.True(e!.Unprocessable);
        Assert.Equal("La compañía permite registrar recibos de hasta 7 días atrás (desde el 2026-12-03). Para una fecha anterior, pídaselo a quien tenga el permiso «Recibir con fecha anterior al límite».", e.Message);
        Assert.Null(ReceiptDateRules.Validate(Today.AddDays(-8), Today, Today, 7, canBackdate: true));
        // N = 0: solo hoy
        Assert.True(ReceiptDateRules.Validate(Today.AddDays(-1), Today, Today, 0, canBackdate: false)!.Unprocessable);
        Assert.Null(ReceiptDateRules.Validate(Today, Today, Today, 0, canBackdate: false));
    }

    [Fact]
    public void The_limit_is_measured_from_the_capture_day_clamped_to_seven_days()
    {
        // capturado sin señal hace 2 días: el límite de 7 se mide desde ese día
        var captured = Now.AddDays(-2);
        Assert.Equal(Today.AddDays(-2), ReceiptDateRules.CaptureDay(Now, captured, Pr));
        Assert.Null(ReceiptDateRules.Validate(Today.AddDays(-9), Today, ReceiptDateRules.CaptureDay(Now, captured, Pr), 7, false));
        // capturado hace 30 días: se recorta a 7
        Assert.Equal(Now.AddDays(-7), ReceiptDateRules.ClampCapture(Now, Now.AddDays(-30)));
        Assert.Equal(Today.AddDays(-7), ReceiptDateRules.CaptureDay(Now, Now.AddDays(-30), Pr));
        // un aparato adelantado no gana días; sin dato = ahora
        Assert.Equal(Now, ReceiptDateRules.ClampCapture(Now, Now.AddDays(3)));
        Assert.Equal(Now, ReceiptDateRules.ClampCapture(Now, null));
        // la regla de futura sigue contra hoy aunque el aparato diga otra cosa
        Assert.False(ReceiptDateRules.Validate(Today.AddDays(1), Today, Today.AddDays(-2), 7, false)!.Unprocessable);
    }

    [Fact]
    public void Effective_instant_is_23_59_59_of_the_company_for_an_earlier_day_and_now_for_today()
    {
        var yesterday = Today.AddDays(-1);
        var instant = ReceiptDateRules.EffectiveInstant(yesterday, Today, Now, Pr);
        Assert.Equal(new DateTime(2026, 12, 10, 3, 59, 59, DateTimeKind.Utc), instant);   // 23:59:59 del 9 en Puerto Rico (UTC−4)
        Assert.Equal(yesterday, LocalDay.DayOf(instant, Pr));
        Assert.True(instant < LocalDay.StartOfDayUtc(Today, Pr));   // antes de todo lo de hoy (FIFO)
        Assert.Equal(Now, ReceiptDateRules.EffectiveInstant(Today, Today, Now, Pr));
        Assert.True(ReceiptDateRules.IsBackdated(yesterday, Today));
        Assert.False(ReceiptDateRules.IsBackdated(Today, Today));
    }

    [Fact]
    public void A_live_run_covers_the_day_and_a_cancelled_one_does_not()
    {
        var d = Today.AddDays(-1);
        Assert.True(ReceiptDateRules.RunCovers(d, d, d, "GENERATED"));
        Assert.True(ReceiptDateRules.RunCovers(d, d.AddDays(-5), d.AddDays(5), "EXPORTED"));
        Assert.False(ReceiptDateRules.RunCovers(d, d, d, "CANCELLED"));
        Assert.False(ReceiptDateRules.RunCovers(d, d.AddDays(1), d.AddDays(2), "ACCEPTED"));
        Assert.Equal("La fecha 2026-12-09 cae en la contabilización de compras CMP-00001 (2026-12-01 a 2026-12-09), que está aceptada. Use una fecha posterior o cancele esa corrida.",
            ReceiptDateRules.InClosedRun(d, "CMP-00001", new DateOnly(2026, 12, 1), d, "ACCEPTED"));
        Assert.Contains("que está generada.", ReceiptDateRules.InClosedRun(d, "CMP-1", d, d, "GENERATED"));
        Assert.Contains("que está exportada.", ReceiptDateRules.InClosedRun(d, "CMP-1", d, d, "EXPORTED"));
    }

    [Fact]
    public void Company_setting_messages_and_purchase_order_date()
    {
        Assert.Null(ReceiptDateRules.BackdateDaysError(0));
        Assert.Null(ReceiptDateRules.BackdateDaysError(365));
        Assert.Equal("Los días hacia atrás para registrar recibos deben estar entre 0 y 365.", ReceiptDateRules.BackdateDaysError(-1));
        Assert.Equal(ReceiptDateRules.BackdateDaysInvalid, ReceiptDateRules.BackdateDaysError(366));
        Assert.Equal("Fecha de recepción 2026-12-09; registrado el 2026-12-10", ReceiptDateRules.ConfirmNote(Today.AddDays(-1), Today));
        Assert.Equal("El recibo ya tiene tandas confirmadas: la fecha de recepción ya no se puede cambiar.", ReceiptDateRules.BatchesFixed);
        Assert.True(PurchaseOrderRules.OrderDateIsFuture(Today.AddDays(1), Today));
        Assert.False(PurchaseOrderRules.OrderDateIsFuture(Today, Today));
        Assert.Equal("La fecha de la orden no puede ser posterior a hoy.", PurchaseOrderRules.OrderDateInFuture);
        Assert.Equal("La orden de compra PO-00007 ya está marcada como en QuickBooks: su fecha ya no se cambia aquí. Quítele la marca, cambie la fecha y vuelva a pasarla.",
            PurchaseOrderRules.OrderDateInQuickBooks("PO-00007"));
    }
}
