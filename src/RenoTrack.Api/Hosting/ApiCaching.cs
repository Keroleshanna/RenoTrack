namespace RenoTrack.Api.Hosting;

/// <summary>
/// Keeps the API's answers out of every cache (D146): they carry access tokens, customers' addresses and prices, and
/// an office computer's browser cache outlives the person who was signed in.
/// </summary>
/// <remarks>An endpoint that sets its own <c>Cache-Control</c> keeps it.</remarks>
public static class ApiCaching
{
    public static void UseNoStoreForApi(this IApplicationBuilder app) =>
        app.Use((context, next) =>
        {
            if (context.Request.Path.StartsWithSegments("/api"))
            {
                context.Response.OnStarting(() =>
                {
                    if (context.Response.Headers.CacheControl.Count == 0)
                    {
                        context.Response.Headers.CacheControl = "no-store";
                    }

                    return Task.CompletedTask;
                });
            }

            return next(context);
        });
}
