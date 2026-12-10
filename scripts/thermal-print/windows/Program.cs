using System.ComponentModel;
using System.Net;

const int port = 17358;
const string host = "127.0.0.1:17358";
const int maxBytes = ThermalPrinter.RowBytes * 40_000;

if (!OperatingSystem.IsWindows())
{
    Console.Error.WriteLine("La impresion termica de POS Milan requiere Windows.");
    return;
}

var folder = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "POS Milan");
var originPath = Path.Combine(folder, "thermal-origin.txt");
var printerPath = Path.Combine(folder, "thermal-printer.txt");
var origin = File.Exists(originPath) ? File.ReadAllText(originPath).Trim() : "";
while (!IsValidOrigin(origin))
{
    Console.Write("Pega la direccion web de POS Milan (por ejemplo, https://miposcaja.example): ");
    var input = Console.ReadLine()?.Trim();
    if (string.IsNullOrEmpty(input)) return;
    if (Uri.TryCreate(input, UriKind.Absolute, out var uri))
    {
        origin = uri.GetLeftPart(UriPartial.Authority);
    }
}
Directory.CreateDirectory(folder);
File.WriteAllText(originPath, origin);

var printerName = File.Exists(printerPath) ? File.ReadAllText(printerPath).Trim() : "";
if (args.Contains("--configurar-impresora") || !ThermalPrinter.CanOpen(printerName))
{
    string[] knownPrinters = ["XP-58", "80160(Cut) Series"];
    var availablePrinters = knownPrinters.Where(ThermalPrinter.CanOpen).ToArray();
    var suggestedPrinter = availablePrinters.Length == 1 ? availablePrinters[0] : null;
    if (availablePrinters.Length > 0)
        Console.WriteLine($"Impresoras detectadas: {string.Join(", ", availablePrinters)}.");

    while (true)
    {
        Console.Write(suggestedPrinter is null
            ? "Escribi el nombre de la impresora tal como aparece en Windows: "
            : $"Nombre de la impresora de Windows [Enter para {suggestedPrinter}]: ");
        var input = Console.ReadLine()?.Trim();
        if (input is null) return;
        var selected = input.Length == 0 ? suggestedPrinter : input;
        if (selected is not null && ThermalPrinter.CanOpen(selected))
        {
            printerName = selected;
            File.WriteAllText(printerPath, printerName);
            break;
        }
        Console.WriteLine("Windows no pudo abrir esa impresora. Revisa su nombre en Configuracion.");
    }
}

var builder = WebApplication.CreateSlimBuilder(args: []);
builder.Logging.ClearProviders();
builder.WebHost.ConfigureKestrel(options =>
{
    options.Listen(IPAddress.Loopback, port);
    options.Limits.MaxRequestBodySize = maxBytes;
});
var app = builder.Build();

app.Use(async (context, next) =>
{
    if (context.Request.Host.Value != host || context.Request.Path != "/print"
        || context.Request.Headers.Origin.Count != 1
        || !string.Equals(context.Request.Headers.Origin[0], origin, StringComparison.Ordinal))
    {
        context.Response.StatusCode = StatusCodes.Status403Forbidden;
        return;
    }

    context.Response.Headers.AccessControlAllowOrigin = origin;
    context.Response.Headers.Vary = "Origin";
    if (HttpMethods.IsOptions(context.Request.Method))
    {
        context.Response.Headers.AccessControlAllowMethods = "POST";
        context.Response.Headers.AccessControlAllowHeaders = "Content-Type";
        if (context.Request.Headers["Access-Control-Request-Private-Network"] == "true")
            context.Response.Headers["Access-Control-Allow-Private-Network"] = "true";
        context.Response.StatusCode = StatusCodes.Status204NoContent;
        return;
    }

    await next();
});

app.MapPost("/print", async (HttpRequest request) =>
{
    if (!string.Equals(request.ContentType, "application/octet-stream", StringComparison.OrdinalIgnoreCase))
        return Results.StatusCode(StatusCodes.Status415UnsupportedMediaType);

    using var raster = new MemoryStream();
    try
    {
        await request.Body.CopyToAsync(raster, request.HttpContext.RequestAborted);
    }
    catch (BadHttpRequestException exception)
    {
        return Results.StatusCode(exception.StatusCode);
    }
    if (raster.Length == 0 || raster.Length > maxBytes || raster.Length % ThermalPrinter.RowBytes != 0)
        return Results.BadRequest("La imagen del ticket tiene dimensiones invalidas.");

    try
    {
        var job = ThermalPrinter.Print(printerName, raster.ToArray());
        Console.WriteLine($"Ticket enviado a {printerName} (trabajo {job}).");
        return Results.NoContent();
    }
    catch (Exception exception) when (exception is Win32Exception or InvalidOperationException)
    {
        Console.Error.WriteLine(exception.Message);
        return Results.Text($"Windows no pudo enviar el ticket a {printerName}. {exception.Message}", statusCode: 502);
    }
});

await app.StartAsync();
Console.WriteLine($"Impresora termica {printerName} lista para {origin}.");
Console.WriteLine("Deja abierta esta ventana mientras usas POS Milan. Ctrl+C para cerrar.");
await app.WaitForShutdownAsync();

static bool IsValidOrigin(string value) =>
    Uri.TryCreate(value, UriKind.Absolute, out var uri)
    && uri.UserInfo.Length == 0 && uri.GetLeftPart(UriPartial.Authority) == value
    && (uri.Scheme == Uri.UriSchemeHttps
        || uri.Scheme == Uri.UriSchemeHttp && uri.IsLoopback);
