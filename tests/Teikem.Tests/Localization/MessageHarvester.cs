using System.Text;
using System.Text.RegularExpressions;
using Microsoft.CodeAnalysis;
using Microsoft.CodeAnalysis.CSharp;
using Microsoft.CodeAnalysis.CSharp.Syntax;

namespace Teikem.Tests.Localization;

/// <summary>Lugar del código donde vive el texto (o donde se lanza la excepción): archivo relativo a la raíz del repo y línea (1..n).</summary>
public sealed record MessageOrigin(string File, int Line)
{
    public override string ToString() => $"{File}:{Line}";
}

/// <summary>
/// Plantilla de mensaje al usuario cosechada del código. <see cref="Kind"/>: <c>message</c> (mensaje de una excepción de dominio),
/// <c>entity</c> (entidad de <c>NotFoundException</c>, se traduce aparte), <c>api</c> (middleware y políticas fuera de excepciones)
/// o <c>member</c> (constante, propiedad o método de mensajes que ningún <c>throw</c> usa directamente).
/// </summary>
public sealed record HarvestedMessage(string Template, string Kind, string Module, IReadOnlyList<MessageOrigin> Origins);

/// <summary>Texto encontrado que no se considera mensaje al usuario, con el motivo (filtro) por el que se descartó.</summary>
public sealed record DiscardedTemplate(string Template, string Kind, string Reason, IReadOnlyList<MessageOrigin> Origins);

public enum SiteResolution
{
    /// <summary>Todas las ramas del mensaje dieron plantilla.</summary>
    Resolved,
    /// <summary>Alguna rama dio plantilla y otra no se pudo resolver.</summary>
    Partial,
    /// <summary>El mensaje es el de otra excepción o de un sistema externo (<c>ex.Message</c>): se cosecha en su origen, no aquí.</summary>
    Passthrough,
    /// <summary>No se obtuvo ninguna plantilla.</summary>
    Unresolved,
}

/// <summary>Un sitio donde se construye una excepción de dominio (<c>new XException(…)</c>) o un cuerpo de error del middleware.</summary>
public sealed record MessageSite(
    MessageOrigin Origin, string Module, string ExceptionType, bool IsThrow, string Argument,
    SiteResolution Resolution, IReadOnlyList<string> Templates, IReadOnlyList<string> Problems);

public sealed record HarvestReport(
    IReadOnlyList<HarvestedMessage> Messages,
    IReadOnlyList<DiscardedTemplate> Discarded,
    IReadOnlyList<MessageSite> Sites);

/// <summary>
/// Plan de mensajes bilingües (secciones 4.3 y 5): cosechador de TODAS las plantillas de mensaje al usuario del código de
/// <c>src/</c>, leído con el árbol SINTÁCTICO de Roslyn (sin compilar ni modelo semántico). Herramienta de prueba: no va en el API.
/// <para>Qué cosecha:</para>
/// <list type="number">
/// <item>(a) El mensaje de cada <c>new XException(…)</c> de dominio (Validation, NotFound, Conflict, StatusRule, Forbidden,
/// Unauthorized, PayloadTooLarge, UnsupportedMedia, RateLimited y las subclases propias de <c>TeikemException</c>): literal, cadena
/// interpolada, concatenación, <c>string.Format(constante, …)</c>, ternario, <c>??</c>, <c>switch</c>. De NotFound, la entidad
/// (<c>what</c>) y su plantilla genérica. De Validation, los tres constructores, incluido el diccionario de errores por campo.</item>
/// <item>(b) Cuando el mensaje es una REFERENCIA (constante, propiedad, método, variable local, <c>out var</c>, patrón
/// <c>is { } e</c>, tupla, parámetro de un ayudante), se resuelve por nombre (Clase.Miembro, alias de <c>using</c>,
/// <c>using static</c>, clases contenedoras y base) y se cosecha el cuerpo; un parámetro que es el mensaje completo se resuelve en
/// cada llamada al ayudante. Además se cosecha cada miembro de texto cuyo nombre contenga <c>Message</c>/<c>Msg</c> o que viva en
/// una clase <c>*Rules</c>, <c>*Messages</c> o <c>*Texts</c>, aunque ningún <c>throw</c> lo use.</item>
/// <item>(c) Los cuerpos de error del middleware y las políticas del API (<c>title = …</c>, <c>detail = …</c>).</item>
/// <item>(d) Mensajes a la pantalla que no son excepciones (<see cref="MessageSinks"/>): el motivo de <c>NotificationContent.Skip(…)</c>,
/// el de <c>SendOutcome.Skipped/Failed(…)</c> y el <c>Message</c> de <c>new ScanDecision(…)</c>, en cualquier archivo, con la misma
/// resolución de referencias que las excepciones. Sus sitios salen en el reporte con tipo <c>sink:…</c>.</item>
/// </list>
/// <para>Regla de plantilla (la MISMA que <c>MessageHandler</c>): cada hueco de la cadena interpolada es <c>{0}</c>, <c>{1}</c>…
/// en orden; el formato y la alineación (<c>{x:N2}</c>, <c>{x,8}</c>) quedan fuera; las llaves literales se escapan (<c>{{</c>).
/// Una plantilla SIN marcadores es el texto exacto (sin escapar llaves), como <c>MessageHandler</c> cuando no hay valores. En una
/// concatenación cada parte no constante es un hueco; en <c>string.Format</c> se conservan los índices del formato (sin
/// alineación ni formato).</para>
/// <para>Filtros (ver <see cref="Classify"/>): se descarta lo vacío, lo que solo trae valores (<c>"{0}: {1}"</c>) y lo que no
/// tiene letras españolas ni palabras de 4 letras o más. Filtro técnico (a todo, también a mensajes y entidades: un código como
/// <c>CLIENT</c> no es una frase que traducir): códigos de una sola palabra (snake_case, camelCase, minúsculas, MAYÚSCULAS, con
/// dígitos, puntos, barras o dos puntos), SQL, URL y rutas, formatos de fecha o número, expresiones regulares, JSON, tipos MIME,
/// correos y texto en inglés (sin letras ni palabras españolas y con palabras inglesas comunes: es la otra mitad de algo que ya es
/// bilingüe).</para>
/// </summary>
public sealed class MessageHarvester
{
    /// <summary>Excepciones de dominio con mensaje; las subclases propias de TeikemException se descubren del código.</summary>
    private static readonly string[] BuiltInExceptions =
    {
        "ValidationException", "NotFoundException", "ConflictException", "StatusRuleException", "ForbiddenException",
        "UnauthorizedException", "PayloadTooLargeException", "UnsupportedMediaException", "RateLimitedException",
        "ModuleDisabledException", "StepUpRequiredException",
    };

    /// <summary>Plantillas de NotFoundException si el código no trae la clase NotFoundTemplates.</summary>
    private static readonly string[] FallbackNotFoundTemplates =
        { "{0} '{1}' no encontrado.", "{0} '{1}' no encontrada.", "{0} no encontrado.", "{0} no encontrada." };

    /// <summary>
    /// Sitios de mensaje que NO son excepciones pero cuyo texto llega a la pantalla (los «sitios parciales» de F1): el motivo de
    /// omisión de un aviso (<c>NotificationContent.Skip(razón)</c> o <c>SkipReason:</c>), el resultado de un canal en «Enviar prueba»
    /// (<c>SendOutcome.Skipped/Failed(motivo)</c>) y el mensaje de la estación de escaneo Outbound (<c>new ScanDecision(…, Message, …)</c>,
    /// que viaja en <c>OutboundScanResultDto.Message</c> y en el 422 de <c>ReappearedOrderService</c>). F3 (G1): también el motivo de un destinatario del
    /// evento que no dejó a nadie (<c>NotificationContextResolution.Empty(razón)</c>), que el Registro de avisos muestra traducido.
    /// <para><c>Factory</c> = método estático de la fábrica (null = el constructor); <c>Parameter</c> = parámetro que lleva el mensaje.
    /// La posición se lee del código (constructor primario, constructor explícito o firma de la fábrica). Las creaciones que viven
    /// DENTRO de una fábrica declarada aquí no son sitios propios: su texto llega por las llamadas a la fábrica.</para>
    /// <para>Además, leer <c>x.Parameter</c> de un objeto de ese tipo (<c>content?.SkipReason</c>, <c>decision.Message</c>) se resuelve
    /// con todos los mensajes de los sitios del tipo (ver <see cref="SinkTemplates"/>).</para>
    /// </summary>
    public static readonly (string Type, string? Factory, string Parameter)[] MessageSinks =
    {
        ("NotificationContent", "Skip", "reason"),
        ("NotificationContent", null, "SkipReason"),
        ("SendOutcome", "Skipped", "why"),
        ("SendOutcome", "Failed", "why"),
        ("SendOutcome", null, "Message"),
        ("ScanDecision", null, "Message"),
        // Mensajes bilingües F3 (G1): el motivo de un destinatario del evento que no resolvió (fila SKIPPED del Registro de avisos)
        ("NotificationContextResolution", "Empty", "reason"),
        ("NotificationContextResolution", null, "EmptyReason"),
    };

    private const int MaxDepth = 14;
    private const int MaxTemplates = 200;

    private readonly List<SourceFile> _files = new();
    private readonly Dictionary<SyntaxTree, SourceFile> _byTree = new();
    private readonly Dictionary<(string Type, string Member), List<SyntaxNode>> _members = new();
    private readonly Dictionary<string, List<SyntaxNode>> _membersByName = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<TypeDeclarationSyntax>> _types = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<InvocationExpressionSyntax>> _invocations = new(StringComparer.Ordinal);
    private readonly HashSet<string> _exceptionTypes = new(StringComparer.Ordinal);
    private readonly Dictionary<string, List<BaseObjectCreationExpressionSyntax>> _creations = new(StringComparer.Ordinal);
    private readonly Dictionary<(SyntaxNode, bool, bool), Eval> _memo = new();

    private sealed record SourceFile(string Path, SyntaxTree Tree, CompilationUnitSyntax Root, Dictionary<string, string> Aliases, List<string> StaticUsings);

    private MessageHarvester(IEnumerable<(string Path, string Code)> sources)
    {
        var options = new CSharpParseOptions(LanguageVersion.Latest);
        foreach (var (path, code) in sources)
        {
            var tree = CSharpSyntaxTree.ParseText(code, options, path);
            var root = tree.GetCompilationUnitRoot();
            var aliases = new Dictionary<string, string>(StringComparer.Ordinal);
            var statics = new List<string>();
            foreach (var u in root.DescendantNodes(n => n is CompilationUnitSyntax or BaseNamespaceDeclarationSyntax).OfType<UsingDirectiveSyntax>())
            {
                var target = u.Name is null ? null : LastName(u.Name);
                if (target is null) continue;
                if (u.Alias is not null) aliases[u.Alias.Name.Identifier.ValueText] = target;
                else if (u.StaticKeyword.IsKind(SyntaxKind.StaticKeyword)) statics.Add(target);
            }
            var file = new SourceFile(path.Replace('\\', '/'), tree, root, aliases, statics);
            _files.Add(file);
            _byTree[tree] = file;
        }
        BuildIndexes();
    }

    // ───────────────────────────── Entradas ─────────────────────────────

    /// <summary>Cosecha el código real: todos los .cs de src/ (sin obj ni bin).</summary>
    public static HarvestReport RunOnRepository(string? repoRoot = null)
    {
        repoRoot ??= FindRepoRoot();
        var src = Path.Combine(repoRoot, "src");
        var files = Directory.EnumerateFiles(src, "*.cs", SearchOption.AllDirectories)
            .Where(f => !f.Split(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar).Any(p => p is "obj" or "bin"))
            .OrderBy(f => f, StringComparer.Ordinal)
            .Select(f => (Path.GetRelativePath(repoRoot, f).Replace('\\', '/'), File.ReadAllText(f)));
        return new MessageHarvester(files).Run();
    }

    /// <summary>Raíz del repo (carpeta con Teikem.sln): sube desde la salida de las pruebas y, si no, desde este archivo fuente.</summary>
    private static string FindRepoRoot([System.Runtime.CompilerServices.CallerFilePath] string sourceFile = "")
    {
        foreach (var start in new[] { AppContext.BaseDirectory, Path.GetDirectoryName(sourceFile) ?? "", Directory.GetCurrentDirectory() })
        {
            for (var dir = start; !string.IsNullOrEmpty(dir); dir = Path.GetDirectoryName(dir))
                if (File.Exists(Path.Combine(dir, "Teikem.sln"))) return dir;
        }
        throw new InvalidOperationException("No se encontró la raíz del repositorio (Teikem.sln).");
    }

    /// <summary>Cosecha un conjunto de fuentes en memoria (las pruebas usan esto con código de ejemplo).</summary>
    public static HarvestReport RunOnSources(IEnumerable<(string Path, string Code)> sources) => new MessageHarvester(sources).Run();

    /// <summary>Lista de plantillas únicas del código real (con sus orígenes y módulo).</summary>
    public static IReadOnlyList<HarvestedMessage> Harvest() => RunOnRepository().Messages;

    /// <summary>
    /// Módulo de un archivo (estable; sirve para repartir la traducción). Reglas, en orden: (1) <c>Teikem.Api/Middleware</c>,
    /// <c>Teikem.Api/Auth</c> y <c>Program.cs</c> → <c>Api</c>; (2) palabras del nombre del archivo (PascalCase, antes del primer
    /// punto) contra la tabla <see cref="FileKeywords"/>, gana el PRIMER módulo de la tabla que coincida; (3) carpeta del dominio
    /// (<c>Domain/Wms</c>, <c>Infrastructure/Trips</c>…) según <see cref="FolderModules"/>; (4) <c>System</c>.
    /// </summary>
    public static string Module(string path)
    {
        var p = path.Replace('\\', '/');
        var segs = p.Split('/', StringSplitOptions.RemoveEmptyEntries).ToList();
        var srcIdx = segs.IndexOf("src");
        if (srcIdx >= 0) segs = segs.Skip(srcIdx + 1).ToList();
        var project = segs.Count > 0 ? segs[0] : "";
        var folder = segs.Count > 2 ? segs[1] : "";
        var fileName = segs.Count > 0 ? segs[^1] : p;
        if (project == "Teikem.Api" && (folder is "Middleware" or "Auth" || fileName == "Program.cs")) return "Api";

        var stem = fileName.Split('.')[0];
        var words = Regex.Matches(stem, "[A-Z]+(?![a-z])|[A-Z]?[a-z0-9]+").Select(m => m.Value).ToArray();
        foreach (var (module, keys) in FileKeywords)
            foreach (var key in keys)
                if (ContainsWords(words, key.Split(' '))) return module;

        foreach (var seg in segs.Skip(1).Take(segs.Count - 2))
            if (FolderModules.TryGetValue(seg, out var m)) return m;
        return "System";
    }

    /// <summary>Palabras (PascalCase) del nombre del archivo → módulo. El orden importa: gana el primer módulo que coincida.</summary>
    public static readonly (string Module, string[] Keys)[] FileKeywords =
    {
        ("Migration", new[] { "Legacy", "Colavora", "Mswm", "Migration" }),
        ("Portal", new[] { "Portal", "Consignee Self", "Consignee Access", "Public Brand" }),
        ("Integrations", new[] { "Quick Books", "Webhook", "Webhooks", "Integration", "Integrations", "Api Key", "Api Auth", "Api Access", "Sync", "Edi", "Ftp", "Sftp", "Geocoding", "Geocoder", "Postal", "Remote", "Mailbox" }),
        ("Auth", new[] { "Auth", "Mfa", "Pin", "Password", "Session", "Trusted", "Device", "Devices", "Security", "Login", "Legal", "Role", "Roles", "Permission", "Permissions", "Onboarding", "User", "Users", "Me", "Aal2", "Lockout", "Step Up", "Identity" }),
        ("Sales", new[] { "Sales", "Price List", "Price Lists", "Offer", "Offers", "Special Price", "Special Prices", "Shipping", "Chain", "Chains" }),
        ("Purchasing", new[] { "Purchase", "Purchasing", "Supplier", "Suppliers", "Vendor" }),
        ("FleetTrips", new[] { "Driver", "Drivers", "Trip", "Trips", "Route", "Routes", "Routing", "Vehicle", "Vehicles", "Fleet", "Dispatch", "Delivery", "Stop", "Stops", "Tracking", "Fuel", "Maintenance", "Zone", "Zones", "Settlement", "Settlements" }),
        ("Billing", new[] { "Billing", "Invoice", "Invoices", "Credit Note", "Credit Notes", "Payment", "Accounting", "Cod", "Tax", "Contract", "Contracts", "Remittance", "Remittances", "Rate", "Rates" }),
        ("Wms", new[] { "Warehouse", "Warehouses", "Bin", "Bins", "Inventory", "Receipt", "Receipts", "Receiving", "Asn", "Asns", "Pick", "Putaway", "Cycle Count", "Count", "Counts", "Adjustment", "Adjustments", "Transfer", "Lot", "Lots", "Serial", "Serials", "Kit", "Kits", "Cross Dock", "Dock", "Product", "Products", "Rental", "Rentals", "Stock", "Replenishment", "Kardex", "Valuation", "Cost Layer", "Shortage", "Rotation", "Scan", "Damage", "Mobile", "Reconciliation", "Pulse", "Wms", "Discrepancy", "Discrepancies" }),
        ("Orders", new[] { "Order", "Orders", "Consignee", "Consignees", "Consignment", "Package", "Packages", "Piece", "Pieces", "Waybill", "Claim", "Claims", "Pickup", "Label", "Labels", "Manifest", "Exit Notice", "Exit Notices", "Special Delivery", "Special Service", "Special Services", "Return", "Returns", "Csv" }),
        ("Clients", new[] { "Client", "Clients", "Contact", "Contacts", "Custom Field", "Custom Fields", "Prospect", "Prospects", "Tenant Link", "Tenant Links" }),
        ("Notifications", new[] { "Notification", "Notifications", "Notice", "Notices", "Message", "Messages", "Messaging", "Announcement", "Announcements", "Email", "Push", "Attention" }),
        ("Analytics", new[] { "Analytics", "Analysis", "Report", "Reports", "Dashboard", "Kpi", "Dsl", "Chart", "Charts" }),
    };

