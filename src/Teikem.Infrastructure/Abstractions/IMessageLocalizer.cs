using Teikem.Infrastructure.Exceptions;

namespace Teikem.Infrastructure.Abstractions;

/// <summary>
/// Plan de mensajes bilingües (F1): traduce al idioma de la pantalla lo que el servidor le dice al usuario. El texto en español
/// del código es la llave del diccionario (Localization/en/*.json). Con un idioma distinto de 'en' devuelve el texto tal cual;
/// sin traducción devuelve el español: nunca falla ni devuelve vacío. Singleton y seguro para hilos.
/// </summary>
public interface IMessageLocalizer
{
    /// <summary>Traduce un texto final en español (frase exacta o, si no, por coincidencia inversa con las plantillas).</summary>
    string Localize(string message, string lang);

    /// <summary>Traduce el mensaje de una excepción de dominio; usa la plantilla capturada (cadena interpolada) si la hay.</summary>
    string Localize(TeikemException ex, string lang);

    /// <summary>Llaves (plantillas en español) del diccionario cargado.</summary>
    IReadOnlyCollection<string> Keys { get; }

    /// <summary>¿La plantilla (o frase) en español tiene versión en inglés? Lo usa la prueba de cobertura.</summary>
    bool HasTranslation(string template);
}
