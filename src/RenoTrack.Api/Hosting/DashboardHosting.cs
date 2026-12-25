namespace RenoTrack.Api.Hosting;

/// <summary>
/// Serves the built Angular Dashboard from the API's own origin when the runtime package contains it
/// (D119). Same origin is what the Dashboard's relative <c>/api/v1/...</c> paths already assume (D74).
/// </summary>
/// <remarks>
/// <para>
/// <b>Optional.</b> The Dashboard is added at publish time (<c>-p:DashboardDist=...</c>). Without it
/// there is no <c>index.html</c>, nothing here is registered, and the API behaves exactly as before:
/// that is every <c>dotnet run</c>, every test and every API-only publish.
/// </para>
/// <para>
/// <b>Deep links are not a catch-all route.</b> A fallback endpoint would match <c>/api/...</c> too, and
/// turn an unknown API address, or a 405, into a page. Instead <see cref="UseDashboardDeepLinks"/> looks
/// only at requests routing matched to nothing, and leaves out everything under <c>/api</c> and
/// everything that names a file.
/// </para>
/// </remarks>
public static class DashboardHosting
{
    private const string IndexPath = "/index.html";

    public static bool IsDashboardPackaged(this WebApplication app) =>
        app.Environment.WebRootFileProvider.GetFileInfo(IndexPath) is { Exists: true, IsDirectory: false };

    /// <summary>
    /// What the Dashboard's page may load and run (<b>D137</b>): its own files and nothing else. A script
    /// that somehow reached the page could neither execute inline nor send data to another server.
    /// </summary>
    /// <remarks>
    /// <c>'unsafe-inline'</c> is for styles only: Angular adds each component's styles as a
    /// <c>&lt;style&gt;</c> element. <c>blob:</c> is how a photo fetched with the access token is shown.
    /// The build must not inline critical CSS, which would need an inline script (angular.json).
    /// </remarks>
    private const string ContentSecurityPolicy =
        "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; " +
        "img-src 'self' blob: data:; font-src 'self'; connect-src 'self'; object-src 'none'; " +
        "base-uri 'self'; form-action 'self'; frame-ancestors 'none'";

    /// <summary>
    /// Nothing here uses the camera, the position or the like. Choosing or taking a photo in a file field needs no
    /// such permission.
    /// </summary>
    private const string PermissionsPolicy =
        "camera=(), microphone=(), geolocation=(), payment=(), usb=(), browsing-topics=()";

    /// <summary>
    /// The headers a signed-in staff interface needs: the content policy above, no framing by another
    /// site (clickjacking), no sniffing into another content type, and no address handed to a site a
    /// link leads to, because Dashboard addresses name customers' records. Set in <c>OnStarting</c>,
    /// because ASP.NET's exception middleware clears headers that were set earlier.
    /// </summary>
    public static void UseDashboardSecurityHeaders(this IApplicationBuilder app) =>
        app.Use((context, next) =>
        {
            context.Response.OnStarting(() =>
            {
                context.Response.Headers.XFrameOptions = "DENY";
                context.Response.Headers.XContentTypeOptions = "nosniff";
                context.Response.Headers.ContentSecurityPolicy = ContentSecurityPolicy;
                context.Response.Headers["Referrer-Policy"] = "same-origin";
                context.Response.Headers["Permissions-Policy"] = PermissionsPolicy;
                return Task.CompletedTask;
            });

            return next(context);
        });

    /// <summary>
    /// Answers <c>/leads/5</c> and every other Dashboard address with <c>index.html</c>, so a reload or a
    /// bookmark works. Runs after routing. <c>no-cache</c> makes the browser revalidate the page, which
    /// names the hashed script files of exactly one build: a cached copy would ask for files an update
    /// has removed.
    /// </summary>
    /// <remarks>
    /// The GET/HEAD condition states the contract here instead of leaving it to the static-file
    /// middleware, which ignores every other method itself. Removing the condition therefore changes no
    /// response today: an equivalent mutation, not a missing test (D119).
    /// </remarks>
    public static void UseDashboardDeepLinks(this IApplicationBuilder app) =>
        app.UseWhen(
            IsDeepLink,
            branch =>
            {
                branch.Use((context, next) =>
                {
                    context.Request.Path = IndexPath;
                    return next(context);
                });
                branch.UseStaticFiles(new StaticFileOptions
                {
                    OnPrepareResponse = response => response.Context.Response.Headers.CacheControl = "no-cache",
                });
            });

    private static bool IsDeepLink(HttpContext context) =>
        context.GetEndpoint() is null
        && (HttpMethods.IsGet(context.Request.Method) || HttpMethods.IsHead(context.Request.Method))
        && !context.Request.Path.StartsWithSegments("/api")
        && !Path.HasExtension(context.Request.Path.Value);
}