    /// <summary>Carpeta del dominio → módulo (respaldo cuando el nombre del archivo no dice nada).</summary>
    public static readonly IReadOnlyDictionary<string, string> FolderModules = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["Wms"] = "Wms", ["Orders"] = "Orders", ["ExitNotices"] = "Orders", ["Sales"] = "Sales", ["Trips"] = "FleetTrips",
        ["Fleet"] = "FleetTrips", ["Clients"] = "Clients", ["Contacts"] = "Clients", ["CustomFields"] = "Clients",
        ["Billing"] = "Billing", ["Accounting"] = "Billing", ["Tax"] = "Billing", ["Cod"] = "Billing",
        ["Integrations"] = "Integrations", ["Geocoding"] = "Integrations", ["Migration"] = "Migration",
        ["Notifications"] = "Notifications", ["Messaging"] = "Notifications", ["Security"] = "Auth", ["Identity"] = "Auth",
        ["Legal"] = "Auth", ["Analytics"] = "Analytics", ["Dsl"] = "Analytics", ["Attention"] = "Notifications",
    };

    private static bool ContainsWords(string[] words, string[] key)
    {
        for (var i = 0; i + key.Length <= words.Length; i++)
        {
            var ok = true;
            for (var j = 0; j < key.Length && ok; j++) ok = string.Equals(words[i + j], key[j], StringComparison.Ordinal);
            if (ok) return true;
        }
        return false;
    }

    // ───────────────────────────── Índices ─────────────────────────────

    private void BuildIndexes()
    {
        foreach (var f in _files)
        {
            foreach (var type in f.Root.DescendantNodes().OfType<TypeDeclarationSyntax>())
            {
                var tname = type.Identifier.ValueText;
                Add(_types, tname, type);
                foreach (var member in type.Members)
                {
                    switch (member)
                    {
                        case FieldDeclarationSyntax fd:
                            foreach (var v in fd.Declaration.Variables) AddMember(tname, v.Identifier.ValueText, v);
                            break;
                        case PropertyDeclarationSyntax pd:
                            AddMember(tname, pd.Identifier.ValueText, pd);
                            break;
                        case MethodDeclarationSyntax md:
                            AddMember(tname, md.Identifier.ValueText, md);
                            break;
                    }
                }
            }
            foreach (var node in f.Root.DescendantNodes())
            {
                switch (node)
                {
                    case InvocationExpressionSyntax inv when InvokedName(inv.Expression) is { } name:
                        Add(_invocations, name, inv);
                        break;
                    case ObjectCreationExpressionSyntax oc when LastName(oc.Type) is { } tn:
                        Add(_creations, tn, oc);
                        break;
                    case ImplicitObjectCreationExpressionSyntax ioc when ImplicitTargetType(ioc) is { } itn:
                        Add(_creations, itn, ioc);
                        break;
                }
            }
        }

        // Subclases propias de TeikemException (transitivas).
        foreach (var b in BuiltInExceptions) _exceptionTypes.Add(b);
        var changed = true;
        while (changed)
        {
            changed = false;
            foreach (var (name, decls) in _types)
            {
                if (_exceptionTypes.Contains(name)) continue;
                if (decls.Any(d => d.BaseList?.Types.Any(t => LastName(t.Type) is { } bn && (bn == "TeikemException" || _exceptionTypes.Contains(bn))) == true))
                {
                    _exceptionTypes.Add(name);
                    changed = true;
                }
            }
        }
    }

    private void AddMember(string type, string member, SyntaxNode node)
    {
        Add(_members, (type, member), node);
        Add(_membersByName, member, node);
    }

    private static void Add<TKey, TValue>(Dictionary<TKey, List<TValue>> dict, TKey key, TValue value) where TKey : notnull
    {
        if (!dict.TryGetValue(key, out var list)) dict[key] = list = new List<TValue>();
        list.Add(value);
    }

    private static string? InvokedName(ExpressionSyntax e) => e switch
    {
        IdentifierNameSyntax id => id.Identifier.ValueText,
        GenericNameSyntax g => g.Identifier.ValueText,
        MemberAccessExpressionSyntax ma => ma.Name.Identifier.ValueText,
        MemberBindingExpressionSyntax mb => mb.Name.Identifier.ValueText,
        _ => null,
    };

    private static string? LastName(SyntaxNode? n) => n switch
    {
        IdentifierNameSyntax id => id.Identifier.ValueText,
        GenericNameSyntax g => g.Identifier.ValueText,
        QualifiedNameSyntax q => LastName(q.Right),
        AliasQualifiedNameSyntax a => LastName(a.Name),
        MemberAccessExpressionSyntax ma => ma.Name.Identifier.ValueText,
        NullableTypeSyntax nt => LastName(nt.ElementType),
        _ => null,
    };

    // ───────────────────────────── Corrida ─────────────────────────────

    private sealed class Collected
    {
        public readonly Dictionary<string, (string Kind, HashSet<MessageOrigin> Origins)> Items = new(StringComparer.Ordinal);

        public void Add(string template, string kind, MessageOrigin origin)
        {
            if (Items.TryGetValue(template, out var cur))
            {
                cur.Origins.Add(origin);
                if (KindRank(kind) < KindRank(cur.Kind)) Items[template] = (kind, cur.Origins);
            }
            else Items[template] = (kind, new HashSet<MessageOrigin> { origin });
        }

        private static int KindRank(string k) => k switch { "message" => 0, "api" => 1, "entity" => 2, _ => 3 };
    }

    private HarvestReport Run()
    {
        var collected = new Collected();
        var sites = new List<MessageSite>();

        // (a) Sitios de excepción.
        foreach (var f in _files)
        {
            foreach (var creation in f.Root.DescendantNodes().OfType<ObjectCreationExpressionSyntax>())
            {
                var type = LastName(creation.Type);
                if (type is null || !_exceptionTypes.Contains(type)) continue;
                sites.Add(HarvestSite(f, creation, type, collected));
            }
        }

        // (c) Cuerpos de error del middleware y las políticas del API.
        foreach (var f in _files.Where(f => f.Path.Contains("Teikem.Api/", StringComparison.Ordinal) && (f.Path.Contains("/Middleware/") || f.Path.Contains("/Auth/") || f.Path.EndsWith("Program.cs", StringComparison.Ordinal))))
        {
            foreach (var expr in ApiMessageExpressions(f.Root))
            {
                var ev = Evaluate(expr, Ctx.Site);
                foreach (var t in ev.Templates) collected.Add(t.Render(), "api", t.Origin ?? OriginOf(expr));
                sites.Add(new MessageSite(OriginOf(expr), Module(f.Path), "api-body", false, Short(expr), ResolutionOf(ev),
                    ev.Templates.Select(t => t.Render()).Distinct().ToList(), ev.Problems.Concat(ev.Notes).Distinct().ToList()));
            }
        }

        // (d) Sitios de mensaje que no son excepciones (motivos de omisión de avisos, resultado de un canal, escaneo Outbound).
        foreach (var site in SinkSites())
        {
            var ev = Evaluate(site.Message, Ctx.Site);
            foreach (var t in ev.Templates) collected.Add(t.Render(), "message", t.Origin ?? OriginOf(site.Message));
            var f = _byTree[site.Node.SyntaxTree];
            sites.Add(new MessageSite(OriginOf(site.Node), Module(f.Path), site.Label, false, Short(site.Message), ResolutionOf(ev),
                ev.Templates.Select(t => t.Render()).Distinct().ToList(), ev.Problems.Concat(ev.Notes).Distinct().ToList()));
        }

        // Mensajes propios de las clases de excepción (valores por omisión, constructores con base(…) fijo).
        foreach (var name in _exceptionTypes)
        {
            if (!_types.TryGetValue(name, out var decls)) continue;
            foreach (var decl in decls)
            {
                if (name == "NotFoundException") continue; // sus plantillas salen de NotFoundTemplates
                foreach (var arg in ExceptionBaseMessageArgs(decl))
                {
                    if (arg is IdentifierNameSyntax || IsParameterReference(arg)) continue;
                    var ev = Evaluate(arg, Ctx.Def);
                    foreach (var t in ev.Templates) collected.Add(t.Render(), "message", t.Origin ?? OriginOf(arg));
                }
            }
        }

        // (b) Miembros de mensajes, aunque ningún throw los use.
        foreach (var ((type, member), nodes) in _members)
        {
            foreach (var node in nodes)
            {
                if (!IsMessageMember(type, member, node) && !IsStatusCommentMember(member, node)) continue;   // F4 (H2): ver su región
                var ev = EvaluateMember(node, Ctx.Def, null);
                foreach (var t in ev.Templates) collected.Add(t.Render(), "member", t.Origin ?? OriginOf(node));
            }
        }

        // Clasificar y agrupar.
        var messages = new List<HarvestedMessage>();
        var discarded = new List<DiscardedTemplate>();
        foreach (var (template, (kind, originSet)) in collected.Items)
        {
            var origins = originSet.OrderBy(o => o.File, StringComparer.Ordinal).ThenBy(o => o.Line).ToList();
            var reason = Classify(template, kind);
            if (reason is null)
            {
                var module = origins.GroupBy(o => Module(o.File)).OrderByDescending(g => g.Count()).ThenBy(g => g.Key, StringComparer.Ordinal).First().Key;
                messages.Add(new HarvestedMessage(template, kind, module, origins));
            }
            else discarded.Add(new DiscardedTemplate(template, kind, reason, origins));
        }
        messages.Sort((a, b) => string.CompareOrdinal(a.Module + "\u0001" + a.Template, b.Module + "\u0001" + b.Template));
        discarded.Sort((a, b) => string.CompareOrdinal(a.Template, b.Template));
        return new HarvestReport(messages, discarded, sites);
    }

    private static SiteResolution ResolutionOf(Eval ev)
    {
        if (ev.Templates.Count > 0) return ev.Problems.Count == 0 ? SiteResolution.Resolved : SiteResolution.Partial;
        return ev.Passthrough ? SiteResolution.Passthrough : SiteResolution.Unresolved;
    }

    // ───────────────────────────── Sitios que no son excepciones (d) ─────────────────────────────

    /// <summary>Un sitio de <see cref="MessageSinks"/>: la llamada o creación, el tipo, la etiqueta del sitio y el argumento mensaje.</summary>
    private sealed record SinkSite(SyntaxNode Node, string Type, string Label, ExpressionSyntax Message);

    private List<SinkSite>? _sinkSites;
    private readonly Dictionary<string, Eval> _sinkTemplates = new(StringComparer.Ordinal);
    private readonly HashSet<string> _sinkInProgress = new(StringComparer.Ordinal);

    /// <summary>Posición del parámetro mensaje de un sitio (constructor primario o explícito, o firma de la fábrica); -1 si no se ve.</summary>
    private int SinkParameterIndex(string type, string? factory, string parameter)
    {
        if (!_types.TryGetValue(type, out var decls)) return -1;
        foreach (var d in decls)
        {
            if (factory is null)
            {
                if (d.ParameterList is { } pl && pl.Parameters.IndexOf(p => SameName(p.Identifier.ValueText, parameter)) is var i and >= 0) return i;
                foreach (var ctor in d.Members.OfType<ConstructorDeclarationSyntax>())
                    if (ctor.ParameterList.Parameters.IndexOf(p => SameName(p.Identifier.ValueText, parameter)) is var j and >= 0) return j;
            }
            else
            {
                foreach (var m in d.Members.OfType<MethodDeclarationSyntax>().Where(m => m.Identifier.ValueText == factory))
                    if (m.ParameterList.Parameters.IndexOf(p => SameName(p.Identifier.ValueText, parameter)) is var k and >= 0) return k;
            }
        }
        return -1;
    }

    private static bool SameName(string a, string b) => string.Equals(a, b, StringComparison.OrdinalIgnoreCase);

    /// <summary>Argumento de la llamada o creación que llega al parámetro (por nombre, sin distinguir mayúsculas, o por posición).</summary>
    private static ExpressionSyntax? SinkArgument(SeparatedSyntaxList<ArgumentSyntax> args, string parameter, int index)
    {
        foreach (var a in args)
            if (a.NameColon is { } nc && SameName(nc.Name.Identifier.ValueText, parameter)) return a.Expression;
        return Arg(args, parameter, index);
    }

    private List<SinkSite> SinkSites()
    {
        if (_sinkSites is not null) return _sinkSites;
        var result = new List<SinkSite>();
        var factories = MessageSinks.Where(s => s.Factory is not null).Select(s => (s.Type, Factory: s.Factory!)).ToHashSet();
        foreach (var (type, factory, parameter) in MessageSinks)
        {
            var index = SinkParameterIndex(type, factory, parameter);
            if (index < 0) continue;   // el tipo no está en el código (o cambió la firma)
            if (factory is not null)
            {
                if (!_invocations.TryGetValue(factory, out var calls)) continue;
                foreach (var inv in calls)
                {
                    var isCall = inv.Expression switch
                    {
                        MemberAccessExpressionSyntax ma => IsNamePath(ma.Expression) && LastName(ma.Expression) is { } left && ResolveTypeName(inv, left) == type,
                        IdentifierNameSyntax => EnclosingTypeNames(inv).Contains(type),
                        _ => false,
                    };
                    if (!isCall || SinkArgument(inv.ArgumentList.Arguments, parameter, index) is not { } msg || IsNullish(msg)) continue;
                    result.Add(new SinkSite(inv, type, $"sink:{type}.{factory}", msg));
                }
            }
            else
            {
                if (!_creations.TryGetValue(type, out var creations)) continue;
                foreach (var c in creations)
                {
                    // La creación de una fábrica declarada (NotificationContent.Skip ⇒ new(…, reason)) llega por las llamadas a la fábrica.
                    var owner = c.Ancestors().OfType<MethodDeclarationSyntax>().FirstOrDefault();
                    var ownerType = owner?.Ancestors().OfType<TypeDeclarationSyntax>().FirstOrDefault()?.Identifier.ValueText;
                    if (owner is not null && ownerType == type && factories.Contains((type, owner.Identifier.ValueText))) continue;
                    if (c.ArgumentList is null || SinkArgument(c.ArgumentList.Arguments, parameter, index) is not { } msg || IsNullish(msg)) continue;
                    result.Add(new SinkSite(c, type, $"sink:new {type}", msg));
                }
            }
        }
        result.AddRange(StatusCommentSinkSites());   // Mensajes bilingües F4 (H2): ver su región
        result.AddRange(DriverNoticeAndScanSinkSites());   // Mensajes bilingües F4 (H1): ver su región
        result.AddRange(ImportResultSinkSites());   // Mensajes bilingües F4 (H3): ver su región
        result.AddRange(SeededNameSinkSites());   // Mensajes bilingües F5 (K1): ver su región
        return _sinkSites = result;
    }

    private static bool IsNullish(ExpressionSyntax e)
        => e.IsKind(SyntaxKind.NullLiteralExpression) || e.IsKind(SyntaxKind.DefaultLiteralExpression) || e is DefaultExpressionSyntax;

    /// <summary>
    /// Todos los mensajes que pueden salir de un tipo de <see cref="MessageSinks"/> (la unión de sus sitios). Resuelve las lecturas
    /// <c>content?.SkipReason</c> o <c>d.Message</c> sin adivinar por el nombre del miembro (otro tipo puede tener un <c>SkipReason</c>).
    /// </summary>
    private Eval SinkTemplates(string type)
    {
        if (_sinkTemplates.TryGetValue(type, out var done)) return done;
        if (!_sinkInProgress.Add(type)) return new Eval();   // referencia circular: lo resuelve la vuelta de afuera
        var ev = new Eval();
        foreach (var site in SinkSites().Where(s => s.Type == type)) ev.Merge(Evaluate(site.Message, Ctx.Site));
        _sinkInProgress.Remove(type);
        _sinkTemplates[type] = ev;
        return ev;
    }

    /// <summary>¿receptor.miembro es el mensaje de un tipo de <see cref="MessageSinks"/>? Devuelve el tipo, o null.</summary>
    private string? SinkMemberType(ExpressionSyntax receiver, string member)
    {
        var ctorSinks = MessageSinks.Where(s => s.Factory is null && s.Parameter == member).ToList();
        if (ctorSinks.Count == 0) return null;
        var type = TypeOf(receiver);
        return type is not null && ctorSinks.Any(s => s.Type == type) ? type : null;
    }

    private MessageSite HarvestSite(SourceFile f, ObjectCreationExpressionSyntax creation, string type, Collected collected)
    {
        var args = creation.ArgumentList?.Arguments ?? default;
        var ev = new Eval();
        var isThrow = creation.Parent is ThrowStatementSyntax or ThrowExpressionSyntax;
        string argText;

        if (type == "NotFoundException")
        {
            var what = Arg(args, "what", 0);
            var key = Arg(args, "key", 1);
            var fem = Arg(args, "feminine", 2);
            argText = what is null ? "" : Short(what);
            if (what is null) ev.Problems.Add("NotFoundException sin 'what'");
            else
            {
                var whatEv = Evaluate(what, Ctx.Site);
                foreach (var t in whatEv.Templates) collected.Add(t.Render(), "entity", t.Origin ?? OriginOf(what));
                ev.Merge(whatEv);
            }
            var hasKey = key is not null && !key.IsKind(SyntaxKind.NullLiteralExpression);
            bool? feminine = fem switch
            {
                null => false,
                _ when fem.IsKind(SyntaxKind.TrueLiteralExpression) => true,
                _ when fem.IsKind(SyntaxKind.FalseLiteralExpression) => false,
                _ => null,
            };
            foreach (var (tpl, origin) in NotFoundTemplateList())
            {
                var tplHasKey = tpl.Contains("{1}", StringComparison.Ordinal);
                var tplFem = tpl.EndsWith("encontrada.", StringComparison.Ordinal);
                if (tplHasKey != hasKey) continue;
                if (feminine is bool fb && fb != tplFem) continue;
                collected.Add(tpl, "message", origin);
            }
        }
        else
        {
            var message = MessageArgument(type, args, out var errorsArg);
            argText = message is not null ? Short(message) : errorsArg is not null ? Short(errorsArg) : "(sin argumentos)";
            if (errorsArg is not null)
            {
                ev.Merge(Evaluate(DefaultInvalidData(), Ctx.Def, literalFallback: "Datos inválidos."));
                ev.Merge(EvaluateErrors(errorsArg));
            }
            else if (message is not null) ev.Merge(Evaluate(message, Ctx.Site));
            else ev.Merge(DefaultMessage(type));
            foreach (var t in ev.Templates) collected.Add(t.Render(), "message", t.Origin ?? OriginOf(creation));
        }

        return new MessageSite(OriginOf(creation), Module(f.Path), type, isThrow, argText, ResolutionOf(ev),
            ev.Templates.Select(t => t.Render()).Distinct().ToList(), ev.Problems.Concat(ev.Notes).Distinct().ToList());
    }

    private IEnumerable<(string Template, MessageOrigin Origin)> NotFoundTemplateList()
    {
        if (_types.TryGetValue("NotFoundTemplates", out var decls))
        {
            var found = new List<(string, MessageOrigin)>();
            foreach (var d in decls)
                foreach (var fd in d.Members.OfType<FieldDeclarationSyntax>())
                    foreach (var v in fd.Declaration.Variables)
                        if (v.Initializer?.Value is LiteralExpressionSyntax lit && lit.IsKind(SyntaxKind.StringLiteralExpression))
                            found.Add((lit.Token.ValueText, OriginOf(lit)));
            if (found.Count > 0) return found;
        }
        var origin = _types.TryGetValue("NotFoundException", out var nf) ? OriginOf(nf[0]) : new MessageOrigin("?", 0);
        return FallbackNotFoundTemplates.Select(t => (t, origin));
    }

    private ExpressionSyntax DefaultInvalidData()
    {
        if (_members.TryGetValue(("ValidationException", "InvalidDataMessage"), out var nodes) && nodes[0] is VariableDeclaratorSyntax { Initializer.Value: { } v })
            return v;
        if (_types.TryGetValue("ValidationException", out var decls))
            foreach (var arg in decls.SelectMany(ExceptionBaseMessageArgs))
                if (arg is LiteralExpressionSyntax) return arg;
        return SyntaxFactory.LiteralExpression(SyntaxKind.StringLiteralExpression, SyntaxFactory.Literal("Datos inválidos."));
    }

    /// <summary>Argumento mensaje según el tipo de excepción. Para ValidationException(errores) devuelve el diccionario aparte.</summary>
    private ExpressionSyntax? MessageArgument(string type, SeparatedSyntaxList<ArgumentSyntax> args, out ExpressionSyntax? errorsArg)
    {
        errorsArg = null;
        switch (type)
        {
            case "ValidationException":
                if (Arg(args, "errors", -1) is { } named) { errorsArg = named; return null; }
                if (args.Count >= 2) return Arg(args, "message", 1);
                if (args.Count == 1)
                {
                    var a = args[0].Expression;
                    if (IsErrorsArg(a)) { errorsArg = a; return null; }
                    return a;
                }
                return null;
            case "ModuleDisabledException":
            case "StepUpRequiredException":
                return null;
            case "ConflictException" or "StatusRuleException" or "ForbiddenException" or "UnauthorizedException"
                or "PayloadTooLargeException" or "UnsupportedMediaException" or "RateLimitedException":
                return Arg(args, "message", 0);
        }

        // Subclase propia: ¿qué parámetro del constructor llega a base(mensaje, …)?
        if (!_types.TryGetValue(type, out var decls)) return args.Count > 0 ? args[0].Expression : null;
        foreach (var decl in decls)
        {
            foreach (var (parameters, baseArg) in ExceptionCtorBases(decl))
            {
                if (args.Count > parameters.Count || args.Count < RequiredCount(parameters)) continue;
                if (baseArg is IdentifierNameSyntax id)
                {
                    var idx = parameters.Select((p, i) => (p, i)).FirstOrDefault(x => x.p.Identifier.ValueText == id.Identifier.ValueText);
                    if (idx.p is not null) return Arg(args, idx.p.Identifier.ValueText, idx.i) ?? idx.p.Default?.Value;
                }
                return null; // mensaje fijo o armado en la clase: lo cosecha DefaultMessage
            }
        }
        return null;
    }

    private static int RequiredCount(SeparatedSyntaxList<ParameterSyntax> ps) => ps.Count(p => p.Default is null && !p.Modifiers.Any(SyntaxKind.ParamsKeyword));

    private Eval DefaultMessage(string type)
    {
        var ev = new Eval();
        if (!_types.TryGetValue(type, out var decls)) { ev.Problems.Add($"clase {type} no encontrada"); return ev; }
        foreach (var decl in decls)
        {
            // Parámetro 'message' con valor por omisión (Forbidden/Unauthorized).
            foreach (var p in decl.DescendantNodes().OfType<ParameterSyntax>())
                if (p.Identifier.ValueText == "message" && p.Default is not null)
                    ev.Merge(Evaluate(p.Default.Value, Ctx.Def));
            if (ev.Templates.Count > 0) return ev;
            foreach (var arg in ExceptionBaseMessageArgs(decl))
            {
                if (IsParameterReference(arg) && arg is IdentifierNameSyntax) continue;
                ev.Merge(Evaluate(arg, Ctx.Def));
            }
        }
        if (ev.Templates.Count == 0 && ev.Problems.Count == 0) ev.Problems.Add($"sin mensaje por omisión en {type}");
        return ev;
    }

    /// <summary>(parámetros del constructor, primer argumento de base(…)) de cada constructor de una clase de excepción.</summary>
    private static IEnumerable<(SeparatedSyntaxList<ParameterSyntax> Parameters, ExpressionSyntax BaseArg)> ExceptionCtorBases(TypeDeclarationSyntax decl)
    {
        if (decl.ParameterList is not null && decl.BaseList?.Types.OfType<PrimaryConstructorBaseTypeSyntax>().FirstOrDefault() is { } pb && pb.ArgumentList.Arguments.Count > 0)
            yield return (decl.ParameterList.Parameters, pb.ArgumentList.Arguments[0].Expression);
        foreach (var ctor in decl.Members.OfType<ConstructorDeclarationSyntax>())
            if (ctor.Initializer is { } init && init.ThisOrBaseKeyword.IsKind(SyntaxKind.BaseKeyword) && init.ArgumentList.Arguments.Count > 0)
                yield return (ctor.ParameterList.Parameters, init.ArgumentList.Arguments[0].Expression);
    }

    private static IEnumerable<ExpressionSyntax> ExceptionBaseMessageArgs(TypeDeclarationSyntax decl) => ExceptionCtorBases(decl).Select(x => x.BaseArg);

    private static bool IsParameterReference(ExpressionSyntax e)
        => e is IdentifierNameSyntax id && e.Ancestors().Any(a => a switch
        {
            TypeDeclarationSyntax t => t.ParameterList?.Parameters.Any(p => p.Identifier.ValueText == id.Identifier.ValueText) == true,
            BaseMethodDeclarationSyntax m => m.ParameterList.Parameters.Any(p => p.Identifier.ValueText == id.Identifier.ValueText),
            _ => false,
        });

    private static ExpressionSyntax? Arg(SeparatedSyntaxList<ArgumentSyntax> args, string name, int position)
    {
        foreach (var a in args)
            if (a.NameColon?.Name.Identifier.ValueText == name) return a.Expression;
        if (position < 0 || position >= args.Count) return null;
        // Posicional solo si ninguno de los anteriores va con nombre.
        for (var i = 0; i <= position; i++) if (args[i].NameColon is not null) return null;
        return args[position].Expression;
    }

    private bool IsErrorsArg(ExpressionSyntax a)
    {
        switch (a)
        {
            case ObjectCreationExpressionSyntax oc: return oc.Type.ToString().Contains("Dictionary", StringComparison.Ordinal);
            case ImplicitObjectCreationExpressionSyntax: return true;
            case CollectionExpressionSyntax: return true;
            case InvocationExpressionSyntax inv:
                var n = InvokedName(inv.Expression) ?? "";
                if (n.Contains("Dictionary", StringComparison.Ordinal) || n.Contains("Errors", StringComparison.Ordinal)) return true;
                return ResolveMethods(inv).Any(m => m is MethodDeclarationSyntax md && md.ReturnType.ToString().Contains("Dictionary", StringComparison.Ordinal));
            case IdentifierNameSyntax id:
                var name = id.Identifier.ValueText;
                if (name.Contains("errors", StringComparison.OrdinalIgnoreCase) || name.Contains("problems", StringComparison.OrdinalIgnoreCase)) return true;
                foreach (var decl in FindLocalDeclarations(id))
                {
                    if (decl is VariableDeclaratorSyntax v)
                    {
                        if ((v.Parent as VariableDeclarationSyntax)?.Type.ToString().Contains("Dictionary", StringComparison.Ordinal) == true) return true;
                        if (v.Initializer?.Value is { } init && (init.ToString().Contains("Dictionary", StringComparison.Ordinal) || init is ImplicitObjectCreationExpressionSyntax)) return true;
                    }
                    if (decl is ParameterSyntax p && p.Type?.ToString().Contains("Dictionary", StringComparison.Ordinal) == true) return true;
                }
                return false;
            case MemberAccessExpressionSyntax ma:
                return ma.Name.Identifier.ValueText.Contains("Errors", StringComparison.Ordinal);
            default: return false;
        }
    }

    // ───────────────────────────── Diccionario de errores por campo ─────────────────────────────

    private Eval EvaluateErrors(ExpressionSyntax errors, int depth = 0)
    {
        var ev = new Eval();
        if (depth > 4) { ev.Problems.Add("diccionario de errores demasiado anidado"); return ev; }
        switch (errors)
        {
            case BaseObjectCreationExpressionSyntax oc:
                if (oc.Initializer is not null) ev.Merge(ErrorsFromInitializer(oc.Initializer));
                else ev.Problems.Add("diccionario de errores sin inicializador: " + Short(errors));
                break;
            case CollectionExpressionSyntax ce:
                foreach (var el in ce.Elements.OfType<ExpressionElementSyntax>()) ev.Merge(ErrorValueLeaves(el.Expression));
                break;
            case ConditionalExpressionSyntax cond:
                ev.Merge(EvaluateErrors(cond.WhenTrue, depth + 1));
                ev.Merge(EvaluateErrors(cond.WhenFalse, depth + 1));
                break;
            case ParenthesizedExpressionSyntax par:
                ev.Merge(EvaluateErrors(par.Expression, depth + 1));
                break;
            case AwaitExpressionSyntax awe:
                ev.Merge(EvaluateErrors(awe.Expression, depth + 1));
                break;
            case IdentifierNameSyntax id:
                var decls = FindLocalDeclarations(id).ToList();
                if (decls.Count == 0) { ev.Problems.Add("diccionario de errores no resuelto: " + id.Identifier.ValueText); break; }
                foreach (var decl in decls)
                {
                    if (decl is VariableDeclaratorSyntax { Initializer.Value: { } init })
                    {
                        if (init is BaseObjectCreationExpressionSyntax { Initializer: not null } or CollectionExpressionSyntax) ev.Merge(EvaluateErrors(init, depth + 1));
                        else if (init is InvocationExpressionSyntax inv) ev.Merge(ErrorsFromBuilderMethod(inv, depth));
                    }
                    if (decl is SingleVariableDesignationSyntax sv && DeconstructionSource(sv) is { } dsrc)
                        foreach (var e in TupleElementSources(dsrc.Source, dsrc.Index, 0)) ev.Merge(EvaluateErrors(e, depth + 1));
                    if (decl is ParameterSyntax p)
                    {
                        // Diccionario que llega como parámetro: se cosecha lo que arman quienes llaman al método.
                        ev.Merge(ErrorsFromCallers(p, depth));
                    }
                    ev.Merge(ErrorsFromScope(ScopeOf(decl), id.Identifier.ValueText));
                }
                break;
            case InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax { Name.Identifier.ValueText: "ToDictionary" } td } tdInv
                when tdInv.ArgumentList.Arguments.Count >= 2 && tdInv.ArgumentList.Arguments[1].Expression is SimpleLambdaExpressionSyntax { ExpressionBody: { } vbody } vl:
                ev.Merge(ErrorsFromProjection(td.Expression, vl.Parameter.Identifier.ValueText, vbody, depth));
                break;
            case InvocationExpressionSyntax inv2:
                ev.Merge(ErrorsFromBuilderMethod(inv2, depth));
                break;
            case MemberAccessExpressionSyntax ma when ma.Name.Identifier.ValueText.Contains("Errors", StringComparison.Ordinal):
                // ex.Errors: los errores de otra excepción (ya cosechados en su origen).
                ev.Passthrough = true;
                break;
            default:
                ev.Problems.Add("diccionario de errores no soportado: " + Short(errors));
                break;
        }
        return ev;
    }

    /// <summary>
    /// <c>coleccion.ToDictionary(e =&gt; e.Key, e =&gt; new[] { e.Value })</c>: los mensajes son el miembro que la proyección lee de
    /// cada elemento (<c>Value</c> de un diccionario de textos, o <c>Message</c> de un record de error).
    /// </summary>
    private Eval ErrorsFromProjection(ExpressionSyntax source, string lambdaParam, ExpressionSyntax projection, int depth)
    {
        var ev = new Eval();
        var members = projection.DescendantNodesAndSelf().OfType<MemberAccessExpressionSyntax>()
            .Where(m => m.Expression is IdentifierNameSyntax id && id.Identifier.ValueText == lambdaParam)
            .Select(m => m.Name.Identifier.ValueText).Distinct().ToList();
        foreach (var member in members)
        {
            if (member == "Value") { ev.Merge(EvaluateElements(source, Ctx.Site)); continue; }
            var found = false;
            // Lista de tuplas con nombre: (string Field, string Message).
            var elementType = ElementTypeOf(TypeSyntaxOf(source));
            while (elementType is NullableTypeSyntax nt) elementType = nt.ElementType;
            if (elementType is TupleTypeSyntax tt && tt.Elements.IndexOf(x => x.Identifier.ValueText == member) is var ti and >= 0)
            {
                foreach (var el in ElementSources(source, 0)) { found = true; ev.Merge(EvaluateTupleElement(el, ti, Ctx.Site)); }
                if (found) continue;
            }
            foreach (var el in ElementSources(source, 0))
                foreach (var e in FieldSources(el, member, 0)) { found = true; ev.Merge(Evaluate(e, Ctx.Site)); }
            if (!found && ElementTypeOf(TypeSyntaxOf(source)) is { } et && UnwrapType(et) is { } tn && _creations.TryGetValue(tn, out var creations))
                foreach (var c in creations.Take(300))
                    foreach (var e in MemberFromCreation(c, member, tn)) ev.Merge(Evaluate(e, Ctx.Site));
        }
        if (ev.Templates.Count == 0 && ev.Problems.Count == 0) ev.Problems.Add("proyección de errores sin textos: " + Short(source));
        return ev;
    }

    /// <summary>var (a, errors) = … / (var a, var errors) = …: expresión de origen y posición.</summary>
    private static (ExpressionSyntax Source, int Index)? DeconstructionSource(SingleVariableDesignationSyntax s)
    {
        if (s.Parent is ParenthesizedVariableDesignationSyntax { Parent: DeclarationExpressionSyntax { Parent: AssignmentExpressionSyntax asg } } pvd)
            return (asg.Right, pvd.Variables.IndexOf(s));
        if (s.Parent is DeclarationExpressionSyntax { Parent: ArgumentSyntax { Parent: TupleExpressionSyntax tuple } targ } && tuple.Parent is AssignmentExpressionSyntax tasg)
            return (tasg.Right, tuple.Arguments.IndexOf(targ));
        return null;
    }

    private IEnumerable<ExpressionSyntax> TupleElementSources(ExpressionSyntax source, int index, int depth)
    {
        if (depth > 5) yield break;
        switch (source)
        {
            case TupleExpressionSyntax t when index < t.Arguments.Count:
                yield return t.Arguments[index].Expression;
                break;
            case ConditionalExpressionSyntax c:
                foreach (var x in TupleElementSources(c.WhenTrue, index, depth + 1)) yield return x;
                foreach (var x in TupleElementSources(c.WhenFalse, index, depth + 1)) yield return x;
                break;
            case SwitchExpressionSyntax sw:
                foreach (var arm in sw.Arms) foreach (var x in TupleElementSources(arm.Expression, index, depth + 1)) yield return x;
                break;
            case ParenthesizedExpressionSyntax pe:
                foreach (var x in TupleElementSources(pe.Expression, index, depth + 1)) yield return x;
                break;
            case AwaitExpressionSyntax aw:
                foreach (var x in TupleElementSources(aw.Expression, index, depth + 1)) yield return x;
                break;
            case IdentifierNameSyntax id:
                foreach (var d in FindLocalDeclarations(id))
                    if (d is VariableDeclaratorSyntax { Initializer.Value: { } init })
                        foreach (var x in TupleElementSources(init, index, depth + 1)) yield return x;
                break;
            case InvocationExpressionSyntax inv:
                foreach (var m in ResolveMethods(inv))
                    foreach (var r in ResultExpressions(m))
                        foreach (var x in TupleElementSources(r, index, depth + 1)) yield return x;
                break;
        }
    }

    private Eval ErrorsFromCallers(ParameterSyntax p, int depth)
    {
        var ev = new Eval();
        if (p.Parent?.Parent is not BaseMethodDeclarationSyntax and not LocalFunctionStatementSyntax) { ev.Problems.Add("diccionario de errores en parámetro de lambda"); return ev; }
        var owner = p.Parent!.Parent!;
        var name = owner switch { MethodDeclarationSyntax m => m.Identifier.ValueText, LocalFunctionStatementSyntax l => l.Identifier.ValueText, _ => null };
        var calls = CallsOf(owner).Take(100).ToList();
        if (name is null || calls.Count == 0) { ev.Problems.Add("diccionario de errores sin llamadas: " + p.Identifier.ValueText); return ev; }
        foreach (var call in calls)
            if (ArgForParameter(call, owner, p) is { } a) ev.Merge(EvaluateErrors(a, depth + 1));
        return ev;
    }

    private Eval ErrorsFromBuilderMethod(InvocationExpressionSyntax inv, int depth)
    {
        var ev = new Eval();
        var methods = ResolveMethods(inv).ToList();
        if (methods.Count == 0) { ev.Problems.Add("diccionario de errores de un método no resuelto: " + Short(inv)); return ev; }
        foreach (var m in methods)
        {
            foreach (var r in ResultExpressions(m))
            {
                if (r is IdentifierNameSyntax rid)
                    foreach (var decl in FindLocalDeclarations(rid))
                    {
                        if (decl is VariableDeclaratorSyntax { Initializer.Value: BaseObjectCreationExpressionSyntax { Initializer: not null } oc }) ev.Merge(EvaluateErrors(oc, depth + 1));
                        ev.Merge(ErrorsFromScope(ScopeOf(decl), rid.Identifier.ValueText));
                    }
                else if (r is BaseObjectCreationExpressionSyntax or CollectionExpressionSyntax) ev.Merge(EvaluateErrors(r, depth + 1));
                else if (r is InvocationExpressionSyntax inner && depth < 3) ev.Merge(ErrorsFromBuilderMethod(inner, depth + 1));
            }
        }
        return ev;
    }

    private Eval ErrorsFromInitializer(InitializerExpressionSyntax init)
    {
        var ev = new Eval();
        foreach (var e in init.Expressions)
        {
            switch (e)
            {
                case AssignmentExpressionSyntax { Left: ImplicitElementAccessSyntax } asg: ev.Merge(ErrorValueLeaves(asg.Right)); break;
                case InitializerExpressionSyntax { Expressions.Count: 2 } kv: ev.Merge(ErrorValueLeaves(kv.Expressions[1])); break;
            }
        }
        return ev;
    }

    /// <summary>Asignaciones errors[k] = …, errors.Add(k, …), errors.TryAdd(k, …) y ayudantes que reciben el diccionario.</summary>
    private Eval ErrorsFromScope(SyntaxNode? scope, string name)
    {
        var ev = new Eval();
        if (scope is null) return ev;
        foreach (var n in scope.DescendantNodes())
        {
            switch (n)
            {
                case AssignmentExpressionSyntax { Left: ElementAccessExpressionSyntax { Expression: IdentifierNameSyntax target } } asg when target.Identifier.ValueText == name:
                    ev.Merge(ErrorValueLeaves(asg.Right));
                    break;
                case InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax { Expression: IdentifierNameSyntax target, Name.Identifier.ValueText: "Add" or "TryAdd" } } inv
                    when target.Identifier.ValueText == name && inv.ArgumentList.Arguments.Count == 2:
                    ev.Merge(ErrorValueLeaves(inv.ArgumentList.Arguments[1].Expression));
                    break;
                case InvocationExpressionSyntax inv2 when inv2.ArgumentList.Arguments.Any(a => a.Expression is IdentifierNameSyntax ai && ai.Identifier.ValueText == name):
                    ev.Merge(ErrorsViaHelper(inv2, name));
                    break;
            }
        }
        return ev;
    }

    private Eval ErrorsViaHelper(InvocationExpressionSyntax inv, string dictName)
    {
        var ev = new Eval();
        var idx = inv.ArgumentList.Arguments.Select((a, i) => (a, i)).First(x => x.a.Expression is IdentifierNameSyntax ai && ai.Identifier.ValueText == dictName).i;
        foreach (var m in ResolveMethods(inv))
        {
            var ps = ParametersOf(m);
            if (ps is null || idx >= ps.Value.Count) continue;
            var pname = ps.Value[idx].Identifier.ValueText;
            var body = BodyOf(m);
            if (body is null) continue;
            var binding = BuildBinding(m, inv);
            foreach (var n in body.DescendantNodesAndSelf())
            {
                ExpressionSyntax? value = n switch
                {
                    AssignmentExpressionSyntax { Left: ElementAccessExpressionSyntax { Expression: IdentifierNameSyntax t } } a when t.Identifier.ValueText == pname => a.Right,
                    InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax { Expression: IdentifierNameSyntax t, Name.Identifier.ValueText: "Add" or "TryAdd" } } i
                        when t.Identifier.ValueText == pname && i.ArgumentList.Arguments.Count == 2 => i.ArgumentList.Arguments[1].Expression,
                    _ => null,
                };
                if (value is not null) ev.Merge(ErrorValueLeaves(value, binding));
            }
        }
        return ev;
    }

    private Eval ErrorValueLeaves(ExpressionSyntax value, Dictionary<string, ExpressionSyntax>? binding = null)
    {
        var ev = new Eval();
        switch (value)
        {
            case ImplicitArrayCreationExpressionSyntax ia: foreach (var e in ia.Initializer.Expressions) ev.Merge(ErrorValueLeaves(e, binding)); break;
            case ArrayCreationExpressionSyntax { Initializer: { } ai }: foreach (var e in ai.Expressions) ev.Merge(ErrorValueLeaves(e, binding)); break;
            case CollectionExpressionSyntax ce:
                foreach (var el in ce.Elements)
                    if (el is ExpressionElementSyntax ee) ev.Merge(ErrorValueLeaves(ee.Expression, binding));
                break;
            case BaseObjectCreationExpressionSyntax { Initializer: { } oi }: foreach (var e in oi.Expressions) ev.Merge(ErrorValueLeaves(e, binding)); break;
            case BaseObjectCreationExpressionSyntax: break; // colección vacía
            case ConditionalExpressionSyntax c: ev.Merge(ErrorValueLeaves(c.WhenTrue, binding)); ev.Merge(ErrorValueLeaves(c.WhenFalse, binding)); break;
            case InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax { Name.Identifier.ValueText: "ToArray" or "ToList" or "Append" or "Concat" } } inv:
                foreach (var a in inv.ArgumentList.Arguments) ev.Merge(ErrorValueLeaves(a.Expression, binding));
                break;
            default:
                ev.Merge(Evaluate(value, Ctx.Site with { Binding = binding }));
                break;
        }
        return ev;
    }

    // ───────────────────────────── Textos del API (c) ─────────────────────────────

    private static IEnumerable<ExpressionSyntax> ApiMessageExpressions(SyntaxNode root)
    {
        static bool IsMsgName(string n) => n.Equals("title", StringComparison.OrdinalIgnoreCase) || n.Equals("detail", StringComparison.OrdinalIgnoreCase);
        foreach (var n in root.DescendantNodes())
        {
            switch (n)
            {
                case AnonymousObjectMemberDeclaratorSyntax am when am.NameEquals is { } ne && IsMsgName(ne.Name.Identifier.ValueText):
                    yield return am.Expression;
                    break;
                case AnonymousObjectMemberDeclaratorSyntax { NameEquals: null, Expression: IdentifierNameSyntax id } am2 when IsMsgName(id.Identifier.ValueText):
                    yield return am2.Expression;
                    break;
                case ArgumentSyntax { NameColon: { } nc } a when IsMsgName(nc.Name.Identifier.ValueText):
                    yield return a.Expression;
                    break;
                case AssignmentExpressionSyntax { Left: IdentifierNameSyntax left, Parent: InitializerExpressionSyntax { Parent: ObjectCreationExpressionSyntax oc } } asg
                    when IsMsgName(left.Identifier.ValueText) && oc.Type.ToString().Contains("Problem", StringComparison.Ordinal):
                    yield return asg.Right;
                    break;
            }
        }
    }

    // ───────────────────────────── Miembros de mensajes (b) ─────────────────────────────

    private static bool IsMessageMember(string type, string member, SyntaxNode node)
    {
        var byName = member.Contains("Message", StringComparison.Ordinal) || member.Contains("Msg", StringComparison.Ordinal);
        var byClass = type.EndsWith("Rules", StringComparison.Ordinal) || type.EndsWith("Messages", StringComparison.Ordinal) || type.EndsWith("Texts", StringComparison.Ordinal);
        if (!byName && !byClass) return false;
        var typeSyntax = node switch
        {
            VariableDeclaratorSyntax v => (v.Parent as VariableDeclarationSyntax)?.Type,
            PropertyDeclarationSyntax p => p.Type,
            MethodDeclarationSyntax m => m.ReturnType,
            _ => null,
        };
        var t = typeSyntax?.ToString().Replace("?", "", StringComparison.Ordinal);
        return t is "string" or "String" or "var";
    }

    // ───────────────────────────── Evaluador de expresiones ─────────────────────────────

    /// <summary>
    /// Contexto de evaluación. <c>Whole</c>: la expresión es el mensaje completo (un parámetro así se resuelve en sus llamadas);
    /// si es parte de un texto mayor, lo no constante es un hueco. <c>Definition</c>: se evalúa un miembro por su cuenta (los
    /// parámetros son huecos). <c>Binding</c>: argumentos de la llamada que se está siguiendo (parámetro → argumento).
    /// </summary>
    private sealed record Ctx(bool Whole, bool Definition, Dictionary<string, ExpressionSyntax>? Binding, int Depth, ImmutableStack Stack, int Hops = 0)
    {
        /// <summary>Máximo de saltos «parámetro → quienes llaman al método»: más allá el texto ya no es del sitio.</summary>
        public const int MaxHops = 2;
        public static readonly Ctx Site = new(true, false, null, 0, ImmutableStack.Empty);
        public static readonly Ctx Def = new(true, true, null, 0, ImmutableStack.Empty);
        public Ctx Part() => this with { Whole = false };
        public Ctx Deeper(SyntaxNode n) => this with { Depth = Depth + 1, Stack = Stack.Push(n) };
    }

    private sealed class ImmutableStack
    {
        public static readonly ImmutableStack Empty = new(null, null);
        private readonly SyntaxNode? _head;
        private readonly ImmutableStack? _tail;
        private ImmutableStack(SyntaxNode? head, ImmutableStack? tail) { _head = head; _tail = tail; }
        public ImmutableStack Push(SyntaxNode n) => new(n, this);
        public bool Contains(SyntaxNode n)
        {
            for (var s = this; s is not null && s._head is not null; s = s._tail) if (ReferenceEquals(s._head, n)) return true;
            return false;
        }
    }

    private sealed class Eval
    {
        public readonly List<Tpl> Templates = new();
        public readonly List<string> Problems = new();
        public readonly List<string> Notes = new();
        public bool Passthrough;

        public static Eval Pass(string note) { var e = new Eval { Passthrough = true }; e.Notes.Add(note); return e; }

        public void Merge(Eval other)
        {
            foreach (var t in other.Templates)
                if (Templates.Count < MaxTemplates && !Templates.Any(x => x.Render() == t.Render())) Templates.Add(t);
            Problems.AddRange(other.Problems);
            Notes.AddRange(other.Notes);
            Passthrough |= other.Passthrough;
        }

        public static Eval Problem(string p) { var e = new Eval(); e.Problems.Add(p); return e; }
        public static Eval Of(Tpl t) { var e = new Eval(); e.Templates.Add(t); return e; }
    }

    private Eval Evaluate(ExpressionSyntax e, Ctx ctx, string? literalFallback = null)
    {
        if (ctx.Depth > MaxDepth) return Eval.Problem("demasiadas referencias encadenadas: " + Short(e));
        if (ctx.Stack.Contains(e)) return Eval.Problem("referencia circular: " + Short(e));
        var cacheable = ctx.Binding is null && ctx.Hops == 0;
        var key = (e, ctx.Whole, ctx.Definition);
        if (cacheable && _memo.TryGetValue(key, out var cached)) return cached;
        var result = EvaluateCore(e, ctx.Deeper(e));
        if (result.Templates.Count == 0 && literalFallback is not null) result = Eval.Of(Tpl.FromLiteral(literalFallback, OriginOf(e)));
        if (cacheable) _memo[key] = result;
        return result;
    }

    private Eval EvaluateCore(ExpressionSyntax e, Ctx ctx)
    {
        switch (e)
        {
            case LiteralExpressionSyntax lit when lit.IsKind(SyntaxKind.StringLiteralExpression) || lit.IsKind(SyntaxKind.Utf8StringLiteralExpression):
                return Eval.Of(Tpl.FromLiteral(lit.Token.ValueText, OriginOf(lit)));
            case LiteralExpressionSyntax lit when lit.IsKind(SyntaxKind.NullLiteralExpression) || lit.IsKind(SyntaxKind.DefaultLiteralExpression):
                return new Eval(); // null no llega como texto
            case LiteralExpressionSyntax:
                return ctx.Whole ? Eval.Problem("no es texto: " + Short(e)) : Eval.Of(Tpl.HoleOnly(OriginOf(e)));
            case InterpolatedStringExpressionSyntax interp:
                return Eval.Of(Tpl.FromInterpolation(interp, OriginOf(interp)));
            case ParenthesizedExpressionSyntax p:
                return Evaluate(p.Expression, ctx);
            case CastExpressionSyntax c:
                return Evaluate(c.Expression, ctx);
            case PostfixUnaryExpressionSyntax pu when pu.IsKind(SyntaxKind.SuppressNullableWarningExpression):
                return Evaluate(pu.Operand, ctx);
            case CheckedExpressionSyntax ch:
                return Evaluate(ch.Expression, ctx);
            case ConditionalExpressionSyntax cond:
            {
                var ev = new Eval();
                ev.Merge(Evaluate(cond.WhenTrue, ctx));
                ev.Merge(Evaluate(cond.WhenFalse, ctx));
                return ev;
            }
            case BinaryExpressionSyntax coalesce when coalesce.IsKind(SyntaxKind.CoalesceExpression):
            {
                var ev = new Eval();
                ev.Merge(Evaluate(coalesce.Left, ctx));
                ev.Merge(Evaluate(coalesce.Right, ctx));
                return ev;
            }
            case BinaryExpressionSyntax add when add.IsKind(SyntaxKind.AddExpression):
                return EvaluateConcat(Flatten(add), ctx);
            case SwitchExpressionSyntax sw:
            {
                var ev = new Eval();
                foreach (var arm in sw.Arms)
                    if (arm.Expression is not ThrowExpressionSyntax) ev.Merge(Evaluate(arm.Expression, ctx));
                return ev;
            }
            case ThrowExpressionSyntax:
                return new Eval();
            case InvocationExpressionSyntax inv:
                return EvaluateInvocation(inv, ctx);
            case IdentifierNameSyntax id:
                return EvaluateIdentifier(id, ctx);
            case MemberAccessExpressionSyntax ma:
                return EvaluateMemberAccess(ma, ctx);
            case ConditionalAccessExpressionSyntax ca when ca.WhenNotNull is MemberBindingExpressionSyntax { Name.Identifier.ValueText: "Message" }:
                return Eval.Pass("mensaje de otra excepción: " + Short(ca));
            case ConditionalAccessExpressionSyntax errs when IsOtherExceptionErrors(errs.Expression):
                // ex.Errors?.Values.SelectMany(v => v).FirstOrDefault(): los errores por campo de otra excepción (se cosechan donde se lanzó).
                return Eval.Pass("errores de otra excepción: " + Short(errs));
            case ConditionalAccessExpressionSyntax ca2 when ca2.WhenNotNull is MemberBindingExpressionSyntax mb:
                return ctx.Whole ? EvaluateObjectMember(ca2.Expression, mb.Name.Identifier.ValueText, ctx) : Eval.Of(Tpl.HoleOnly(OriginOf(e)));
            case AwaitExpressionSyntax aw:
                return Evaluate(aw.Expression, ctx);
            case ElementAccessExpressionSyntax:
                return ctx.Whole && NavigationRoot(e) is { } root ? EvaluateElements(root, ctx) : ctx.Whole ? Eval.Problem("índice no soportado: " + Short(e)) : Eval.Of(Tpl.HoleOnly(OriginOf(e)));
            default:
                return ctx.Whole ? Eval.Problem($"expresión no soportada ({e.Kind()}): {Short(e)}") : Eval.Of(Tpl.HoleOnly(OriginOf(e)));
        }
    }

    /// <summary><c>ex.Errors</c> con <c>ex</c> una excepción capturada o un parámetro de tipo excepción.</summary>
    private static bool IsOtherExceptionErrors(ExpressionSyntax e)
        => e is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Errors", Expression: IdentifierNameSyntax recv }
           && FindLocalDeclarations(recv).Any(d => d is CatchDeclarationSyntax
                                                   || d is ParameterSyntax { Type: { } pt } && pt.ToString().EndsWith("Exception", StringComparison.Ordinal));

    private static List<ExpressionSyntax> Flatten(BinaryExpressionSyntax add)
    {
        var list = new List<ExpressionSyntax>();
        void Walk(ExpressionSyntax x)
        {
            if (x is BinaryExpressionSyntax b && b.IsKind(SyntaxKind.AddExpression)) { Walk(b.Left); Walk(b.Right); }
            else list.Add(x);
        }
        Walk(add);
        return list;
    }

    private Eval EvaluateConcat(List<ExpressionSyntax> operands, Ctx ctx)
    {
        var partials = new List<Tpl> { Tpl.Empty(null) };
        var problems = new List<string>();
        foreach (var op in operands)
        {
            var ev = Evaluate(op, ctx.Part());
            var options = ev.Templates.Count > 0 && ev.Problems.Count == 0 ? ev.Templates : new List<Tpl> { Tpl.HoleOnly(OriginOf(op)) };
            var next = new List<Tpl>();
            foreach (var a in partials)
                foreach (var b in options)
                    if (next.Count < MaxTemplates) next.Add(a.Concat(b));
            partials = next;
        }
        var result = new Eval();
        foreach (var t in partials)
        {
            // El origen es el del primer literal de la concatenación.
            if (result.Templates.Count < MaxTemplates && !result.Templates.Any(x => x.Render() == t.Render())) result.Templates.Add(t);
        }
        result.Problems.AddRange(problems);
        return result;
    }

    private Eval EvaluateInvocation(InvocationExpressionSyntax inv, Ctx ctx)
    {
        var name = InvokedName(inv.Expression);
        var args = inv.ArgumentList.Arguments;

        if (name == "nameof")
            return Eval.Of(Tpl.FromLiteral(args.Count > 0 ? (LastName(args[0].Expression) ?? args[0].Expression.ToString()) : "", OriginOf(inv)));

        if (inv.Expression is MemberAccessExpressionSyntax { Expression: PredefinedTypeSyntax or IdentifierNameSyntax { Identifier.ValueText: "String" } } sma)
        {
            var m = sma.Name.Identifier.ValueText;
            if (m == "Format" && args.Count >= 1)
            {
                var fmt = args.Count >= 2 && LooksLikeProvider(args[0].Expression) ? args[1].Expression : args[0].Expression;
                var ev = Evaluate(fmt, ctx.Part() with { Whole = true });
                var result = new Eval { Passthrough = ev.Passthrough };
                foreach (var t in ev.Templates) result.Templates.Add(t.AsFormat());
                result.Problems.AddRange(ev.Problems.Select(p => "formato de string.Format: " + p));
                return result;
            }
            if (m == "Concat")
                return EvaluateConcat(args.Select(a => a.Expression).ToList(), ctx);
            if (m == "Create" && args.Count >= 2 && args[^1].Expression is InterpolatedStringExpressionSyntax created)
                return Evaluate(created, ctx);
            if (m == "Join" && ctx.Whole && args.Any(a => a.Expression.ToString().Contains(".Description", StringComparison.Ordinal)))
                return Eval.Pass("mensajes de ASP.NET Identity (LocalizedIdentityErrorDescriber, ya bilingües): " + Short(inv));
            return ctx.Whole ? Eval.Problem("llamada no resuelta: " + Short(inv)) : Eval.Of(Tpl.HoleOnly(OriginOf(inv)));
        }

        // problems.Values.First(): un elemento de una colección o diccionario de mensajes.
        if (ctx.Whole && NavigationRoot(inv) is { } navRoot)
            return EvaluateElements(navRoot, ctx);

        // unknownMessage(code) con unknownMessage un parámetro Func<…, string>: la lambda que pasa cada llamada.
        if (inv.Expression is IdentifierNameSyntax delegateId && FindLocalDeclarations(delegateId).OfType<ParameterSyntax>().FirstOrDefault() is { } delegateParam)
        {
            if (!ctx.Whole) return Eval.Of(Tpl.HoleOnly(OriginOf(inv)));
            var dev = new Eval();
            var owner = delegateParam.Parent?.Parent;
            if (owner is MethodDeclarationSyntax or LocalFunctionStatementSyntax)
                foreach (var call in CallsOf(owner).Take(100))
                {
                    var a = ArgForParameter(call, owner, delegateParam);
                    if (a is AnonymousFunctionExpressionSyntax lambda) dev.Merge(EvaluateMember(lambda, Ctx.Def with { Depth = ctx.Depth + 1, Stack = ctx.Stack }, null));
                    else if (a is IdentifierNameSyntax or MemberAccessExpressionSyntax)
                        foreach (var m in LookupMember(a, a is MemberAccessExpressionSyntax mm ? LastName(mm.Expression) : null, LastName(a)!).Where(n => n is MethodDeclarationSyntax))
                            dev.Merge(EvaluateMember(m, Ctx.Def with { Depth = ctx.Depth + 1, Stack = ctx.Stack }, null));
                }
            if (dev.Templates.Count == 0 && dev.Problems.Count == 0) dev.Problems.Add("delegado sin lambdas resolubles: " + Short(inv));
            return dev;
        }

        // localizer.Localize(mensaje, idioma): el mensaje en español es el primer argumento.
        if (name == "Localize" && args.Count >= 1)
            return Evaluate(Arg(args, "message", 0) ?? args[0].Expression, ctx);

        var methods = ResolveMethods(inv).ToList();
        if (methods.Count == 0)
        {
            if (inv.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "ToString" or "Trim" or "TrimEnd" or "TrimStart" or "ToUpper" or "ToLower" or "ToUpperInvariant" or "ToLowerInvariant" } tm)
            {
                if (!ctx.Whole) return Eval.Of(Tpl.HoleOnly(OriginOf(inv)));
                if (tm.Name.Identifier.ValueText != "ToString") return Evaluate(tm.Expression, ctx);
            }
            return ctx.Whole ? Eval.Problem("llamada no resuelta: " + Short(inv)) : Eval.Of(Tpl.HoleOnly(OriginOf(inv)));
        }
        var all = new Eval();
        foreach (var m in methods)
        {
            var ps = ParametersOf(m);
            var binding = ps is null ? null : BuildBinding(m, inv);
            all.Merge(EvaluateMember(m, ctx with { Binding = ctx.Whole ? binding : null }, null));
        }
        if (all.Templates.Count == 0 && all.Problems.Count == 0 && !all.Passthrough)
            all.Problems.Add("el método no devuelve texto: " + Short(inv));
        if (!ctx.Whole && (all.Templates.Count == 0 || all.Problems.Count > 0)) return Eval.Of(Tpl.HoleOnly(OriginOf(inv)));
        return all;
    }

    private static bool LooksLikeProvider(ExpressionSyntax e)
    {
        var s = e.ToString();
        return s.Contains("Culture", StringComparison.Ordinal) || s.Contains("Invariant", StringComparison.Ordinal) || s == "null" || s.Contains("Provider", StringComparison.Ordinal) || s == "Es" || s == "ci";
    }

    private static Dictionary<string, ExpressionSyntax> BuildBinding(SyntaxNode method, InvocationExpressionSyntax call)
    {
        var map = new Dictionary<string, ExpressionSyntax>(StringComparer.Ordinal);
        if (ParametersOf(method) is not { } ps) return map;
        foreach (var p in ps)
            if (ArgForParameter(call, method, p) is { } a) map[p.Identifier.ValueText] = a;
        return map;
    }

    private static bool IsExtension(SyntaxNode m)
        => m is MethodDeclarationSyntax md && md.ParameterList.Parameters.FirstOrDefault()?.Modifiers.Any(SyntaxKind.ThisKeyword) == true;

    /// <summary>Argumento de la llamada que llega a un parámetro (por nombre o posición; en un método de extensión llamado como x.M(…), el receptor es el primero).</summary>
    private static ExpressionSyntax? ArgForParameter(InvocationExpressionSyntax call, SyntaxNode method, ParameterSyntax p)
    {
        if (ParametersOf(method) is not { } ps) return null;
        var index = ps.IndexOf(x => x.Identifier.ValueText == p.Identifier.ValueText);
        if (index < 0) return null;
        if (IsExtension(method) && call.Expression is MemberAccessExpressionSyntax ma && !(LastName(ma.Expression) is { } recv && method.Ancestors().OfType<TypeDeclarationSyntax>().Any(t => t.Identifier.ValueText == recv)))
        {
            if (index == 0) return ma.Expression;
            index--;
        }
        return Arg(call.ArgumentList.Arguments, p.Identifier.ValueText, index);
    }

    /// <summary>
    /// Llamadas que de verdad apuntan a este método o función local: por nombre, y además (sin modelo semántico) desde la misma
    /// clase (o una derivada o con using static), con el nombre de la clase delante, como extensión, o, si el método no es
    /// privado, sobre una variable (llamada de instancia).
    /// </summary>
    private IEnumerable<InvocationExpressionSyntax> CallsOf(SyntaxNode owner)
    {
        var name = owner switch { MethodDeclarationSyntax m => m.Identifier.ValueText, LocalFunctionStatementSyntax l => l.Identifier.ValueText, _ => null };
        if (name is null || !_invocations.TryGetValue(name, out var calls)) yield break;
        if (owner is LocalFunctionStatementSyntax lf)
        {
            var scope = lf.Parent;
            foreach (var c in calls) if (scope is not null && scope.Span.Contains(c.Span) && c.SyntaxTree == lf.SyntaxTree) yield return c;
            yield break;
        }
        var md = (MethodDeclarationSyntax)owner;
        var ownerType = md.Ancestors().OfType<TypeDeclarationSyntax>().FirstOrDefault()?.Identifier.ValueText;
        var isPrivate = !md.Modifiers.Any(x => x.IsKind(SyntaxKind.PublicKeyword) || x.IsKind(SyntaxKind.InternalKeyword) || x.IsKind(SyntaxKind.ProtectedKeyword))
                        && md.ExplicitInterfaceSpecifier is null && md.Ancestors().OfType<InterfaceDeclarationSyntax>().FirstOrDefault() is null;
        var extension = IsExtension(md);
        foreach (var c in calls)
        {
            switch (c.Expression)
            {
                case IdentifierNameSyntax or GenericNameSyntax:
                    if (ownerType is null || EnclosingTypeNames(c).Contains(ownerType)) yield return c;
                    break;
                case MemberAccessExpressionSyntax ma:
                    if (ma.Expression is ThisExpressionSyntax or BaseExpressionSyntax) { if (ownerType is null || EnclosingTypeNames(c).Contains(ownerType)) yield return c; break; }
                    var left = LastName(ma.Expression);
                    var leftType = left is null ? null : ResolveTypeName(c, left);
                    if (leftType is not null && leftType == ownerType) { yield return c; break; }
                    if (extension) { yield return c; break; }
                    if (isPrivate) break;
                    // Otra clase conocida por su nombre: no es este método.
                    if (leftType is not null && IsNamePath(ma.Expression) && _types.ContainsKey(leftType) && !(ma.Expression is IdentifierNameSyntax lid && FindLocalDeclarations(lid).Any())) break;
                    yield return c;
                    break;
                case MemberBindingExpressionSyntax:
                    if (!isPrivate) yield return c;
                    break;
            }
        }
    }

    /// <summary>Evalúa el cuerpo de un miembro (campo, propiedad, método o función local).</summary>
    private Eval EvaluateMember(SyntaxNode member, Ctx ctx, string? _)
    {
        if (ctx.Stack.Contains(member)) return Eval.Problem("referencia circular");
        var inner = ctx.Deeper(member);
        var ev = new Eval();
        var results = ResultExpressions(member).ToList();
        foreach (var r in results) ev.Merge(Evaluate(r, inner));
        return ev;
    }

    private static IEnumerable<ExpressionSyntax> ResultExpressions(SyntaxNode member)
    {
        switch (member)
        {
            case VariableDeclaratorSyntax v:
                if (v.Initializer?.Value is { } init) yield return init;
                break;
            case PropertyDeclarationSyntax p:
                if (p.ExpressionBody is { } pe) yield return pe.Expression;
                if (p.Initializer?.Value is { } pi) yield return pi;
                var getter = p.AccessorList?.Accessors.FirstOrDefault(a => a.IsKind(SyntaxKind.GetAccessorDeclaration));
                if (getter?.ExpressionBody is { } ge) yield return ge.Expression;
                if (getter?.Body is { } gb) foreach (var r in Returns(gb)) yield return r;
                break;
            case MethodDeclarationSyntax m:
                if (m.ExpressionBody is { } me) yield return me.Expression;
                if (m.Body is { } mb) foreach (var r in Returns(mb)) yield return r;
                break;
            case LocalFunctionStatementSyntax lf:
                if (lf.ExpressionBody is { } le) yield return le.Expression;
                if (lf.Body is { } lb) foreach (var r in Returns(lb)) yield return r;
                break;
            case AnonymousFunctionExpressionSyntax af:
                if (af.ExpressionBody is { } ae) yield return ae;
                if (af.Block is { } ab) foreach (var r in Returns(ab)) yield return r;
                break;
        }
    }

    private static IEnumerable<ExpressionSyntax> Returns(SyntaxNode body)
        => body.DescendantNodes(n => n is not AnonymousFunctionExpressionSyntax and not LocalFunctionStatementSyntax)
            .Select(n => n switch { ReturnStatementSyntax r => r.Expression, YieldStatementSyntax y when y.IsKind(SyntaxKind.YieldReturnStatement) => y.Expression, _ => null })
            .Where(x => x is not null).Select(x => x!);

    private static SeparatedSyntaxList<ParameterSyntax>? ParametersOf(SyntaxNode m) => m switch
    {
        BaseMethodDeclarationSyntax b => b.ParameterList.Parameters,
        LocalFunctionStatementSyntax l => l.ParameterList.Parameters,
        ParenthesizedLambdaExpressionSyntax pl => pl.ParameterList.Parameters,
        SimpleLambdaExpressionSyntax sl => SyntaxFactory.SingletonSeparatedList(sl.Parameter),
        _ => null,
    };

    private static SyntaxNode? BodyOf(SyntaxNode m) => m switch
    {
        BaseMethodDeclarationSyntax b => (SyntaxNode?)b.Body ?? b.ExpressionBody,
        LocalFunctionStatementSyntax l => (SyntaxNode?)l.Body ?? l.ExpressionBody,
        AnonymousFunctionExpressionSyntax a => a.Body,
        _ => null,
    };

    // ───────────────────────────── Resolución de nombres ─────────────────────────────

    private string ResolveTypeName(SyntaxNode context, string name)
    {
        var file = _byTree.GetValueOrDefault(context.SyntaxTree);
        return file is not null && file.Aliases.TryGetValue(name, out var target) ? target : name;
    }

    private IEnumerable<string> EnclosingTypeNames(SyntaxNode context)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        foreach (var t in context.Ancestors().OfType<TypeDeclarationSyntax>())
        {
            if (seen.Add(t.Identifier.ValueText)) yield return t.Identifier.ValueText;
            // Clases base (un nivel) y las otras partes de una clase partial (vienen solas: el índice es por nombre).
            if (t.BaseList is not null)
                foreach (var b in t.BaseList.Types)
                    if (LastName(b.Type) is { } bn && seen.Add(bn)) yield return bn;
        }
        var file = _byTree.GetValueOrDefault(context.SyntaxTree);
        if (file is not null) foreach (var s in file.StaticUsings) if (seen.Add(s)) yield return s;
    }

    private IEnumerable<SyntaxNode> LookupMember(SyntaxNode context, string? typeName, string member)
    {
        if (typeName is not null)
        {
            var resolved = ResolveTypeName(context, typeName);
            if (_members.TryGetValue((resolved, member), out var direct)) return direct;
            if (_types.TryGetValue(resolved, out var typeDecls))
            {
                // Miembro heredado (un nivel de clase base).
                foreach (var b in typeDecls.SelectMany(d => d.BaseList?.Types ?? default))
                    if (LastName(b.Type) is { } bn && _members.TryGetValue((bn, member), out var inherited)) return inherited;
                return Array.Empty<SyntaxNode>();
            }
        }
        else
        {
            foreach (var t in EnclosingTypeNames(context))
                if (_members.TryGetValue((t, member), out var found)) return found;
        }
        // Respaldo: por nombre en toda la solución si hay pocos candidatos (se cosechan todos).
        return IsMessageLikeName(member) && _membersByName.TryGetValue(member, out var byName) && byName.Count <= 4 ? byName : Array.Empty<SyntaxNode>();
    }

    private IEnumerable<SyntaxNode> ResolveMethods(InvocationExpressionSyntax inv)
    {
        var name = InvokedName(inv.Expression);
        if (name is null) return Array.Empty<SyntaxNode>();
        var argCount = inv.ArgumentList.Arguments.Count;

        if (inv.Expression is IdentifierNameSyntax or GenericNameSyntax)
        {
            // Función local o lambda guardada en una variable.
            foreach (var anc in inv.Ancestors())
            {
                var local = anc.ChildNodes().OfType<LocalFunctionStatementSyntax>().FirstOrDefault(l => l.Identifier.ValueText == name)
                            ?? (anc is BlockSyntax blk ? blk.DescendantNodes(n => n is not AnonymousFunctionExpressionSyntax).OfType<LocalFunctionStatementSyntax>().FirstOrDefault(l => l.Identifier.ValueText == name) : null);
                if (local is not null) return new[] { local };
                if (anc is BaseMethodDeclarationSyntax or AccessorDeclarationSyntax) break;
            }
            var lambdaVar = inv.Ancestors().FirstOrDefault(a => a is BaseMethodDeclarationSyntax or AccessorDeclarationSyntax)?
                .DescendantNodes().OfType<VariableDeclaratorSyntax>()
                .FirstOrDefault(v => v.Identifier.ValueText == name && v.Initializer?.Value is AnonymousFunctionExpressionSyntax);
            if (lambdaVar is not null) return new SyntaxNode[] { lambdaVar.Initializer!.Value };
        }

        string? typeName = null;
        if (inv.Expression is MemberAccessExpressionSyntax ma)
        {
            if (ma.Expression is ThisExpressionSyntax or BaseExpressionSyntax) typeName = null;
            else if (ma.Expression is IdentifierNameSyntax tid && FindLocalDeclarations(tid).Any()) return MethodsOfInstance(tid, name, argCount);
            else typeName = LastName(ma.Expression);
            if (typeName is null && ma.Expression is not ThisExpressionSyntax and not BaseExpressionSyntax) return Array.Empty<SyntaxNode>();
        }
        var candidates = LookupMember(inv, typeName, name).Where(n => n is MethodDeclarationSyntax).ToList();
        var fitting = candidates.Where(n => ParametersOf(n) is { } ps && RequiredCount(ps) <= argCount && (argCount <= ps.Count || ps.Any(p => p.Modifiers.Any(SyntaxKind.ParamsKeyword)))).ToList();
        return fitting.Count > 0 ? fitting : candidates;
    }

    /// <summary>
    /// x.M(…) con x variable o parámetro de tipo conocido (p. ej. un servicio inyectado): los métodos M de ese tipo o, si es una
    /// interfaz (o el método no tiene cuerpo), los de las clases que la implementan.
    /// </summary>
    private IEnumerable<SyntaxNode> MethodsOfInstance(IdentifierNameSyntax receiver, string name, int argCount)
    {
        var type = TypeOf(receiver);
        if (type is null) return Array.Empty<SyntaxNode>();
        var result = new List<SyntaxNode>();
        if (_members.TryGetValue((type, name), out var direct)) result.AddRange(direct.Where(n => n is MethodDeclarationSyntax m && (m.Body is not null || m.ExpressionBody is not null)));
        if (result.Count == 0)
            foreach (var (tname, decls) in _types)
                if (decls.Any(d => d.BaseList?.Types.Any(b => LastName(b.Type) == type) == true) && _members.TryGetValue((tname, name), out var impl))
                    result.AddRange(impl.Where(n => n is MethodDeclarationSyntax));
        var fitting = result.Where(n => ParametersOf(n) is { } ps && RequiredCount(ps) <= argCount && (argCount <= ps.Count || ps.Any(p => p.Modifiers.Any(SyntaxKind.ParamsKeyword)))).ToList();
        return fitting.Count > 0 ? fitting : result;
    }

    /// <summary>Declaraciones visibles de un nombre local: variables, out var, patrones, deconstrucción, foreach, catch y parámetros.</summary>
    private static IEnumerable<SyntaxNode> FindLocalDeclarations(IdentifierNameSyntax id)
    {
        var name = id.Identifier.ValueText;
        var results = new List<SyntaxNode>();
        foreach (var anc in id.Ancestors())
        {
            // Parámetros de lambdas, funciones locales, métodos, constructores y constructores primarios.
            var ps = anc switch
            {
                SimpleLambdaExpressionSyntax sl => SyntaxFactory.SingletonSeparatedList(sl.Parameter),
                ParenthesizedLambdaExpressionSyntax pl => pl.ParameterList.Parameters,
                AnonymousMethodExpressionSyntax am when am.ParameterList is not null => am.ParameterList.Parameters,
                LocalFunctionStatementSyntax lf => lf.ParameterList.Parameters,
                BaseMethodDeclarationSyntax bm => bm.ParameterList.Parameters,
                TypeDeclarationSyntax td when td.ParameterList is not null => td.ParameterList.Parameters,
                _ => default,
            };
            foreach (var p in ps) if (p.Identifier.ValueText == name) results.Add(p);
            if (anc is AccessorDeclarationSyntax acc && name == "value" && acc.IsKind(SyntaxKind.SetAccessorDeclaration)) results.Add(acc);
            if (results.Count > 0) return results;

            if (anc is BlockSyntax or SwitchSectionSyntax or AnonymousFunctionExpressionSyntax or ArrowExpressionClauseSyntax or BaseMethodDeclarationSyntax
                or LocalFunctionStatementSyntax or AccessorDeclarationSyntax or ForStatementSyntax or ForEachStatementSyntax or UsingStatementSyntax
                or CatchClauseSyntax or IfStatementSyntax or WhileStatementSyntax or SwitchExpressionArmSyntax or QueryExpressionSyntax)
            {
                foreach (var n in anc.DescendantNodes(d => d == anc || d is not (AnonymousFunctionExpressionSyntax or LocalFunctionStatementSyntax) || d.Span.Contains(id.Span)))
                {
                    var match = n switch
                    {
                        VariableDeclaratorSyntax v when v.Identifier.ValueText == name => n,
                        SingleVariableDesignationSyntax s when s.Identifier.ValueText == name => n,
                        ForEachStatementSyntax fe when fe.Identifier.ValueText == name => n,
                        CatchDeclarationSyntax cd when cd.Identifier.ValueText == name => n,
                        FromClauseSyntax fc when fc.Identifier.ValueText == name => n,
                        LetClauseSyntax lc when lc.Identifier.ValueText == name => n,
                        _ => null,
                    };
                    if (match is null || results.Contains(match)) continue;
                    var scope = ScopeOf(match);
                    if (scope is null || scope == anc || scope.Span.Contains(id.Span)) results.Add(match);
                }
                if (results.Count > 0) return results;
            }
            if (anc is MemberDeclarationSyntax and not BaseMethodDeclarationSyntax and not PropertyDeclarationSyntax) break;
            if (anc is TypeDeclarationSyntax) break;
        }
        return results;
    }

    private static SyntaxNode? ScopeOf(SyntaxNode decl) => decl.Ancestors().FirstOrDefault(a =>
        a is BlockSyntax or SwitchSectionSyntax or AnonymousFunctionExpressionSyntax or ArrowExpressionClauseSyntax or ForStatementSyntax
            or ForEachStatementSyntax or CatchClauseSyntax or SwitchExpressionArmSyntax or BaseMethodDeclarationSyntax or AccessorDeclarationSyntax
            or LocalFunctionStatementSyntax or QueryExpressionSyntax);

    private Eval EvaluateIdentifier(IdentifierNameSyntax id, Ctx ctx)
    {
        var name = id.Identifier.ValueText;
        var locals = FindLocalDeclarations(id).ToList();
        if (locals.Count > 0)
        {
            var ev = new Eval();
            foreach (var decl in locals) ev.Merge(EvaluateLocal(id, decl, ctx));
            return ev;
        }
        var members = LookupMember(id, null, name).ToList();
        if (members.Count > 0)
        {
            var ev = new Eval();
            foreach (var m in members)
            {
                if (m is MethodDeclarationSyntax) continue; // grupo de métodos, no texto
                ev.Merge(EvaluateMember(m, ctx with { Binding = null }, null));
            }
            if (ev.Templates.Count > 0 || ev.Problems.Count > 0 || ev.Passthrough) return ctx.Whole || (ev.Templates.Count > 0 && ev.Problems.Count == 0) ? ev : Eval.Of(Tpl.HoleOnly(OriginOf(id)));
        }
        return ctx.Whole ? Eval.Problem("nombre no resuelto: " + name) : Eval.Of(Tpl.HoleOnly(OriginOf(id)));
    }

    private Eval EvaluateLocal(IdentifierNameSyntax use, SyntaxNode decl, Ctx ctx)
    {
        var name = use.Identifier.ValueText;
        switch (decl)
        {
            case ParameterSyntax p:
            {
                if (!ctx.Whole) return Eval.Of(Tpl.HoleOnly(OriginOf(use)));
                if (ctx.Binding is not null && ctx.Binding.TryGetValue(name, out var bound))
                    return Evaluate(bound, ctx with { Binding = null });
                if (ctx.Definition) return Eval.Of(Tpl.HoleOnly(OriginOf(use)));
                return EvaluateParameterCallers(p, ctx);
            }
            case AccessorDeclarationSyntax:
                return ctx.Whole ? Eval.Problem("valor de un set") : Eval.Of(Tpl.HoleOnly(OriginOf(use)));
            case CatchDeclarationSyntax:
                return Eval.Pass("excepción capturada: " + name);
            case ForEachStatementSyntax fe:
                if (!ctx.Whole) return Eval.Of(Tpl.HoleOnly(OriginOf(use)));
                return Eval.Problem("variable de foreach: " + name + " en " + Short(fe.Expression));
            case FromClauseSyntax or LetClauseSyntax:
                return ctx.Whole ? Eval.Problem("variable de consulta: " + name) : Eval.Of(Tpl.HoleOnly(OriginOf(use)));
            case VariableDeclaratorSyntax v:
            {
                var ev = new Eval();
                if (v.Initializer?.Value is { } init) ev.Merge(Evaluate(init, ctx));
                ev.Merge(EvaluateAssignments(ScopeOf(v), name, ctx));
                if (ev.Templates.Count == 0 && ev.Problems.Count == 0 && !ev.Passthrough)
                    ev.Problems.Add("variable sin valor resoluble: " + name);
                return Finish(ev, use, ctx);
            }
            case SingleVariableDesignationSyntax s:
            {
                var ev = EvaluateDesignation(s, ctx);
                ev.Merge(EvaluateAssignments(ScopeOf(s), name, ctx));
                return Finish(ev, use, ctx);
            }
        }
        return ctx.Whole ? Eval.Problem("declaración no soportada: " + decl.Kind()) : Eval.Of(Tpl.HoleOnly(OriginOf(use)));
    }

    private static Eval Finish(Eval ev, SyntaxNode use, Ctx ctx)
        => ctx.Whole || (ev.Templates.Count > 0 && ev.Problems.Count == 0) ? ev : Eval.Of(Tpl.HoleOnly(OriginOf(use)));

    private Eval EvaluateAssignments(SyntaxNode? scope, string name, Ctx ctx)
    {
        var ev = new Eval();
        if (scope is null) return ev;
        foreach (var n in scope.DescendantNodes())
        {
            switch (n)
            {
                case AssignmentExpressionSyntax { Left: IdentifierNameSyntax left } a when left.Identifier.ValueText == name:
                    if (a.IsKind(SyntaxKind.SimpleAssignmentExpression) || a.IsKind(SyntaxKind.CoalesceAssignmentExpression)) ev.Merge(Evaluate(a.Right, ctx));
                    else if (a.IsKind(SyntaxKind.AddAssignmentExpression))
                    {
                        // msg += "…": se cosecha la parte agregada como texto propio (no se arma la frase completa).
                        var part = Evaluate(a.Right, ctx.Part());
                        foreach (var t in part.Templates) if (!t.IsHoleOnly) ev.Templates.Add(t);
                        ev.Problems.Add("texto armado con += (se cosechan las partes): " + name);
                    }
                    break;
                case ArgumentSyntax { Expression: IdentifierNameSyntax ai } arg when ai.Identifier.ValueText == name && arg.RefKindKeyword.IsKind(SyntaxKind.OutKeyword)
                                                                                     && arg.Parent?.Parent is InvocationExpressionSyntax inv:
                    ev.Merge(EvaluateOutArgument(inv, arg, ctx));
                    break;
                case AssignmentExpressionSyntax { Left: TupleExpressionSyntax tuple } ta:
                    var idx = tuple.Arguments.Select((x, i) => (x, i)).FirstOrDefault(x => x.x.Expression is IdentifierNameSyntax ti && ti.Identifier.ValueText == name);
                    if (idx.x is not null) ev.Merge(EvaluateTupleElement(ta.Right, idx.i, ctx));
                    break;
            }
        }
        return ev;
    }

    private Eval EvaluateDesignation(SingleVariableDesignationSyntax s, Ctx ctx)
    {
        // out var x / out string x
        if (s.Parent is DeclarationExpressionSyntax { Parent: ArgumentSyntax arg } && arg.RefKindKeyword.IsKind(SyntaxKind.OutKeyword) && arg.Parent?.Parent is InvocationExpressionSyntax inv)
            return EvaluateOutArgument(inv, arg, ctx);

        // var (a, b) = …  /  (var a, var b) = …
        if (s.Parent is ParenthesizedVariableDesignationSyntax pvd)
        {
            var index = pvd.Variables.IndexOf(s);
            if (pvd.Parent is DeclarationExpressionSyntax de && de.Parent is AssignmentExpressionSyntax asg) return EvaluateTupleElement(asg.Right, index, ctx);
            if (pvd.Parent is DeclarationExpressionSyntax { Parent: ForEachVariableStatementSyntax fev })
            {
                var fevEv = new Eval();
                foreach (var el in ElementSources(fev.Expression, 0)) fevEv.Merge(EvaluateTupleElement(el, index, ctx));
                // foreach (var (clave, mensaje) in diccionario): el valor de cada par.
                if (fevEv.Templates.Count == 0 && index == 1) fevEv = EvaluateElements(fev.Expression, ctx);
                if (fevEv.Templates.Count == 0 && fevEv.Problems.Count == 0) fevEv.Problems.Add("deconstrucción en foreach sin textos: " + Short(fev.Expression));
                return fevEv;
            }
        }
        if (s.Parent is DeclarationExpressionSyntax { Parent: ArgumentSyntax { Parent: TupleExpressionSyntax tuple } targ } && tuple.Parent is AssignmentExpressionSyntax tasg)
            return EvaluateTupleElement(tasg.Right, tuple.Arguments.IndexOf(targ), ctx);

        // x is (string field, string message) / x is var (a, b): elemento de la tupla.
        if (s.Parent is DeclarationPatternSyntax { Parent: SubpatternSyntax { Parent: PositionalPatternClauseSyntax ppc } sub } && sub.ExpressionColon is null
            && ppc.Parent?.Parent is IsPatternExpressionSyntax tupleIs)
            return EvaluateTupleElement(tupleIs.Expression, ppc.Subpatterns.IndexOf(sub), ctx);
        if (s.Parent is ParenthesizedVariableDesignationSyntax { Parent: VarPatternSyntax { Parent: IsPatternExpressionSyntax varIs } } pvd2)
            return EvaluateTupleElement(varIs.Expression, pvd2.Variables.IndexOf(s), ctx);

        // x is string msg / x is { } msg / switch … case string msg
        var pattern = s.Ancestors().FirstOrDefault(a => a is IsPatternExpressionSyntax or SwitchExpressionArmSyntax or CasePatternSwitchLabelSyntax);
        switch (pattern)
        {
            case IsPatternExpressionSyntax isp:
                return Evaluate(isp.Expression, ctx);
            case SwitchExpressionArmSyntax arm when arm.Parent is SwitchExpressionSyntax sw:
                return Evaluate(sw.GoverningExpression, ctx);
            case CasePatternSwitchLabelSyntax when s.Ancestors().OfType<SwitchStatementSyntax>().FirstOrDefault() is { } ss:
                return Evaluate(ss.Expression, ctx);
        }
        return Eval.Problem("designación no soportada: " + s.Identifier.ValueText);
    }

    private Eval EvaluateOutArgument(InvocationExpressionSyntax inv, ArgumentSyntax arg, Ctx ctx)
    {
        var ev = new Eval();
        var index = inv.ArgumentList.Arguments.IndexOf(arg);
        // dict.TryGetValue(k, out var mensaje): los valores del diccionario.
        if (inv.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "TryGetValue" } tgv)
        {
            ev.Merge(EvaluateElements(tgv.Expression, ctx));
            return ev;
        }
        var methods = ResolveMethods(inv).ToList();
        if (methods.Count == 0) return Eval.Problem("out de un método no resuelto: " + Short(inv));
        foreach (var m in methods)
        {
            if (ctx.Stack.Contains(m)) continue;
            var ps = ParametersOf(m);
            var body = BodyOf(m);
            if (ps is null || body is null) continue;
            var pIndex = arg.NameColon is { } nc ? ps.Value.IndexOf(p => p.Identifier.ValueText == nc.Name.Identifier.ValueText) : index;
            if (pIndex < 0 || pIndex >= ps.Value.Count) continue;
            var pname = ps.Value[pIndex].Identifier.ValueText;
            var inner = ctx.Deeper(m) with { Binding = null };
            foreach (var n in body.DescendantNodesAndSelf())
            {
                if (n is AssignmentExpressionSyntax { Left: IdentifierNameSyntax left } a && left.Identifier.ValueText == pname && a.IsKind(SyntaxKind.SimpleAssignmentExpression))
                    ev.Merge(Evaluate(a.Right, inner));
                else if (n is ArgumentSyntax { Expression: IdentifierNameSyntax ai } inner2 && ai.Identifier.ValueText == pname && inner2.RefKindKeyword.IsKind(SyntaxKind.OutKeyword) && inner2.Parent?.Parent is InvocationExpressionSyntax innerInv)
                    ev.Merge(EvaluateOutArgument(innerInv, inner2, inner));
            }
        }
        if (ev.Templates.Count == 0 && ev.Problems.Count == 0) ev.Problems.Add("out sin texto: " + Short(inv));
        return ev;
    }

    private Eval EvaluateTupleElement(ExpressionSyntax source, int index, Ctx ctx)
    {
        switch (source)
        {
            case TupleExpressionSyntax t when index < t.Arguments.Count:
                return Evaluate(t.Arguments[index].Expression, ctx);
            case ConditionalExpressionSyntax c:
            {
                var ev = EvaluateTupleElement(c.WhenTrue, index, ctx);
                ev.Merge(EvaluateTupleElement(c.WhenFalse, index, ctx));
                return ev;
            }
            case InvocationExpressionSyntax inv:
            {
                var ev = new Eval();
                foreach (var m in ResolveMethods(inv))
                {
                    if (ctx.Stack.Contains(m) || ctx.Depth > MaxDepth) continue;
                    var inner = ctx.Deeper(m) with { Binding = null };
                    foreach (var r in ResultExpressions(m)) ev.Merge(EvaluateTupleElement(r, index, inner));
                }
                if (ev.Templates.Count == 0 && ev.Problems.Count == 0) ev.Problems.Add("tupla sin texto: " + Short(inv));
                return ev;
            }
            case AwaitExpressionSyntax aw:
                return EvaluateTupleElement(aw.Expression, index, ctx);
            case ParenthesizedExpressionSyntax pe:
                return EvaluateTupleElement(pe.Expression, index, ctx);
            case SwitchExpressionSyntax sw:
            {
                var ev = new Eval();
                foreach (var arm in sw.Arms)
                    if (arm.Expression is not ThrowExpressionSyntax) ev.Merge(EvaluateTupleElement(arm.Expression, index, ctx));
                return ev;
            }
            case ThrowExpressionSyntax:
                return new Eval();
            case IdentifierNameSyntax id:
            {
                var ev = new Eval();
                foreach (var decl in FindLocalDeclarations(id))
                    if (decl is VariableDeclaratorSyntax { Initializer.Value: { } init }) ev.Merge(EvaluateTupleElement(init, index, ctx));
                return ev;
            }
            case LiteralExpressionSyntax:
            case DefaultExpressionSyntax:
                return new Eval();
        }
        return Eval.Problem("tupla no soportada: " + Short(source));
    }

    private Eval EvaluateParameterCallers(ParameterSyntax p, Ctx ctx)
    {
        var owner = p.Parent?.Parent;
        var index = p.Parent switch
        {
            ParameterListSyntax pl => pl.Parameters.IndexOf(p),
            _ => 0,
        };
        string? name = owner switch
        {
            MethodDeclarationSyntax m => m.Identifier.ValueText,
            LocalFunctionStatementSyntax l => l.Identifier.ValueText,
            _ => null,
        };
        IEnumerable<InvocationExpressionSyntax> calls = Array.Empty<InvocationExpressionSyntax>();
        if (name is not null) calls = CallsOf(owner!);
        else if (owner is AnonymousFunctionExpressionSyntax || p.Parent is SimpleLambdaExpressionSyntax)
        {
            var lambda = owner is AnonymousFunctionExpressionSyntax af ? af : (AnonymousFunctionExpressionSyntax)p.Parent!;
            if (lambda.Parent is EqualsValueClauseSyntax { Parent: VariableDeclaratorSyntax v } && _invocations.TryGetValue(v.Identifier.ValueText, out var lc))
            {
                name = v.Identifier.ValueText;
                var scope = ScopeOf(v);
                calls = lc.Where(c => scope is null || scope.Span.Contains(c.Span));
            }
            else return Eval.Problem("parámetro de lambda: " + p.Identifier.ValueText);
        }
        else if (owner is ConstructorDeclarationSyntax || owner is TypeDeclarationSyntax)
            return Eval.Problem("parámetro de constructor: " + p.Identifier.ValueText);

        if (ctx.Hops >= Ctx.MaxHops) return Eval.Problem($"parámetro que viene de más de {Ctx.MaxHops} llamadas: {name}({p.Identifier.ValueText})");
        ctx = ctx with { Hops = ctx.Hops + 1 };
        var ev = new Eval();
        var count = 0;
        var sawCall = false;
        foreach (var call in calls)
        {
            if (++count > 300) break;
            if (ctx.Stack.Contains(call)) continue;
            sawCall = true;
            var a = owner is MethodDeclarationSyntax or LocalFunctionStatementSyntax ? ArgForParameter(call, owner, p) : Arg(call.ArgumentList.Arguments, p.Identifier.ValueText, index);
            if (a is null)
            {
                if (p.Default is not null) ev.Merge(Evaluate(p.Default.Value, ctx.Deeper(call) with { Binding = null }));
                continue;
            }
            ev.Merge(Evaluate(a, ctx.Deeper(call) with { Binding = null }));
        }
        if (!sawCall) ev.Problems.Add($"parámetro sin llamadas: {name}({p.Identifier.ValueText})");
        return ev;
    }

    private Eval EvaluateMemberAccess(MemberAccessExpressionSyntax ma, Ctx ctx)
    {
        var member = ma.Name.Identifier.ValueText;
        // ex.Message / e.InnerException.Message: el mensaje de otra excepción (se cosecha donde se lanzó).
        if (member == "Message" && ma.Expression is IdentifierNameSyntax recv && FindLocalDeclarations(recv).Any(d => d is CatchDeclarationSyntax or ParameterSyntax { Type: not null } && (d is CatchDeclarationSyntax || ((ParameterSyntax)d).Type!.ToString().EndsWith("Exception", StringComparison.Ordinal))))
            return Eval.Pass("mensaje de otra excepción: " + Short(ma));
        if (member is "Message" && ma.Expression.ToString().Contains("InnerException", StringComparison.Ordinal))
            return Eval.Pass("mensaje de otra excepción: " + Short(ma));

        if (member == "Description" && ma.Expression.ToString().Contains("ErrorDescriber", StringComparison.Ordinal))
            return Eval.Pass("mensaje de ASP.NET Identity (LocalizedIdentityErrorDescriber, ya bilingüe): " + Short(ma));

        if (ma.Expression is ThisExpressionSyntax)
        {
            var nodes = LookupMember(ma, null, member).Where(n => n is not MethodDeclarationSyntax).ToList();
            var ev = new Eval();
            foreach (var n in nodes) ev.Merge(EvaluateMember(n, ctx with { Binding = null }, null));
            return ev.Templates.Count > 0 || ev.Problems.Count > 0 ? Finish(ev, ma, ctx) : (ctx.Whole ? Eval.Problem("miembro no resuelto: " + Short(ma)) : Eval.Of(Tpl.HoleOnly(OriginOf(ma))));
        }

        // A.B con A variable local o parámetro: miembro de un objeto (resultado de validación, entidad…).
        if (ma.Expression is IdentifierNameSyntax rid && FindLocalDeclarations(rid).Any())
        {
            if (!ctx.Whole) return Eval.Of(Tpl.HoleOnly(OriginOf(ma)));
            if (member == "Message" && (TypeOf(rid)?.EndsWith("Exception", StringComparison.Ordinal) == true || FindLocalDeclarations(rid).Any(d => d is CatchDeclarationSyntax)))
                return Eval.Pass("mensaje de otra excepción: " + Short(ma));
            var objEv = EvaluateObjectMember(rid, member, ctx);
            if (member == "Message" && objEv.Templates.Count == 0) return Eval.Pass("mensaje de otro objeto (no se ve su origen): " + Short(ma));
            return objEv;
        }

        var typeName = LastName(ma.Expression);
        if (typeName is not null && IsNamePath(ma.Expression))
        {
            var nodes = LookupMember(ma, typeName, member).Where(n => n is not MethodDeclarationSyntax).ToList();
            if (nodes.Count > 0)
            {
                var ev = new Eval();
                foreach (var n in nodes) ev.Merge(EvaluateMember(n, ctx with { Binding = null }, null));
                return Finish(ev, ma, ctx);
            }
        }
        if (!ctx.Whole) return Eval.Of(Tpl.HoleOnly(OriginOf(ma)));
        return EvaluateObjectMember(ma.Expression, member, ctx);
    }

    private static bool IsNamePath(ExpressionSyntax e) => e switch
    {
        IdentifierNameSyntax or GenericNameSyntax or QualifiedNameSyntax or PredefinedTypeSyntax => true,
        MemberAccessExpressionSyntax m => IsNamePath(m.Expression),
        AliasQualifiedNameSyntax => true,
        _ => false,
    };

    /// <summary>
    /// <c>result.Error</c> con <c>var result = Rules.Check(…)</c>: se siguen los objetos que llegan a la variable (creaciones
    /// <c>new T(…)</c> en los métodos que la arman) y se toma el argumento o la asignación del miembro; si no se ve la creación,
    /// se busca por el tipo (devuelto por el método o declarado) en todas las creaciones de ese tipo; si tampoco hay tipo, en los
    /// tipos que tienen un parámetro o propiedad con ese nombre (pocos candidatos). <c>e.Value</c> de un elemento de un
    /// diccionario de errores se resuelve con el diccionario.
    /// </summary>
    private Eval EvaluateObjectMember(ExpressionSyntax receiver, string member, Ctx ctx)
    {
        var ev = new Eval();
        // content?.SkipReason / decision.Message: los mensajes de los sitios de ese tipo (MessageSinks).
        if (SinkMemberType(receiver, member) is { } sinkType)
        {
            ev.Merge(SinkTemplates(sinkType));
            if (ev.Templates.Count > 0 || ev.Passthrough) return ev;
        }
        if (member is "Value" or "Description" && NavigationRoot(receiver) is { } navRoot && !ReferenceEquals(navRoot, receiver))
        {
            ev.Merge(EvaluateElements(navRoot, ctx));
            if (ev.Templates.Count > 0) return ev;
        }
        // r.Error con r = (string? Reason, string? Error): elemento de la tupla por nombre.
        if (TupleIndexOf(receiver, member) is var tupleIndex and >= 0)
        {
            foreach (var src in receiver is IdentifierNameSyntax tid ? LocalSources(tid) : new[] { receiver })
                ev.Merge(EvaluateTupleElement(src, tupleIndex, ctx));
            if (ev.Templates.Count > 0) return ev;
        }
        if (receiver is IdentifierNameSyntax rid)
        {
            foreach (var decl in FindLocalDeclarations(rid))
            {
                var source = decl switch
                {
                    VariableDeclaratorSyntax { Initializer.Value: { } init } => init,
                    SingleVariableDesignationSyntax s when s.Ancestors().OfType<IsPatternExpressionSyntax>().FirstOrDefault() is { } isp => isp.Expression,
                    ForEachStatementSyntax fe => fe.Expression,
                    _ => null,
                };
                if (source is null) continue;
                if (decl is ForEachStatementSyntax || (member is "Value" && NavigationRoot(source) is { } r2 && !ReferenceEquals(r2, source)))
                {
                    var root = decl is ForEachStatementSyntax ? source : NavigationRoot(source)!;
                    ev.Merge(EvaluateElements(root, ctx));
                    if (ev.Templates.Count > 0) continue;
                }
                foreach (var e in FieldSources(source, member, 0)) ev.Merge(Evaluate(e, ctx));
            }
        }
        else
        {
            foreach (var e in FieldSources(receiver, member, 0)) ev.Merge(Evaluate(e, ctx));
        }
        if (ev.Templates.Count == 0)
        {
            // Por tipo: el de la variable o, si no se sabe, los tipos con un miembro con ese nombre.
            var type = TypeOf(receiver);
            var types = type is not null && _types.ContainsKey(type) ? new List<string> { type } : TypesWithMember(member);
            foreach (var t in types)
            {
                if (_members.TryGetValue((t, member), out var computed))
                    foreach (var n in computed.Where(n => n is not MethodDeclarationSyntax)) ev.Merge(EvaluateMember(n, ctx with { Binding = null }, null));
                if (_creations.TryGetValue(t, out var creations))
                    foreach (var c in creations.Take(300))
                        foreach (var e in MemberFromCreation(c, member, t)) ev.Merge(Evaluate(e, ctx));
            }
        }
        if (ev.Templates.Count == 0 && ev.Problems.Count == 0 && !ev.Passthrough)
            ev.Problems.Add($"miembro de variable no resuelto: {Short(receiver)}.{member}");
        return ev;
    }

    /// <summary>Tipos con un parámetro de constructor primario o una propiedad llamada así (si son pocos).</summary>
    private static bool IsMessageLikeName(string name)
        => new[] { "Message", "Msg", "Error", "Reason", "Problem", "Blocker", "Warning", "Title", "Detail", "Text" }.Any(k => name.Contains(k, StringComparison.Ordinal));

    private List<string> TypesWithMember(string member)
    {
        if (!IsMessageLikeName(member)) return new List<string>();
        var camel = char.ToLowerInvariant(member[0]) + member[1..];
        var result = _types.Where(kv => kv.Value.Any(d =>
                d.ParameterList?.Parameters.Any(p => p.Identifier.ValueText == member || p.Identifier.ValueText == camel) == true
                || d.Members.OfType<PropertyDeclarationSyntax>().Any(p => p.Identifier.ValueText == member)))
            .Select(kv => kv.Key).ToList();
        return result.Count <= 8 ? result : new List<string>();
    }

    private string? TypeOf(ExpressionSyntax e) => TypeSyntaxOf(e) is { } t ? UnwrapType(t) : null;

    /// <summary>Tipo declarado de una expresión cuando se puede leer de la sintaxis (variables, parámetros, métodos, propiedades, índices).</summary>
    private TypeSyntax? TypeSyntaxOf(ExpressionSyntax e, int depth = 0)
    {
        if (depth > 6) return null;
        switch (e)
        {
            case IdentifierNameSyntax id:
                foreach (var decl in FindLocalDeclarations(id))
                {
                    switch (decl)
                    {
                        case VariableDeclaratorSyntax v:
                            var declared = (v.Parent as VariableDeclarationSyntax)?.Type;
                            if (declared is not null && !declared.IsVar) return declared;
                            if (v.Initializer?.Value is { } init) return TypeSyntaxOf(init, depth + 1);
                            break;
                        case ParameterSyntax p when p.Type is not null:
                            return p.Type;
                        case SingleVariableDesignationSyntax s when s.Parent is DeclarationPatternSyntax dp:
                            return dp.Type;
                        case SingleVariableDesignationSyntax sp when sp.Parent is RecursivePatternSyntax or VarPatternSyntax && sp.Ancestors().OfType<IsPatternExpressionSyntax>().FirstOrDefault() is { } isp:
                            return (sp.Parent as RecursivePatternSyntax)?.Type ?? TypeSyntaxOf(isp.Expression, depth + 1);
                        case SingleVariableDesignationSyntax s2 when s2.Parent is DeclarationExpressionSyntax de && !de.Type.IsVar:
                            return de.Type;
                        case SingleVariableDesignationSyntax s3 when s3.Parent is DeclarationExpressionSyntax { Parent: ArgumentSyntax arg } && arg.RefKindKeyword.IsKind(SyntaxKind.OutKeyword) && arg.Parent?.Parent is InvocationExpressionSyntax inv:
                            var idx = inv.ArgumentList.Arguments.IndexOf(arg);
                            foreach (var m in ResolveMethods(inv))
                                if (ParametersOf(m) is { } ps && idx < ps.Count && ps[idx].Type is { } pt) return pt;
                            break;
                        case SingleVariableDesignationSyntax s4 when DeconstructionSource(s4) is { } ds:
                            var tupleType = Unwrap(TypeSyntaxOf(ds.Source, depth + 1));
                            while (tupleType is NullableTypeSyntax nt) tupleType = nt.ElementType;
                            if (tupleType is TupleTypeSyntax tts && ds.Index < tts.Elements.Count) return tts.Elements[ds.Index].Type;
                            break;
                        case ForEachStatementSyntax fe:
                            if (!fe.Type.IsVar) return fe.Type;
                            return ElementTypeOf(TypeSyntaxOf(fe.Expression, depth + 1));
                    }
                }
                // Campo o propiedad de la clase.
                foreach (var n in LookupMember(id, null, id.Identifier.ValueText))
                    if (MemberType(n) is { } mt) return mt;
                return null;
            case ObjectCreationExpressionSyntax oc: return oc.Type;
            case AwaitExpressionSyntax aw: return Unwrap(TypeSyntaxOf(aw.Expression, depth + 1));
            case ParenthesizedExpressionSyntax p: return TypeSyntaxOf(p.Expression, depth + 1);
            case PostfixUnaryExpressionSyntax pu: return TypeSyntaxOf(pu.Operand, depth + 1);
            case ConditionalExpressionSyntax c: return TypeSyntaxOf(c.WhenTrue, depth + 1) ?? TypeSyntaxOf(c.WhenFalse, depth + 1);
            case ElementAccessExpressionSyntax ea: return ElementTypeOf(TypeSyntaxOf(ea.Expression, depth + 1));
            case InvocationExpressionSyntax inv2:
                if (inv2.Expression is MemberAccessExpressionSyntax { Name.Identifier.ValueText: "First" or "Single" or "FirstOrDefault" or "SingleOrDefault" or "Last" or "LastOrDefault" or "ElementAt" } nav)
                    return ElementTypeOf(TypeSyntaxOf(nav.Expression, depth + 1));
                foreach (var m in ResolveMethods(inv2))
                {
                    if (m is MethodDeclarationSyntax md) return md.ReturnType;
                    if (m is LocalFunctionStatementSyntax lf) return lf.ReturnType;
                }
                return null;
            case MemberAccessExpressionSyntax ma:
                if (IsNamePath(ma.Expression) && LastName(ma.Expression) is { } tn && _types.ContainsKey(ResolveTypeName(ma, tn)))
                {
                    foreach (var n in LookupMember(ma, tn, ma.Name.Identifier.ValueText))
                        if (MemberType(n) is { } mt) return mt;
                    return null;
                }
                var owner = TypeSyntaxOf(ma.Expression, depth + 1) is { } ot ? UnwrapType(ot) : null;
                return owner is null ? null : MemberTypeIn(owner, ma.Name.Identifier.ValueText);
            default: return null;
        }
    }

    private static TypeSyntax? MemberType(SyntaxNode n) => n switch
    {
        PropertyDeclarationSyntax p => p.Type,
        VariableDeclaratorSyntax { Parent: VariableDeclarationSyntax vd } when !vd.Type.IsVar => vd.Type,
        MethodDeclarationSyntax m => m.ReturnType,
        _ => null,
    };

    /// <summary>Tipo de un miembro (propiedad, campo o parámetro del constructor primario) de un tipo por nombre.</summary>
    private TypeSyntax? MemberTypeIn(string type, string member)
    {
        if (_members.TryGetValue((type, member), out var nodes))
            foreach (var n in nodes)
                if (n is not MethodDeclarationSyntax && MemberType(n) is { } mt) return mt;
        if (_types.TryGetValue(type, out var decls))
            foreach (var d in decls)
                if (d.ParameterList?.Parameters.FirstOrDefault(p => p.Identifier.ValueText == member) is { Type: { } pt }) return pt;
        return null;
    }

    private static TypeSyntax? Unwrap(TypeSyntax? t)
        => t is GenericNameSyntax { Identifier.ValueText: "Task" or "ValueTask", TypeArgumentList.Arguments.Count: 1 } g ? g.TypeArgumentList.Arguments[0] : t;

    /// <summary>Tipo de los elementos de una colección: T[] → T; List&lt;T&gt; → T; Dictionary&lt;K, V&gt; → V.</summary>
    private static TypeSyntax? ElementTypeOf(TypeSyntax? t)
    {
        while (t is NullableTypeSyntax n) t = n.ElementType;
        t = Unwrap(t);
        while (t is NullableTypeSyntax n2) t = n2.ElementType;
        if (t is QualifiedNameSyntax q) t = q.Right;
        return t switch
        {
            ArrayTypeSyntax a => a.ElementType,
            GenericNameSyntax g when g.TypeArgumentList.Arguments.Count >= 1 => g.TypeArgumentList.Arguments[^1],
            _ => null,
        };
    }

    /// <summary>Índice del elemento con ese nombre en la tupla que devuelve el método (<c>(string? Reason, string? Error)</c>).</summary>
    private int TupleIndexOf(ExpressionSyntax source, string member)
    {
        var t = Unwrap(TypeSyntaxOf(source));
        while (t is NullableTypeSyntax n) t = n.ElementType;
        if (t is TupleTypeSyntax tt)
            for (var i = 0; i < tt.Elements.Count; i++)
                if (tt.Elements[i].Identifier.ValueText == member) return i;
        return -1;
    }

    /// <summary>Task&lt;T&gt;, ValueTask&lt;T&gt;, T? → T; nombre simple.</summary>
    private static string? UnwrapType(TypeSyntax t)
    {
        while (true)
        {
            switch (t)
            {
                case NullableTypeSyntax n: t = n.ElementType; continue;
                case GenericNameSyntax g when g.Identifier.ValueText is "Task" or "ValueTask" && g.TypeArgumentList.Arguments.Count == 1: t = g.TypeArgumentList.Arguments[0]; continue;
                case QualifiedNameSyntax q: t = q.Right; continue;
            }
            return t is TupleTypeSyntax ? null : LastName(t);
        }
    }

    /// <summary>Expresiones que llegan a receptor.Miembro siguiendo las creaciones visibles del objeto.</summary>
    private IEnumerable<ExpressionSyntax> FieldSources(ExpressionSyntax source, string member, int depth)
    {
        foreach (var creation in ObjectSources(source, depth))
            foreach (var e in MemberFromCreation(creation, member, null)) yield return e;
    }

    private IEnumerable<ExpressionSyntax> ObjectSources(ExpressionSyntax source, int depth)
    {
        if (depth > 4) yield break;
        switch (source)
        {
            case BaseObjectCreationExpressionSyntax:
                yield return source;
                break;
            case AwaitExpressionSyntax aw:
                foreach (var x in ObjectSources(aw.Expression, depth + 1)) yield return x;
                break;
            case ParenthesizedExpressionSyntax pe:
                foreach (var x in ObjectSources(pe.Expression, depth + 1)) yield return x;
                break;
            case ConditionalExpressionSyntax c:
                foreach (var x in ObjectSources(c.WhenTrue, depth + 1)) yield return x;
                foreach (var x in ObjectSources(c.WhenFalse, depth + 1)) yield return x;
                break;
            case SwitchExpressionSyntax sw:
                foreach (var arm in sw.Arms) foreach (var x in ObjectSources(arm.Expression, depth + 1)) yield return x;
                break;
            case IdentifierNameSyntax id:
                foreach (var d in FindLocalDeclarations(id))
                    if (d is VariableDeclaratorSyntax { Initializer.Value: { } vi })
                        foreach (var x in ObjectSources(vi, depth + 1)) yield return x;
                break;
            case InvocationExpressionSyntax inv:
                foreach (var m in ResolveMethods(inv))
                    foreach (var r in ResultExpressions(m))
                        foreach (var x in ObjectSources(r, depth + 1)) yield return x;
                break;
            case MemberAccessExpressionSyntax ma:
                // Fábricas estáticas: Result.Fail("…") / CheckResult.Ok
                foreach (var n in LookupMember(ma, LastName(ma.Expression), ma.Name.Identifier.ValueText))
                    foreach (var r in ResultExpressions(n))
                        foreach (var x in ObjectSources(r, depth + 1)) yield return x;
                break;
        }
    }

    private IEnumerable<ExpressionSyntax> MemberFromCreation(ExpressionSyntax creation, string member, string? knownType)
    {
        if (creation is not BaseObjectCreationExpressionSyntax oc) yield break;
        var camel = char.ToLowerInvariant(member[0]) + member[1..];
        if (oc.Initializer is not null)
            foreach (var asg in oc.Initializer.Expressions.OfType<AssignmentExpressionSyntax>())
                if (asg.Left is IdentifierNameSyntax l && l.Identifier.ValueText == member) yield return asg.Right;
        if (oc.ArgumentList is null) yield break;
        var args = oc.ArgumentList.Arguments;
        var named = false;
        foreach (var a in args)
            if (a.NameColon?.Name.Identifier.ValueText is { } nn && (nn == member || nn == camel)) { named = true; yield return a.Expression; }
        if (named) yield break;
        var typeName = knownType ?? (oc is ObjectCreationExpressionSyntax o ? LastName(o.Type) : ImplicitTargetType(oc));
        if (typeName is null || !_types.TryGetValue(typeName, out var decls)) yield break;
        foreach (var d in decls)
        {
            if (d.ParameterList is not null)
            {
                var ps = d.ParameterList.Parameters;
                var idx = ps.IndexOf(p => p.Identifier.ValueText == member || p.Identifier.ValueText == camel);
                if (idx >= 0 && Arg(args, ps[idx].Identifier.ValueText, idx) is { } a2) yield return a2;
            }
            // Constructor explícito que asigna Member = parámetro.
            foreach (var ctor in d.Members.OfType<ConstructorDeclarationSyntax>())
            {
                var cps = ctor.ParameterList.Parameters;
                if (args.Count > cps.Count || args.Count < RequiredCount(cps)) continue;
                var body = (SyntaxNode?)ctor.Body ?? ctor.ExpressionBody;
                if (body is null) continue;
                foreach (var asg in body.DescendantNodesAndSelf().OfType<AssignmentExpressionSyntax>())
                {
                    var left = asg.Left is MemberAccessExpressionSyntax { Expression: ThisExpressionSyntax } thisMa ? thisMa.Name.Identifier.ValueText : (asg.Left as IdentifierNameSyntax)?.Identifier.ValueText;
                    if (left != member || asg.Right is not IdentifierNameSyntax rp) continue;
                    var pidx = cps.IndexOf(p => p.Identifier.ValueText == rp.Identifier.ValueText);
                    if (pidx >= 0 && Arg(args, cps[pidx].Identifier.ValueText, pidx) is { } a3) yield return a3;
                }
            }
        }
    }

    /// <summary>Tipo destino de <c>new(…)</c>: el del método que lo devuelve o el de la variable declarada.</summary>
    private static string? ImplicitTargetType(SyntaxNode creation)
    {
        var parent = creation.Parent;
        while (parent is ParenthesizedExpressionSyntax or ConditionalExpressionSyntax or SwitchExpressionArmSyntax or SwitchExpressionSyntax or AwaitExpressionSyntax) parent = parent.Parent;
        switch (parent)
        {
            case ReturnStatementSyntax or ArrowExpressionClauseSyntax:
                var owner = parent.Ancestors().FirstOrDefault(a => a is MethodDeclarationSyntax or LocalFunctionStatementSyntax or PropertyDeclarationSyntax or AnonymousFunctionExpressionSyntax);
                return owner switch
                {
                    MethodDeclarationSyntax m => UnwrapType(m.ReturnType),
                    LocalFunctionStatementSyntax l => UnwrapType(l.ReturnType),
                    PropertyDeclarationSyntax p => UnwrapType(p.Type),
                    _ => null,
                };
            case EqualsValueClauseSyntax { Parent: VariableDeclaratorSyntax { Parent: VariableDeclarationSyntax vd } } when !vd.Type.IsVar:
                return UnwrapType(vd.Type);
            default:
                return null;
        }
    }

    /// <summary>
    /// Quita la navegación de colecciones (<c>x[0]</c>, <c>.First()</c>, <c>.Values</c>, <c>.Value</c>…) y devuelve la colección
    /// de origen; null si la expresión no navega.
    /// </summary>
    private static ExpressionSyntax? NavigationRoot(ExpressionSyntax e)
    {
        var cur = e;
        var moved = false;
        while (true)
        {
            switch (cur)
            {
                case ElementAccessExpressionSyntax ea: cur = ea.Expression; moved = true; continue;
                case PostfixUnaryExpressionSyntax pu when pu.IsKind(SyntaxKind.SuppressNullableWarningExpression): cur = pu.Operand; continue;
                case InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax { Name.Identifier.ValueText: "First" or "Single" or "FirstOrDefault" or "SingleOrDefault" or "Last" or "LastOrDefault" or "ElementAt" or "ToList" or "ToArray" or "Distinct" or "OrderBy" or "Take" } m }:
                    cur = m.Expression; moved = true; continue;
                case MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Values" or "Value" } mv:
                    cur = mv.Expression; moved = true; continue;
            }
            return moved ? cur : null;
        }
    }

    /// <summary>Mensajes que pueden salir de una colección (lista de textos o diccionario de errores).</summary>
    private Eval EvaluateElements(ExpressionSyntax coll, Ctx ctx, int depth = 0)
    {
        var ev = new Eval();
        if (depth > 4) return Eval.Problem("colección demasiado anidada: " + Short(coll));
        if (coll is BaseObjectCreationExpressionSyntax { Initializer: null }) return ev; // colección que nace vacía
        switch (coll)
        {
            case IdentifierNameSyntax id when !FindLocalDeclarations(id).Any():
                // Campo o propiedad de la clase: diccionario o lista de mensajes con inicializador.
                foreach (var n in LookupMember(id, null, id.Identifier.ValueText).Where(n => n is not MethodDeclarationSyntax))
                    foreach (var r in ResultExpressions(n)) ev.Merge(EvaluateElements(r, ctx, depth + 1));
                break;
            case MemberAccessExpressionSyntax sm when IsNamePath(sm.Expression) && LastName(sm.Expression) is { } smt && _types.ContainsKey(ResolveTypeName(sm, smt)):
                foreach (var n in LookupMember(sm, smt, sm.Name.Identifier.ValueText).Where(n => n is not MethodDeclarationSyntax))
                    foreach (var r in ResultExpressions(n)) ev.Merge(EvaluateElements(r, ctx, depth + 1));
                break;
            case IdentifierNameSyntax id:
                if (IsErrorsArg(id)) { ev.Merge(EvaluateErrors(id)); if (ev.Templates.Count > 0) return ev; }
                foreach (var decl in FindLocalDeclarations(id))
                {
                    if (decl is VariableDeclaratorSyntax { Initializer.Value: { } init }) ev.Merge(EvaluateElements(init, ctx, depth + 1));
                    if (decl is ForEachStatementSyntax fe) ev.Merge(EvaluateElements(fe.Expression, ctx, depth + 1));
                    var scope = ScopeOf(decl);
                    if (scope is null) continue;
                    foreach (var inv in scope.DescendantNodes().OfType<InvocationExpressionSyntax>())
                    {
                        if (inv.Expression is not MemberAccessExpressionSyntax { Expression: IdentifierNameSyntax t } ma || t.Identifier.ValueText != id.Identifier.ValueText) continue;
                        var args = inv.ArgumentList.Arguments;
                        switch (ma.Name.Identifier.ValueText)
                        {
                            case "Add" when args.Count == 1: ev.Merge(Evaluate(args[0].Expression, ctx)); break;
                            case "Add" or "TryAdd" when args.Count == 2: ev.Merge(ErrorValueLeaves(args[1].Expression)); break;
                            case "Insert" when args.Count == 2: ev.Merge(Evaluate(args[1].Expression, ctx)); break;
                            case "AddRange" when args.Count == 1: ev.Merge(EvaluateElements(args[0].Expression, ctx, depth + 1)); break;
                        }
                    }
                }
                break;
            case MemberAccessExpressionSyntax ma2:
                if (NavigationRoot(ma2) is { } nr) return EvaluateElements(nr, ctx, depth + 1);
                foreach (var src in ma2.Expression is IdentifierNameSyntax rid ? LocalSources(rid) : new[] { ma2.Expression })
                    foreach (var e in FieldSources(src, ma2.Name.Identifier.ValueText, 0)) ev.Merge(EvaluateElements(e, ctx, depth + 1));
                if (ev.Templates.Count == 0)
                {
                    var t = TypeOf(ma2.Expression);
                    if (t is not null && _creations.TryGetValue(t, out var creations))
                        foreach (var c in creations.Take(100))
                            foreach (var e in MemberFromCreation(c, ma2.Name.Identifier.ValueText, t)) ev.Merge(EvaluateElements(e, ctx, depth + 1));
                }
                break;
            case InvocationExpressionSyntax { Expression: MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Select" } sel } selInv
                when selInv.ArgumentList.Arguments.FirstOrDefault()?.Expression is AnonymousFunctionExpressionSyntax lambda && lambda.ExpressionBody is { } body:
                ev.Merge(Evaluate(body, ctx));
                if (ev.Templates.Count == 0) ev.Merge(EvaluateElements(sel.Expression, ctx, depth + 1));
                break;
            case InvocationExpressionSyntax inv2:
                if (NavigationRoot(inv2) is { } nr2) return EvaluateElements(nr2, ctx, depth + 1);
                foreach (var m in ResolveMethods(inv2))
                    foreach (var r in ResultExpressions(m)) ev.Merge(EvaluateElements(r, ctx.Deeper(m), depth + 1));
                if (ev.Templates.Count == 0 && IsErrorsArg(inv2)) ev.Merge(EvaluateErrors(inv2));
                break;
            case AwaitExpressionSyntax aw:
                return EvaluateElements(aw.Expression, ctx, depth + 1);
            case ElementAccessExpressionSyntax:
                if (NavigationRoot(coll) is { } nr3) return EvaluateElements(nr3, ctx, depth + 1);
                break;
            case ConditionalExpressionSyntax c:
                ev.Merge(EvaluateElements(c.WhenTrue, ctx, depth + 1));
                ev.Merge(EvaluateElements(c.WhenFalse, ctx, depth + 1));
                break;
            case BaseObjectCreationExpressionSyntax or CollectionExpressionSyntax or ArrayCreationExpressionSyntax or ImplicitArrayCreationExpressionSyntax:
                if (coll is BaseObjectCreationExpressionSyntax oc && oc.ToString().Contains("Dictionary", StringComparison.Ordinal)) ev.Merge(EvaluateErrors(coll));
                else ev.Merge(ErrorValueLeaves(coll));
                break;
            case LiteralExpressionSyntax or InterpolatedStringExpressionSyntax:
                ev.Merge(Evaluate(coll, ctx));
                break;
        }
        if (ev.Templates.Count == 0 && ev.Problems.Count == 0 && !ev.Passthrough) ev.Problems.Add("colección sin textos resolubles: " + Short(coll));
        return ev;
    }

    /// <summary>Expresiones de los elementos de una colección: yield return, inicializadores y .Add(x) de la lista local.</summary>
    private IEnumerable<ExpressionSyntax> ElementSources(ExpressionSyntax coll, int depth)
    {
        if (depth > 4) yield break;
        switch (coll)
        {
            case InvocationExpressionSyntax inv:
                if (NavigationRoot(inv) is { } nr) { foreach (var x in ElementSources(nr, depth + 1)) yield return x; break; }
                foreach (var m in ResolveMethods(inv))
                {
                    var body = BodyOf(m);
                    var isIterator = body?.DescendantNodes(n => n is not AnonymousFunctionExpressionSyntax and not LocalFunctionStatementSyntax).OfType<YieldStatementSyntax>().Any() == true;
                    foreach (var r in ResultExpressions(m))
                    {
                        if (isIterator) yield return r;
                        else foreach (var x in ElementSources(r, depth + 1)) yield return x;
                    }
                }
                break;
            case AwaitExpressionSyntax aw:
                foreach (var x in ElementSources(aw.Expression, depth + 1)) yield return x;
                break;
            case IdentifierNameSyntax id:
                foreach (var d in FindLocalDeclarations(id))
                {
                    if (d is VariableDeclaratorSyntax { Initializer.Value: { } init }) foreach (var x in ElementSources(init, depth + 1)) yield return x;
                    if (ScopeOf(d) is not { } scope) continue;
                    foreach (var add in scope.DescendantNodes().OfType<InvocationExpressionSyntax>())
                        if (add.Expression is MemberAccessExpressionSyntax { Expression: IdentifierNameSyntax t, Name.Identifier.ValueText: "Add" } && t.Identifier.ValueText == id.Identifier.ValueText && add.ArgumentList.Arguments.Count == 1)
                            yield return add.ArgumentList.Arguments[0].Expression;
                }
                break;
            case CollectionExpressionSyntax ce:
                foreach (var el in ce.Elements.OfType<ExpressionElementSyntax>()) yield return el.Expression;
                break;
            case ImplicitArrayCreationExpressionSyntax ia:
                foreach (var e in ia.Initializer.Expressions) yield return e;
                break;
            case ArrayCreationExpressionSyntax { Initializer: { } ai }:
                foreach (var e in ai.Expressions) yield return e;
                break;
            case BaseObjectCreationExpressionSyntax { Initializer: { } oi }:
                foreach (var e in oi.Expressions) yield return e;
                break;
            case ConditionalExpressionSyntax c:
                foreach (var x in ElementSources(c.WhenTrue, depth + 1)) yield return x;
                foreach (var x in ElementSources(c.WhenFalse, depth + 1)) yield return x;
                break;
        }
    }

    private static IEnumerable<ExpressionSyntax> LocalSources(IdentifierNameSyntax id)
    {
        foreach (var d in FindLocalDeclarations(id))
            if (d is VariableDeclaratorSyntax { Initializer.Value: { } v }) yield return v;
            else if (d is SingleVariableDesignationSyntax s && s.Ancestors().OfType<IsPatternExpressionSyntax>().FirstOrDefault() is { } isp) yield return isp.Expression;
    }

    // ───────────────────────────── Plantillas ─────────────────────────────

    private abstract record Part;
    private sealed record TextPart(string Value) : Part;
    private sealed record HolePart(int Index) : Part;

    /// <summary>Plantilla en construcción: partes de texto (sin escapar) y huecos con índice.</summary>
    private sealed class Tpl
    {
        private readonly List<Part> _parts;
        private string? _rendered;
        public MessageOrigin? Origin { get; }

        private Tpl(List<Part> parts, MessageOrigin? origin) { _parts = parts; Origin = origin; }

        public static Tpl Empty(MessageOrigin? origin) => new(new List<Part>(), origin);
        public static Tpl HoleOnly(MessageOrigin? origin) => new(new List<Part> { new HolePart(0) }, null) { };
        public bool IsHoleOnly => _parts.All(p => p is HolePart || p is TextPart { Value.Length: 0 });

        public int HoleCount => _parts.OfType<HolePart>().Select(h => h.Index + 1).DefaultIfEmpty(0).Max();

        /// <summary>Literal: si trae marcadores de formato válidos ({0}, {1:N2}) se lee como formato; si no, es texto tal cual.</summary>
        public static Tpl FromLiteral(string value, MessageOrigin origin)
            => MessageTemplateRule.TryParseFormat(value, out var parsed)
                ? new Tpl(parsed.Select(p => p.IsHole ? (Part)new HolePart(p.Index) : new TextPart(p.Text)).ToList(), origin)
                : new Tpl(new List<Part> { new TextPart(value) }, origin);

        public static Tpl FromInterpolation(InterpolatedStringExpressionSyntax s, MessageOrigin origin)
        {
            var parts = new List<Part>();
            var i = 0;
            // En $"…" y $@"…" las llaves literales van dobladas en el código ({{): ValueText no las desdobla. En $$"""…""" no se doblan.
            var multiDollar = s.StringStartToken.Text.StartsWith("$$", StringComparison.Ordinal);
            foreach (var c in s.Contents)
            {
                if (c is InterpolatedStringTextSyntax text)
                {
                    var value = text.TextToken.ValueText;
                    if (!multiDollar) value = value.Replace("{{", "{", StringComparison.Ordinal).Replace("}}", "}", StringComparison.Ordinal);
                    parts.Add(new TextPart(value));
                }
                else parts.Add(new HolePart(i++));
            }
            return new Tpl(parts, origin);
        }

        /// <summary>Plantilla usada como formato de string.Format: ya trae sus índices.</summary>
        public Tpl AsFormat() => this;

        public Tpl Concat(Tpl other)
        {
            var shift = HoleCount;
            var parts = new List<Part>(_parts);
            parts.AddRange(other._parts.Select(p => p is HolePart h ? new HolePart(h.Index + shift) : p));
            return new Tpl(parts, Origin ?? other.Origin) { };
        }

        public string Render() => _rendered ??= MessageTemplateRule.Render(_parts.Select(p => p is HolePart h ? MessageTemplateRule.Piece.Hole(h.Index) : MessageTemplateRule.Piece.Literal(((TextPart)p).Value)));
    }

    // ───────────────────────────── Filtros ─────────────────────────────

    private static readonly Regex SpanishLetters = new("[áéíóúñüÁÉÍÓÚÑÜ¿¡]", RegexOptions.Compiled);
    private static readonly Regex LongWord = new("[A-Za-záéíóúñüÁÉÍÓÚÑÜ]{4,}", RegexOptions.Compiled);
    private static readonly Regex ShortWord = new("[A-Za-záéíóúñüÁÉÍÓÚÑÜ]{3,}", RegexOptions.Compiled);
    private static readonly Regex Placeholder = new(@"\{\d+\}", RegexOptions.Compiled);
    private static readonly Regex Sql = new(@"^\s*(SELECT|INSERT|UPDATE|DELETE|WITH|EXEC|MERGE|CREATE|ALTER|DROP|DECLARE|IF\s+(NOT\s+)?EXISTS)\b|\bFROM\s+\[?\w+\]?\.|\[dbo\]", RegexOptions.Compiled);
    private static readonly Regex Url = new(@"^(https?://|/api/|/hubs/|~/|\./)|^/[\w\-/{}.]*$", RegexOptions.Compiled);
    private static readonly Regex DateFormat = new(@"^[yMdHhmsfFtzK:/\-. ',T]+$|yyyy|HH:mm", RegexOptions.Compiled);
    private static readonly Regex RegexLike = new(@"^\^|\(\?<|\\d|\\s|\\w|\[\^?[A-Za-z0-9]-", RegexOptions.Compiled);
    private static readonly Regex Json = new(@"^\s*(\{\s*""|\[\s*\{|\[\s*""|\{\{\s*"")", RegexOptions.Compiled);
    private static readonly Regex Mime = new(@"^(application|text|image|audio|video|multipart)/[\w.+\-]+", RegexOptions.Compiled);
    private static readonly Regex EnglishWord = new(@"\b(the|of|and|you|your|this|that|is|are|was|to|with|for|has|have|must|cannot|not|please|will|by)\b", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex SpanishWord = new(@"\b(el|la|los|las|de|del|que|se|en|un|una|por|para|con|es|su|sus|ya|al|lo|le|y|o)\b", RegexOptions.Compiled | RegexOptions.IgnoreCase);
    private static readonly Regex Email = new(@"^[^\s@]+@[^\s@]+$", RegexOptions.Compiled);

    /// <summary>Motivo para descartar la plantilla, o null si es un mensaje al usuario. Ver el resumen de la clase.</summary>
    public static string? Classify(string template, string kind)
    {
        var withoutHoles = Placeholder.Replace(template, " ").Trim();
        if (template.Trim().Length == 0) return "vacía";
        if (withoutHoles.Count(char.IsLetter) < 2) return "solo valores o signos";
        // Entidades y mensajes cortos («Rol», «Sin IVU.»): basta una palabra de 3 letras.
        var wordRule = kind is "entity" or "message" ? ShortWord : LongWord;
        if (!SpanishLetters.IsMatch(template) && !wordRule.IsMatch(withoutHoles)) return "sin letras españolas ni palabras de 4 letras o más (3 en mensajes y entidades)";
        if (Sql.IsMatch(template)) return "SQL";
        if (Json.IsMatch(template)) return "JSON";
        if (!SpanishLetters.IsMatch(template) && EnglishWord.IsMatch(template) && !SpanishWord.IsMatch(template)) return "texto en inglés (no es la llave en español)";
        {
            if (Url.IsMatch(template)) return "URL o ruta";
            if (Mime.IsMatch(template)) return "tipo MIME";
            if (Email.IsMatch(template)) return "correo";
            if (DateFormat.IsMatch(template) && !template.Trim().Contains(' ')) return "formato de fecha o número";
            if (RegexLike.IsMatch(template)) return "expresión regular";
            var token = template.TrimEnd('.', '!', '?');
            if (!token.Any(char.IsWhiteSpace))
            {
                if (token.Any(c => c is '_' or '.' or '/' or ':' or '\\' or '|' or '=' or '<' or '>' or '#' or '@' or '{' or '%' || char.IsDigit(c)))
                    return "código técnico (una palabra con signos o dígitos)";
                if (token.All(c => !char.IsLetter(c) || char.IsLower(c))) return "código técnico (una palabra en minúsculas)";
                if (token.All(c => !char.IsLetter(c) || char.IsUpper(c))) return "código técnico (una palabra en MAYÚSCULAS)";
                if (Regex.IsMatch(token, "[a-z][A-Z]")) return "código técnico (camelCase)";
                if (token.Contains('-')) return "código técnico (kebab-case)";
            }
        }
        return null;
    }

    #region Mensajes bilingües F4 (H2): comentarios del historial de estatus

    /// <summary>
    /// F4 (H2, plan §6.2-8): el comentario que el SISTEMA escribe en <c>EntityStatusHistory.Comment</c> se guarda en español y se traduce al
    /// mostrarlo (<c>StoredResultText.Show</c> en <c>StatusService.GetHistoryAsync</c> y <c>TraceabilityService</c>). Todo comentario llega por el parámetro <c>comment</c> de estos métodos de <c>StatusService</c>; cada
    /// llamada (sobre una variable, con el número de argumentos de alguna sobrecarga del método) es un sitio, y su argumento se resuelve como el
    /// de una excepción: constante, ayudante <c>Rules.XxxComment(…)</c>, <c>?? Rules.DefaultXxx</c> o el parámetro de un envoltorio (se sigue
    /// hasta quien lo llama). El texto libre de una persona (<c>req.Comment</c>) no da plantilla y no se exige.
    /// </summary>
    public static readonly (string Type, string Method, string Parameter)[] StatusCommentSinks =
    {
        ("StatusService", "TransitionAsync", "comment"),
        ("StatusService", "StartAtAsync", "comment"),
        ("StatusService", "AdvanceSkippingAsync", "comment"),
        ("StatusService", "StepBackAsync", "comment"),
    };

    private IEnumerable<SinkSite> StatusCommentSinkSites()
    {
        foreach (var (type, method, parameter) in StatusCommentSinks)
        {
            if (!_types.TryGetValue(type, out var decls) || !_invocations.TryGetValue(method, out var calls)) continue;
            // número de argumentos de cada sobrecarga → posición del comentario
            var overloads = new Dictionary<int, int>();
            foreach (var m in decls.SelectMany(d => d.Members.OfType<MethodDeclarationSyntax>()).Where(m => m.Identifier.ValueText == method))
            {
                var index = m.ParameterList.Parameters.IndexOf(p => p.Identifier.ValueText == parameter);
                if (index >= 0) overloads[m.ParameterList.Parameters.Count] = index;
            }
            foreach (var inv in calls)
            {
                // statuses.TransitionAsync(…): llamada de instancia sobre otra variable (no un método propio con el mismo nombre)
                if (inv.Expression is not MemberAccessExpressionSyntax ma || ma.Expression is ThisExpressionSyntax or BaseExpressionSyntax) continue;
                if (!overloads.TryGetValue(inv.ArgumentList.Arguments.Count, out var position)) continue;
                if (Arg(inv.ArgumentList.Arguments, parameter, position) is not { } msg || IsNullish(msg)) continue;
                yield return new SinkSite(inv, type, $"sink:{type}.{method}", msg);
            }
        }
    }

    /// <summary>
    /// F4 (H2): además de los sitios, todo miembro de texto cuyo nombre lleva «Comment» (<c>XxxComment</c>, <c>CommentFor</c>, <c>CommentFormat</c>), en
    /// cualquier clase, se cosecha como un miembro de mensajes aunque su clase no sea <c>…Rules</c>: así un comentario que llega a TransitionAsync por una
    /// variable o un envoltorio que el evaluador no sigue (p. ej. <c>PurchaseOrderImportService.SentComment</c> → <c>PurchasingSupport.Comment(…)</c>)
    /// también exige su versión en inglés. Lo que solo pasa el texto de una persona (<c>Comment(req.Comment)</c>) no deja plantilla.
    /// </summary>
    private static bool IsStatusCommentMember(string member, SyntaxNode node)
    {
        if (!member.Contains("Comment", StringComparison.Ordinal)) return false;
        var typeSyntax = node switch
        {
            VariableDeclaratorSyntax v => (v.Parent as VariableDeclarationSyntax)?.Type,
            PropertyDeclarationSyntax p => p.Type,
            MethodDeclarationSyntax m => m.ReturnType,
            _ => null,
        };
        return typeSyntax?.ToString().Replace("?", "", StringComparison.Ordinal) is "string" or "String";
    }

    #endregion

    #region Mensajes bilingües F4 (H1): avisos al chofer y resultados del escaneo

    /// <summary>
    /// F4 (H1, plan §6.2-3): el título y el texto de un aviso al chofer (<c>new DriverNotice { Title = …, Body = … }</c>) se guardan en español y se
    /// traducen al listarlos y al mandarlos por push (<c>DriverNoticeText</c>). Cada asignación en el inicializador es un sitio; su valor se resuelve
    /// como el de una excepción (ayudante <c>DriverNoticeRules.Xxx(…)</c>, o el parámetro de un envoltorio, que se sigue hasta quien lo llama). El texto
    /// libre que escribe la oficina (<c>req.Title</c>) no da plantilla y no se exige.
    /// </summary>
    public static readonly (string Type, string Member)[] DriverNoticeInitializerSinks =
    {
        ("DriverNotice", "Title"),
        ("DriverNotice", "Body"),
    };

    /// <summary>
    /// F4 (H1): el mensaje del resultado de la estación de escaneo por pieza (<c>ScanActionResultDto.Message</c>) llega por el parámetro <c>message</c>
    /// de estos métodos propios del servicio, que lo traducen al idioma de la petición. Cada llamada dentro del tipo es un sitio.
    /// </summary>
    public static readonly (string Type, string Method, string Parameter)[] ScanResultSinks =
    {
        ("ScanActionService", "Plain", "message"),
        ("ScanActionService", "ResultAsync", "message"),
    };

    private IEnumerable<SinkSite> DriverNoticeAndScanSinkSites()
    {
        foreach (var (type, member) in DriverNoticeInitializerSinks)
        {
            if (!_creations.TryGetValue(type, out var creations)) continue;
            foreach (var c in creations)
            {
                if (c.Initializer is null) continue;
                foreach (var e in c.Initializer.Expressions)
                    if (e is AssignmentExpressionSyntax { Left: IdentifierNameSyntax left } asg && left.Identifier.ValueText == member && !IsNullish(asg.Right))
                        yield return new SinkSite(c, type, $"sink:new {type}.{member}", asg.Right);
            }
        }
        foreach (var (type, method, parameter) in ScanResultSinks)
        {
            if (!_types.TryGetValue(type, out var decls) || !_invocations.TryGetValue(method, out var calls)) continue;
            var index = decls.SelectMany(d => d.Members.OfType<MethodDeclarationSyntax>()).Where(m => m.Identifier.ValueText == method)
                .Select(m => m.ParameterList.Parameters.IndexOf(p => p.Identifier.ValueText == parameter)).FirstOrDefault(i => i >= 0, -1);
            if (index < 0) continue;
            foreach (var inv in calls)
            {
                // Plain(…) o this.Plain(…) dentro del mismo tipo (no un método de otro con el mismo nombre)
                var own = inv.Expression is IdentifierNameSyntax || inv.Expression is MemberAccessExpressionSyntax { Expression: ThisExpressionSyntax };
                if (!own || !EnclosingTypeNames(inv).Contains(type)) continue;
                if (Arg(inv.ArgumentList.Arguments, parameter, index) is not { } msg || IsNullish(msg)) continue;
                yield return new SinkSite(inv, type, $"sink:{type}.{method}", msg);
            }
        }
    }

    #endregion

    #region Mensajes bilingües F4 (H3): resultados de importación

    /// <summary>
    /// F4 (H3, plan §6.2-9): los errores y avisos por fila de una importación (<c>ImportBatch.RowsJson</c> de órdenes y consignatarios, y el resultado de
    /// las importaciones sin lote) se guardan en español y se traducen al mostrarlos (<c>ImportResultText</c>). Dentro de estos tipos es un sitio: la
    /// asignación <c>x.Errors[campo] = …</c> (o <c>errors[…]</c>), <c>x.Errors.TryAdd(campo, …)</c>, <c>x.Warnings.Add(…)</c> (o <c>warnings.Add</c>),
    /// <c>x.Error = …</c> y la llamada a un método propio o función local con un parámetro <c>message</c> (<c>Error(campo, "…")</c>,
    /// <c>ParseDecimal(rec, campo, "…")</c>, <c>Reject(campo, …)</c>). Lo que llega por ese parámetro dentro del cuerpo no es otro sitio (lo son sus llamadas).
    /// </summary>
    public static readonly string[] ImportResultTypes =
    {
        "OrderImportService", "ConsigneeImportService", "ConsigneeImportMapping", "ConsigneeDirectory", "ImportMapping", "PostalInference",
        "EntityImportService", "ProductImportRows", "SupplierImportRows", "WarehouseImportRows", "BinImportRows", "PurchaseOrderImportService",
    };

    /// <summary>F4 (H3): mensajes que viajan dentro de un objeto del resultado (el hallazgo de repetidos de consignatarios y el aviso de una orden de compra importada).</summary>
    public static readonly (string Type, string Parameter)[] ImportResultCreationSinks =
    {
        ("DuplicateFinding", "Message"),
        ("PurchaseOrderImportIssueDto", "Message"),
    };

    private static readonly HashSet<string> ImportErrorCollections = new(StringComparer.Ordinal) { "Errors", "errors" };
    private static readonly HashSet<string> ImportWarningCollections = new(StringComparer.Ordinal) { "Warnings", "warnings" };

    private IEnumerable<SinkSite> ImportResultSinkSites()
    {
        foreach (var type in ImportResultTypes)
        {
            if (!_types.TryGetValue(type, out var decls)) continue;
            foreach (var decl in decls)
            {
                foreach (var node in decl.DescendantNodes())
                {
                    switch (node)
                    {
                        case AssignmentExpressionSyntax asg when asg.IsKind(SyntaxKind.SimpleAssignmentExpression):
                        {
                            var isError = asg.Left switch
                            {
                                ElementAccessExpressionSyntax ea => CollectionName(ea.Expression) is { } c && ImportErrorCollections.Contains(c),
                                MemberAccessExpressionSyntax { Name.Identifier.ValueText: "Error" } => true,
                                _ => false,
                            };
                            if (isError && IsImportMessage(asg.Right)) yield return new SinkSite(asg, type, $"sink:{type}.Errors", asg.Right);
                            break;
                        }
                        case InvocationExpressionSyntax inv when inv.Expression is MemberAccessExpressionSyntax ma && CollectionName(ma.Expression) is { } coll:
                        {
                            var method = ma.Name.Identifier.ValueText;
                            var args = inv.ArgumentList.Arguments;
                            if (method == "TryAdd" && ImportErrorCollections.Contains(coll) && args.Count == 2 && IsImportMessage(args[1].Expression))
                                yield return new SinkSite(inv, type, $"sink:{type}.Errors", args[1].Expression);
                            else if (method == "Add" && ImportWarningCollections.Contains(coll) && args.Count == 1 && IsImportMessage(args[0].Expression))
                                yield return new SinkSite(inv, type, $"sink:{type}.Warnings", args[0].Expression);
                            break;
                        }
                        case InvocationExpressionSyntax inv when inv.Expression is IdentifierNameSyntax id:
                        {
                            var index = OwnMessageParameterIndex(inv, id.Identifier.ValueText, decl);
                            if (index < 0 || Arg(inv.ArgumentList.Arguments, "message", index) is not { } msg || !IsImportMessage(msg)) break;
                            yield return new SinkSite(inv, type, $"sink:{type}.{id.Identifier.ValueText}", msg);
                            break;
                        }
                    }
                }
            }
        }
        foreach (var (type, parameter) in ImportResultCreationSinks)
        {
            var index = SinkParameterIndex(type, null, parameter);
            if (index < 0 || !_creations.TryGetValue(type, out var creations)) continue;
            foreach (var c in creations)
            {
                if (c.ArgumentList is null || SinkArgument(c.ArgumentList.Arguments, parameter, index) is not { } msg || !IsImportMessage(msg)) continue;
                yield return new SinkSite(c, type, $"sink:new {type}", msg);
            }
        }
    }

    /// <summary>Nombre de la colección de <c>rec.Errors</c>, <c>errors</c> o <c>line.Warnings</c>; null si es otra cosa.</summary>
    private static string? CollectionName(ExpressionSyntax e) => e switch
    {
        IdentifierNameSyntax id => id.Identifier.ValueText,
        MemberAccessExpressionSyntax ma => ma.Name.Identifier.ValueText,
        _ => null,
    };

    /// <summary>¿El valor puede ser un mensaje? No: nulo, un arreglo (errores de un 400, ya cosechados por la excepción) ni el parámetro del ayudante que lo recibe.</summary>
    private static bool IsImportMessage(ExpressionSyntax e)
    {
        if (IsNullish(e) || e is ArrayCreationExpressionSyntax or ImplicitArrayCreationExpressionSyntax or CollectionExpressionSyntax) return false;
        if (e is not IdentifierNameSyntax id) return true;
        var name = id.Identifier.ValueText;
        return !e.Ancestors().Any(a => a switch
        {
            LocalFunctionStatementSyntax lf => lf.ParameterList.Parameters.Any(p => p.Identifier.ValueText == name),
            BaseMethodDeclarationSyntax m => m.ParameterList.Parameters.Any(p => p.Identifier.ValueText == name),
            _ => false,
        });
    }

    /// <summary>Posición del parámetro <c>message</c> de la función local (en el mismo miembro) o del método propio del tipo que se llama; -1 si no tiene.</summary>
    private static int OwnMessageParameterIndex(InvocationExpressionSyntax inv, string name, TypeDeclarationSyntax decl)
    {
        static int IndexOf(ParameterListSyntax pl) => pl.Parameters.IndexOf(p => p.Identifier.ValueText == "message");
        var member = inv.Ancestors().OfType<MemberDeclarationSyntax>().FirstOrDefault(m => m is BaseMethodDeclarationSyntax or PropertyDeclarationSyntax);
        if (member is not null)
            foreach (var lf in member.DescendantNodes().OfType<LocalFunctionStatementSyntax>().Where(l => l.Identifier.ValueText == name))
                if (IndexOf(lf.ParameterList) is var i and >= 0) return i;
        foreach (var m in decl.Members.OfType<MethodDeclarationSyntax>().Where(m => m.Identifier.ValueText == name))
            if (IndexOf(m.ParameterList) is var j and >= 0) return j;
        return -1;
    }

    #endregion

    #region Mensajes bilingües F5 (K1): nombres sembrados de vistas, indicadores y gráficos

    /// <summary>
    /// F5 (K1, plan §6.2-7): el nombre de cada vista, indicador y gráfico que la plataforma siembra en una compañía se guarda en español y se traduce al
    /// mostrarlo (<c>SeededNameText</c>). Los nombres llegan por el parámetro <c>name</c> de las funciones locales <c>Report</c>, <c>Indicator</c> y
    /// <c>Chart</c> de <c>SystemAnalyticsSeeder.SeedForTenantAsync</c>; cada llamada dentro del tipo es un sitio y su argumento (literal o constante
    /// como <c>SalesAnalyticsRules.OrdersReportName</c>) se resuelve como el de una excepción.
    /// </summary>
    public static readonly (string Type, string Function, string Parameter)[] SeededNameSinks =
    {
        ("SystemAnalyticsSeeder", "Report", "name"),
        ("SystemAnalyticsSeeder", "Indicator", "name"),
        ("SystemAnalyticsSeeder", "Chart", "name"),
    };

    private IEnumerable<SinkSite> SeededNameSinkSites()
    {
        foreach (var (type, function, parameter) in SeededNameSinks)
        {
            if (!_types.TryGetValue(type, out var decls) || !_invocations.TryGetValue(function, out var calls)) continue;
            var index = decls.SelectMany(d => d.DescendantNodes().OfType<LocalFunctionStatementSyntax>()).Where(l => l.Identifier.ValueText == function)
                .Select(l => l.ParameterList.Parameters.IndexOf(p => p.Identifier.ValueText == parameter)).FirstOrDefault(i => i >= 0, -1);
            if (index < 0) continue;
            foreach (var inv in calls)
            {
                // Report(…) dentro del mismo tipo (la función local; no un método de otro con el mismo nombre)
                if (inv.Expression is not IdentifierNameSyntax || !EnclosingTypeNames(inv).Contains(type)) continue;
                if (Arg(inv.ArgumentList.Arguments, parameter, index) is not { } msg || IsNullish(msg)) continue;
                yield return new SinkSite(inv, type, $"sink:{type}.{function}", msg);
            }
        }
    }

    #endregion

    // ───────────────────────────── Utilidades ─────────────────────────────

    private static MessageOrigin OriginOf(SyntaxNode n)
    {
        var span = n.GetLocation().GetLineSpan();
        return new MessageOrigin(span.Path, span.StartLinePosition.Line + 1);
    }

    private static string Short(SyntaxNode n)
    {
        var s = Regex.Replace(n.ToString(), @"\s+", " ");
        return s.Length > 140 ? s[..140] + "…" : s;
    }
}

/// <summary>
/// Regla de plantilla compartida (la de <c>MessageHandler</c>): las llaves literales se doblan, cada hueco es <c>{n}</c> y una
/// plantilla sin huecos es el texto tal cual. También lee formatos compuestos (<c>string.Format</c>) quitando alineación y
/// formato de cada marcador. <c>MessageHarvestTests</c> comprueba que coincide con el handler del API.
/// </summary>
public static class MessageTemplateRule
{
    public readonly record struct Piece(bool IsHole, int Index, string Text)
    {
        public static Piece Hole(int index) => new(true, index, "");
        public static Piece Literal(string text) => new(false, -1, text);
    }

    public static string Escape(string literal) => literal.Replace("{", "{{", StringComparison.Ordinal).Replace("}", "}}", StringComparison.Ordinal);

    public static string Render(IEnumerable<Piece> pieces)
    {
        var list = pieces.ToList();
        var hasHoles = list.Any(p => p.IsHole);
        var sb = new StringBuilder();
        foreach (var p in list)
        {
            if (p.IsHole) sb.Append('{').Append(p.Index).Append('}');
            else sb.Append(hasHoles ? Escape(p.Text) : p.Text);
        }
        return sb.ToString();
    }

    /// <summary>Lee un formato compuesto. Devuelve false si no trae ningún marcador numérico o si no es un formato válido.</summary>
    public static bool TryParseFormat(string format, out List<Piece> pieces)
    {
        pieces = new List<Piece>();
        var text = new StringBuilder();
        var anyHole = false;
        for (var i = 0; i < format.Length; i++)
        {
            var c = format[i];
            if (c == '{')
            {
                if (i + 1 < format.Length && format[i + 1] == '{') { text.Append('{'); i++; continue; }
                var close = format.IndexOf('}', i + 1);
                if (close < 0) return false;
                var inside = format.Substring(i + 1, close - i - 1);
                var m = Regex.Match(inside, @"^\s*(\d+)\s*(,\s*-?\d+\s*)?(:[^{}]*)?$");
                if (!m.Success) return false;
                if (text.Length > 0) { pieces.Add(Piece.Literal(text.ToString())); text.Clear(); }
                pieces.Add(Piece.Hole(int.Parse(m.Groups[1].Value, System.Globalization.CultureInfo.InvariantCulture)));
                anyHole = true;
                i = close;
            }
            else if (c == '}')
            {
                if (i + 1 < format.Length && format[i + 1] == '}') { text.Append('}'); i++; continue; }
                return false;
            }
            else text.Append(c);
        }
        if (text.Length > 0) pieces.Add(Piece.Literal(text.ToString()));
        return anyHole;
    }
}
