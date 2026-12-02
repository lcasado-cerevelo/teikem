namespace Teikem.Infrastructure.Services;

/// <summary>
/// Nombre legible (en español, llave del diccionario de mensajes) del tipo de entidad dueña de un contacto, un archivo o un campo
/// personalizado, para el mensaje «{entidad} '{id}' no encontrado.»: antes salía el código técnico («CLIENT '12' no encontrado.»)
/// y no se podía traducir. Un tipo sin nombre propio se llama «Registro».
/// </summary>
public static class OwnerEntityLabels
{
    public static string For(string entityType) => entityType switch
    {
        "CLIENT" => "Cliente",
        "CLIENT_CONTACT" => "Contacto",
        "LOCATION" => "Ubicación",
        "TRANSPORT_ORDER" => "Envío",
        "TRIP" => "Viaje",
        "WAREHOUSE" => "Almacén",
        "PRODUCT" => "Producto",
        _ => "Registro",
    };
}
